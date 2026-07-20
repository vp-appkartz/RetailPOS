import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = Router();

// File upload config for vendors
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const uploadsDir = path.join(__dirname, '../../uploads/vendor-docs');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
        const unique = `${Date.now()}-${uuidv4()}${path.extname(file.originalname)}`;
        cb(null, unique);
    },
});
const upload = multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: (_req, _file, cb) => cb(null, true),
});

// ── Zod schemas ────────────────────────────────────────────────────────────────
const addressSchema = z.object({
    attention: z.string().optional().nullable(),
    country: z.string().optional().nullable(),
    street1: z.string().optional().nullable(),
    street2: z.string().optional().nullable(),
    city: z.string().optional().nullable(),
    state: z.string().optional().nullable(),
    postal_code: z.string().optional().nullable(),
    phone: z.string().optional().nullable(),
    fax: z.string().optional().nullable(),
});

const contactSchema = z.object({
    id: z.string().optional(),
    salutation: z.string().optional().nullable(),
    first_name: z.string().optional().nullable(),
    last_name: z.string().optional().nullable(),
    email: z.string().email().optional().nullable().or(z.literal('')),
    work_phone: z.string().optional().nullable(),
    mobile_phone: z.string().optional().nullable(),
});

const vendorSchema = z.object({
    // Basic Info
    vendor_type: z.enum(['Business', 'Individual']).default('Business'),
    salutation: z.string().optional().nullable(),
    first_name: z.string().optional().nullable(),
    last_name: z.string().optional().nullable(),
    company_name: z.string().optional().nullable(),
    display_name: z.string().min(1, 'Display name is required'),
    currency: z.string().default('USD'),
    email: z.string().email().optional().nullable().or(z.literal('')),
    work_phone: z.string().optional().nullable(),
    mobile_phone: z.string().optional().nullable(),
    // Other Details
    tax_number: z.string().optional().nullable(),
    payment_terms: z.enum(['Due on Receipt', 'Net 15', 'Net 30', 'Net 60', 'Net 90']).default('Due on Receipt'),
    allow_bank_payment: z.boolean().default(false),
    enable_portal_access: z.boolean().default(false),
    notes: z.string().optional().nullable(),
    is_active: z.boolean().optional(),
    opening_balance: z.number().optional().nullable().default(0),
    opening_balance_date: z.string().optional().nullable(),
    // Addresses
    billing_address: addressSchema.optional(),
    shipping_address: addressSchema.optional(),
    // Contacts
    contacts: z.array(contactSchema).optional(),
});

const poLineSchema = z.object({
    item_id: z.string().min(1),
    description: z.string().min(1),
    quantity: z.number().positive(),
    unit_price: z.number().nonnegative(),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    tax_rate: z.number().default(0),
});

const poSchema = z.object({
    vendor_id: z.string().min(1),
    reference_number: z.string().optional().nullable(),
    issue_date: z.string().min(1),
    expected_date: z.string().optional().nullable(),
    warehouse_id: z.string().min(1),
    notes: z.string().optional().nullable(),
    shipping_charges: z.number().nonnegative().default(0),
    adjustment: z.number().default(0),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    line_items: z.array(poLineSchema).min(1),
});

// ── Helpers ────────────────────────────────────────────────────────────────────
async function upsertVendorAddress(
    conn: any, orgId: string, vendorId: string, type: 'billing' | 'shipping', data: any
) {
    const existing = await conn.query(
        'SELECT id FROM vendor_addresses WHERE vendor_id = ? AND address_type = ? AND organization_id = ?',
        [vendorId, type, orgId]
    );
    const rows = existing[0] as any[];
    if (rows.length) {
        await conn.query(
            `UPDATE vendor_addresses SET attention=?,country=?,street1=?,street2=?,city=?,state=?,postal_code=?,phone=?,fax=?,updated_at=NOW()
       WHERE id=? AND organization_id=?`,
            [data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax, rows[0].id, orgId]
        );
    } else {
        await conn.query(
            `INSERT INTO vendor_addresses (id,organization_id,vendor_id,address_type,attention,country,street1,street2,city,state,postal_code,phone,fax)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [uuidv4(), orgId, vendorId, type, data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax]
        );
    }
}

async function syncVendorContacts(conn: any, orgId: string, vendorId: string, contacts: any[]) {
    // Get existing contact IDs
    const [existingRows] = await conn.query(
        'SELECT id FROM vendor_contacts WHERE vendor_id = ? AND organization_id = ?',
        [vendorId, orgId]
    ) as any[];
    const existingIds = new Set((existingRows as any[]).map((r: any) => r.id));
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
            await conn.query(
                `UPDATE vendor_contacts SET salutation=?,first_name=?,last_name=?,email=?,work_phone=?,mobile_phone=?,sort_order=? WHERE id=? AND organization_id=?`,
                [c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i, c.id, orgId]
            );
        } else {
            await conn.query(
                `INSERT INTO vendor_contacts (id,organization_id,vendor_id,salutation,first_name,last_name,email,work_phone,mobile_phone,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [uuidv4(), orgId, vendorId, c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i]
            );
        }
    }
}

async function getFullVendor(orgId: string, vendorId: string) {
    const [vendors] = await pool.query(
        'SELECT * FROM vendors WHERE id = ? AND organization_id = ?',
        [vendorId, orgId]
    ) as any[];
    if (!(vendors as any[]).length) return null;
    const vendor = (vendors as any[])[0];

    const [addresses] = await pool.query(
        'SELECT * FROM vendor_addresses WHERE vendor_id = ? AND organization_id = ?',
        [vendorId, orgId]
    ) as any[];
    const [contacts] = await pool.query(
        'SELECT * FROM vendor_contacts WHERE vendor_id = ? AND organization_id = ? ORDER BY sort_order',
        [vendorId, orgId]
    ) as any[];
    const [documents] = await pool.query(
        'SELECT id, filename, original_name, mime_type, size_bytes, uploaded_at FROM vendor_documents WHERE vendor_id = ? AND organization_id = ?',
        [vendorId, orgId]
    ) as any[];

    const addrRows = addresses as any[];
    
    // Check if there are transactions indicating locked opening balance
    const [invCount] = await pool.query("SELECT COUNT(*) as count FROM purchase_invoices WHERE vendor_id = ? AND invoice_number NOT LIKE 'PINV-OB-%'", [vendorId]) as any[];
    const hasTransactions = invCount[0].count > 0;

    return {
        ...vendor,
        has_transactions: hasTransactions,
        billing_address: addrRows.find((a: any) => a.address_type === 'billing') || null,
        shipping_address: addrRows.find((a: any) => a.address_type === 'shipping') || null,
        contacts: contacts,
        documents: documents,
    };
}

// Helper for sequence counter auto-generation
async function getNextPONumber(orgId: string, conn: any): Promise<string> {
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
router.get('/vendors', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const search = req.query.search as string | undefined;
    const includeInactive = req.query.includeInactive === 'true';

    let sql = `SELECT id, vendor_type, display_name, company_name, first_name, last_name,
                    email, work_phone, mobile_phone, payment_terms, currency, created_at, tax_number, is_active, opening_balance, opening_balance_date
             FROM vendors WHERE organization_id = ?`;
    const params: any[] = [orgId];

    if (!includeInactive) {
        sql += ' AND is_active = TRUE';
    }

    if (search) {
        sql += ` AND (display_name LIKE ? OR company_name LIKE ? OR email LIKE ? OR first_name LIKE ? OR last_name LIKE ?)`;
        const q = `%${search}%`;
        params.push(q, q, q, q, q);
    }
    sql += ' ORDER BY display_name ASC';
    const [rows] = await pool.query(sql, params) as any[];
    return res.json(rows);
});

// GET /api/purchases/vendors/:id
router.get('/vendors/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const full = await getFullVendor(orgId, req.params.id);
    if (!full) return res.status(404).json({ message: 'Vendor not found.' });
    return res.json(full);
});

// POST /api/purchases/vendors
router.post('/vendors', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = vendorSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const id = uuidv4();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(
            `INSERT INTO vendors (id,organization_id,vendor_type,salutation,first_name,last_name,company_name,display_name,
          currency,email,work_phone,mobile_phone,phone,address,tax_number,payment_terms,allow_bank_payment,enable_portal_access,notes,is_active,opening_balance,opening_balance_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [id, orgId, d.vendor_type, d.salutation, d.first_name, d.last_name, d.company_name || '', d.display_name,
                d.currency, d.email || null, d.work_phone, d.mobile_phone, d.work_phone, null,
                d.tax_number, d.payment_terms, d.allow_bank_payment ? 1 : 0, d.enable_portal_access ? 1 : 0, d.notes, d.is_active ?? true, d.opening_balance ?? 0, d.opening_balance_date || null]
        );
        if (d.billing_address) await upsertVendorAddress(conn, orgId, id, 'billing', d.billing_address);
        if (d.shipping_address) await upsertVendorAddress(conn, orgId, id, 'shipping', d.shipping_address);
        if (d.contacts?.length) await syncVendorContacts(conn, orgId, id, d.contacts);

        // Auto-generate Opening Balance Purchase Invoice / Vendor Credit
        const ob = d.opening_balance ?? 0;
        const obDate = d.opening_balance_date || new Date().toISOString().split('T')[0];
        if (ob !== 0) {
            const invId = uuidv4();
            await conn.query(
                `INSERT INTO purchase_invoices (id, organization_id, vendor_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance')`,
                [invId, orgId, id, 'PINV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]
            );
        }

        await conn.commit();
        const full = await getFullVendor(orgId, id);
        return res.status(201).json(full);
    } catch (err: any) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'A vendor with this display name already exists.' });
        throw err;
    } finally { conn.release(); }
});

// PUT /api/purchases/vendors/:id
router.put('/vendors/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existingRows] = await pool.query('SELECT * FROM vendors WHERE id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    if (!existingRows.length) return res.status(404).json({ message: 'Vendor not found.' });
    const currentVendor = existingRows[0];

    const parsed = vendorSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;

    // Validate opening balance lock
    if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentVendor.opening_balance)) {
        // Check if transactions exist (other than OB ones)
        const [invCount] = await pool.query("SELECT COUNT(*) as count FROM purchase_invoices WHERE vendor_id = ? AND invoice_number NOT LIKE 'PINV-OB-%'", [req.params.id]) as any[];
        
        if (invCount[0].count > 0) {
            return res.status(403).json({ message: 'Cannot modify opening balance after transactions have been posted.' });
        }
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // If opening balance is changing, drop old OB records and create new ones
        if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentVendor.opening_balance)) {
            await conn.query("DELETE FROM purchase_invoices WHERE vendor_id = ? AND invoice_number LIKE 'PINV-OB-%'", [req.params.id]);

            const ob = Number(d.opening_balance);
            const obDate = d.opening_balance_date || currentVendor.opening_balance_date || new Date().toISOString().split('T')[0];
            
            if (ob !== 0) {
                const invId = uuidv4();
                await conn.query(
                    `INSERT INTO purchase_invoices (id, organization_id, vendor_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance')`,
                    [invId, orgId, req.params.id, 'PINV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]
                );
            }
        }

        const fields: Record<string, any> = {};
        const directFields = ['vendor_type', 'salutation', 'first_name', 'last_name', 'company_name', 'display_name',
            'currency', 'email', 'work_phone', 'mobile_phone', 'tax_number', 'payment_terms', 'allow_bank_payment', 'enable_portal_access', 'notes', 'is_active', 'opening_balance', 'opening_balance_date'];
        for (const k of directFields) {
            if ((d as any)[k] !== undefined) {
                if (['allow_bank_payment', 'enable_portal_access', 'is_active'].includes(k)) {
                    fields[k] = (d as any)[k] ? 1 : 0;
                } else {
                    fields[k] = (d as any)[k];
                }
            }
        }
        if (Object.keys(fields).length) {
            const setClauses = Object.keys(fields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE vendors SET ${setClauses} WHERE id = ? AND organization_id = ?`,
                [...Object.values(fields), req.params.id, orgId]);
        }
        if (d.billing_address) await upsertVendorAddress(conn, orgId, req.params.id, 'billing', d.billing_address);
        if (d.shipping_address) await upsertVendorAddress(conn, orgId, req.params.id, 'shipping', d.shipping_address);
        if (d.contacts !== undefined) await syncVendorContacts(conn, orgId, req.params.id, d.contacts);
        await conn.commit();
        const full = await getFullVendor(orgId, req.params.id);
        return res.json(full);
    } catch (err: any) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'A vendor with this display name already exists.' });
        throw err;
    } finally { conn.release(); }
});

// POST /api/purchases/vendors/:id/documents (file upload, max 3 files)
router.post('/vendors/:id/documents', requireAuth, upload.array('files', 3), async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query('SELECT id FROM vendors WHERE id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    if (!(existing as any[]).length) return res.status(404).json({ message: 'Vendor not found.' });

    // Check existing count
    const [docCount] = await pool.query('SELECT COUNT(*) as cnt FROM vendor_documents WHERE vendor_id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    const currentCount = (docCount as any[])[0].cnt;
    const files = req.files as Express.Multer.File[];
    if (currentCount + files.length > 3) {
        // Remove uploaded files
        files.forEach(f => fs.unlinkSync(f.path));
        return res.status(400).json({ message: 'Maximum 3 documents allowed per vendor.' });
    }

    const inserted = [];
    for (const file of files) {
        const docId = uuidv4();
        await pool.query(
            `INSERT INTO vendor_documents (id,organization_id,vendor_id,filename,original_name,mime_type,size_bytes,storage_path)
       VALUES (?,?,?,?,?,?,?,?)`,
            [docId, orgId, req.params.id, file.filename, file.originalname, file.mimetype, file.size, file.path]
        );
        inserted.push({ id: docId, filename: file.filename, original_name: file.originalname, mime_type: file.mimetype, size_bytes: file.size });
    }
    return res.status(201).json(inserted);
});

// DELETE /api/purchases/vendors/:id/documents/:docId
router.delete('/vendors/:id/documents/:docId', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [docs] = await pool.query('SELECT * FROM vendor_documents WHERE id = ? AND vendor_id = ? AND organization_id = ?',
        [req.params.docId, req.params.id, orgId]) as any[];
    if (!(docs as any[]).length) return res.status(404).json({ message: 'Document not found.' });
    const doc = (docs as any[])[0];
    if (fs.existsSync(doc.storage_path)) fs.unlinkSync(doc.storage_path);
    await pool.query('DELETE FROM vendor_documents WHERE id = ?', [doc.id]);
    return res.json({ message: 'Document deleted.' });
});


// GET /api/purchase-orders/next-number
router.get('/orders/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_po_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        if (!rows.length) return res.json({ nextNumber: 'PO-0001' });
        const nextSeq = String((rows[0].last_po_seq || 0) + 1).padStart(4, '0');
        return res.json({ nextNumber: `PO-${nextSeq}` });
    } catch (err) {
        return res.status(500).json({ message: 'Internal server error calculating sequence.' });
    }
});

// GET /api/purchase-orders
router.get('/orders', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT p.*, v.company_name as vendor_name, w.name as warehouse_name, u.name as creator_name
             FROM purchase_orders p
             JOIN vendors v ON p.vendor_id = v.id
             LEFT JOIN warehouses w ON p.warehouse_id = w.id
             LEFT JOIN users u ON p.created_by = u.id
             WHERE p.organization_id = ?
             ORDER BY p.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing purchase orders', err);
        return res.status(500).json({ message: 'Internal server error listing purchase orders.' });
    }
});

// GET /api/purchase-orders/:id
router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [orders] = await pool.query<any[]>(
            `SELECT p.*, v.company_name as vendor_name, v.email as vendor_email, v.phone as vendor_phone, 
                    w.name as warehouse_name, u.name as creator_name
             FROM purchase_orders p
             JOIN vendors v ON p.vendor_id = v.id
             LEFT JOIN warehouses w ON p.warehouse_id = w.id
             LEFT JOIN users u ON p.created_by = u.id
             WHERE p.id = ? AND p.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!orders.length) return res.status(404).json({ message: 'Purchase order not found.' });

        const [lineItems] = await pool.query<any[]>(
            `SELECT l.*, i.name as item_name, i.barcode
             FROM purchase_order_line_items l
             JOIN items i ON l.item_id = i.id
             WHERE l.purchase_order_id = ? AND l.organization_id = ?`,
            [req.params.id, orgId]
        );

        return res.json({ ...orders[0], line_items: lineItems });
    } catch (err) {
        console.error('Error retrieving purchase order details', err);
        return res.status(500).json({ message: 'Internal server error retrieving purchase order details.' });
    }
});

// POST /api/purchase-orders (Create PO)
router.post('/orders', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = poSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const poId = uuidv4();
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
        await conn.query(
            `INSERT INTO purchase_orders (id, organization_id, vendor_id, po_number, reference_number, status, issue_date, expected_date, warehouse_id, subtotal, tax_amount, total, notes, shipping_charges, adjustment, discount_amount, is_discount_percent, created_by)
             VALUES (?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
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
                req.user!.userId
            ]
        );

        // Insert lines
        for (const item of d.line_items) {
            const lineId = uuidv4();
            const baseTotal = item.quantity * item.unit_price;
            const discountVal = item.is_discount_percent ? baseTotal * (item.discount_amount / 100) : item.discount_amount;
            const afterDiscount = Math.max(0, baseTotal - discountVal);
            const lineTax = afterDiscount * (item.tax_rate / 100);
            const lineTotal = afterDiscount + lineTax;

            await conn.query(
                `INSERT INTO purchase_order_line_items (id, organization_id, purchase_order_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_rate, tax_amount, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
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
                ]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM purchase_orders WHERE id = ?', [poId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating purchase order', err);
        return res.status(500).json({ message: 'Internal server error creating purchase order.' });
    } finally {
        conn.release();
    }
});

// POST /api/purchase-orders/:id/receive (Transactional Goods Receipt)
router.post('/orders/:id/receive', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch Purchase Order Header
        const [po] = await conn.query<any[]>('SELECT * FROM purchase_orders WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!po.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Purchase Order not found.' });
        }

        if (po[0].status === 'Received') {
            await conn.rollback();
            return res.status(400).json({ message: 'This purchase order has already been received.' });
        }

        // 2. Fetch lines
        const [lines] = await conn.query<any[]>('SELECT * FROM purchase_order_line_items WHERE purchase_order_id = ?', [req.params.id]);

        const warehouseId = po[0].warehouse_id;
        const [warehouseName] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [warehouseId]);
        const whName = warehouseName[0]?.name || 'Target Warehouse';

        // 3. Receive stock for each line item
        for (const line of lines) {
            // Update items table cached current stock & purchase price
            await conn.query(
                `UPDATE items 
                 SET quantity_on_hand = quantity_on_hand + ?,
                     purchase_price = ?
                 WHERE id = ? AND organization_id = ?`,
                [line.quantity, line.unit_price, line.item_id, orgId]
            );

            // Update warehouse specific stock levels
            const [existingStock] = await conn.query<any[]>(
                'SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?',
                [warehouseId, line.item_id]
            );

            if (existingStock.length) {
                await conn.query(
                    `UPDATE warehouse_item_stocks 
                     SET quantity_on_hand = quantity_on_hand + ? 
                     WHERE warehouse_id = ? AND item_id = ?`,
                    [line.quantity, warehouseId, line.item_id]
                );
            } else {
                await conn.query(
                    `INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?)`,
                    [orgId, warehouseId, line.item_id, line.quantity]
                );
            }

            // Write Stock Ledger transaction log
            const ledgerId = uuidv4();
            await conn.query(
                `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                 VALUES (?, ?, ?, 'Purchase Order Receipt', ?, ?, ?, ?)`,
                [
                    ledgerId, 
                    orgId, 
                    line.item_id, 
                    req.params.id, 
                    line.quantity, 
                    line.unit_price, 
                    `Received items via PO #${po[0].po_number} into ${whName}`
                ]
            );
        }

        // 4. Update status to 'Received'
        await conn.query('UPDATE purchase_orders SET status = \'Received\' WHERE id = ?', [req.params.id]);

        await conn.commit();
        return res.json({ message: 'Stock received and inventory balances successfully updated.' });
    } catch (err) {
        await conn.rollback();
        console.error('Error receiving goods', err);
        return res.status(500).json({ message: 'Internal server error processing receipt.' });
    } finally {
        conn.release();
    }
});

export default router;
