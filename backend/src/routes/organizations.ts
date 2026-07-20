import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, requireOrgAdmin, requireSuperAdmin, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';

const router = Router();

// GET /api/organizations — Super Admin: list all orgs
router.get('/', requireSuperAdmin, async (req: Request, res: Response) => {
    const [rows] = await pool.query<any[]>(
        'SELECT id, name, email, phone, city, country, is_active, created_at FROM organizations ORDER BY created_at DESC'
    );
    return res.json(rows);
});

// GET /api/organizations/me — get current org profile
router.get('/me', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT * FROM organizations WHERE id = ?', [orgId]);
    if (!rows.length) return res.status(404).json({ message: 'Organization not found.' });
    return res.json(rows[0]);
});

// PUT /api/organizations/me — update current org profile
router.put('/me', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        name: z.string().min(1).optional(),
        email: z.string().email().optional().nullable(),
        phone: z.string().optional().nullable(),
        address_line1: z.string().optional().nullable(),
        address_line2: z.string().optional().nullable(),
        city: z.string().optional().nullable(),
        state: z.string().optional().nullable(),
        postal_code: z.string().optional().nullable(),
        country: z.string().optional().nullable(),
        website: z.string().optional().nullable(),
        tax_number: z.string().optional().nullable(),
        currency: z.string().optional().nullable(),
        invoice_prefix: z.string().optional().nullable(),
        quote_prefix: z.string().optional().nullable(),
        sales_stock_decrement_trigger: z.enum(['delivery_note', 'invoice', 'both']).optional(),
        purchase_stock_increment_trigger: z.enum(['grn', 'invoice', 'both']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length) return res.status(400).json({ message: 'No fields to update.' });

    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    const values = keys.map(k => (fields as any)[k]);
    await pool.query(`UPDATE organizations SET ${setClauses} WHERE id = ?`, [...values, orgId]);

    const [rows] = await pool.query<any[]>('SELECT * FROM organizations WHERE id = ?', [orgId]);
    return res.json(rows[0]);
});

// POST /api/organizations — Super Admin: create org + admin user
router.post('/', requireSuperAdmin, async (req: Request, res: Response) => {
    const schema = z.object({
        orgName: z.string().min(1),
        adminName: z.string().min(1),
        adminEmail: z.string().email(),
        adminPassword: z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const { orgName, adminName, adminEmail, adminPassword } = parsed.data;
    const orgId = uuidv4();
    const userId = uuidv4();
    const hash = await bcrypt.hash(adminPassword, 12);

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('INSERT INTO organizations (id, name) VALUES (?, ?)', [orgId, orgName]);
        await conn.query('INSERT INTO invoice_sequences (organization_id) VALUES (?)', [orgId]);
        await conn.query(
            'INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
            [userId, orgId, adminName, adminEmail, hash, 'org_admin']
        );
        await conn.commit();
        return res.status(201).json({ orgId, userId, orgName, adminEmail });
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

export default router;
