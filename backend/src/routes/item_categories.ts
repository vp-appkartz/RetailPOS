import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const itemCategorySchema = z.object({
    group_id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().optional().nullable(),
    is_active: z.boolean().optional(),
});

// GET /api/item_categories
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const includeInactive = req.query.includeInactive === 'true';
    let sql = `
      SELECT c.*, g.name as group_name 
      FROM item_categories c
      LEFT JOIN item_groups g ON c.group_id = g.id
      WHERE c.organization_id = ?
    `;
    const params: any[] = [orgId];
    if (!includeInactive) {
        sql += ' AND c.is_active = TRUE';
    }
    sql += ' ORDER BY c.name';
    const [rows] = await pool.query<any[]>(sql, params);
    return res.json(rows);
});

// GET /api/item_categories/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT * FROM item_categories WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length) return res.status(404).json({ message: 'Category not found.' });
    return res.json(rows[0]);
});

// POST /api/item_categories
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = itemCategorySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const id = uuidv4();
    const d = parsed.data;
    
    // verify group exists
    const [groups] = await pool.query<any[]>('SELECT id FROM item_groups WHERE id = ? AND organization_id = ?', [d.group_id, orgId]);
    if (!groups.length) return res.status(400).json({ message: 'Item group not found.' });

    await pool.query(
        'INSERT INTO item_categories (id, organization_id, group_id, name, description, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [id, orgId, d.group_id, d.name, d.description || null, d.is_active ?? true]
    );
    const [rows] = await pool.query<any[]>('SELECT * FROM item_categories WHERE id = ?', [id]);
    return res.status(201).json(rows[0]);
});

// PUT /api/item_categories/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT id FROM item_categories WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Category not found.' });

    const parsed = itemCategorySchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length) return res.status(400).json({ message: 'No fields to update.' });

    if (fields.group_id) {
        const [groups] = await pool.query<any[]>('SELECT id FROM item_groups WHERE id = ? AND organization_id = ?', [fields.group_id, orgId]);
        if (!groups.length) return res.status(400).json({ message: 'Item group not found.' });
    }

    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    const values = keys.map(k => k === 'is_active' ? (fields as any)[k] ? 1 : 0 : (fields as any)[k]);
    await pool.query(`UPDATE item_categories SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...values, req.params.id, orgId]);
    
    const [rows] = await pool.query<any[]>('SELECT * FROM item_categories WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});

// DELETE route removed as per requirement.


export default router;
