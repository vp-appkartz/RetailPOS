"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const itemCategorySchema = zod_1.z.object({
    group_id: zod_1.z.string().min(1),
    name: zod_1.z.string().min(1),
    description: zod_1.z.string().optional().nullable(),
    is_active: zod_1.z.boolean().optional(),
});
// GET /api/item_categories
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const includeInactive = req.query.includeInactive === 'true';
    let sql = `
      SELECT c.*, g.name as group_name 
      FROM item_categories c
      LEFT JOIN item_groups g ON c.group_id = g.id
      WHERE c.organization_id = ?
    `;
    const params = [orgId];
    if (!includeInactive) {
        sql += ' AND c.is_active = TRUE';
    }
    sql += ' ORDER BY c.name';
    const [rows] = await db_1.pool.query(sql, params);
    return res.json(rows);
});
// GET /api/item_categories/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT * FROM item_categories WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'Category not found.' });
    return res.json(rows[0]);
});
// POST /api/item_categories
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = itemCategorySchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const id = (0, uuid_1.v4)();
    const d = parsed.data;
    // verify group exists
    const [groups] = await db_1.pool.query('SELECT id FROM item_groups WHERE id = ? AND organization_id = ?', [d.group_id, orgId]);
    if (!groups.length)
        return res.status(400).json({ message: 'Item group not found.' });
    await db_1.pool.query('INSERT INTO item_categories (id, organization_id, group_id, name, description, is_active) VALUES (?, ?, ?, ?, ?, ?)', [id, orgId, d.group_id, d.name, d.description || null, d.is_active ?? true]);
    const [rows] = await db_1.pool.query('SELECT * FROM item_categories WHERE id = ?', [id]);
    return res.status(201).json(rows[0]);
});
// PUT /api/item_categories/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT id FROM item_categories WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Category not found.' });
    const parsed = itemCategorySchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length)
        return res.status(400).json({ message: 'No fields to update.' });
    if (fields.group_id) {
        const [groups] = await db_1.pool.query('SELECT id FROM item_groups WHERE id = ? AND organization_id = ?', [fields.group_id, orgId]);
        if (!groups.length)
            return res.status(400).json({ message: 'Item group not found.' });
    }
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    const values = keys.map(k => k === 'is_active' ? fields[k] ? 1 : 0 : fields[k]);
    await db_1.pool.query(`UPDATE item_categories SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...values, req.params.id, orgId]);
    const [rows] = await db_1.pool.query('SELECT * FROM item_categories WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});
// DELETE route removed as per requirement.
exports.default = router;
//# sourceMappingURL=item_categories.js.map