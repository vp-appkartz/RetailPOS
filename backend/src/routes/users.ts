import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, requireOrgAdmin, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';

const router = Router();

// GET /api/users/salespersons — list users for dropdowns (any authenticated user can see this)
router.get('/salespersons', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>(
        'SELECT id, name, email FROM users WHERE organization_id = ? AND is_active = TRUE ORDER BY name',
        [orgId]
    );
    return res.json(rows);
});

// GET /api/users — list users in current org
router.get('/', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>(
        'SELECT id, name, email, role, is_active, last_login_at, created_at FROM users WHERE organization_id = ? ORDER BY name',
        [orgId]
    );
    return res.json(rows);
});

// POST /api/users — create user in current org
router.post('/', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(8),
        role: z.enum(['org_admin', 'user']).default('user'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const { name, email, password, role } = parsed.data;
    const [existing] = await pool.query<any[]>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length) return res.status(409).json({ message: 'Email already registered.' });

    const id = uuidv4();
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
        'INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
        [id, orgId, name, email, hash, role]
    );
    return res.status(201).json({ id, name, email, role, organization_id: orgId });
});

// PUT /api/users/:id — update user
router.put('/:id', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT * FROM users WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length) return res.status(404).json({ message: 'User not found.' });

    const schema = z.object({
        name: z.string().min(1).optional(),
        role: z.enum(['org_admin', 'user']).optional(),
        is_active: z.boolean().optional(),
        password: z.string().min(8).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input' });

    const { password, ...rest } = parsed.data;
    const updates: Record<string, any> = { ...rest };
    if (password) updates['password_hash'] = await bcrypt.hash(password, 12);

    const keys = Object.keys(updates);
    if (!keys.length) return res.status(400).json({ message: 'No fields to update.' });
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    await pool.query(`UPDATE users SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...keys.map(k => updates[k]), req.params.id, orgId]);

    const [updated] = await pool.query<any[]>('SELECT id, name, email, role, is_active FROM users WHERE id = ?', [req.params.id]);
    return res.json(updated[0]);
});

// DELETE /api/users/:id
router.delete('/:id', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT id FROM users WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length) return res.status(404).json({ message: 'User not found.' });
    await pool.query('UPDATE users SET is_active = FALSE WHERE id = ?', [req.params.id]);
    return res.json({ message: 'User deactivated.' });
});

export default router;
