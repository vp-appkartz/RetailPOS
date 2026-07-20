"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
// ── Zod Schemas ──
const taxSchema = zod_1.z.object({
    name: zod_1.z.string().min(1, 'Tax name is required'),
    description: zod_1.z.string().optional().nullable(),
    rate: zod_1.z.number().min(0, 'Rate cannot be negative').max(100, 'Rate cannot exceed 100').default(0),
    type: zod_1.z.enum(['Standard', 'Dependent', 'Combo']).default('Standard'),
    secondary_name: zod_1.z.string().optional().nullable(),
    secondary_rate: zod_1.z.number().min(0).max(100).optional().nullable(),
    is_active: zod_1.z.boolean().optional(),
    is_default: zod_1.z.boolean().optional().default(false),
    compound_on_tax_id: zod_1.z.string().uuid().optional().nullable(),
});
// Helper: Get full tax object including components
async function getFullTax(orgId, taxId) {
    const [taxes] = await db_1.pool.query('SELECT * FROM taxes WHERE id = ? AND organization_id = ?', [taxId, orgId]);
    if (!taxes.length)
        return null;
    return taxes[0];
}
// GET /api/taxes
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const includeInactive = req.query.includeInactive === 'true';
    let sql = 'SELECT * FROM taxes WHERE organization_id = ?';
    if (!includeInactive) {
        sql += ' AND is_active = TRUE';
    }
    sql += ' ORDER BY name ASC';
    const [taxes] = await db_1.pool.query(sql, [orgId]);
    return res.json(taxes);
});
// GET /api/taxes/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const full = await getFullTax(orgId, req.params.id);
    if (!full)
        return res.status(404).json({ message: 'Tax not found.' });
    return res.json(full);
});
// POST /api/taxes
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = taxSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    // Duplicate validation by name and rate
    const [duplicates] = await db_1.pool.query('SELECT id FROM taxes WHERE organization_id = ? AND name = ? AND rate = ?', [orgId, d.name, d.rate]);
    if (duplicates.length > 0) {
        return res.status(400).json({ message: 'A tax with the same name and rate already exists.' });
    }
    const id = (0, uuid_1.v4)();
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        let secondaryName = null;
        let secondaryRate = null;
        if (d.type === 'Combo') {
            secondaryName = d.secondary_name || null;
            secondaryRate = d.secondary_rate !== undefined ? d.secondary_rate : null;
        }
        await conn.query(`INSERT INTO taxes (id, organization_id, name, description, rate, type, secondary_name, secondary_rate, is_active, compound_on_tax_id, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [id, orgId, d.name, d.description || null, d.rate, d.type, secondaryName, secondaryRate, d.is_active ?? true, d.compound_on_tax_id || null, d.is_default ?? false]);
        await conn.commit();
        const full = await getFullTax(orgId, id);
        return res.status(201).json(full);
    }
    catch (err) {
        await conn.rollback();
        return res.status(400).json({ message: err.message || 'Failed to create tax' });
    }
    finally {
        conn.release();
    }
});
// PUT /api/taxes/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = taxSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        const [existing] = await conn.query('SELECT * FROM taxes WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!existing.length)
            return res.status(404).json({ message: 'Tax not found.' });
        // Duplicate validation if name or rate is changed
        if (d.name !== undefined || d.rate !== undefined) {
            const checkName = d.name ?? existing[0].name;
            const checkRate = d.rate ?? existing[0].rate;
            const [duplicates] = await db_1.pool.query('SELECT id FROM taxes WHERE organization_id = ? AND name = ? AND rate = ? AND id != ?', [orgId, checkName, checkRate, req.params.id]);
            if (duplicates.length > 0) {
                return res.status(400).json({ message: 'A tax with the same name and rate already exists.' });
            }
        }
        await conn.beginTransaction();
        const name = d.name !== undefined ? d.name : existing[0].name;
        const description = d.description !== undefined ? d.description : existing[0].description;
        const rate = d.rate !== undefined ? d.rate : existing[0].rate;
        const type = d.type !== undefined ? d.type : existing[0].type;
        const is_active = d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing[0].is_active;
        const is_default = d.is_default !== undefined ? (d.is_default ? 1 : 0) : existing[0].is_default;
        let secondaryName = existing[0].secondary_name;
        let secondaryRate = existing[0].secondary_rate;
        if (type === 'Combo') {
            if (d.secondary_name !== undefined)
                secondaryName = d.secondary_name;
            if (d.secondary_rate !== undefined)
                secondaryRate = d.secondary_rate;
        }
        else {
            secondaryName = null;
            secondaryRate = null;
        }
        await conn.query(`UPDATE taxes SET name=?, description=?, rate=?, type=?, secondary_name=?, secondary_rate=?, is_active=?, compound_on_tax_id=?, is_default=? WHERE id=? AND organization_id=?`, [name, description, rate, type, secondaryName, secondaryRate, is_active, d.compound_on_tax_id || null, is_default, req.params.id, orgId]);
        await conn.commit();
        const full = await getFullTax(orgId, req.params.id);
        return res.json(full);
    }
    catch (err) {
        await conn.rollback();
        return res.status(400).json({ message: err.message || 'Failed to update tax' });
    }
    finally {
        conn.release();
    }
});
// DELETE route removed as per requirement.
exports.default = router;
//# sourceMappingURL=taxes.js.map