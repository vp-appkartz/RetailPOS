"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const itemSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().optional().nullable(),
    unit_price: zod_1.z.number().min(0),
    tax_id: zod_1.z.string().optional().nullable(),
    uom_id: zod_1.z.string().optional().nullable(),
    category_id: zod_1.z.string().optional().nullable(),
    barcode: zod_1.z.string().optional().nullable(),
    is_active: zod_1.z.boolean().optional(),
    // Inventory tracking additions
    opening_stock: zod_1.z.number().default(0),
    opening_stock_rate: zod_1.z.number().default(0),
    purchase_price: zod_1.z.number().default(0),
    has_batch_tracking: zod_1.z.boolean().default(false),
    batch_strategy: zod_1.z.enum(['FEFO', 'FIFO', 'MANUAL']).default('MANUAL'),
});
// GET /api/items
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const search = req.query.search;
    const customerId = req.query.customer_id;
    const includeInactive = req.query.includeInactive === 'true';
    let sql = `
      SELECT i.*, 
             c.name as category_name, 
             g.name as group_name, 
             g.id as group_id, 
             u.short_name as unit
    `;
    if (customerId) {
        sql += `
             , COALESCE(pli.custom_price, i.unit_price) as unit_price
        `;
    }
    sql += `
      FROM items i
      LEFT JOIN item_categories c ON i.category_id = c.id
      LEFT JOIN item_groups g ON c.group_id = g.id
      LEFT JOIN uoms u ON i.uom_id = u.id
    `;
    if (customerId) {
        sql += `
          LEFT JOIN price_list_customers plc ON plc.customer_id = ?
          LEFT JOIN price_lists pl ON pl.id = plc.price_list_id AND pl.is_active = TRUE AND pl.effective_from <= CURRENT_DATE()
          LEFT JOIN price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = pl.id
        `;
    }
    sql += ` WHERE i.organization_id = ?`;
    const params = customerId ? [customerId, orgId] : [orgId];
    if (!includeInactive) {
        sql += ' AND i.is_active = TRUE';
    }
    if (search) {
        sql += ' AND (i.name LIKE ? OR i.description LIKE ? OR i.barcode LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (customerId) {
        // Group by item to avoid duplicates if multiple price lists apply (though they shouldn't)
        sql += ' GROUP BY i.id';
    }
    sql += ' ORDER BY i.name';
    const [rows] = await db_1.pool.query(sql, params);
    return res.json(rows);
});
// GET /api/items/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const sql = `
      SELECT i.*, c.group_id, u.short_name as unit
      FROM items i 
      LEFT JOIN item_categories c ON i.category_id = c.id 
      LEFT JOIN uoms u ON i.uom_id = u.id
      WHERE i.id = ? AND i.organization_id = ?
    `;
    const [rows] = await db_1.pool.query(sql, [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'Item not found.' });
    return res.json(rows[0]);
});
// POST /api/items
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const id = (0, uuid_1.v4)();
    const d = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // Insert item with live stock levels and pricing
        await conn.query(`INSERT INTO items (id, organization_id, name, description, unit_price, tax_id, uom_id, category_id, barcode, is_active, quantity_on_hand, opening_stock, opening_stock_rate, purchase_price, has_batch_tracking, batch_strategy) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
            id,
            orgId,
            d.name,
            d.description,
            d.unit_price,
            d.tax_id || null,
            d.uom_id || null,
            d.category_id || null,
            d.barcode || null,
            d.is_active ?? true,
            d.opening_stock,
            d.opening_stock,
            d.opening_stock_rate,
            d.purchase_price,
            d.has_batch_tracking,
            d.batch_strategy
        ]);
        // Record Opening Balance transaction inside the stock ledger
        if (d.opening_stock > 0) {
            const ledgerId = (0, uuid_1.v4)();
            await conn.query(`INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                 VALUES (?, ?, ?, 'Opening Balance', ?, ?, ?, 'Opening Stock Initial Balance')`, [ledgerId, orgId, id, id, d.opening_stock, d.opening_stock_rate]);
        }
        await conn.commit();
        const [rows] = await db_1.pool.query('SELECT * FROM items WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    }
    catch (err) {
        await conn.rollback();
        throw err;
    }
    finally {
        conn.release();
    }
});
// PUT /api/items/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT id FROM items WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Item not found.' });
    const parsed = itemSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length)
        return res.status(400).json({ message: 'No fields to update.' });
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    await db_1.pool.query(`UPDATE items SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...keys.map(k => fields[k]), req.params.id, orgId]);
    const [rows] = await db_1.pool.query('SELECT * FROM items WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});
// POST /api/items/bulk-init — Bulk spatial opening stock csv parser/initializer
router.post('/bulk-init', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const schema = zod_1.z.array(zod_1.z.object({
        item_code: zod_1.z.string().min(1),
        item_name: zod_1.z.string().min(1),
        description: zod_1.z.string().optional().nullable(),
        unit_price: zod_1.z.number().default(0),
        purchase_price: zod_1.z.number().default(0),
        warehouse_code: zod_1.z.string().min(1),
        location_code: zod_1.z.string().min(1),
        opening_stock: zod_1.z.number().default(0),
        opening_stock_rate: zod_1.z.number().default(0),
    }));
    const parsed = schema.safeParse(req.body.items);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input data format.', errors: parsed.error.flatten() });
    }
    const rows = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        const results = [];
        for (const row of rows) {
            // 1. Find or create item
            let [items] = await conn.query('SELECT id, quantity_on_hand FROM items WHERE organization_id = ? AND (barcode = ? OR name = ?)', [orgId, row.item_code, row.item_name]);
            let itemId = '';
            let isNewItem = false;
            if (items.length > 0) {
                itemId = items[0].id;
            }
            else {
                itemId = (0, uuid_1.v4)();
                isNewItem = true;
                await conn.query(`INSERT INTO items (id, organization_id, name, description, unit_price, barcode, is_active, quantity_on_hand, opening_stock, opening_stock_rate, purchase_price)
                     VALUES (?, ?, ?, ?, ?, ?, TRUE, 0, ?, ?, ?)`, [
                    itemId,
                    orgId,
                    row.item_name,
                    row.description || null,
                    row.unit_price,
                    row.item_code,
                    row.opening_stock,
                    row.opening_stock_rate,
                    row.purchase_price
                ]);
            }
            // 2. Find or create warehouse
            let [warehouses] = await conn.query('SELECT id FROM warehouses WHERE organization_id = ? AND code = ?', [orgId, row.warehouse_code.toUpperCase()]);
            let warehouseId = '';
            if (warehouses.length > 0) {
                warehouseId = warehouses[0].id;
            }
            else {
                warehouseId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO warehouses (id, organization_id, name, code, is_active)
                     VALUES (?, ?, ?, ?, TRUE)`, [warehouseId, orgId, `${row.warehouse_code.toUpperCase()} Warehouse`, row.warehouse_code.toUpperCase()]);
                console.log(`Dynamically created warehouse ${row.warehouse_code}`);
            }
            // 3. Find or create warehouse location
            let [locations] = await conn.query('SELECT id FROM warehouse_locations WHERE organization_id = ? AND warehouse_id = ? AND code = ?', [orgId, warehouseId, row.location_code.toUpperCase()]);
            let locationId = '';
            if (locations.length > 0) {
                locationId = locations[0].id;
            }
            else {
                locationId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO warehouse_locations (id, organization_id, warehouse_id, zone, aisle, rack, shelf, code, name)
                     VALUES (?, ?, ?, 'Zone A', 'Aisle 1', 'Rack 1', 'Shelf 1', ?, ?)`, [locationId, orgId, warehouseId, row.location_code.toUpperCase(), `Shelf ${row.location_code.toUpperCase()}`]);
                console.log(`Dynamically created location ${row.location_code}`);
            }
            // 4. Update warehouse_location_stocks
            const [existingLocStock] = await conn.query('SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?', [locationId, itemId]);
            const rowQty = row.opening_stock;
            if (existingLocStock.length > 0) {
                await conn.query('UPDATE warehouse_location_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE location_id = ? AND item_id = ?', [rowQty, locationId, itemId]);
            }
            else {
                await conn.query(`INSERT INTO warehouse_location_stocks (organization_id, warehouse_id, location_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?, ?)`, [orgId, warehouseId, locationId, itemId, rowQty]);
            }
            // 5. Sync warehouse_item_stocks (warehouse-level total)
            const [existingWhStock] = await conn.query('SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?', [warehouseId, itemId]);
            if (existingWhStock.length > 0) {
                await conn.query('UPDATE warehouse_item_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE warehouse_id = ? AND item_id = ?', [rowQty, warehouseId, itemId]);
            }
            else {
                await conn.query(`INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?)`, [orgId, warehouseId, itemId, rowQty]);
            }
            // 6. Update global items quantity_on_hand
            await conn.query('UPDATE items SET quantity_on_hand = quantity_on_hand + ? WHERE id = ?', [rowQty, itemId]);
            // 7. Record opening balance stock ledger transaction
            if (rowQty > 0) {
                const ledgerId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                     VALUES (?, ?, ?, 'Opening Balance', ?, ?, ?, ?)`, [
                    ledgerId,
                    orgId,
                    itemId,
                    locationId, // link to location_id
                    rowQty,
                    row.opening_stock_rate || row.purchase_price || 0,
                    `Bulk opening stock init at shelf ${row.location_code.toUpperCase()}`
                ]);
            }
            results.push({
                item_name: row.item_name,
                item_code: row.item_code,
                warehouse: row.warehouse_code,
                location: row.location_code,
                added_stock: rowQty,
                is_new: isNewItem
            });
        }
        await conn.commit();
        return res.json({ message: `Successfully processed ${results.length} opening stock rows.`, results });
    }
    catch (err) {
        await conn.rollback();
        console.error('Error in bulk item initialization', err);
        return res.status(500).json({ message: 'Internal server error in bulk item initialization.', error: err.message });
    }
    finally {
        conn.release();
    }
});
// GET /api/items/:id/recent-transactions
router.get('/:id/recent-transactions', auth_1.requireAuth, async (req, res) => {
    try {
        const orgId = (0, auth_1.getOrgId)(req);
        const itemId = req.params.id;
        const customerId = req.query.customer_id;
        if (!customerId) {
            return res.status(400).json({ message: 'customer_id query parameter is required' });
        }
        const [rows] = await db_1.pool.query(`SELECT i.issue_date, i.invoice_number, i.id as invoice_id, ili.quantity, ili.unit_price, ili.discount_amount, ili.is_discount_percent
             FROM invoice_line_items ili
             JOIN invoices i ON ili.invoice_id = i.id
             WHERE ili.item_id = ? AND i.customer_id = ? AND i.organization_id = ? AND i.status != 'Draft'
             ORDER BY i.issue_date DESC, i.created_at DESC
             LIMIT 5`, [itemId, customerId, orgId]);
        if (rows.length > 0) {
            return res.json(rows);
        }
        // If no sales invoices are found, check purchase invoices (customerId may be a vendor_id)
        const [pRows] = await db_1.pool.query(`SELECT pi.issue_date, pi.invoice_number, pi.id as invoice_id, pili.quantity, pili.unit_price, 0 as discount_amount, 0 as is_discount_percent
             FROM purchase_invoice_line_items pili
             JOIN purchase_invoices pi ON pili.purchase_invoice_id = pi.id
             WHERE pili.item_id = ? AND pi.vendor_id = ? AND pi.organization_id = ? AND pi.status != 'Draft'
             ORDER BY pi.issue_date DESC, pi.created_at DESC
             LIMIT 5`, [itemId, customerId, orgId]);
        return res.json(pRows);
    }
    catch (err) {
        console.error('Error fetching recent transactions', err);
        return res.status(500).json({ message: 'Internal server error fetching recent transactions' });
    }
});
exports.default = router;
//# sourceMappingURL=items.js.map