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
// File upload config for vendors
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const uploadsDir = path_1.default.join(__dirname, '../../uploads/vendor-docs');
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
const vendorSchema = zod_1.z.object({
    // Basic Info
    vendor_type: zod_1.z.enum(['Business', 'Individual']).default('Business'),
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
const poLineSchema = zod_1.z.object({
    item_id: zod_1.z.string().min(1),
    description: zod_1.z.string().min(1),
    quantity: zod_1.z.number().positive(),
    unit_price: zod_1.z.number().nonnegative(),
    discount_amount: zod_1.z.number().nonnegative().default(0),
    is_discount_percent: zod_1.z.boolean().default(false),
    tax_rate: zod_1.z.number().default(0),
});
const poSchema = zod_1.z.object({
    vendor_id: zod_1.z.string().min(1),
    reference_number: zod_1.z.string().optional().nullable(),
    issue_date: zod_1.z.string().min(1),
    expected_date: zod_1.z.string().optional().nullable(),
    warehouse_id: zod_1.z.string().min(1),
    notes: zod_1.z.string().optional().nullable(),
    shipping_charges: zod_1.z.number().nonnegative().default(0),
    adjustment: zod_1.z.number().default(0),
    discount_amount: zod_1.z.number().nonnegative().default(0),
    is_discount_percent: zod_1.z.boolean().default(false),
    line_items: zod_1.z.array(poLineSchema).min(1),
});
// ── Helpers ────────────────────────────────────────────────────────────────────
async function upsertVendorAddress(conn, orgId, vendorId, type, data) {
    const existing = await conn.query('SELECT id FROM vendor_addresses WHERE vendor_id = ? AND address_type = ? AND organization_id = ?', [vendorId, type, orgId]);
    const rows = existing[0];
    if (rows.length) {
        await conn.query(`UPDATE vendor_addresses SET attention=?,country=?,street1=?,street2=?,city=?,state=?,postal_code=?,phone=?,fax=?,updated_at=NOW()
       WHERE id=? AND organization_id=?`, [data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax, rows[0].id, orgId]);
    }
    else {
        await conn.query(`INSERT INTO vendor_addresses (id,organization_id,vendor_id,address_type,attention,country,street1,street2,city,state,postal_code,phone,fax)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [(0, uuid_1.v4)(), orgId, vendorId, type, data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax]);
    }
}
async function syncVendorContacts(conn, orgId, vendorId, contacts) {
    // Get existing contact IDs
    const [existingRows] = await conn.query('SELECT id FROM vendor_contacts WHERE vendor_id = ? AND organization_id = ?', [vendorId, orgId]);
    const existingIds = new Set(existingRows.map((r) => r.id));
    const incomingIds = new Set(contacts.filter(c => c.id).map(c => c.id));
    // Delete removed contacts
    for (const id of existingIds) {
        if (!incomingIds.has(id)) {
            await conn.query('DELETE FROM vendor_contacts WHERE id = ? AND organization_id = ?', [id, orgId]);
        }
    }
    // Upsert each contact
    for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        if (c.id && existingIds.has(c.id)) {
            await conn.query(`UPDATE vendor_contacts SET salutation=?,first_name=?,last_name=?,email=?,work_phone=?,mobile_phone=?,sort_order=? WHERE id=? AND organization_id=?`, [c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i, c.id, orgId]);
        }
        else {
            await conn.query(`INSERT INTO vendor_contacts (id,organization_id,vendor_id,salutation,first_name,last_name,email,work_phone,mobile_phone,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`, [(0, uuid_1.v4)(), orgId, vendorId, c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i]);
        }
    }
}
async function getFullVendor(orgId, vendorId) {
    const [vendors] = await db_1.pool.query('SELECT * FROM vendors WHERE id = ? AND organization_id = ?', [vendorId, orgId]);
    if (!vendors.length)
        return null;
    const vendor = vendors[0];
    const [addresses] = await db_1.pool.query('SELECT * FROM vendor_addresses WHERE vendor_id = ? AND organization_id = ?', [vendorId, orgId]);
    const [contacts] = await db_1.pool.query('SELECT * FROM vendor_contacts WHERE vendor_id = ? AND organization_id = ? ORDER BY sort_order', [vendorId, orgId]);
    const [documents] = await db_1.pool.query('SELECT id, filename, original_name, mime_type, size_bytes, uploaded_at FROM vendor_documents WHERE vendor_id = ? AND organization_id = ?', [vendorId, orgId]);
    const addrRows = addresses;
    // Check if there are transactions indicating locked opening balance
    const [invCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM purchase_invoices WHERE vendor_id = ? AND invoice_number NOT LIKE 'PINV-OB-%'", [vendorId]);
    const hasTransactions = invCount[0].count > 0;
    return {
        ...vendor,
        has_transactions: hasTransactions,
        billing_address: addrRows.find((a) => a.address_type === 'billing') || null,
        shipping_address: addrRows.find((a) => a.address_type === 'shipping') || null,
        contacts: contacts,
        documents: documents,
    };
}
// Helper for sequence counter auto-generation
async function getNextPONumber(orgId, conn) {
    const [rows] = await conn.query('SELECT last_po_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    if (!rows.length) {
        await conn.query('INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq, last_po_seq, last_sales_return_seq, last_purchase_return_seq, last_transfer_seq) VALUES (?, 0, 0, 0, 1, 0, 0, 0)', [orgId]);
        return 'PO-0001';
    }
    await conn.query('UPDATE invoice_sequences SET last_po_seq = last_po_seq + 1 WHERE organization_id = ?', [orgId]);
    const [updatedRows] = await conn.query('SELECT last_po_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(updatedRows[0].last_po_seq).padStart(4, '0');
    return `PO-${seq}`;
}
// ── Vendor Routes ──────────────────────────────────────────────────────────────
// GET /api/purchases/vendors
router.get('/vendors', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const search = req.query.search;
    const includeInactive = req.query.includeInactive === 'true';
    let sql = `SELECT id, vendor_type, display_name, company_name, first_name, last_name,
                    email, work_phone, mobile_phone, payment_terms, currency, created_at, tax_number, is_active, opening_balance, opening_balance_date
             FROM vendors WHERE organization_id = ?`;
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
// GET /api/purchases/vendors/:id
router.get('/vendors/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const full = await getFullVendor(orgId, req.params.id);
    if (!full)
        return res.status(404).json({ message: 'Vendor not found.' });
    return res.json(full);
});
// POST /api/purchases/vendors
router.post('/vendors', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = vendorSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const id = (0, uuid_1.v4)();
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(`INSERT INTO vendors (id,organization_id,vendor_type,salutation,first_name,last_name,company_name,display_name,
          currency,email,work_phone,mobile_phone,phone,address,tax_number,payment_terms,allow_bank_payment,enable_portal_access,notes,is_active,opening_balance,opening_balance_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [id, orgId, d.vendor_type, d.salutation, d.first_name, d.last_name, d.company_name || '', d.display_name,
            d.currency, d.email || null, d.work_phone, d.mobile_phone, d.work_phone, null,
            d.tax_number, d.payment_terms, d.allow_bank_payment ? 1 : 0, d.enable_portal_access ? 1 : 0, d.notes, d.is_active ?? true, d.opening_balance ?? 0, d.opening_balance_date || null]);
        if (d.billing_address)
            await upsertVendorAddress(conn, orgId, id, 'billing', d.billing_address);
        if (d.shipping_address)
            await upsertVendorAddress(conn, orgId, id, 'shipping', d.shipping_address);
        if (d.contacts?.length)
            await syncVendorContacts(conn, orgId, id, d.contacts);
        // Auto-generate Opening Balance Purchase Invoice / Vendor Credit
        const ob = d.opening_balance ?? 0;
        const obDate = d.opening_balance_date || new Date().toISOString().split('T')[0];
        if (ob !== 0) {
            const invId = (0, uuid_1.v4)();
            await conn.query(`INSERT INTO purchase_invoices (id, organization_id, vendor_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance')`, [invId, orgId, id, 'PINV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]);
        }
        await conn.commit();
        const full = await getFullVendor(orgId, id);
        return res.status(201).json(full);
    }
    catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY')
            return res.status(409).json({ message: 'A vendor with this display name already exists.' });
        throw err;
    }
    finally {
        conn.release();
    }
});
// PUT /api/purchases/vendors/:id
router.put('/vendors/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existingRows] = await db_1.pool.query('SELECT * FROM vendors WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existingRows.length)
        return res.status(404).json({ message: 'Vendor not found.' });
    const currentVendor = existingRows[0];
    const parsed = vendorSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    // Validate opening balance lock
    if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentVendor.opening_balance)) {
        // Check if transactions exist (other than OB ones)
        const [invCount] = await db_1.pool.query("SELECT COUNT(*) as count FROM purchase_invoices WHERE vendor_id = ? AND invoice_number NOT LIKE 'PINV-OB-%'", [req.params.id]);
        if (invCount[0].count > 0) {
            return res.status(403).json({ message: 'Cannot modify opening balance after transactions have been posted.' });
        }
    }
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // If opening balance is changing, drop old OB records and create new ones
        if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentVendor.opening_balance)) {
            await conn.query("DELETE FROM purchase_invoices WHERE vendor_id = ? AND invoice_number LIKE 'PINV-OB-%'", [req.params.id]);
            const ob = Number(d.opening_balance);
            const obDate = d.opening_balance_date || currentVendor.opening_balance_date || new Date().toISOString().split('T')[0];
            if (ob !== 0) {
                const invId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO purchase_invoices (id, organization_id, vendor_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance')`, [invId, orgId, req.params.id, 'PINV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]);
            }
        }
        const fields = {};
        const directFields = ['vendor_type', 'salutation', 'first_name', 'last_name', 'company_name', 'display_name',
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
            await conn.query(`UPDATE vendors SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...Object.values(fields), req.params.id, orgId]);
        }
        if (d.billing_address)
            await upsertVendorAddress(conn, orgId, req.params.id, 'billing', d.billing_address);
        if (d.shipping_address)
            await upsertVendorAddress(conn, orgId, req.params.id, 'shipping', d.shipping_address);
        if (d.contacts !== undefined)
            await syncVendorContacts(conn, orgId, req.params.id, d.contacts);
        await conn.commit();
        const full = await getFullVendor(orgId, req.params.id);
        return res.json(full);
    }
    catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY')
            return res.status(409).json({ message: 'A vendor with this display name already exists.' });
        throw err;
    }
    finally {
        conn.release();
    }
});
// POST /api/purchases/vendors/:id/documents (file upload, max 3 files)
router.post('/vendors/:id/documents', auth_1.requireAuth, upload.array('files', 3), async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT id FROM vendors WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Vendor not found.' });
    // Check existing count
    const [docCount] = await db_1.pool.query('SELECT COUNT(*) as cnt FROM vendor_documents WHERE vendor_id = ? AND organization_id = ?', [req.params.id, orgId]);
    const currentCount = docCount[0].cnt;
    const files = req.files;
    if (currentCount + files.length > 3) {
        // Remove uploaded files
        files.forEach(f => fs_1.default.unlinkSync(f.path));
        return res.status(400).json({ message: 'Maximum 3 documents allowed per vendor.' });
    }
    const inserted = [];
    for (const file of files) {
        const docId = (0, uuid_1.v4)();
        await db_1.pool.query(`INSERT INTO vendor_documents (id,organization_id,vendor_id,filename,original_name,mime_type,size_bytes,storage_path)
       VALUES (?,?,?,?,?,?,?,?)`, [docId, orgId, req.params.id, file.filename, file.originalname, file.mimetype, file.size, file.path]);
        inserted.push({ id: docId, filename: file.filename, original_name: file.originalname, mime_type: file.mimetype, size_bytes: file.size });
    }
    return res.status(201).json(inserted);
});
// DELETE /api/purchases/vendors/:id/documents/:docId
router.delete('/vendors/:id/documents/:docId', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [docs] = await db_1.pool.query('SELECT * FROM vendor_documents WHERE id = ? AND vendor_id = ? AND organization_id = ?', [req.params.docId, req.params.id, orgId]);
    if (!docs.length)
        return res.status(404).json({ message: 'Document not found.' });
    const doc = docs[0];
    if (fs_1.default.existsSync(doc.storage_path))
        fs_1.default.unlinkSync(doc.storage_path);
    await db_1.pool.query('DELETE FROM vendor_documents WHERE id = ?', [doc.id]);
    return res.json({ message: 'Document deleted.' });
});
// GET /api/purchase-orders/next-number
router.get('/orders/next-number', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [rows] = await db_1.pool.query('SELECT last_po_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        if (!rows.length)
            return res.json({ nextNumber: 'PO-0001' });
        const nextSeq = String((rows[0].last_po_seq || 0) + 1).padStart(4, '0');
        return res.json({ nextNumber: `PO-${nextSeq}` });
    }
    catch (err) {
        return res.status(500).json({ message: 'Internal server error calculating sequence.' });
    }
});
// GET /api/purchase-orders
router.get('/orders', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [rows] = await db_1.pool.query(`SELECT p.*, v.company_name as vendor_name, w.name as warehouse_name, u.name as creator_name
             FROM purchase_orders p
             JOIN vendors v ON p.vendor_id = v.id
             LEFT JOIN warehouses w ON p.warehouse_id = w.id
             LEFT JOIN users u ON p.created_by = u.id
             WHERE p.organization_id = ?
             ORDER BY p.created_at DESC`, [orgId]);
        return res.json(rows);
    }
    catch (err) {
        console.error('Error listing purchase orders', err);
        return res.status(500).json({ message: 'Internal server error listing purchase orders.' });
    }
});
// GET /api/purchase-orders/:id
router.get('/orders/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    try {
        const [orders] = await db_1.pool.query(`SELECT p.*, v.company_name as vendor_name, v.email as vendor_email, v.phone as vendor_phone, 
                    w.name as warehouse_name, u.name as creator_name
             FROM purchase_orders p
             JOIN vendors v ON p.vendor_id = v.id
             LEFT JOIN warehouses w ON p.warehouse_id = w.id
             LEFT JOIN users u ON p.created_by = u.id
             WHERE p.id = ? AND p.organization_id = ?`, [req.params.id, orgId]);
        if (!orders.length)
            return res.status(404).json({ message: 'Purchase order not found.' });
        const [lineItems] = await db_1.pool.query(`SELECT l.*, i.name as item_name, i.barcode
             FROM purchase_order_line_items l
             JOIN items i ON l.item_id = i.id
             WHERE l.purchase_order_id = ? AND l.organization_id = ?`, [req.params.id, orgId]);
        return res.json({ ...orders[0], line_items: lineItems });
    }
    catch (err) {
        console.error('Error retrieving purchase order details', err);
        return res.status(500).json({ message: 'Internal server error retrieving purchase order details.' });
    }
});
// POST /api/purchase-orders (Create PO)
router.post('/orders', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = poSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        const poId = (0, uuid_1.v4)();
        const poNum = await getNextPONumber(orgId, conn);
        // Calculate math values
        let subtotal = 0;
        let taxAmount = 0;
        let lineDiscounts = 0;
        for (const item of d.line_items) {
            const baseTotal = item.quantity * item.unit_price;
            const discountVal = item.is_discount_percent ? baseTotal * (item.discount_amount / 100) : item.discount_amount;
            const afterDiscount = Math.max(0, baseTotal - discountVal);
            const lineTax = afterDiscount * (item.tax_rate / 100);
            subtotal += baseTotal;
            lineDiscounts += discountVal;
            taxAmount += lineTax;
        }
        const finalSubtotal = subtotal - lineDiscounts;
        const total = finalSubtotal + taxAmount - d.discount_amount + d.shipping_charges + d.adjustment;
        // Insert Header
        await conn.query(`INSERT INTO purchase_orders (id, organization_id, vendor_id, po_number, reference_number, status, issue_date, expected_date, warehouse_id, subtotal, tax_amount, total, notes, shipping_charges, adjustment, discount_amount, is_discount_percent, created_by)
             VALUES (?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
            poId,
            orgId,
            d.vendor_id,
            poNum,
            d.reference_number || null,
            d.issue_date,
            d.expected_date || null,
            d.warehouse_id,
            finalSubtotal,
            taxAmount,
            total,
            d.notes || null,
            d.shipping_charges,
            d.adjustment,
            d.discount_amount,
            d.is_discount_percent,
            req.user.userId
        ]);
        // Insert lines
        for (const item of d.line_items) {
            const lineId = (0, uuid_1.v4)();
            const baseTotal = item.quantity * item.unit_price;
            const discountVal = item.is_discount_percent ? baseTotal * (item.discount_amount / 100) : item.discount_amount;
            const afterDiscount = Math.max(0, baseTotal - discountVal);
            const lineTax = afterDiscount * (item.tax_rate / 100);
            const lineTotal = afterDiscount + lineTax;
            await conn.query(`INSERT INTO purchase_order_line_items (id, organization_id, purchase_order_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_rate, tax_amount, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
                lineId,
                orgId,
                poId,
                item.item_id,
                item.description,
                item.quantity,
                item.unit_price,
                item.discount_amount,
                item.is_discount_percent,
                item.tax_rate,
                lineTax,
                lineTotal
            ]);
        }
        await conn.commit();
        const [rows] = await db_1.pool.query('SELECT * FROM purchase_orders WHERE id = ?', [poId]);
        return res.status(201).json(rows[0]);
    }
    catch (err) {
        await conn.rollback();
        console.error('Error creating purchase order', err);
        return res.status(500).json({ message: 'Internal server error creating purchase order.' });
    }
    finally {
        conn.release();
    }
});
// POST /api/purchase-orders/:id/receive (Transactional Goods Receipt)
router.post('/orders/:id/receive', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // 1. Fetch Purchase Order Header
        const [po] = await conn.query('SELECT * FROM purchase_orders WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!po.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Purchase Order not found.' });
        }
        if (po[0].status === 'Received') {
            await conn.rollback();
            return res.status(400).json({ message: 'This purchase order has already been received.' });
        }
        // 2. Fetch lines
        const [lines] = await conn.query('SELECT * FROM purchase_order_line_items WHERE purchase_order_id = ?', [req.params.id]);
        const warehouseId = po[0].warehouse_id;
        const [warehouseName] = await conn.query('SELECT name FROM warehouses WHERE id = ?', [warehouseId]);
        const whName = warehouseName[0]?.name || 'Target Warehouse';
        // 3. Receive stock for each line item
        for (const line of lines) {
            // Update items table cached current stock & purchase price
            await conn.query(`UPDATE items 
                 SET quantity_on_hand = quantity_on_hand + ?,
                     purchase_price = ?
                 WHERE id = ? AND organization_id = ?`, [line.quantity, line.unit_price, line.item_id, orgId]);
            // Update warehouse specific stock levels
            const [existingStock] = await conn.query('SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?', [warehouseId, line.item_id]);
            if (existingStock.length) {
                await conn.query(`UPDATE warehouse_item_stocks 
                     SET quantity_on_hand = quantity_on_hand + ? 
                     WHERE warehouse_id = ? AND item_id = ?`, [line.quantity, warehouseId, line.item_id]);
            }
            else {
                await conn.query(`INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?)`, [orgId, warehouseId, line.item_id, line.quantity]);
            }
            // Write Stock Ledger transaction log
            const ledgerId = (0, uuid_1.v4)();
            await conn.query(`INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                 VALUES (?, ?, ?, 'Purchase Order Receipt', ?, ?, ?, ?)`, [
                ledgerId,
                orgId,
                line.item_id,
                req.params.id,
                line.quantity,
                line.unit_price,
                `Received items via PO #${po[0].po_number} into ${whName}`
            ]);
        }
        // 4. Update status to 'Received'
        await conn.query('UPDATE purchase_orders SET status = \'Received\' WHERE id = ?', [req.params.id]);
        await conn.commit();
        return res.json({ message: 'Stock received and inventory balances successfully updated.' });
    }
    catch (err) {
        await conn.rollback();
        console.error('Error receiving goods', err);
        return res.status(500).json({ message: 'Internal server error processing receipt.' });
    }
    finally {
        conn.release();
    }
});
exports.default = router;
//# sourceMappingURL=purchases.js.map