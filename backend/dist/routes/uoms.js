"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const uomSchema = zod_1.z.object({
    name: zod_1.z.string().optional().nullable(),
    short_name: zod_1.z.string().min(1, 'Short name is required'),
    description: zod_1.z.string().optional().nullable(),
    decimal_places: zod_1.z.number().int().min(0).max(4).default(2),
    is_active: zod_1.z.boolean().optional().default(true),
});
// GET /api/uoms
router.get('/', auth_1.requireAuth, async (req, res) => {
    try {
        const orgId = (0, auth_1.getOrgId)(req);
        const includeInactive = req.query.includeInactive === 'true';
        let sql = 'SELECT * FROM uoms WHERE organization_id = ?';
        if (!includeInactive) {
            sql += ' AND is_active = TRUE';
        }
        sql += ' ORDER BY short_name ASC';
        const [uoms] = await db_1.pool.query(sql, [orgId]);
        return res.json(uoms);
    }
    catch (e) {
        return res.status(500).json({ message: 'Error fetching UoMs' });
    }
});
// POST /api/uoms
router.post('/', auth_1.requireAuth, async (req, res) => {
    try {
        const orgId = (0, auth_1.getOrgId)(req);
        const result = uomSchema.safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }
        const d = result.data;
        const id = (0, uuid_1.v4)();
        const name = d.name || d.short_name;
        await db_1.pool.query('INSERT INTO uoms (id, organization_id, name, short_name, description, decimal_places, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, orgId, name, d.short_name, d.description, d.decimal_places, d.is_active ?? true]);
        const [rows] = await db_1.pool.query('SELECT * FROM uoms WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    }
    catch (e) {
        return res.status(500).json({ message: 'Error creating UoM' });
    }
});
// GET /api/uoms/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    try {
        const orgId = (0, auth_1.getOrgId)(req);
        const [uoms] = await db_1.pool.query('SELECT * FROM uoms WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        const rows = uoms;
        if (!rows.length)
            return res.status(404).json({ message: 'UOM not found' });
        return res.json(rows[0]);
    }
    catch (e) {
        return res.status(500).json({ message: 'Error fetching UoM' });
    }
});
// PUT /api/uoms/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    try {
        const orgId = (0, auth_1.getOrgId)(req);
        const result = uomSchema.partial().safeParse(req.body);
        if (!result.success) {
            return res.status(400).json({ message: result.error.errors[0].message });
        }
        const updates = result.data;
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
        await db_1.pool.query(`UPDATE uoms SET ${setClause} WHERE id = ? AND organization_id = ?`, values);
        const [rows] = await db_1.pool.query('SELECT * FROM uoms WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    }
    catch (e) {
        return res.status(500).json({ message: 'Error updating UoM' });
    }
});
exports.default = router;
//# sourceMappingURL=uoms.js.map