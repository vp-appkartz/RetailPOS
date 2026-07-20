import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const uomSchema = z.object({
    name: z.string().optional().nullable(),
    short_name: z.string().min(1, 'Short name is required'),
    description: z.string().optional().nullable(),
    decimal_places: z.number().int().min(0).max(4).default(2),
    is_active: z.boolean().optional().default(true),
});

// GET /api/uoms
router.get('/', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const includeInactive = req.query.includeInactive === 'true';
        let sql = 'SELECT * FROM uoms WHERE organization_id = ?';
        if (!includeInactive) {
            sql += ' AND is_active = TRUE';
        }
        sql += ' ORDER BY short_name ASC';
        const [uoms] = await pool.query(sql, [orgId]);
        return res.json(uoms);
    } catch (e: any) {
        return res.status(500).json({ message: 'Error fetching UoMs' });
    }
});

// POST /api/uoms
router.post('/', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const result = uomSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }

        const d = result.data;
        const id = uuidv4();
        const name = d.name || d.short_name;

        await pool.query(
            'INSERT INTO uoms (id, organization_id, name, short_name, description, decimal_places, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [id, orgId, name, d.short_name, d.description, d.decimal_places, d.is_active ?? true]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM uoms WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (e: any) {
        return res.status(500).json({ message: 'Error creating UoM' });
    }
});

// GET /api/uoms/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const [uoms] = await pool.query('SELECT * FROM uoms WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        const rows = uoms as any[];
        if (!rows.length) return res.status(404).json({ message: 'UOM not found' });
        return res.json(rows[0]);
    } catch (e: any) {
        return res.status(500).json({ message: 'Error fetching UoM' });
    }
});

// PUT /api/uoms/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const result = uomSchema.partial().safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }

        const updates: any = result.data;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: 'No updates provided' });
        }

        // Handle boolean to TINYINT(1) conversion if necessary, though driver usually handles it
        if (updates.is_active !== undefined) {
            updates.is_active = updates.is_active ? 1 : 0;
        }

        const setClause = Object.keys(updates)
            .map((key) => `\`${key}\` = ?`)
            .join(', ');
        const values = [...Object.values(updates), req.params.id, orgId];

        await pool.query(
            `UPDATE uoms SET ${setClause} WHERE id = ? AND organization_id = ?`,
            values
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM uoms WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    } catch (e: any) {
        return res.status(500).json({ message: 'Error updating UoM' });
    }
});

export default router;
