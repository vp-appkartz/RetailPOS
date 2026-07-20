"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const priceListItemSchema = zod_1.z.object({
    item_id: zod_1.z.string().uuid(),
    custom_price: zod_1.z.number().nonnegative(),
});
const priceListSchema = zod_1.z.object({
    name: zod_1.z.string().min(1, 'Price list name is required'),
    effective_from: zod_1.z.string().min(1, 'Effective date is required'),
    is_active: zod_1.z.boolean().optional(),
    description: zod_1.z.string().optional().nullable(),
    customer_ids: zod_1.z.array(zod_1.z.string().uuid()).optional(),
    items: zod_1.z.array(priceListItemSchema).optional(),
});
// GET /api/price-lists
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [rows] = await db_1.pool.query(`SELECT pl.*, 
                    (SELECT COUNT(*) FROM price_list_items pli WHERE pli.price_list_id = pl.id) AS total_items,
                    (
                      SELECT GROUP_CONCAT(c.display_name SEPARATOR ', ')
                      FROM price_list_customers plc
                      JOIN customers c ON plc.customer_id = c.id
                      WHERE plc.price_list_id = pl.id
                    ) AS associated_customers
             FROM price_lists pl
             WHERE pl.organization_id = ?
             ORDER BY pl.created_at DESC`, [orgId]);
        return res.json(rows);
    }
    catch (err) {
        console.error('Error fetching price lists', err);
        return res.status(500).json({ message: 'Internal server error fetching price lists.' });
    }
});
// GET /api/price-lists/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [plRows] = await db_1.pool.query('SELECT * FROM price_lists WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!plRows.length)
            return res.status(404).json({ message: 'Price list not found.' });
        const priceList = plRows[0];
        // Fetch associated customer IDs and names
        const [custRows] = await db_1.pool.query(`SELECT plc.customer_id, c.display_name 
             FROM price_list_customers plc
             JOIN customers c ON plc.customer_id = c.id
             WHERE plc.price_list_id = ?`, [req.params.id]);
        // Fetch full active items list with custom price overrides for this price list
        const [itemRows] = await db_1.pool.query(`SELECT i.id AS item_id, i.name AS item_name, i.barcode, 
                    c.name AS category_name, u.short_name AS unit, i.unit_price AS standard_price,
                    pli.custom_price
             FROM items i
             LEFT JOIN item_categories c ON i.category_id = c.id
             LEFT JOIN uoms u ON i.uom_id = u.id
             LEFT JOIN price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = ?
             WHERE i.organization_id = ? AND i.is_active = TRUE
             ORDER BY i.name`, [req.params.id, orgId]);
        return res.json({
            ...priceList,
            customers: custRows,
            customer_ids: custRows.map(c => c.customer_id),
            items: itemRows,
        });
    }
    catch (err) {
        console.error('Error fetching price list details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
// POST /api/price-lists
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = priceListSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const plId = (0, uuid_1.v4)();
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // 1. Insert header
        await conn.query(`INSERT INTO price_lists (id, organization_id, name, description, effective_from, is_active) 
             VALUES (?, ?, ?, ?, ?, ?)`, [plId, orgId, d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0]);
        // 2. Insert customer links
        if (d.customer_ids && d.customer_ids.length > 0) {
            for (const custId of d.customer_ids) {
                await conn.query(`INSERT INTO price_list_customers (price_list_id, customer_id) VALUES (?, ?)`, [plId, custId]);
            }
        }
        // 3. Insert item price overrides
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(`INSERT INTO price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`, [plId, item.item_id, item.custom_price]);
            }
        }
        await conn.commit();
        return res.status(201).json({ id: plId, message: 'Price list created successfully.' });
    }
    catch (err) {
        await conn.rollback();
        console.error('Error creating price list', err);
        return res.status(500).json({ message: 'Internal server error creating price list.' });
    }
    finally {
        conn.release();
    }
});
// PUT /api/price-lists/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = priceListSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // Check if price list exists
        const [existing] = await conn.query('SELECT id FROM price_lists WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!existing.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Price list not found.' });
        }
        // 1. Update header
        await conn.query(`UPDATE price_lists SET name = ?, description = ?, effective_from = ?, is_active = ? WHERE id = ? AND organization_id = ?`, [d.name, d.description || null, d.effective_from, d.is_active ?? true ? 1 : 0, req.params.id, orgId]);
        // 2. Sync customers (delete and re-insert)
        await conn.query('DELETE FROM price_list_customers WHERE price_list_id = ?', [req.params.id]);
        if (d.customer_ids && d.customer_ids.length > 0) {
            for (const custId of d.customer_ids) {
                await conn.query(`INSERT INTO price_list_customers (price_list_id, customer_id) VALUES (?, ?)`, [req.params.id, custId]);
            }
        }
        // 3. Sync pricing overrides (delete and re-insert)
        await conn.query('DELETE FROM price_list_items WHERE price_list_id = ?', [req.params.id]);
        if (d.items && d.items.length > 0) {
            for (const item of d.items) {
                await conn.query(`INSERT INTO price_list_items (price_list_id, item_id, custom_price) VALUES (?, ?, ?)`, [req.params.id, item.item_id, item.custom_price]);
            }
        }
        await conn.commit();
        return res.json({ message: 'Price list updated successfully.' });
    }
    catch (err) {
        await conn.rollback();
        console.error('Error updating price list', err);
        return res.status(500).json({ message: 'Internal server error updating price list.' });
    }
    finally {
        conn.release();
    }
});
// PUT /api/price-lists/:id/toggle
router.put('/:id/toggle', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const isActive = req.body.is_active ? 1 : 0;
    try {
        const [result] = await db_1.pool.query('UPDATE price_lists SET is_active = ? WHERE id = ? AND organization_id = ?', [isActive, req.params.id, orgId]);
        return res.json({ message: 'Status updated successfully.' });
    }
    catch (err) {
        console.error('Error toggling price list status', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
exports.default = router;
//# sourceMappingURL=price_lists.js.map