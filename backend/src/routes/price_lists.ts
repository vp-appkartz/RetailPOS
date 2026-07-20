import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const priceListItemSchema = z.object({
    item_id: z.string().uuid(),
    custom_price: z.number().nonnegative(),
});

const priceListSchema = z.object({
    name: z.string().min(1, 'Price list name is required'),
    effective_from: z.string().min(1, 'Effective date is required'),
    is_active: z.boolean().optional(),
    description: z.string().optional().nullable(),
    customer_ids: z.array(z.string().uuid()).optional(),
    items: z.array(priceListItemSchema).optional(),
});

// GET /api/price-lists
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT pl.*, 
                    (SELECT COUNT(*) FROM price_list_items pli WHERE pli.price_list_id = pl.id) AS total_items,
                    (
                      SELECT GROUP_CONCAT(c.display_name SEPARATOR ', ')
                      FROM price_list_customers plc
                      JOIN customers c ON plc.customer_id = c.id
                      WHERE plc.price_list_id = pl.id
                    ) AS associated_customers
             FROM price_lists pl
             WHERE pl.organization_id = ?
             ORDER BY pl.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err: any) {
        console.error('Error fetching price lists', err);
        return res.status(500).json({ message: 'Internal server error fetching price lists.' });
    }
});

// GET /api/price-lists/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [plRows] = await pool.query<any[]>(
            'SELECT * FROM price_lists WHERE id = ? AND organization_id = ?',
            [req.params.id, orgId]
        );
        if (!plRows.length) return res.status(404).json({ message: 'Price list not found.' });
        const priceList = plRows[0];

        // Fetch associated customer IDs and names
        const [custRows] = await pool.query<any[]>(
            `SELECT plc.customer_id, c.display_name 
             FROM price_list_customers plc
             JOIN customers c ON plc.customer_id = c.id
             WHERE plc.price_list_id = ?`,
            [req.params.id]
        );

        // Fetch full active items list with custom price overrides for this price list
        const [itemRows] = await pool.query<any[]>(
            `SELECT i.id AS item_id, i.name AS item_name, i.barcode, 
                    c.name AS category_name, u.short_name AS unit, i.unit_price AS standard_price,
                    pli.custom_price
             FROM items i
             LEFT JOIN item_categories c ON i.category_id = c.id
             LEFT JOIN uoms u ON i.uom_id = u.id
             LEFT JOIN price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = ?
             WHERE i.organization_id = ? AND i.is_active = TRUE
             ORDER BY i.name`,
            [req.params.id, orgId]
        );

        return res.json({
            ...priceList,
            customers: custRows,
            customer_ids: custRows.map(c => c.customer_id),
            items: itemRows,
        });
    } catch (err: any) {
        console.error('Error fetching price list details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/price-lists
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = priceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const plId = uuidv4();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Insert header
        await conn.query(
            `INSERT INTO price_lists (id, organization_id, name, description, effective_from, is_active) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [plId, orgId, d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0]
        );

        // 2. Insert customer links
        if (d.customer_ids && d.customer_ids.length > 0) {
            for (const custId of d.customer_ids) {
                await conn.query(
                    `INSERT INTO price_list_customers (price_list_id, customer_id) VALUES (?, ?)`,
                    [plId, custId]
                );
            }
        }

        // 3. Insert item price overrides
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(
                    `INSERT INTO price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`,
                    [plId, item.item_id, item.custom_price]
                );
            }
        }

        await conn.commit();
        return res.status(201).json({ id: plId, message: 'Price list created successfully.' });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error creating price list', err);
        return res.status(500).json({ message: 'Internal server error creating price list.' });
    } finally {
        conn.release();
    }
});

// PUT /api/price-lists/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = priceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Check if price list exists
        const [existing] = await conn.query<any[]>('SELECT id FROM price_lists WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!existing.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Price list not found.' });
        }

        // 1. Update header
        await conn.query(
            `UPDATE price_lists SET name = ?, description = ?, effective_from = ?, is_active = ? WHERE id = ? AND organization_id = ?`,
            [d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0, req.params.id, orgId]
        );

        // 2. Sync customers (delete and re-insert)
        await conn.query('DELETE FROM price_list_customers WHERE price_list_id = ?', [req.params.id]);
        if (d.customer_ids && d.customer_ids.length > 0) {
            for (const custId of d.customer_ids) {
                await conn.query(
                    `INSERT INTO price_list_customers (price_list_id, customer_id) VALUES (?, ?)`,
                    [req.params.id, custId]
                );
            }
        }

        // 3. Sync pricing overrides (delete and re-insert)
        await conn.query('DELETE FROM price_list_items WHERE price_list_id = ?', [req.params.id]);
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(
                    `INSERT INTO price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`,
                    [req.params.id, item.item_id, item.custom_price]
                );
            }
        }

        await conn.commit();
        return res.json({ message: 'Price list updated successfully.' });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error updating price list', err);
        return res.status(500).json({ message: 'Internal server error updating price list.' });
    } finally {
        conn.release();
    }
});

// PUT /api/price-lists/:id/toggle
router.put('/:id/toggle', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const isActive = req.body.is_active ? 1 : 0;
    try {
        const [result] = await pool.query(
            'UPDATE price_lists SET is_active = ? WHERE id = ? AND organization_id = ?',
            [isActive, req.params.id, orgId]
        );
        return res.json({ message: 'Status updated successfully.' });
    } catch (err: any) {
        console.error('Error toggling price list status', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

export default router;
