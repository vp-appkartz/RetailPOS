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
// GET /api/organizations — Super Admin: list all orgs
router.get('/', auth_1.requireSuperAdmin, async (req, res) => {
    const [rows] = await db_1.pool.query('SELECT id, name, email, phone, city, country, is_active, created_at FROM organizations ORDER BY created_at DESC');
    return res.json(rows);
});
// GET /api/organizations/me — get current org profile
router.get('/me', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT * FROM organizations WHERE id = ?', [orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'Organization not found.' });
    return res.json(rows[0]);
});
// PUT /api/organizations/me — update current org profile
router.put('/me', auth_1.requireOrgAdmin, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const schema = zod_1.z.object({
        name: zod_1.z.string().min(1).optional(),
        email: zod_1.z.string().email().optional().nullable(),
        phone: zod_1.z.string().optional().nullable(),
        address_line1: zod_1.z.string().optional().nullable(),
        address_line2: zod_1.z.string().optional().nullable(),
        city: zod_1.z.string().optional().nullable(),
        state: zod_1.z.string().optional().nullable(),
        postal_code: zod_1.z.string().optional().nullable(),
        country: zod_1.z.string().optional().nullable(),
        website: zod_1.z.string().optional().nullable(),
        tax_number: zod_1.z.string().optional().nullable(),
        currency: zod_1.z.string().optional().nullable(),
        invoice_prefix: zod_1.z.string().optional().nullable(),
        quote_prefix: zod_1.z.string().optional().nullable(),
        sales_stock_decrement_trigger: zod_1.z.enum(['delivery_note', 'invoice', 'both']).optional(),
        purchase_stock_increment_trigger: zod_1.z.enum(['grn', 'invoice', 'both']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const fields = parsed.data;
    const keys = Object.keys(fields);
    if (!keys.length)
        return res.status(400).json({ message: 'No fields to update.' });
    const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
    const values = keys.map(k => fields[k]);
    await db_1.pool.query(`UPDATE organizations SET ${setClauses} WHERE id = ?`, [...values, orgId]);
    const [rows] = await db_1.pool.query('SELECT * FROM organizations WHERE id = ?', [orgId]);
    return res.json(rows[0]);
});
// POST /api/organizations — Super Admin: create org + admin user
router.post('/', auth_1.requireSuperAdmin, async (req, res) => {
    const schema = zod_1.z.object({
        orgName: zod_1.z.string().min(1),
        adminName: zod_1.z.string().min(1),
        adminEmail: zod_1.z.string().email(),
        adminPassword: zod_1.z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const { orgName, adminName, adminEmail, adminPassword } = parsed.data;
    const orgId = (0, uuid_1.v4)();
    const userId = (0, uuid_1.v4)();
    const hash = await bcryptjs_1.default.hash(adminPassword, 12);
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query('INSERT INTO organizations (id, name) VALUES (?, ?)', [orgId, orgName]);
        await conn.query('INSERT INTO invoice_sequences (organization_id) VALUES (?)', [orgId]);
        await conn.query('INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)', [userId, orgId, adminName, adminEmail, hash, 'org_admin']);
        await conn.commit();
        return res.status(201).json({ orgId, userId, orgName, adminEmail });
    }
    catch (err) {
        await conn.rollback();
        throw err;
    }
    finally {
        conn.release();
    }
});
exports.default = router;
//# sourceMappingURL=organizations.js.map