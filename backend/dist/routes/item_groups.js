"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const itemGroupSchema = zod_1.z.object({
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().optional().nullable(),
    is_active: zod_1.z.boolean().optional(),
});
// GET /api/item_groups
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const includeInactive = req.query.includeInactive === 'true';
    let sql = 'SELECT * FROM item_groups WHERE organization_id = ?';
    if (!includeInactive) {
        sql += ' AND is_active = TRUE';
    }
    sql += ' ORDER BY name';
    const [rows] = await db_1.pool.query(sql, [orgId]);
    return res.json(rows);
});
// GET /api/item_groups/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT * FROM item_groups WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'Group not found.' });
    return res.json(rows[0]);
});
// POST /api/item_groups
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = itemGroupSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const id = (0, uuid_1.v4)();
    const d = parsed.data;
    await db_1.pool.query('INSERT INTO item_groups (id, organization_id, name, description, is_active) VALUES (?, ?, ?, ?, ?)', [id, orgId, d.name, d.description || null, d.is_active ?? true]);
    const [rows] = await db_1.pool.query('SELECT * FROM item_groups WHERE id = ?', [id]);
    return res.status(201).json(rows[0]);
});
// PUT /api/item_groups/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT id FROM item_groups WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Group not found.' });
    const parsed = itemGroupSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length)
        return res.status(400).json({ message: 'No fields to update.' });
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    const values = keys.map(k => k === 'is_active' ? fields[k] ? 1 : 0 : fields[k]);
    await db_1.pool.query(`UPDATE item_groups SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...values, req.params.id, orgId]);
    const [rows] = await db_1.pool.query('SELECT * FROM item_groups WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});
// DELETE route removed as per requirement.
exports.default = router;
//# sourceMappingURL=item_groups.js.map