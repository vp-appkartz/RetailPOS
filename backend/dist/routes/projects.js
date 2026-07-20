"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const projectSchema = zod_1.z.object({
    customer_id: zod_1.z.string().min(1),
    name: zod_1.z.string().min(1),
    status: zod_1.z.string().optional().default('Active'),
    description: zod_1.z.string().optional().nullable(),
});
// GET /api/projects
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const customerId = req.query.customer_id;
    let sql = 'SELECT * FROM projects WHERE organization_id = ?';
    const params = [orgId];
    if (customerId) {
        sql += ' AND customer_id = ?';
        params.push(customerId);
    }
    sql += ' ORDER BY name ASC';
    try {
        const [rows] = await db_1.pool.query(sql, params);
        return res.json(rows);
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Error fetching projects' });
    }
});
// POST /api/projects
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = projectSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    }
    const data = parsed.data;
    const id = (0, uuid_1.v4)();
    try {
        await db_1.pool.query(`INSERT INTO projects (id, organization_id, customer_id, name, status, description)
       VALUES (?, ?, ?, ?, ?, ?)`, [id, orgId, data.customer_id, data.name, data.status, data.description || null]);
        const [rows] = await db_1.pool.query('SELECT * FROM projects WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Error creating project' });
    }
});
exports.default = router;
//# sourceMappingURL=projects.js.map