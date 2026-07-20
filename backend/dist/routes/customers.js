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
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const router = (0, express_1.Router)();
// File upload config
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const uploadsDir = path_1.default.join(__dirname, '../../uploads/customer-docs');
if (!fs_1.default.existsSync(uploadsDir))
    fs_1.default.mkdirSync(uploadsDir, { recursive: true });
const storage = multer_1.default.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
        const unique = `${Date.now()}-${(0, uuid_1.v4)()}${path_1.default.extname(file.originalname)}`;
        cb(null, unique);
    },
});
const upload = (0, multer_1.default)({
    storage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: (_req, _file, cb) => cb(null, true),
});
// ── Zod schemas ────────────────────────────────────────────────────────────────
const addressSchema = zod_1.z.object({
    attention: zod_1.z.string().optional().nullable(),
    country: zod_1.z.string().optional().nullable(),
    street1: zod_1.z.string().optional().nullable(),
    street2: zod_1.z.string().optional().nullable(),
    city: zod_1.z.string().optional().nullable(),
    state: zod_1.z.string().optional().nullable(),
    postal_code: zod_1.z.string().optional().nullable(),
    phone: zod_1.z.string().optional().nullable(),
    fax: zod_1.z.string().optional().nullable(),
});
const contactSchema = zod_1.z.object({
    id: zod_1.z.string().optional(),
    salutation: zod_1.z.string().optional().nullable(),
    first_name: zod_1.z.string().optional().nullable(),
    last_name: zod_1.z.string().optional().nullable(),
    email: zod_1.z.string().email().optional().nullable().or(zod_1.z.literal('')),
    work_phone: zod_1.z.string().optional().nullable(),
    mobile_phone: zod_1.z.string().optional().nullable(),
});
const customerSchema = zod_1.z.object({
    // Basic Info
    customer_type: zod_1.z.enum(['Business', 'Individual']).default('Business'),
    salutation: zod_1.z.string().optional().nullable(),
    first_name: zod_1.z.string().optional().nullable(),
    last_name: zod_1.z.string().optional().nullable(),
    company_name: zod_1.z.string().optional().nullable(),
    display_name: zod_1.z.string().min(1, 'Display name is required'),
    currency: zod_1.z.string().default('USD'),
    email: zod_1.z.string().email().optional().nullable().or(zod_1.z.literal('')),
    work_phone: zod_1.z.string().optional().nullable(),
    mobile_phone: zod_1.z.string().optional().nullable(),
    // Other Details
    tax_number: zod_1.z.string().optional().nullable(),
    payment_terms: zod_1.z.enum(['Due on Receipt', 'Net 15', 'Net 30', 'Net 60', 'Net 90']).default('Due on Receipt'),
    allow_bank_payment: zod_1.z.boolean().default(false),
    enable_portal_access: zod_1.z.boolean().default(false),
    notes: zod_1.z.string().optional().nullable(),
    is_active: zod_1.z.boolean().optional(),
    opening_balance: zod_1.z.number().optional().nullable().default(0),
    opening_balance_date: zod_1.z.string().optional().nullable(),
    // Addresses
    billing_address: addressSchema.optional(),
    shipping_address: addressSchema.optional(),
    // Contacts
    contacts: zod_1.z.array(contactSchema).optional(),
});
// ── Helpers ────────────────────────────────────────────────────────────────────
async function upsertAddress(conn, orgId, customerId, type, data) {
    const existing = await conn.query('SELECT id FROM customer_addresses WHERE customer_id = ? AND address_type = ? AND organization_id = ?', [customerId, type, orgId]);
    const rows = existing[0];
    if (rows.length) {
        await conn.query(`UPDATE customer_addresses SET attention=?,country=?,street1=?,street2=?,city=?,state=?,postal_code=?,phone=?,fax=?,updated_at=NOW()
       WHERE id=? AND organization_id=?`, [data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax, rows[0].id, orgId]);
    }
    else {
        await conn.query(`INSERT INTO customer_addresses (id,organization_id,customer_id,address_type,attention,country,street1,street2,city,state,postal_code,phone,fax)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [(0, uuid_1.v4)(), orgId, customerId, type, data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax]);
    }
}
async function syncContacts(conn, orgId, customerId, contacts) {
    // Get existing contact IDs
    const [existingRows] = await conn.query('SELECT id FROM customer_contacts WHERE customer_id = ? AND organization_id = ?', [customerId, orgId]);
    const existingIds = new Set(existingRows.map((r) => r.id));
    const incomingIds = new Set(contacts.filter(c => c.id).map(c => c.id));
    // Delete removed contacts
    for (const id of existingIds) {
        if (!incomingIds.has(id)) {
            await conn.query('DELETE FROM customer_contacts WHERE id = ? AND organization_id = ?', [id, orgId]);
        }
    }
    // Upsert each contact
    for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        if (c.id && existingIds.has(c.id)) {
            await conn.query(`UPDATE customer_contacts SET salutation=?,first_name=?,last_name=?,email=?,work_phone=?,mobile_phone=?,sort_order=? WHERE id=? AND organization_id=?`, [c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i, c.id, orgId]);
        }
        else {
            await conn.query(`INSERT INTO customer_contacts (id,organization_id,customer_id,salutation,first_name,last_name,email,work_phone,mobile_phone,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`, [(0, uuid_1.v4)(), orgId, customerId, c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i]);
        }
    }
}
async function getFullCustomer(orgId, customerId) {
    const [customers] = await db_1.pool.query('SELECT * FROM customers WHERE id = ? AND organization_id = ?', [customerId, orgId]);
    if (!customers.length)
        return null;
    const customer = customers[0];
    const [addresses] = await db_1.pool.query('SELECT * FROM customer_addresses WHERE customer_id = ? AND organization_id = ?', [customerId, orgId]);
    const [contacts] = await db_1.pool.query('SELECT * FROM customer_contacts WHERE customer_id = ? AND organization_id = ? ORDER BY sort_order', [customerId, orgId]);
    const [documents] = await db_1.pool.query('SELECT id, filename, original_name, mime_type, size_bytes, uploaded_at FROM customer_documents WHERE customer_id = ? AND organization_id = ?', [customerId, orgId]);
    const addrRows = addresses;
    // Check if there are transactions indicating locked opening balance
    const [invCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM invoices WHERE customer_id = ? AND invoice_number NOT LIKE 'INV-OB-%'", [customerId]);
    const [payCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM customer_payments WHERE customer_id = ? AND payment_number NOT LIKE 'PAY-OB-%'", [customerId]);
    const hasTransactions = invCount[0].count > 0 || payCount[0].count > 0;
    return {
        ...customer,
        has_transactions: hasTransactions,
        billing_address: addrRows.find((a) => a.address_type === 'billing') || null,
        shipping_address: addrRows.find((a) => a.address_type === 'shipping') || null,
        contacts: contacts,
        documents: documents,
    };
}
// ── Routes ─────────────────────────────────────────────────────────────────────
// GET /api/customers
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const search = req.query.search;
    const includeInactive = req.query.includeInactive === 'true';
    let sql = `SELECT id, customer_type, display_name, company_name, first_name, last_name,
                    email, work_phone, mobile_phone, payment_terms, currency, created_at, tax_number, is_active, opening_balance, opening_balance_date
             FROM customers WHERE organization_id = ?`;
    const params = [orgId];
    if (!includeInactive) {
        sql += ' AND is_active = TRUE';
    }
    if (search) {
        sql += ` AND (display_name LIKE ? OR company_name LIKE ? OR email LIKE ? OR first_name LIKE ? OR last_name LIKE ?)`;
        const q = `%${search}%`;
        params.push(q, q, q, q, q);
    }
    sql += ' ORDER BY display_name ASC';
    const [rows] = await db_1.pool.query(sql, params);
    return res.json(rows);
});
// GET /api/customers/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const full = await getFullCustomer(orgId, req.params.id);
    if (!full)
        return res.status(404).json({ message: 'Customer not found.' });
    return res.json(full);
});
// POST /api/customers
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = customerSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const id = (0, uuid_1.v4)();
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(`INSERT INTO customers (id,organization_id,customer_type,salutation,first_name,last_name,company_name,display_name,
         currency,email,work_phone,mobile_phone,phone,tax_number,payment_terms,allow_bank_payment,enable_portal_access,notes,is_active,opening_balance,opening_balance_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, orgId, d.customer_type, d.salutation, d.first_name, d.last_name, d.company_name, d.display_name,
            d.currency, d.email || null, d.work_phone, d.mobile_phone, d.work_phone,
            d.tax_number, d.payment_terms, d.allow_bank_payment ? 1 : 0, d.enable_portal_access ? 1 : 0, d.notes, d.is_active ?? true, d.opening_balance ?? 0, d.opening_balance_date || null]);
        if (d.billing_address)
            await upsertAddress(conn, orgId, id, 'billing', d.billing_address);
        if (d.shipping_address)
            await upsertAddress(conn, orgId, id, 'shipping', d.shipping_address);
        if (d.contacts?.length)
            await syncContacts(conn, orgId, id, d.contacts);
        // Auto-generate Opening Balance Invoice / Payment
        const ob = d.opening_balance ?? 0;
        const obDate = d.opening_balance_date || new Date().toISOString().split('T')[0];
        if (ob > 0) {
            const invId = (0, uuid_1.v4)();
            await conn.query(`INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance Invoice')`, [invId, orgId, id, 'INV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]);
        }
        else if (ob < 0) {
            const payId = (0, uuid_1.v4)();
            await conn.query(`INSERT INTO customer_payments (id, organization_id, customer_id, payment_number, amount_received, bank_charges, payment_date, payment_mode, reference, notes)
                 VALUES (?, ?, ?, ?, ?, 0, ?, 'Other', 'Opening Balance', 'Opening Balance On Account')`, [payId, orgId, id, 'PAY-OB-' + Date.now().toString().slice(-6), Math.abs(ob), obDate]);
        }
        await conn.commit();
        const full = await getFullCustomer(orgId, id);
        return res.status(201).json(full);
    }
    catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY')
            return res.status(409).json({ message: 'A customer with this display name already exists.' });
        throw err;
    }
    finally {
        conn.release();
    }
});
// PUT /api/customers/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existingRows] = await db_1.pool.query('SELECT * FROM customers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existingRows.length)
        return res.status(404).json({ message: 'Customer not found.' });
    const currentCustomer = existingRows[0];
    const parsed = customerSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    // Validate opening balance lock
    if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentCustomer.opening_balance)) {
        // Check if transactions exist (other than OB ones)
        const [invCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM invoices WHERE customer_id = ? AND invoice_number NOT LIKE 'INV-OB-%'", [req.params.id]);
        const [payCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM customer_payments WHERE customer_id = ? AND payment_number NOT LIKE 'PAY-OB-%'", [req.params.id]);
        if (invCount[0].count > 0 || payCount[0].count > 0) {
            return res.status(403).json({ message: 'Cannot modify opening balance after transactions have been posted.' });
        }
    }
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // If opening balance is changing, drop old OB records and create new ones
        if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentCustomer.opening_balance)) {
            await conn.query("DELETE FROM invoices WHERE customer_id = ? AND invoice_number LIKE 'INV-OB-%'", [req.params.id]);
            await conn.query("DELETE FROM customer_payments WHERE customer_id = ? AND payment_number LIKE 'PAY-OB-%'", [req.params.id]);
            const ob = Number(d.opening_balance);
            const obDate = d.opening_balance_date || currentCustomer.opening_balance_date || new Date().toISOString().split('T')[0];
            if (ob > 0) {
                const invId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance Invoice')`, [invId, orgId, req.params.id, 'INV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]);
            }
            else if (ob < 0) {
                const payId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO customer_payments (id, organization_id, customer_id, payment_number, amount_received, bank_charges, payment_date, payment_mode, reference, notes)
                     VALUES (?, ?, ?, ?, ?, 0, ?, 'Other', 'Opening Balance', 'Opening Balance On Account')`, [payId, orgId, req.params.id, 'PAY-OB-' + Date.now().toString().slice(-6), Math.abs(ob), obDate]);
            }
        }
        const fields = {};
        const directFields = ['customer_type', 'salutation', 'first_name', 'last_name', 'company_name', 'display_name',
            'currency', 'email', 'work_phone', 'mobile_phone', 'tax_number', 'payment_terms', 'allow_bank_payment', 'enable_portal_access', 'notes', 'is_active', 'opening_balance', 'opening_balance_date'];
        for (const k of directFields) {
            if (d[k] !== undefined) {
                if (['allow_bank_payment', 'enable_portal_access', 'is_active'].includes(k)) {
                    fields[k] = d[k] ? 1 : 0;
                }
                else {
                    fields[k] = d[k];
                }
            }
        }
        if (Object.keys(fields).length) {
            const setClauses = Object.keys(fields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE customers SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...Object.values(fields), req.params.id, orgId]);
        }
        if (d.billing_address)
            await upsertAddress(conn, orgId, req.params.id, 'billing', d.billing_address);
        if (d.shipping_address)
            await upsertAddress(conn, orgId, req.params.id, 'shipping', d.shipping_address);
        if (d.contacts !== undefined)
            await syncContacts(conn, orgId, req.params.id, d.contacts);
        await conn.commit();
        const full = await getFullCustomer(orgId, req.params.id);
        return res.json(full);
    }
    catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY')
            return res.status(409).json({ message: 'A customer with this display name already exists.' });
        throw err;
    }
    finally {
        conn.release();
    }
});
// DELETE route removed as per requirement.
// POST /api/customers/:id/documents  (file upload, max 3 files)
router.post('/:id/documents', auth_1.requireAuth, upload.array('files', 3), async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT id FROM customers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Customer not found.' });
    // Check existing count
    const [docCount] = await db_1.pool.query('SELECT COUNT(*) as cnt FROM customer_documents WHERE customer_id = ? AND organization_id = ?', [req.params.id, orgId]);
    const currentCount = docCount[0].cnt;
    const files = req.files;
    if (currentCount + files.length > 3) {
        // Remove uploaded files
        files.forEach(f => fs_1.default.unlinkSync(f.path));
        return res.status(400).json({ message: 'Maximum 3 documents allowed per customer.' });
    }
    const inserted = [];
    for (const file of files) {
        const docId = (0, uuid_1.v4)();
        await db_1.pool.query(`INSERT INTO customer_documents (id,organization_id,customer_id,filename,original_name,mime_type,size_bytes,storage_path)
       VALUES (?,?,?,?,?,?,?,?)`, [docId, orgId, req.params.id, file.filename, file.originalname, file.mimetype, file.size, file.path]);
        inserted.push({ id: docId, filename: file.filename, original_name: file.originalname, mime_type: file.mimetype, size_bytes: file.size });
    }
    return res.status(201).json(inserted);
});
// DELETE /api/customers/:id/documents/:docId
router.delete('/:id/documents/:docId', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [docs] = await db_1.pool.query('SELECT * FROM customer_documents WHERE id = ? AND customer_id = ? AND organization_id = ?', [req.params.docId, req.params.id, orgId]);
    if (!docs.length)
        return res.status(404).json({ message: 'Document not found.' });
    const doc = docs[0];
    if (fs_1.default.existsSync(doc.storage_path))
        fs_1.default.unlinkSync(doc.storage_path);
    await db_1.pool.query('DELETE FROM customer_documents WHERE id = ?', [doc.id]);
    return res.json({ message: 'Document deleted.' });
});
exports.default = router;
//# sourceMappingURL=customers.js.map