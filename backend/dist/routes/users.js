"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const router = (0, express_1.Router)();
// GET /api/users/salespersons — list users for dropdowns (any authenticated user can see this)
router.get('/salespersons', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT id, name, email FROM users WHERE organization_id = ? AND is_active = TRUE ORDER BY name', [orgId]);
    return res.json(rows);
});
// GET /api/users — list users in current org
router.get('/', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT id, name, email, role, is_active, last_login_at, created_at FROM users WHERE organization_id = ? ORDER BY name', [orgId]);
    return res.json(rows);
});
// POST /api/users — create user in current org
router.post('/', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const schema = zod_1.z.object({
        name: zod_1.z.string().min(1),
        email: zod_1.z.string().email(),
        password: zod_1.z.string().min(8),
        role: zod_1.z.enum(['org_admin', 'user']).default('user'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const { name, email, password, role } = parsed.data;
    const [existing] = await db_1.pool.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length)
        return res.status(409).json({ message: 'Email already registered.' });
    const id = (0, uuid_1.v4)();
    const hash = await bcryptjs_1.default.hash(password, 12);
    await db_1.pool.query('INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)', [id, orgId, name, email, hash, role]);
    return res.status(201).json({ id, name, email, role, organization_id: orgId });
});
// PUT /api/users/:id — update user
router.put('/:id', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT * FROM users WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'User not found.' });
    const schema = zod_1.z.object({
        name: zod_1.z.string().min(1).optional(),
        role: zod_1.z.enum(['org_admin', 'user']).optional(),
        is_active: zod_1.z.boolean().optional(),
        password: zod_1.z.string().min(8).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input' });
    const { password, ...rest } = parsed.data;
    const updates = { ...rest };
    if (password)
        updates['password_hash'] = await bcryptjs_1.default.hash(password, 12);
    const keys = Object.keys(updates);
    if (!keys.length)
        return res.status(400).json({ message: 'No fields to update.' });
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    await db_1.pool.query(`UPDATE users SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...keys.map(k => updates[k]), req.params.id, orgId]);
    const [updated] = await db_1.pool.query('SELECT id, name, email, role, is_active FROM users WHERE id = ?', [req.params.id]);
    return res.json(updated[0]);
});
// DELETE /api/users/:id
router.delete('/:id', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT id FROM users WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'User not found.' });
    await db_1.pool.query('UPDATE users SET is_active = FALSE WHERE id = ?', [req.params.id]);
    return res.json({ message: 'User deactivated.' });
});
exports.default = router;
//# sourceMappingURL=users.js.map