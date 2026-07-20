"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const resend_1 = require("resend");
const resend = new resend_1.Resend(process.env.RESEND_API_KEY || 're_MkbSvC6d_4mVvSoCBGHqfq5nhqZzffa9q');
const router = (0, express_1.Router)();
const lineItemSchema = zod_1.z.object({
    item_id: zod_1.z.string().optional().nullable(),
    description: zod_1.z.string().min(1),
    quantity: zod_1.z.number().min(0.01),
    unit_price: zod_1.z.number().min(0),
    discount_amount: zod_1.z.number().min(0).default(0),
    is_discount_percent: zod_1.z.boolean().default(false),
    tax_id: zod_1.z.string().optional().nullable(),
    tax_rate: zod_1.z.number().min(0).max(100).default(0),
    sort_order: zod_1.z.number().int().default(0),
});
const quoteSchema = zod_1.z.object({
    customer_id: zod_1.z.string().min(1),
    reference_number: zod_1.z.string().optional().nullable(),
    salesperson_id: zod_1.z.string().optional().nullable(),
    project_id: zod_1.z.string().optional().nullable(),
    subject: zod_1.z.string().optional().nullable(),
    issue_date: zod_1.z.string().min(1),
    expiry_date: zod_1.z.string().optional().nullable(),
    notes: zod_1.z.string().optional().nullable(),
    terms: zod_1.z.string().optional().nullable(),
    shipping_charges: zod_1.z.number().min(0).default(0),
    adjustment: zod_1.z.number().default(0),
    discount_amount: zod_1.z.number().min(0).default(0),
    line_items: zod_1.z.array(lineItemSchema).min(1),
    is_active: zod_1.z.boolean().optional(),
    billing_address: zod_1.z.string().optional().nullable(),
    shipping_address: zod_1.z.string().optional().nullable(),
});
// ── Helpers ────────────────────────────────────────────────────────────────────
function calcTotals(lineItems, discountAmount, shippingCharges, adjustment) {
    let subtotal = 0;
    let taxAmount = 0;
    const computed = lineItems.map((li, idx) => {
        let lineBaseTotal = li.quantity * li.unit_price;
        let discount = 0;
        if (li.is_discount_percent) {
            discount = lineBaseTotal * ((li.discount_amount || 0) / 100);
        }
        else {
            discount = li.discount_amount || 0;
        }
        const discountedTotal = Math.max(0, lineBaseTotal - discount);
        const tax = discountedTotal * ((li.tax_rate || 0) / 100);
        subtotal += lineBaseTotal;
        taxAmount += tax;
        return {
            ...li,
            discount_amount: li.discount_amount || 0,
            is_discount_percent: li.is_discount_percent || false,
            tax_amount: tax,
            line_total: discountedTotal + tax,
            sort_order: li.sort_order ?? idx,
        };
    });
    // Overall total: subtotal + taxes - overall discount + shipping + adjustment
    // Note: The overall discount is independent of line discounts.
    const total = computed.reduce((sum, item) => sum + item.line_total, 0) - discountAmount + shippingCharges + adjustment;
    return { subtotal, taxAmount, total, computed };
}
async function getNextQuoteNumber(orgId, conn) {
    await conn.query('UPDATE invoice_sequences SET last_quote_seq = last_quote_seq + 1 WHERE organization_id = ?', [orgId]);
    const result = await conn.query('SELECT last_quote_seq, o.quote_prefix FROM invoice_sequences s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ?', [orgId]);
    const rows = result[0];
    const prefix = rows[0].quote_prefix || 'QT';
    const seq = String(rows[0].last_quote_seq).padStart(4, '0');
    return `${prefix}-${seq}`;
}
// GET /api/quotes/next-number
router.get('/next-number', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query('SELECT last_quote_seq, o.quote_prefix FROM invoice_sequences s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ?', [orgId]);
    if (!rows.length)
        return res.json({ nextNumber: 'QT-0001' });
    const prefix = rows[0].quote_prefix || 'QT';
    const nextSeq = String(rows[0].last_quote_seq + 1).padStart(4, '0');
    return res.json({ nextNumber: `${prefix}-${nextSeq}` });
});
// GET /api/quotes
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const { status, includeInactive, quote_number, reference_number, date_start, date_end, total_min, total_max, customer_id, salesperson_id, project_id, item_id, item_desc, tax_id } = req.query;
    let sql = `
    SELECT DISTINCT q.*, c.display_name AS customer_name
    FROM quotes q
    JOIN customers c ON c.id = q.customer_id
  `;
    const params = [];
    if (item_id || item_desc || tax_id) {
        sql += ` LEFT JOIN quote_line_items qli ON qli.quote_id = q.id`;
    }
    sql += ` WHERE q.organization_id = ?`;
    params.push(orgId);
    if (includeInactive !== 'true') {
        sql += ' AND q.is_active = TRUE';
    }
    if (status) {
        sql += ' AND q.status = ?';
        params.push(status);
    }
    if (quote_number) {
        sql += ' AND q.quote_number LIKE ?';
        params.push(`%${quote_number}%`);
    }
    if (reference_number) {
        sql += ' AND q.reference_number LIKE ?';
        params.push(`%${reference_number}%`);
    }
    if (date_start) {
        sql += ' AND q.issue_date >= ?';
        params.push(date_start);
    }
    if (date_end) {
        sql += ' AND q.issue_date <= ?';
        params.push(date_end);
    }
    if (total_min) {
        sql += ' AND q.total >= ?';
        params.push(Number(total_min));
    }
    if (total_max) {
        sql += ' AND q.total <= ?';
        params.push(Number(total_max));
    }
    if (customer_id) {
        sql += ' AND q.customer_id = ?';
        params.push(customer_id);
    }
    if (salesperson_id) {
        sql += ' AND q.salesperson_id = ?';
        params.push(salesperson_id);
    }
    if (project_id) {
        sql += ' AND q.project_id = ?';
        params.push(project_id);
    }
    if (item_id) {
        sql += ' AND qli.item_id = ?';
        params.push(item_id);
    }
    if (item_desc) {
        sql += ' AND qli.description LIKE ?';
        params.push(`%${item_desc}%`);
    }
    if (tax_id) {
        sql += ' AND qli.tax_id = ?';
        params.push(tax_id);
    }
    sql += ' ORDER BY q.created_at DESC';
    const [rows] = await db_1.pool.query(sql, params);
    return res.json(rows);
});
// GET /api/quotes/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [quotes] = await db_1.pool.query(`SELECT q.*, c.display_name AS customer_name, c.email AS customer_email, c.address_line1 AS customer_address
     FROM quotes q JOIN customers c ON c.id = q.customer_id
     WHERE q.id = ? AND q.organization_id = ?`, [req.params.id, orgId]);
    if (!quotes.length)
        return res.status(404).json({ message: 'Quote not found.' });
    const [lineItems] = await db_1.pool.query('SELECT * FROM quote_line_items WHERE quote_id = ? AND organization_id = ? ORDER BY sort_order', [req.params.id, orgId]);
    return res.json({ ...quotes[0], line_items: lineItems });
});
// POST /api/quotes
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = quoteSchema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const { subtotal, taxAmount, total, computed } = calcTotals(d.line_items, d.discount_amount, d.shipping_charges, d.adjustment);
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        const quoteNumber = await getNextQuoteNumber(orgId, conn);
        const quoteId = (0, uuid_1.v4)();
        await conn.query(`INSERT INTO quotes (id, organization_id, customer_id, quote_number, reference_number, salesperson_id, project_id, subject, status, issue_date, expiry_date, subtotal, tax_amount, shipping_charges, adjustment, discount_amount, total, notes, terms, created_by, is_active, billing_address, shipping_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [quoteId, orgId, d.customer_id, quoteNumber, d.reference_number || null, d.salesperson_id || null, d.project_id || null, d.subject || null, d.issue_date, d.expiry_date, subtotal, taxAmount, d.shipping_charges, d.adjustment, d.discount_amount, total, d.notes, d.terms, req.user.userId, d.is_active ?? true, d.billing_address || null, d.shipping_address || null]);
        for (const li of computed) {
            await conn.query(`INSERT INTO quote_line_items (id, organization_id, quote_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_id, tax_rate, tax_amount, line_total, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [(0, uuid_1.v4)(), orgId, quoteId, li.item_id, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_id || null, li.tax_rate, li.tax_amount, li.line_total, li.sort_order]);
        }
        await conn.commit();
        const [rows] = await db_1.pool.query('SELECT * FROM quotes WHERE id = ?', [quoteId]);
        return res.status(201).json(rows[0]);
    }
    catch (err) {
        await conn.rollback();
        throw err;
    }
    finally {
        conn.release();
    }
});
// PUT /api/quotes/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [existing] = await db_1.pool.query('SELECT * FROM quotes WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length)
        return res.status(404).json({ message: 'Quote not found.' });
    const currentStatus = existing[0].status || 'Draft';
    if (['Invoiced', 'Delivered', 'Accepted'].includes(currentStatus)) {
        return res.status(400).json({ message: `Cannot edit quote in ${currentStatus} status.` });
    }
    const parsed = quoteSchema.partial().safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const d = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        if (d.line_items && d.line_items.length > 0) {
            const discountAmount = d.discount_amount ?? existing[0].discount_amount;
            const shippingCharges = d.shipping_charges ?? existing[0].shipping_charges;
            const adjustment = d.adjustment ?? existing[0].adjustment;
            const { subtotal, taxAmount, total, computed } = calcTotals(d.line_items, discountAmount, shippingCharges, adjustment);
            await conn.query('DELETE FROM quote_line_items WHERE quote_id = ? AND organization_id = ?', [req.params.id, orgId]);
            for (const li of computed) {
                await conn.query(`INSERT INTO quote_line_items (id, organization_id, quote_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_id, tax_rate, tax_amount, line_total, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [(0, uuid_1.v4)(), orgId, req.params.id, li.item_id, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_id || null, li.tax_rate, li.tax_amount, li.line_total, li.sort_order]);
            }
            d.discount_amount = discountAmount;
            d.shipping_charges = shippingCharges;
            d.adjustment = adjustment;
            d.subtotal = subtotal;
            d.tax_amount = taxAmount;
            d.total = total;
        }
        const updateFields = {};
        const allowedKeys = ['customer_id', 'reference_number', 'salesperson_id', 'project_id', 'subject', 'issue_date', 'expiry_date', 'notes', 'terms', 'shipping_charges', 'adjustment', 'discount_amount', 'status', 'subtotal', 'tax_amount', 'total', 'is_active', 'billing_address', 'shipping_address'];
        for (const key of allowedKeys) {
            if (d[key] !== undefined) {
                if (key === 'is_active') {
                    updateFields[key] = d[key] ? 1 : 0;
                }
                else {
                    updateFields[key] = d[key];
                }
            }
        }
        if (Object.keys(updateFields).length) {
            const setClauses = Object.keys(updateFields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE quotes SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...Object.values(updateFields), req.params.id, orgId]);
        }
        await conn.commit();
        const [rows] = await db_1.pool.query('SELECT * FROM quotes WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    }
    catch (err) {
        await conn.rollback();
        throw err;
    }
    finally {
        conn.release();
    }
});
// DELETE route removed as per requirement.
// POST /api/quotes/:id/send
router.post('/:id/send', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [quotes] = await db_1.pool.query(`SELECT q.*, c.email AS customer_email, c.display_name AS customer_name 
         FROM quotes q JOIN customers c ON c.id = q.customer_id 
         WHERE q.id = ? AND q.organization_id = ?`, [req.params.id, orgId]);
    if (!quotes.length)
        return res.status(404).json({ message: 'Quote not found.' });
    const quote = quotes[0];
    if (!quote.customer_email) {
        return res.status(400).json({ message: 'Customer does not have an email address.' });
    }
    try {
        const { data, error } = await resend.emails.send({
            from: 'Invoice Portal <onboarding@resend.dev>',
            to: [quote.customer_email],
            subject: `Estimate ${quote.quote_number} from Invoice Portal`,
            html: `
                <div style="font-family: sans-serif; padding: 20px;">
                    <h2>Estimate ${quote.quote_number}</h2>
                    <p>Dear ${quote.customer_name},</p>
                    <p>Please find the estimate attached or view the details below.</p>
                    <p><strong>Total Amount:</strong> $${quote.total}</p>
                    <p>Thank you!</p>
                </div>
            `,
        });
        if (error) {
            return res.status(500).json({ message: 'Failed to send email', error });
        }
        await db_1.pool.query('UPDATE quotes SET status = ? WHERE id = ?', ['Sent', req.params.id]);
        return res.json({ message: 'Email sent successfully', data });
    }
    catch (err) {
        console.error('Error sending email', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});
// PUT /api/quotes/:id/approve
router.put('/:id/approve', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [quotes] = await db_1.pool.query('SELECT * FROM quotes WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!quotes.length)
        return res.status(404).json({ message: 'Quote not found.' });
    await db_1.pool.query("UPDATE quotes SET status = 'Accepted' WHERE id = ? AND organization_id = ?", [req.params.id, orgId]);
    return res.json({ message: 'Quote approved successfully' });
});
exports.default = router;
//# sourceMappingURL=quotes.js.map