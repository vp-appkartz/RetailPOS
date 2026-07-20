import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const brandSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional().nullable(),
    is_active: z.boolean().optional()
});

// GET /api/brands
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const includeInactive = req.query.includeInactive === 'true';
    let sql = 'SELECT * FROM brands WHERE organization_id = ?';
    if (!includeInactive) {
        sql += ' AND is_active = TRUE';
    }
    sql += ' ORDER BY name';
    const [rows] = await pool.query<any[]>(sql, [orgId]);
    return res.json(rows);
});

// GET /api/brands/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT * FROM brands WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length) return res.status(404).json({ message: 'Brand not found' });
    return res.json(rows[0]);
});

// POST /api/brands
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = brandSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const id = uuidv4();
    const d = parsed.data;
    await pool.query(
        'INSERT INTO brands (id, organization_id, name, description, is_active) VALUES (?, ?, ?, ?, ?)',
        [id, orgId, d.name, d.description || null, d.is_active ?? true]
    );

    const [rows] = await pool.query<any[]>('SELECT * FROM brands WHERE id = ?', [id]);
    return res.status(201).json(rows[0]);
});

// PUT /api/brands/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT id FROM brands WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Brand not found' });

    const parsed = brandSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length) return res.status(400).json({ message: 'No fields to update' });

    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    await pool.query(
        `UPDATE brands SET ${setClauses} WHERE id = ? AND organization_id = ?`,
        [...keys.map(k => (fields as any)[k]), req.params.id, orgId]
    );

    const [rows] = await pool.query<any[]>('SELECT * FROM brands WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});

export default router;
