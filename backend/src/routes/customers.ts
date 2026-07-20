import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = Router();

// File upload config
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const uploadsDir = path.join(__dirname, '../../uploads/customer-docs');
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

const customerSchema = z.object({
    // Basic Info
    customer_type: z.enum(['Business', 'Individual']).default('Business'),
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

// ── Helpers ────────────────────────────────────────────────────────────────────
async function upsertAddress(
    conn: any, orgId: string, customerId: string, type: 'billing' | 'shipping', data: any
) {
    const existing = await conn.query(
        'SELECT id FROM customer_addresses WHERE customer_id = ? AND address_type = ? AND organization_id = ?',
        [customerId, type, orgId]
    );
    const rows = existing[0] as any[];
    if (rows.length) {
        await conn.query(
            `UPDATE customer_addresses SET attention=?,country=?,street1=?,street2=?,city=?,state=?,postal_code=?,phone=?,fax=?,updated_at=NOW()
       WHERE id=? AND organization_id=?`,
            [data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax, rows[0].id, orgId]
        );
    } else {
        await conn.query(
            `INSERT INTO customer_addresses (id,organization_id,customer_id,address_type,attention,country,street1,street2,city,state,postal_code,phone,fax)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [uuidv4(), orgId, customerId, type, data.attention, data.country, data.street1, data.street2, data.city, data.state, data.postal_code, data.phone, data.fax]
        );
    }
}

async function syncContacts(conn: any, orgId: string, customerId: string, contacts: any[]) {
    // Get existing contact IDs
    const [existingRows] = await conn.query(
        'SELECT id FROM customer_contacts WHERE customer_id = ? AND organization_id = ?',
        [customerId, orgId]
    ) as any[];
    const existingIds = new Set((existingRows as any[]).map((r: any) => r.id));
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
            await conn.query(
                `UPDATE customer_contacts SET salutation=?,first_name=?,last_name=?,email=?,work_phone=?,mobile_phone=?,sort_order=? WHERE id=? AND organization_id=?`,
                [c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i, c.id, orgId]
            );
        } else {
            await conn.query(
                `INSERT INTO customer_contacts (id,organization_id,customer_id,salutation,first_name,last_name,email,work_phone,mobile_phone,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
                [uuidv4(), orgId, customerId, c.salutation, c.first_name, c.last_name, c.email || null, c.work_phone, c.mobile_phone, i]
            );
        }
    }
}

async function getFullCustomer(orgId: string, customerId: string) {
    const [customers] = await pool.query(
        'SELECT * FROM customers WHERE id = ? AND organization_id = ?',
        [customerId, orgId]
    ) as any[];
    if (!(customers as any[]).length) return null;
    const customer = (customers as any[])[0];

    const [addresses] = await pool.query(
        'SELECT * FROM customer_addresses WHERE customer_id = ? AND organization_id = ?',
        [customerId, orgId]
    ) as any[];
    const [contacts] = await pool.query(
        'SELECT * FROM customer_contacts WHERE customer_id = ? AND organization_id = ? ORDER BY sort_order',
        [customerId, orgId]
    ) as any[];
    const [documents] = await pool.query(
        'SELECT id, filename, original_name, mime_type, size_bytes, uploaded_at FROM customer_documents WHERE customer_id = ? AND organization_id = ?',
        [customerId, orgId]
    ) as any[];

    const addrRows = addresses as any[];
    
    // Check if there are transactions indicating locked opening balance
    const [invCount] = await pool.query("SELECT COUNT(*) as count FROM invoices WHERE customer_id = ? AND invoice_number NOT LIKE 'INV-OB-%'", [customerId]) as any[];
    const [payCount] = await pool.query("SELECT COUNT(*) as count FROM customer_payments WHERE customer_id = ? AND payment_number NOT LIKE 'PAY-OB-%'", [customerId]) as any[];
    const hasTransactions = invCount[0].count > 0 || payCount[0].count > 0;

    return {
        ...customer,
        has_transactions: hasTransactions,
        billing_address: addrRows.find((a: any) => a.address_type === 'billing') || null,
        shipping_address: addrRows.find((a: any) => a.address_type === 'shipping') || null,
        contacts: contacts,
        documents: documents,
    };
}

// ── Routes ─────────────────────────────────────────────────────────────────────

// GET /api/customers
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const search = req.query.search as string | undefined;
    const includeInactive = req.query.includeInactive === 'true';

    let sql = `SELECT id, customer_type, display_name, company_name, first_name, last_name,
                    email, work_phone, mobile_phone, payment_terms, currency, created_at, tax_number, is_active, opening_balance, opening_balance_date
             FROM customers WHERE organization_id = ?`;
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

// GET /api/customers/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const full = await getFullCustomer(orgId, req.params.id);
    if (!full) return res.status(404).json({ message: 'Customer not found.' });
    return res.json(full);
});

// POST /api/customers
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = customerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const id = uuidv4();
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        await conn.query(
            `INSERT INTO customers (id,organization_id,customer_type,salutation,first_name,last_name,company_name,display_name,
         currency,email,work_phone,mobile_phone,phone,tax_number,payment_terms,allow_bank_payment,enable_portal_access,notes,is_active,opening_balance,opening_balance_date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [id, orgId, d.customer_type, d.salutation, d.first_name, d.last_name, d.company_name, d.display_name,
                d.currency, d.email || null, d.work_phone, d.mobile_phone, d.work_phone,
                d.tax_number, d.payment_terms, d.allow_bank_payment ? 1 : 0, d.enable_portal_access ? 1 : 0, d.notes, d.is_active ?? true, d.opening_balance ?? 0, d.opening_balance_date || null]
        );
        if (d.billing_address) await upsertAddress(conn, orgId, id, 'billing', d.billing_address);
        if (d.shipping_address) await upsertAddress(conn, orgId, id, 'shipping', d.shipping_address);
        if (d.contacts?.length) await syncContacts(conn, orgId, id, d.contacts);

        // Auto-generate Opening Balance Invoice / Payment
        const ob = d.opening_balance ?? 0;
        const obDate = d.opening_balance_date || new Date().toISOString().split('T')[0];
        if (ob > 0) {
            const invId = uuidv4();
            await conn.query(
                `INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance Invoice')`,
                [invId, orgId, id, 'INV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]
            );
        } else if (ob < 0) {
            const payId = uuidv4();
            await conn.query(
                `INSERT INTO customer_payments (id, organization_id, customer_id, payment_number, amount_received, bank_charges, payment_date, payment_mode, reference, notes)
                 VALUES (?, ?, ?, ?, ?, 0, ?, 'Other', 'Opening Balance', 'Opening Balance On Account')`,
                [payId, orgId, id, 'PAY-OB-' + Date.now().toString().slice(-6), Math.abs(ob), obDate]
            );
        }

        await conn.commit();
        const full = await getFullCustomer(orgId, id);
        return res.status(201).json(full);
    } catch (err: any) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'A customer with this display name already exists.' });
        throw err;
    } finally { conn.release(); }
});

// PUT /api/customers/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existingRows] = await pool.query('SELECT * FROM customers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    if (!existingRows.length) return res.status(404).json({ message: 'Customer not found.' });
    const currentCustomer = existingRows[0];

    const parsed = customerSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;

    // Validate opening balance lock
    if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentCustomer.opening_balance)) {
        // Check if transactions exist (other than OB ones)
        const [invCount] = await pool.query("SELECT COUNT(*) as count FROM invoices WHERE customer_id = ? AND invoice_number NOT LIKE 'INV-OB-%'", [req.params.id]) as any[];
        const [payCount] = await pool.query("SELECT COUNT(*) as count FROM customer_payments WHERE customer_id = ? AND payment_number NOT LIKE 'PAY-OB-%'", [req.params.id]) as any[];
        
        if (invCount[0].count > 0 || payCount[0].count > 0) {
            return res.status(403).json({ message: 'Cannot modify opening balance after transactions have been posted.' });
        }
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // If opening balance is changing, drop old OB records and create new ones
        if (d.opening_balance !== undefined && Number(d.opening_balance) !== Number(currentCustomer.opening_balance)) {
            await conn.query("DELETE FROM invoices WHERE customer_id = ? AND invoice_number LIKE 'INV-OB-%'", [req.params.id]);
            await conn.query("DELETE FROM customer_payments WHERE customer_id = ? AND payment_number LIKE 'PAY-OB-%'", [req.params.id]);

            const ob = Number(d.opening_balance);
            const obDate = d.opening_balance_date || currentCustomer.opening_balance_date || new Date().toISOString().split('T')[0];
            
            if (ob > 0) {
                const invId = uuidv4();
                await conn.query(
                    `INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'Opening Balance Invoice')`,
                    [invId, orgId, req.params.id, 'INV-OB-' + Date.now().toString().slice(-6), 'Unpaid', obDate, obDate, ob, ob, ob]
                );
            } else if (ob < 0) {
                const payId = uuidv4();
                await conn.query(
                    `INSERT INTO customer_payments (id, organization_id, customer_id, payment_number, amount_received, bank_charges, payment_date, payment_mode, reference, notes)
                     VALUES (?, ?, ?, ?, ?, 0, ?, 'Other', 'Opening Balance', 'Opening Balance On Account')`,
                    [payId, orgId, req.params.id, 'PAY-OB-' + Date.now().toString().slice(-6), Math.abs(ob), obDate]
                );
            }
        }

        const fields: Record<string, any> = {};
        const directFields = ['customer_type', 'salutation', 'first_name', 'last_name', 'company_name', 'display_name',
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
            await conn.query(`UPDATE customers SET ${setClauses} WHERE id = ? AND organization_id = ?`,
                [...Object.values(fields), req.params.id, orgId]);
        }
        if (d.billing_address) await upsertAddress(conn, orgId, req.params.id, 'billing', d.billing_address);
        if (d.shipping_address) await upsertAddress(conn, orgId, req.params.id, 'shipping', d.shipping_address);
        if (d.contacts !== undefined) await syncContacts(conn, orgId, req.params.id, d.contacts);
        await conn.commit();
        const full = await getFullCustomer(orgId, req.params.id);
        return res.json(full);
    } catch (err: any) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'A customer with this display name already exists.' });
        throw err;
    } finally { conn.release(); }
});

// DELETE route removed as per requirement.


// POST /api/customers/:id/documents  (file upload, max 3 files)
router.post('/:id/documents', requireAuth, upload.array('files', 3), async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query('SELECT id FROM customers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    if (!(existing as any[]).length) return res.status(404).json({ message: 'Customer not found.' });

    // Check existing count
    const [docCount] = await pool.query('SELECT COUNT(*) as cnt FROM customer_documents WHERE customer_id = ? AND organization_id = ?', [req.params.id, orgId]) as any[];
    const currentCount = (docCount as any[])[0].cnt;
    const files = req.files as Express.Multer.File[];
    if (currentCount + files.length > 3) {
        // Remove uploaded files
        files.forEach(f => fs.unlinkSync(f.path));
        return res.status(400).json({ message: 'Maximum 3 documents allowed per customer.' });
    }

    const inserted = [];
    for (const file of files) {
        const docId = uuidv4();
        await pool.query(
            `INSERT INTO customer_documents (id,organization_id,customer_id,filename,original_name,mime_type,size_bytes,storage_path)
       VALUES (?,?,?,?,?,?,?,?)`,
            [docId, orgId, req.params.id, file.filename, file.originalname, file.mimetype, file.size, file.path]
        );
        inserted.push({ id: docId, filename: file.filename, original_name: file.originalname, mime_type: file.mimetype, size_bytes: file.size });
    }
    return res.status(201).json(inserted);
});

// DELETE /api/customers/:id/documents/:docId
router.delete('/:id/documents/:docId', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [docs] = await pool.query('SELECT * FROM customer_documents WHERE id = ? AND customer_id = ? AND organization_id = ?',
        [req.params.docId, req.params.id, orgId]) as any[];
    if (!(docs as any[]).length) return res.status(404).json({ message: 'Document not found.' });
    const doc = (docs as any[])[0];
    if (fs.existsSync(doc.storage_path)) fs.unlinkSync(doc.storage_path);
    await pool.query('DELETE FROM customer_documents WHERE id = ?', [doc.id]);
    return res.json({ message: 'Document deleted.' });
});

export default router;
