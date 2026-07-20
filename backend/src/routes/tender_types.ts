import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const tenderTypeSchema = z.object({
    name: z.string().min(1, 'Name is required'),
    is_active: z.boolean().optional().default(true),
});

// GET /api/tender-types
router.get('/', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const includeInactive = req.query.includeInactive === 'true';
        let sql = 'SELECT * FROM tender_types WHERE organization_id = ?';
        if (!includeInactive) {
            sql += ' AND is_active = TRUE';
        }
        sql += ' ORDER BY name ASC';
        const [rows] = await pool.query(sql, [orgId]);
        return res.json(rows);
    } catch (e: any) {
        console.error('Error fetching tender types', e);
        return res.status(500).json({ message: 'Error fetching tender types.' });
    }
});

// POST /api/tender-types
router.post('/', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const result = tenderTypeSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }

        const d = result.data;
        const id = uuidv4();

        await pool.query(
            'INSERT INTO tender_types (id, organization_id, name, is_active) VALUES (?, ?, ?, ?)',
            [id, orgId, d.name, d.is_active ?? true ? 1 : 0]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM tender_types WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (e: any) {
        console.error('Error creating tender type', e);
        return res.status(500).json({ message: 'Error creating tender type.' });
    }
});

// GET /api/tender-types/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const [rows] = await pool.query<any[]>('SELECT * FROM tender_types WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!rows.length) return res.status(404).json({ message: 'Tender type not found.' });
        return res.json(rows[0]);
    } catch (e: any) {
        console.error('Error fetching tender type', e);
        return res.status(500).json({ message: 'Error fetching tender type.' });
    }
});

// PUT /api/tender-types/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const result = tenderTypeSchema.partial().safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }

        const updates: any = result.data;
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: 'No updates provided.' });
        }

        if (updates.is_active !== undefined) {
            updates.is_active = updates.is_active ? 1 : 0;
        }

        const setClause = Object.keys(updates)
            .map((key) => `\`${key}\` = ?`)
            .join(', ');
        const values = [...Object.values(updates), req.params.id, orgId];

        await pool.query(
            `UPDATE tender_types SET ${setClause} WHERE id = ? AND organization_id = ?`,
            values
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM tender_types WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    } catch (e: any) {
        console.error('Error updating tender type', e);
        return res.status(500).json({ message: 'Error updating tender type.' });
    }
});

export default router;
