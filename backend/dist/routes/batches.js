"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
// GET /api/batches?item_id=...
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const itemId = req.query.item_id;
    if (!itemId) {
        return res.status(400).json({ message: 'item_id query parameter is required.' });
    }
    try {
        const [rows] = await db_1.pool.query(`SELECT id, batch_number, expiry_date, quantity 
             FROM inventory_batches 
             WHERE organization_id = ? AND item_id = ? AND quantity > 0
             ORDER BY expiry_date ASC`, [orgId, itemId]);
        return res.json(rows);
    }
    catch (err) {
        console.error('Error fetching batches', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
// GET /api/batches/settings
router.get('/settings', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [rows] = await db_1.pool.query('SELECT batch_strategy FROM organization_settings WHERE organization_id = ?', [orgId]);
        const strategy = rows.length > 0 ? rows[0].batch_strategy : 'MANUAL';
        return res.json({ batch_strategy: strategy });
    }
    catch (err) {
        console.error('Error fetching batch settings', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
// PUT /api/batches/settings
router.put('/settings', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const schema = zod_1.z.object({
        batch_strategy: zod_1.z.enum(['FEFO', 'MANUAL']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    try {
        const [rows] = await db_1.pool.query('SELECT organization_id FROM organization_settings WHERE organization_id = ?', [orgId]);
        if (rows.length > 0) {
            await db_1.pool.query('UPDATE organization_settings SET batch_strategy = ? WHERE organization_id = ?', [parsed.data.batch_strategy, orgId]);
        }
        else {
            await db_1.pool.query('INSERT INTO organization_settings (organization_id, batch_strategy) VALUES (?, ?)', [orgId, parsed.data.batch_strategy]);
        }
        return res.json({ batch_strategy: parsed.data.batch_strategy });
    }
    catch (err) {
        console.error('Error updating batch settings', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
// POST /api/batches (Manual creation - usually done via GRN, but useful for testing)
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const schema = zod_1.z.object({
        item_id: zod_1.z.string().min(1),
        batch_number: zod_1.z.string().min(1),
        expiry_date: zod_1.z.string().min(1),
        quantity: zod_1.z.number().min(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    try {
        const batchId = (0, uuid_1.v4)();
        await db_1.pool.query(`INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity)
             VALUES (?, ?, ?, ?, ?, ?)`, [batchId, orgId, parsed.data.item_id, parsed.data.batch_number, parsed.data.expiry_date, parsed.data.quantity]);
        const [rows] = await db_1.pool.query('SELECT * FROM inventory_batches WHERE id = ?', [batchId]);
        return res.status(201).json(rows[0]);
    }
    catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ message: 'Batch number already exists for this item.' });
        }
        console.error('Error creating batch', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
exports.default = router;
//# sourceMappingURL=batches.js.map