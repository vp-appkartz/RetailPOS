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

const purchasePriceListSchema = z.object({
    name: z.string().min(1, 'Price list name is required'),
    description: z.string().optional().nullable(),
    effective_from: z.string().min(1, 'Effective date is required'),
    is_active: z.boolean().optional(),
    vendor_ids: z.array(z.string().uuid()).optional(),
    items: z.array(priceListItemSchema).optional(),
});

// GET /api/purchase-price-lists
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT pl.*, 
                    (SELECT COUNT(*) FROM purchase_price_list_items pli WHERE pli.price_list_id = pl.id) AS total_items,
                    (
                      SELECT GROUP_CONCAT(v.display_name SEPARATOR ', ')
                      FROM purchase_price_list_vendors plv
                      JOIN vendors v ON plv.vendor_id = v.id
                      WHERE plv.price_list_id = pl.id
                    ) AS associated_vendors
             FROM purchase_price_lists pl
             WHERE pl.organization_id = ?
             ORDER BY pl.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err: any) {
        console.error('Error fetching purchase price lists', err);
        return res.status(500).json({ message: 'Internal server error fetching purchase price lists.' });
    }
});

// GET /api/purchase-price-lists/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [plRows] = await pool.query<any[]>(
            'SELECT * FROM purchase_price_lists WHERE id = ? AND organization_id = ?',
            [req.params.id, orgId]
        );
        if (!plRows.length) return res.status(404).json({ message: 'Purchase price list not found.' });
        const priceList = plRows[0];

        // Fetch associated vendor IDs and names
        const [vendorRows] = await pool.query<any[]>(
            `SELECT plv.vendor_id, v.display_name 
             FROM purchase_price_list_vendors plv
             JOIN vendors v ON plv.vendor_id = v.id
             WHERE plv.price_list_id = ?`,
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
             LEFT JOIN purchase_price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = ?
             WHERE i.organization_id = ? AND i.is_active = TRUE
             ORDER BY i.name`,
            [req.params.id, orgId]
        );

        return res.json({
            ...priceList,
            vendors: vendorRows,
            vendor_ids: vendorRows.map(v => v.vendor_id),
            items: itemRows,
        });
    } catch (err: any) {
        console.error('Error fetching purchase price list details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/purchase-price-lists
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = purchasePriceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const plId = uuidv4();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Insert header
        await conn.query(
            `INSERT INTO purchase_price_lists (id, organization_id, name, description, effective_from, is_active) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [plId, orgId, d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0]
        );

        // 2. Insert vendor links
        if (d.vendor_ids && d.vendor_ids.length > 0) {
            for (const vendorId of d.vendor_ids) {
                await conn.query(
                    `INSERT INTO purchase_price_list_vendors (price_list_id, vendor_id) VALUES (?, ?)`,
                    [plId, vendorId]
                );
            }
        }

        // 3. Insert item price overrides
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(
                    `INSERT INTO purchase_price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`,
                    [plId, item.item_id, item.custom_price]
                );
            }
        }

        await conn.commit();
        return res.status(201).json({ id: plId, message: 'Purchase price list created successfully.' });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error creating purchase price list', err);
        return res.status(500).json({ message: 'Internal server error creating purchase price list.' });
    } finally {
        conn.release();
    }
});

// PUT /api/purchase-price-lists/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = purchasePriceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Check if price list exists
        const [existing] = await conn.query<any[]>('SELECT id FROM purchase_price_lists WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!existing.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Purchase price list not found.' });
        }

        // 1. Update header
        await conn.query(
            `UPDATE purchase_price_lists SET name = ?, description = ?, effective_from = ?, is_active = ? WHERE id = ? AND organization_id = ?`,
            [d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0, req.params.id, orgId]
        );

        // 2. Sync vendors (delete and re-insert)
        await conn.query('DELETE FROM purchase_price_list_vendors WHERE price_list_id = ?', [req.params.id]);
        if (d.vendor_ids && d.vendor_ids.length > 0) {
            for (const vendorId of d.vendor_ids) {
                await conn.query(
                    `INSERT INTO purchase_price_list_vendors (price_list_id, vendor_id) VALUES (?, ?)`,
                    [req.params.id, vendorId]
                );
            }
        }

        // 3. Sync pricing overrides (delete and re-insert)
        await conn.query('DELETE FROM purchase_price_list_items WHERE price_list_id = ?', [req.params.id]);
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(
                    `INSERT INTO purchase_price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`,
                    [req.params.id, item.item_id, item.custom_price]
                );
            }
        }

        await conn.commit();
        return res.json({ message: 'Purchase price list updated successfully.' });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error updating purchase price list', err);
        return res.status(500).json({ message: 'Internal server error updating purchase price list.' });
    } finally {
        conn.release();
    }
});

// PUT /api/purchase-price-lists/:id/toggle
router.put('/:id/toggle', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const isActive = req.body.is_active ? 1 : 0;
    try {
        const [result] = await pool.query(
            'UPDATE purchase_price_lists SET is_active = ? WHERE id = ? AND organization_id = ?',
            [isActive, req.params.id, orgId]
        );
        return res.json({ message: 'Status updated successfully.' });
    } catch (err: any) {
        console.error('Error toggling purchase price list status', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

export default router;
