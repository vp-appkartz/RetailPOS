import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const lineItemSchema = z.object({
    item_id: z.string().optional().nullable(),
    description: z.string().min(1),
    quantity: z.number().min(0.01),
    unit_price: z.number().min(0),
    discount_amount: z.number().min(0).default(0),
    is_discount_percent: z.boolean().default(false),
    tax_id: z.string().optional().nullable(),
    tax_rate: z.number().min(0).max(100).default(0),
    sort_order: z.number().int().default(0),
});

const invoiceSchema = z.object({
    customer_id: z.string().min(1),
    quote_id: z.string().optional().nullable(),
    sales_order_id: z.string().optional().nullable(),
    reference_number: z.string().optional().nullable(),
    salesperson_id: z.string().optional().nullable(),
    subject: z.string().optional().nullable(),
    issue_date: z.string().min(1),
    due_date: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    terms: z.string().optional().nullable(),
    discount_amount: z.number().min(0).default(0),
    shipping_charges: z.number().min(0).default(0),
    adjustment: z.number().default(0),
    line_items: z.array(lineItemSchema).min(1),
    is_active: z.boolean().optional(),
});

// ── Helpers ────────────────────────────────────────────────────────────────────
function calcTotals(lineItems: z.infer<typeof lineItemSchema>[], discountAmount: number, shippingCharges: number, adjustment: number) {
    let subtotal = 0;
    let taxAmount = 0;
    const computed = lineItems.map((li, idx) => {
        const lineBase = li.quantity * li.unit_price;
        const lineValDiscount = li.is_discount_percent ? (lineBase * (li.discount_amount / 100)) : li.discount_amount;
        const discountedBase = Math.max(0, lineBase - lineValDiscount);
        const tax = discountedBase * (li.tax_rate / 100);
        subtotal += discountedBase;
        taxAmount += tax;
        return { ...li, tax_amount: tax, line_total: discountedBase + tax, sort_order: li.sort_order ?? idx };
    });
    const total = subtotal + taxAmount - discountAmount + shippingCharges + adjustment;
    return { subtotal, taxAmount, total, computed };
}

async function getNextInvoiceNumber(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_invoice_seq = last_invoice_seq + 1 WHERE organization_id = ?', [orgId]);
    const result = await conn.query(
        'SELECT last_invoice_seq, o.invoice_prefix FROM invoice_sequences s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ?',
        [orgId]
    );
    const rows = result[0] as any[];
    const prefix = rows[0].invoice_prefix || 'INV';
    const seq = String(rows[0].last_invoice_seq).padStart(4, '0');
    return `${prefix}-${seq}`;
}

function computeInvoiceStatus(total: number, amountPaid: number, dueDate: string | null): string {
    if (amountPaid >= total) return 'Paid';
    if (amountPaid > 0) return 'Partially Paid';
    if (dueDate && new Date(dueDate) < new Date()) return 'Overdue';
    return 'Unpaid';
}

// GET /api/invoices/next-number
router.get('/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>('SELECT last_invoice_seq, o.invoice_prefix FROM invoice_sequences s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ?', [orgId]);
    if (!rows.length) return res.json({ nextNumber: 'INV-0001' });
    const prefix = rows[0].invoice_prefix || 'INV';
    const nextSeq = String(rows[0].last_invoice_seq + 1).padStart(4, '0');
    return res.json({ nextNumber: `${prefix}-${nextSeq}` });
});

// GET /api/invoices
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const status = req.query.status as string | undefined;
    const customerId = req.query.customer_id as string | undefined;
    const includeInactive = req.query.includeInactive === 'true';

    let sql = `
    SELECT i.*, c.display_name AS customer_name
    FROM invoices i JOIN customers c ON c.id = i.customer_id
    WHERE i.organization_id = ?
  `;
    const params: any[] = [orgId];

    if (!includeInactive) {
        sql += ' AND i.is_active = TRUE';
    }

    if (customerId) {
        sql += ' AND i.customer_id = ?';
        params.push(customerId);
    }

    if (status) { sql += ' AND i.status = ?'; params.push(status); }
    sql += ' ORDER BY i.created_at DESC';
    const [rows] = await pool.query<any[]>(sql, params);
    return res.json(rows);
});

// GET /api/invoices/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [invoices] = await pool.query<any[]>(
        `SELECT i.*, c.display_name AS customer_name, c.email AS customer_email,
            c.address_line1 AS customer_address, c.city AS customer_city, c.country AS customer_country
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.id = ? AND i.organization_id = ?`,
        [req.params.id, orgId]
    );
    if (!invoices.length) return res.status(404).json({ message: 'Invoice not found.' });
    const [lineItems] = await pool.query<any[]>(
        'SELECT * FROM invoice_line_items WHERE invoice_id = ? AND organization_id = ? ORDER BY sort_order',
        [req.params.id, orgId]
    );
    const [payments] = await pool.query<any[]>(
        'SELECT * FROM payments WHERE invoice_id = ? AND organization_id = ? ORDER BY payment_date',
        [req.params.id, orgId]
    );
    return res.json({ ...invoices[0], line_items: lineItems, payments });
});

// POST /api/invoices — create new invoice
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = invoiceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const { subtotal, taxAmount, total, computed } = calcTotals(d.line_items, d.discount_amount, d.shipping_charges, d.adjustment);

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const invoiceNumber = await getNextInvoiceNumber(orgId, conn);
        const invoiceId = uuidv4();
        const status = 'Draft';
        await conn.query(
            `INSERT INTO invoices (id, organization_id, customer_id, quote_id, sales_order_id, invoice_number, reference_number, salesperson_id, subject, status, issue_date, due_date, subtotal, tax_amount, shipping_charges, adjustment, discount_amount, total, amount_paid, balance_due, notes, terms, created_by, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
            [invoiceId, orgId, d.customer_id, d.quote_id || null, d.sales_order_id || null, invoiceNumber, d.reference_number || null, d.salesperson_id || null, d.subject || null, status, d.issue_date, d.due_date, subtotal, taxAmount, d.shipping_charges, d.adjustment, d.discount_amount, total, total, d.notes, d.terms, req.user!.userId, d.is_active ?? true]
        );
        for (const li of computed) {
            await conn.query(
                `INSERT INTO invoice_line_items (id, organization_id, invoice_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_id, tax_rate, tax_amount, line_total, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [uuidv4(), orgId, invoiceId, li.item_id, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_id || null, li.tax_rate, li.tax_amount, li.line_total, li.sort_order]
            );
            
            // Reduce stock levels based on settings and log audit record in the stock ledger
            if (li.item_id) {
                const [orgRows] = await conn.query<any[]>('SELECT sales_stock_decrement_trigger FROM organizations WHERE id = ?', [orgId]);
                const trigger = orgRows.length > 0 ? orgRows[0].sales_stock_decrement_trigger : 'delivery_note';
                
                if (trigger === 'invoice' || trigger === 'both') {
                    const [whRows] = await conn.query<any[]>('SELECT id FROM warehouses WHERE organization_id = ? AND is_active = TRUE LIMIT 1', [orgId]);
                    const warehouseId = req.body.warehouse_id || (whRows.length > 0 ? whRows[0].id : null);
                    if (warehouseId) {
                        const { getDefaultLocation, adjustStock } = require('../utils/stockHelper');
                        const locationId = await getDefaultLocation(conn, orgId, warehouseId);
                        await adjustStock(conn, orgId, li.item_id, warehouseId, locationId, -li.quantity, 'Sales Invoice', invoiceId, `Sold via Invoice #${invoiceNumber}`, li.unit_price);
                    } else {
                        await conn.query(
                            `UPDATE items SET quantity_on_hand = quantity_on_hand - ? WHERE id = ? AND organization_id = ?`,
                            [li.quantity, li.item_id, orgId]
                        );
                        const ledgerId = uuidv4();
                        await conn.query(
                            `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                             VALUES (?, ?, ?, 'Sales Invoice', ?, ?, ?, ?)`,
                            [ledgerId, orgId, li.item_id, invoiceId, -li.quantity, li.unit_price, `Sold via Invoice #${invoiceNumber}`]
                        );
                    }
                }
            }
        }

        if (d.quote_id) {
            await conn.query(
                `UPDATE quotes SET status = 'Invoiced' WHERE id = ? AND organization_id = ?`,
                [d.quote_id, orgId]
            );
        }

        if (d.sales_order_id) {
            await conn.query(
                `UPDATE sales_orders SET status = 'Invoiced' WHERE id = ? AND organization_id = ?`,
                [d.sales_order_id, orgId]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

// POST /api/invoices/from-quote/:quoteId — convert accepted quote to invoice
router.post('/from-quote/:quoteId', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [quotes] = await pool.query<any[]>(
        'SELECT * FROM quotes WHERE id = ? AND organization_id = ?',
        [req.params.quoteId, orgId]
    );
    if (!quotes.length) return res.status(404).json({ message: 'Quote not found.' });
    const quote = quotes[0];
    if (quote.status !== 'Accepted') return res.status(400).json({ message: 'Only accepted quotes can be converted to invoices.' });

    const [lineItems] = await pool.query<any[]>(
        'SELECT * FROM quote_line_items WHERE quote_id = ? AND organization_id = ?',
        [req.params.quoteId, orgId]
    );

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const invoiceNumber = await getNextInvoiceNumber(orgId, conn);
        const invoiceId = uuidv4();
        const dueDate = req.body.due_date || null;
        await conn.query(
            `INSERT INTO invoices (id, organization_id, customer_id, quote_id, invoice_number, reference_number, salesperson_id, subject, status, issue_date, due_date, subtotal, tax_amount, shipping_charges, adjustment, discount_amount, total, amount_paid, balance_due, notes, terms, created_by, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Draft', CURDATE(), ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
            [invoiceId, orgId, quote.customer_id, quote.id, invoiceNumber, quote.reference_number || null, quote.salesperson_id || null, quote.subject || null, dueDate, quote.subtotal, quote.tax_amount, quote.shipping_charges, quote.adjustment, quote.discount_amount, quote.total, quote.total, quote.notes, quote.terms, req.user!.userId, true]
        );
        for (const li of lineItems) {
            await conn.query(
                `INSERT INTO invoice_line_items (id, organization_id, invoice_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_id, tax_rate, tax_amount, line_total, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [uuidv4(), orgId, invoiceId, li.item_id, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_id || null, li.tax_rate, li.tax_amount, li.line_total, li.sort_order]
            );

            // Reduce stock levels based on settings and log audit record in the stock ledger
            if (li.item_id) {
                const [orgRows] = await conn.query<any[]>('SELECT sales_stock_decrement_trigger FROM organizations WHERE id = ?', [orgId]);
                const trigger = orgRows.length > 0 ? orgRows[0].sales_stock_decrement_trigger : 'delivery_note';
                
                if (trigger === 'invoice' || trigger === 'both') {
                    const [whRows] = await conn.query<any[]>('SELECT id FROM warehouses WHERE organization_id = ? AND is_active = TRUE LIMIT 1', [orgId]);
                    const warehouseId = req.body.warehouse_id || (whRows.length > 0 ? whRows[0].id : null);
                    if (warehouseId) {
                        const { getDefaultLocation, adjustStock } = require('../utils/stockHelper');
                        const locationId = await getDefaultLocation(conn, orgId, warehouseId);
                        await adjustStock(conn, orgId, li.item_id, warehouseId, locationId, -li.quantity, 'Sales Invoice', invoiceId, `Sold via Invoice #${invoiceNumber}`, li.unit_price);
                    } else {
                        await conn.query(
                            `UPDATE items SET quantity_on_hand = quantity_on_hand - ? WHERE id = ? AND organization_id = ?`,
                            [li.quantity, li.item_id, orgId]
                        );
                        const ledgerId = uuidv4();
                        await conn.query(
                            `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                             VALUES (?, ?, ?, 'Sales Invoice', ?, ?, ?, ?)`,
                            [ledgerId, orgId, li.item_id, invoiceId, -li.quantity, li.unit_price, `Sold via Invoice #${invoiceNumber}`]
                        );
                    }
                }
            }
        }

        await conn.query(
            `UPDATE quotes SET status = 'Invoiced' WHERE id = ? AND organization_id = ?`,
            [quote.id, orgId]
        );

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

// PUT /api/invoices/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Invoice not found.' });

    const parsed = invoiceSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        if (d.line_items && d.line_items.length > 0) {
            const discountAmount = d.discount_amount ?? existing[0].discount_amount;
            const shippingCharges = d.shipping_charges ?? existing[0].shipping_charges;
            const adjustment = d.adjustment ?? existing[0].adjustment;
            const { subtotal, taxAmount, total, computed } = calcTotals(d.line_items, discountAmount, shippingCharges, adjustment);
            await conn.query('DELETE FROM invoice_line_items WHERE invoice_id = ? AND organization_id = ?', [req.params.id, orgId]);
            for (const li of computed) {
                await conn.query(
                    `INSERT INTO invoice_line_items (id, organization_id, invoice_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_id, tax_rate, tax_amount, line_total, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [uuidv4(), orgId, req.params.id, li.item_id, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_id || null, li.tax_rate, li.tax_amount, li.line_total, li.sort_order]
                );
            }
            const balanceDue = total - parseFloat(existing[0].amount_paid);
            const status = computeInvoiceStatus(total, parseFloat(existing[0].amount_paid), d.due_date || existing[0].due_date);
            await conn.query(
                'UPDATE invoices SET subtotal=?, tax_amount=?, shipping_charges=?, adjustment=?, discount_amount=?, total=?, balance_due=?, status=? WHERE id=? AND organization_id=?',
                [subtotal, taxAmount, shippingCharges, adjustment, discountAmount, total, balanceDue, status, req.params.id, orgId]
            );
        }
        const simpleFields: Record<string, any> = {};
        const allowed = ['customer_id', 'reference_number', 'salesperson_id', 'subject', 'issue_date', 'due_date', 'notes', 'terms', 'status', 'is_active', 'quote_id', 'sales_order_id'];
        for (const key of allowed) {
            if ((d as any)[key] !== undefined) {
                if (key === 'is_active') {
                    simpleFields[key] = (d as any)[key] ? 1 : 0;
                } else {
                    simpleFields[key] = (d as any)[key];
                }
            }
        }
        if (Object.keys(simpleFields).length) {
            const setClauses = Object.keys(simpleFields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE invoices SET ${setClauses} WHERE id=? AND organization_id=?`, [...Object.values(simpleFields), req.params.id, orgId]);
        }

        if (d.quote_id) {
            await conn.query(
                `UPDATE quotes SET status = 'Invoiced' WHERE id = ? AND organization_id = ?`,
                [d.quote_id, orgId]
            );
        }

        if (d.sales_order_id) {
            await conn.query(
                `UPDATE sales_orders SET status = 'Invoiced' WHERE id = ? AND organization_id = ?`,
                [d.sales_order_id, orgId]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

// DELETE route removed as per requirement.


export default router;
