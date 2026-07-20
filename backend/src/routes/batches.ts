import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, requireOrgAdmin, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

// GET /api/batches?item_id=...
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const itemId = req.query.item_id as string;

    if (!itemId) {
        return res.status(400).json({ message: 'item_id query parameter is required.' });
    }

    try {
        const [rows] = await pool.query<any[]>(
            `SELECT id, batch_number, expiry_date, quantity 
             FROM inventory_batches 
             WHERE organization_id = ? AND item_id = ? AND quantity > 0
             ORDER BY expiry_date ASC`,
            [orgId, itemId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching batches', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/batches/settings
router.get('/settings', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            'SELECT batch_strategy FROM organization_settings WHERE organization_id = ?',
            [orgId]
        );
        const strategy = rows.length > 0 ? rows[0].batch_strategy : 'MANUAL';
        return res.json({ batch_strategy: strategy });
    } catch (err) {
        console.error('Error fetching batch settings', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// PUT /api/batches/settings
router.put('/settings', requireOrgAdmin, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        batch_strategy: z.enum(['FEFO', 'MANUAL']),
    });
    
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    try {
        const [rows] = await pool.query<any[]>(
            'SELECT organization_id FROM organization_settings WHERE organization_id = ?',
            [orgId]
        );

        if (rows.length > 0) {
            await pool.query('UPDATE organization_settings SET batch_strategy = ? WHERE organization_id = ?', [parsed.data.batch_strategy, orgId]);
        } else {
            await pool.query('INSERT INTO organization_settings (organization_id, batch_strategy) VALUES (?, ?)', [orgId, parsed.data.batch_strategy]);
        }

        return res.json({ batch_strategy: parsed.data.batch_strategy });
    } catch (err) {
        console.error('Error updating batch settings', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/batches (Manual creation - usually done via GRN, but useful for testing)
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        item_id: z.string().min(1),
        batch_number: z.string().min(1),
        expiry_date: z.string().min(1),
        quantity: z.number().min(0),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    try {
        const batchId = uuidv4();
        await pool.query(
            `INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [batchId, orgId, parsed.data.item_id, parsed.data.batch_number, parsed.data.expiry_date, parsed.data.quantity]
        );
        const [rows] = await pool.query<any[]>('SELECT * FROM inventory_batches WHERE id = ?', [batchId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ message: 'Batch number already exists for this item.' });
        }
        console.error('Error creating batch', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

export default router;
