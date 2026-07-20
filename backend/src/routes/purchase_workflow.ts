import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { adjustStock, getDefaultLocation } from '../utils/stockHelper';

const router = Router();

const vendorQuoteLineSchema = z.object({
    item_id: z.string().optional().nullable(),
    description: z.string().min(1),
    quantity: z.number().positive(),
    unit_price: z.number().nonnegative(),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    tax_rate: z.number().min(0).max(100).default(0),
});

const vendorQuoteSchema = z.object({
    vendor_id: z.string().min(1),
    quote_number: z.string().optional().nullable(),
    reference_number: z.string().optional().nullable(),
    issue_date: z.string().min(1),
    valid_until: z.string().optional().nullable(),
    lead_time: z.string().default('3-5 days'),
    notes: z.string().optional().nullable(),
    pdf_url: z.string().optional().nullable(),
    shipping_charges: z.number().nonnegative().default(0),
    adjustment: z.number().default(0),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    status: z.string().optional().nullable(),
    line_items: z.array(vendorQuoteLineSchema).min(1),
});

const grnLineSchema = z.object({
    purchase_order_line_item_id: z.string().min(1),
    item_id: z.string().min(1),
    quantity_received: z.number().positive(),
    warehouse_location_id: z.string().optional().nullable(),
    batch_number: z.string().optional().nullable(),
    expiry_date: z.string().optional().nullable(),
});

const grnSchema = z.object({
    purchase_order_ids: z.array(z.string()).min(1),
    receipt_date: z.string().min(1),
    warehouse_id: z.string().min(1),
    notes: z.string().optional().nullable(),
    line_items: z.array(grnLineSchema).min(1),
});

const purchaseInvoiceLineSchema = z.object({
    item_id: z.string().optional().nullable(),
    description: z.string().min(1),
    quantity: z.number().positive(),
    unit_price: z.number().nonnegative(),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    tax_rate: z.number().min(0).max(100).default(0),
    batch_number: z.string().optional().nullable(),
    expiry_date: z.string().optional().nullable(),
});

const purchaseInvoiceSchema = z.object({
    vendor_id: z.string().min(1),
    invoice_number: z.string().min(1),
    reference_number: z.string().optional().nullable(),
    issue_date: z.string().min(1),
    due_date: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    shipping_charges: z.number().nonnegative().default(0),
    adjustment: z.number().default(0),
    discount_amount: z.number().nonnegative().default(0),
    is_discount_percent: z.boolean().default(false),
    grn_ids: z.array(z.string()).optional().nullable(),
    line_items: z.array(purchaseInvoiceLineSchema).min(1),
});

const vendorPaymentSchema = z.object({
    purchase_invoice_id: z.string().min(1),
    amount: z.number().positive(),
    payment_date: z.string().min(1),
    payment_method: z.enum(['cash', 'bank_transfer', 'credit_card', 'check', 'other']).default('bank_transfer'),
    reference: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
});

// Helper sequence numbers
async function getNextGRNSequence(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_grn_seq = last_grn_seq + 1 WHERE organization_id = ?', [orgId]);
    const [rows] = await conn.query('SELECT last_grn_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(rows[0].last_grn_seq).padStart(4, '0');
    return `GRN-${seq}`;
}

async function getNextPInvoiceSequence(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_pinv_seq = last_pinv_seq + 1 WHERE organization_id = ?', [orgId]);
    const [rows] = await conn.query('SELECT last_pinv_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(rows[0].last_pinv_seq).padStart(4, '0');
    return `PINV-${seq}`;
}

// ────────────────────────────────────────────────────────────────────────────────
// VENDOR QUOTES
// ────────────────────────────────────────────────────────────────────────────────

// GET /api/purchases/vendor-quotes
router.get('/vendor-quotes', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT q.*, v.company_name AS vendor_name, u.name as creator_name,
                    COALESCE((SELECT SUM(line_total) FROM vendor_quote_line_items WHERE vendor_quote_id = q.id), 0.00) AS total
             FROM vendor_quotes q
             JOIN vendors v ON q.vendor_id = v.id
             LEFT JOIN users u ON q.created_by = u.id
             WHERE q.organization_id = ?
             ORDER BY q.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching vendor quotes', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/purchases/vendor-quotes/next-number
router.get('/vendor-quotes/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_vendor_quote_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        if (!rows.length) return res.json({ nextNumber: 'VQ-0001' });
        const nextSeq = String(rows[0].last_vendor_quote_seq + 1).padStart(4, '0');
        return res.json({ nextNumber: `VQ-${nextSeq}` });
    } catch (err) {
        console.error('Error fetching next vendor quote number', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});



// GET /api/purchases/vendor-quotes/:id
router.get('/vendor-quotes/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [quotes] = await pool.query<any[]>(
            `SELECT q.*, v.company_name AS vendor_name, v.email AS vendor_email, v.address AS vendor_address
             FROM vendor_quotes q JOIN vendors v ON v.id = q.vendor_id
             WHERE q.id = ? AND q.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!quotes.length) return res.status(404).json({ message: 'Vendor quote not found.' });

        const [lineItems] = await pool.query<any[]>(
            'SELECT * FROM vendor_quote_line_items WHERE vendor_quote_id = ? AND organization_id = ?',
            [req.params.id, orgId]
        );

        const subtotal = lineItems.reduce((sum, item) => sum + (parseFloat(item.quantity) * parseFloat(item.unit_price)), 0);
        const tax_amount = lineItems.reduce((sum, item) => sum + parseFloat(item.tax_amount), 0);
        const total = lineItems.reduce((sum, item) => sum + parseFloat(item.line_total), 0);

        return res.json({ ...quotes[0], subtotal, tax_amount, total, line_items: lineItems });
    } catch (err) {
        console.error('Error fetching vendor quote details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/purchases/vendor-quotes
router.post('/vendor-quotes', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = vendorQuoteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        let quoteNumber = d.quote_number;
        if (!quoteNumber) {
            // Get next sequence number
            await conn.query('UPDATE invoice_sequences SET last_vendor_quote_seq = last_vendor_quote_seq + 1 WHERE organization_id = ?', [orgId]);
            const [seqRows] = await conn.query<any[]>('SELECT last_vendor_quote_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
            const seqVal = seqRows[0]?.last_vendor_quote_seq || 1;
            quoteNumber = `VQ-${String(seqVal).padStart(4, '0')}`;
        } else {
            quoteNumber = quoteNumber.toUpperCase();
        }

        // Check duplicate quote number per organization
        const [existing] = await conn.query<any[]>(
            'SELECT id FROM vendor_quotes WHERE organization_id = ? AND quote_number = ?',
            [orgId, quoteNumber]
        );
        if (existing.length) {
            await conn.rollback();
            return res.status(400).json({ message: `Vendor quote '${quoteNumber}' has already been uploaded.` });
        }

        const quoteId = uuidv4();
        await conn.query(
            `INSERT INTO vendor_quotes (id, organization_id, vendor_id, quote_number, reference_number, issue_date, valid_until, lead_time, pdf_url, status, notes, shipping_charges, adjustment, discount_amount, is_discount_percent, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?, ?)`,
            [
                quoteId,
                orgId,
                d.vendor_id,
                quoteNumber,
                d.reference_number || null,
                d.issue_date,
                d.valid_until || null,
                d.lead_time,
                d.pdf_url || null,
                d.notes || null,
                d.shipping_charges,
                d.adjustment,
                d.discount_amount,
                d.is_discount_percent,
                req.user!.userId
            ]
        );

        for (const li of d.line_items) {
            const baseTotal = li.quantity * li.unit_price;
            const discountVal = li.is_discount_percent ? baseTotal * (li.discount_amount / 100) : li.discount_amount;
            const afterDiscount = baseTotal - discountVal;
            const tax = afterDiscount * (li.tax_rate / 100);
            await conn.query(
                `INSERT INTO vendor_quote_line_items (id, organization_id, vendor_quote_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_rate, tax_amount, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    quoteId,
                    li.item_id || null,
                    li.description,
                    li.quantity,
                    li.unit_price,
                    li.discount_amount,
                    li.is_discount_percent,
                    li.tax_rate,
                    tax,
                    afterDiscount + tax
                ]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM vendor_quotes WHERE id = ?', [quoteId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating vendor quote', err);
        return res.status(500).json({ message: 'Internal server error.' });
    } finally {
        conn.release();
    }
});

// PUT /api/purchases/vendor-quotes/:id
router.put('/vendor-quotes/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT * FROM vendor_quotes WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Vendor quote not found.' });

    const parsed = vendorQuoteSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Update line items if provided
        if (d.line_items && d.line_items.length > 0) {
            await conn.query('DELETE FROM vendor_quote_line_items WHERE vendor_quote_id = ? AND organization_id = ?', [req.params.id, orgId]);
            for (const li of d.line_items) {
                const total = li.quantity * li.unit_price;
                const tax = total * (li.tax_rate / 100);
                await conn.query(
                    `INSERT INTO vendor_quote_line_items (id, organization_id, vendor_quote_id, item_id, description, quantity, unit_price, tax_rate, tax_amount, line_total)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        uuidv4(),
                        orgId,
                        req.params.id,
                        li.item_id || null,
                        li.description,
                        li.quantity,
                        li.unit_price,
                        li.tax_rate,
                        tax,
                        total + tax
                    ]
                );
            }
        }

        const updateFields: Record<string, any> = {};
        const allowedKeys = ['vendor_id', 'quote_number', 'reference_number', 'issue_date', 'valid_until', 'lead_time', 'notes', 'pdf_url', 'status'];
        for (const key of allowedKeys) {
            if ((d as any)[key] !== undefined) {
                if (key === 'quote_number') {
                    updateFields[key] = (d as any)[key].toUpperCase();
                } else {
                    updateFields[key] = (d as any)[key];
                }
            }
        }

        // Check duplicate quote number if it is changing
        if (updateFields.quote_number && updateFields.quote_number !== existing[0].quote_number) {
            const [dup] = await conn.query<any[]>(
                'SELECT id FROM vendor_quotes WHERE organization_id = ? AND quote_number = ? AND id != ?',
                [orgId, updateFields.quote_number, req.params.id]
            );
            if (dup.length) {
                await conn.rollback();
                return res.status(400).json({ message: `Vendor quote '${updateFields.quote_number}' has already been uploaded.` });
            }
        }

        if (Object.keys(updateFields).length) {
            const setClauses = Object.keys(updateFields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE vendor_quotes SET ${setClauses} WHERE id = ? AND organization_id = ?`,
                [...Object.values(updateFields), req.params.id, orgId]);
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM vendor_quotes WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error updating vendor quote', err);
        return res.status(500).json({ message: 'Internal server error.' });
    } finally {
        conn.release();
    }
});

// ────────────────────────────────────────────────────────────────────────────────
// GOODS RECEIPT NOTES (GRN)
// ────────────────────────────────────────────────────────────────────────────────

// GET /api/purchases/grns
router.get('/grns', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT g.*, w.name as warehouse_name
             FROM goods_receipt_notes g
             JOIN warehouses w ON g.warehouse_id = w.id
             WHERE g.organization_id = ?
             ORDER BY g.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing GRNs', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/purchases/grns/:id
router.get('/grns/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [grns] = await pool.query<any[]>(
            `SELECT g.*, w.name as warehouse_name
             FROM goods_receipt_notes g
             JOIN warehouses w ON g.warehouse_id = w.id
             WHERE g.id = ? AND g.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!grns.length) return res.status(404).json({ message: 'GRN not found.' });

        const [items] = await pool.query<any[]>(
            `SELECT gli.*, wl.code as location_code, wl.name as location_name
             FROM grn_line_items gli
             LEFT JOIN warehouse_locations wl ON gli.warehouse_location_id = wl.id
             WHERE gli.grn_id = ? AND gli.organization_id = ?`,
            [req.params.id, orgId]
        );

        return res.json({ ...grns[0], line_items: items });
    } catch (err) {
        console.error('Error fetching GRN details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/purchases/grn (Consolidates POs, Increments shelf stock levels)
router.post('/grn', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = grnSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const grnNum = await getNextGRNSequence(orgId, conn);
        const grnId = uuidv4();

        // Fetch organization settings
        const [orgRows] = await conn.query<any[]>('SELECT purchase_stock_increment_trigger FROM organizations WHERE id = ?', [orgId]);
        const trigger = orgRows.length > 0 ? orgRows[0].purchase_stock_increment_trigger : 'grn';

        // 1. Insert GRN header
        await conn.query(
            `INSERT INTO goods_receipt_notes (id, organization_id, grn_number, receipt_date, status, warehouse_id, notes, created_by)
             VALUES (?, ?, ?, ?, 'Received', ?, ?, ?)`,
            [
                grnId,
                orgId,
                grnNum,
                d.receipt_date,
                d.warehouse_id,
                d.notes || null,
                req.user!.userId
            ]
        );

        // 2. Link POs mapping table
        for (const poId of d.purchase_order_ids) {
            await conn.query(
                `INSERT INTO grn_purchase_orders (grn_id, purchase_order_id) VALUES (?, ?)`,
                [grnId, poId]
            );
        }

        // 3. Process line items & validate quantity splits
        for (const line of d.line_items) {
            const [poLine] = await conn.query<any[]>(
                `SELECT quantity, description, unit_price
                 FROM purchase_order_line_items
                 WHERE id = ?`,
                [line.purchase_order_line_item_id]
            );

            if (!poLine.length) {
                await conn.rollback();
                return res.status(400).json({ message: `PO line item '${line.purchase_order_line_item_id}' not found.` });
            }

            const qtyOrdered = parseFloat(poLine[0].quantity) || 0;
            const [receivedData] = await conn.query<any[]>(
                `SELECT COALESCE(SUM(quantity_received), 0.00) as total_received
                 FROM grn_line_items
                 WHERE purchase_order_line_item_id = ? AND organization_id = ?`,
                [line.purchase_order_line_item_id, orgId]
            );

            const qtyAlreadyReceived = parseFloat(receivedData[0].total_received) || 0;
            const remainingQty = qtyOrdered - qtyAlreadyReceived;

            if (line.quantity_received > remainingQty) {
                await conn.rollback();
                return res.status(400).json({
                    message: `Over-receipt violation on item '${poLine[0].description}'. Ordered: ${qtyOrdered}, Received: ${qtyAlreadyReceived}, Remaining: ${remainingQty}, Requesting receipt: ${line.quantity_received}`
                });
            }

            // Assign spatial shelf location coordinate
            const locationId = line.warehouse_location_id || await getDefaultLocation(conn, orgId, d.warehouse_id);

            // Insert GRN line item
            await conn.query(
                `INSERT INTO grn_line_items (id, organization_id, grn_id, purchase_order_line_item_id, item_id, description, quantity_ordered, quantity_received, warehouse_location_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    grnId,
                    line.purchase_order_line_item_id,
                    line.item_id,
                    poLine[0].description,
                    qtyOrdered,
                    line.quantity_received,
                    locationId
                ]
            );

            // 4. Trigger stock increment if settings require it
            if (trigger === 'grn' || trigger === 'both') {
                // Increment shelf stock
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.warehouse_id,
                    locationId,
                    line.quantity_received,
                    'GRN Stock Inward',
                    grnId,
                    `Inward receipt via GRN #${grnNum} at shelf location`,
                    poLine[0].unit_price
                );
            }
        }

        // 5. Update Purchase Order statuses based on receipt fulfillment
        for (const poId of d.purchase_order_ids) {
            const [allPoLines] = await conn.query<any[]>(
                `SELECT id, quantity FROM purchase_order_line_items WHERE purchase_order_id = ?`,
                [poId]
            );

            let fullyReceived = true;
            for (const pol of allPoLines) {
                const ordQty = parseFloat(pol.quantity) || 0;
                const [recRow] = await conn.query<any[]>(
                    `SELECT COALESCE(SUM(quantity_received), 0.00) as received FROM grn_line_items WHERE purchase_order_line_item_id = ?`,
                    [pol.id]
                );
                const recQty = parseFloat(recRow[0].received) || 0;
                if (recQty < ordQty) {
                    fullyReceived = false;
                    break;
                }
            }

            if (fullyReceived) {
                await conn.query("UPDATE purchase_orders SET status = 'Completed' WHERE id = ?", [poId]);
            } else {
                await conn.query("UPDATE purchase_orders SET status = 'Partially Received' WHERE id = ?", [poId]);
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM goods_receipt_notes WHERE id = ?', [grnId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error creating Goods Receipt Note', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

// ────────────────────────────────────────────────────────────────────────────────
// PURCHASE INVOICES & PAYMENTS
// ────────────────────────────────────────────────────────────────────────────────

// GET /api/purchases/invoices
router.get('/invoices', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT pi.*, v.company_name AS vendor_name, u.name as creator_name
             FROM purchase_invoices pi
             JOIN vendors v ON pi.vendor_id = v.id
             LEFT JOIN users u ON pi.created_by = u.id
             WHERE pi.organization_id = ?
             ORDER BY pi.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing purchase invoices', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/purchases/invoices/:id
router.get('/invoices/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [invoices] = await pool.query<any[]>(
            `SELECT pi.*, v.company_name AS vendor_name, v.email as vendor_email, v.address as vendor_address
             FROM purchase_invoices pi
             JOIN vendors v ON pi.vendor_id = v.id
             WHERE pi.id = ? AND pi.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!invoices.length) return res.status(404).json({ message: 'Purchase Invoice not found.' });

        const [items] = await pool.query<any[]>(
            `SELECT * FROM purchase_invoice_line_items WHERE purchase_invoice_id = ? AND organization_id = ?`,
            [req.params.id, orgId]
        );

        const [payments] = await pool.query<any[]>(
            `SELECT * FROM vendor_payments WHERE purchase_invoice_id = ? AND organization_id = ? ORDER BY payment_date`,
            [req.params.id, orgId]
        );

        return res.json({ ...invoices[0], line_items: items, payments });
    } catch (err) {
        console.error('Error fetching purchase invoice details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/purchases/invoices (Records Supplier Bills, Linkable to multiple GRNs)
router.post('/invoices', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = purchaseInvoiceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const [orgRows] = await conn.query<any[]>('SELECT purchase_stock_increment_trigger FROM organizations WHERE id = ?', [orgId]);
        const trigger = orgRows.length > 0 ? orgRows[0].purchase_stock_increment_trigger : 'grn';

        const invId = uuidv4();

        // Calculate Totals
        let subtotal = 0;
        let taxAmount = 0;
        const computedLines = d.line_items.map(li => {
            const base = li.quantity * li.unit_price;
            const discount = li.is_discount_percent ? (base * (li.discount_amount / 100)) : li.discount_amount;
            const discountedBase = Math.max(0, base - discount);
            const tax = discountedBase * (li.tax_rate / 100);
            subtotal += discountedBase;
            taxAmount += tax;

            return {
                ...li,
                tax_amount: tax,
                line_total: discountedBase + tax
            };
        });

        let overallDiscount = d.is_discount_percent ? (subtotal * (d.discount_amount / 100)) : d.discount_amount;
        const total = subtotal + taxAmount - overallDiscount + d.shipping_charges + d.adjustment;

        // Insert header
        await conn.query(
            `INSERT INTO purchase_invoices (id, organization_id, vendor_id, invoice_number, reference_number, status, issue_date, due_date, subtotal, tax_amount, shipping_charges, adjustment, discount_amount, total, amount_paid, balance_due, notes, created_by)
             VALUES (?, ?, ?, ?, ?, 'Unpaid', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
            [
                invId,
                orgId,
                d.vendor_id,
                d.invoice_number.toUpperCase(),
                d.reference_number || null,
                d.issue_date,
                d.due_date || null,
                subtotal,
                taxAmount,
                d.shipping_charges,
                d.adjustment,
                d.discount_amount,
                total,
                total, // balance due is initially equal to total
                d.notes || null,
                req.user!.userId
            ]
        );

        // Insert mapping link to GRNs if provided
        if (d.grn_ids && d.grn_ids.length > 0) {
            for (const grnId of d.grn_ids) {
                await conn.query(
                    `INSERT INTO purchase_invoice_grns (purchase_invoice_id, grn_id) VALUES (?, ?)`,
                    [invId, grnId]
                );
            }
        }

        // Insert line items & conditionally increment stocks
        for (const li of computedLines) {
            await conn.query(
                `INSERT INTO purchase_invoice_line_items (id, organization_id, purchase_invoice_id, item_id, description, quantity, unit_price, tax_rate, tax_amount, line_total)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    invId,
                    li.item_id || null,
                    li.description,
                    li.quantity,
                    li.unit_price,
                    li.tax_rate,
                    li.tax_amount,
                    li.line_total
                ]
            );

            // Increment stock level ONLY if settings require it
            if (li.item_id && (trigger === 'invoice' || trigger === 'both')) {
                // If it is standalone (not linked to a GRN)
                const isLinkedToGRN = d.grn_ids && d.grn_ids.length > 0;
                if (!isLinkedToGRN || trigger === 'both') {
                    // Handle batch insertion
                    let batchId: string | undefined = undefined;
                    if (li.batch_number && li.expiry_date) {
                        // Check if batch exists
                        const [existingBatch] = await conn.query<any[]>(
                            'SELECT id FROM inventory_batches WHERE organization_id = ? AND item_id = ? AND batch_number = ?',
                            [orgId, li.item_id, li.batch_number]
                        );
                        if (existingBatch.length > 0) {
                            batchId = existingBatch[0].id;
                        } else {
                            batchId = uuidv4();
                            await conn.query(
                                `INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity)
                                 VALUES (?, ?, ?, ?, ?, 0)`, // qty 0 because adjustStock will increment it
                                [batchId, orgId, li.item_id, li.batch_number, li.expiry_date]
                            );
                        }
                    }

                    // Fetch default warehouse & shelf location
                    const [whRows] = await conn.query<any[]>('SELECT id FROM warehouses WHERE organization_id = ? AND is_active = TRUE LIMIT 1', [orgId]);
                    if (whRows.length > 0) {
                        const warehouseId = whRows[0].id;
                        const locationId = await getDefaultLocation(conn, orgId, warehouseId);
                        await adjustStock(
                            conn,
                            orgId,
                            li.item_id,
                            warehouseId,
                            locationId,
                            li.quantity,
                            'Purchase Invoice',
                            invId,
                            `Supplier billing entry via Bill #${d.invoice_number.toUpperCase()}`,
                            li.unit_price,
                            batchId
                        );
                    }
                }
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM purchase_invoices WHERE id = ?', [invId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error creating purchase invoice', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

// GET /api/purchases/invoices/next-number
router.get('/invoices/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_pinv_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        const next = (rows[0]?.last_pinv_seq || 0) + 1;
        return res.json({ nextNumber: `PINV-${String(next).padStart(4, '0')}` });
    } catch (err) {
        console.error('Error fetching next purchase invoice number', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// PUT /api/purchases/invoices/:id
router.put('/invoices/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT * FROM purchase_invoices WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Purchase Invoice not found.' });

    const parsed = purchaseInvoiceSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        if (d.line_items && d.line_items.length > 0) {
            let subtotal = 0;
            let taxAmount = 0;
            const computedLines = d.line_items.map(li => {
                const base = li.quantity * li.unit_price;
                const discount = li.is_discount_percent ? (base * (li.discount_amount / 100)) : li.discount_amount;
                const discountedBase = Math.max(0, base - discount);
                const tax = discountedBase * (li.tax_rate / 100);
                subtotal += discountedBase;
                taxAmount += tax;

                return {
                    ...li,
                    tax_amount: tax,
                    line_total: discountedBase + tax
                };
            });

            const discountAmount = d.discount_amount ?? existing[0].discount_amount;
            const isDiscountPercent = d.is_discount_percent ?? existing[0].is_discount_percent;
            const shippingCharges = d.shipping_charges ?? existing[0].shipping_charges;
            const adjustment = d.adjustment ?? existing[0].adjustment;

            let overallDiscount = isDiscountPercent ? (subtotal * (discountAmount / 100)) : discountAmount;
            const total = subtotal + taxAmount - overallDiscount + shippingCharges + adjustment;

            await conn.query('DELETE FROM purchase_invoice_line_items WHERE purchase_invoice_id = ? AND organization_id = ?', [req.params.id, orgId]);
            for (const li of computedLines) {
                await conn.query(
                    `INSERT INTO purchase_invoice_line_items (id, organization_id, purchase_invoice_id, item_id, description, quantity, unit_price, tax_rate, tax_amount, line_total)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        uuidv4(),
                        orgId,
                        req.params.id,
                        li.item_id || null,
                        li.description,
                        li.quantity,
                        li.unit_price,
                        li.tax_rate,
                        li.tax_amount,
                        li.line_total
                    ]
                );
            }

            const balanceDue = total - parseFloat(existing[0].amount_paid);
            let status = 'Unpaid';
            if (balanceDue <= 0) {
                status = 'Paid';
            } else if (parseFloat(existing[0].amount_paid) > 0) {
                status = 'Partially Paid';
            }

            await conn.query(
                `UPDATE purchase_invoices 
                 SET subtotal = ?, tax_amount = ?, shipping_charges = ?, adjustment = ?, discount_amount = ?, total = ?, balance_due = ?, status = ?
                 WHERE id = ? AND organization_id = ?`,
                [subtotal, taxAmount, shippingCharges, adjustment, discountAmount, total, balanceDue, status, req.params.id, orgId]
            );
        }

        const simpleFields: Record<string, any> = {};
        const allowed = ['vendor_id', 'invoice_number', 'reference_number', 'issue_date', 'due_date', 'notes'];
        for (const key of allowed) {
            if ((d as any)[key] !== undefined) {
                if (key === 'invoice_number') {
                    simpleFields[key] = (d as any)[key].toUpperCase();
                } else {
                    simpleFields[key] = (d as any)[key];
                }
            }
        }

        if (Object.keys(simpleFields).length) {
            const setClauses = Object.keys(simpleFields).map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(`UPDATE purchase_invoices SET ${setClauses} WHERE id = ? AND organization_id = ?`, [...Object.values(simpleFields), req.params.id, orgId]);
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM purchase_invoices WHERE id = ?', [req.params.id]);
        return res.json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error updating purchase invoice', err);
        return res.status(500).json({ message: 'Internal server error updating purchase invoice.', error: err.message });
    } finally {
        conn.release();
    }
});

// GET /api/purchases/payments (Lists all disbursed payments to suppliers)
router.get('/payments', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT vp.*, v.company_name AS vendor_name, pi.invoice_number AS purchase_invoice_number, v.id AS vendor_id
             FROM vendor_payments vp
             JOIN purchase_invoices pi ON vp.purchase_invoice_id = pi.id
             JOIN vendors v ON pi.vendor_id = v.id
             WHERE vp.organization_id = ?
             ORDER BY vp.payment_date DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing vendor payments', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/purchases/payments (Disburse payment to suppliers against Purchase Invoice)
router.post('/payments', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = vendorPaymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch Purchase Invoice to verify and get totals
        const [invoices] = await conn.query<any[]>('SELECT * FROM purchase_invoices WHERE id = ? AND organization_id = ?', [d.purchase_invoice_id, orgId]);
        if (!invoices.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Purchase Invoice not found.' });
        }

        const inv = invoices[0];
        const currentPaid = parseFloat(inv.amount_paid) || 0;
        const currentBalance = parseFloat(inv.balance_due) || 0;

        if (d.amount > currentBalance) {
            await conn.rollback();
            return res.status(400).json({ message: `Overpayment violation. Max allowable payment: ${currentBalance.toFixed(2)}, requesting: ${d.amount.toFixed(2)}` });
        }

        const newPaid = currentPaid + d.amount;
        const newBalance = Math.max(0, currentBalance - d.amount);

        let status = 'Partially Paid';
        if (newBalance === 0) {
            status = 'Paid';
        }

        // 2. Insert Payment Voucher
        const paymentId = uuidv4();
        await conn.query(
            `INSERT INTO vendor_payments (id, organization_id, purchase_invoice_id, amount, payment_date, payment_method, reference, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                paymentId,
                orgId,
                d.purchase_invoice_id,
                d.amount,
                d.payment_date,
                d.payment_method,
                d.reference || null,
                d.notes || null,
                req.user!.userId
            ]
        );

        // 3. Update Purchase Invoice
        await conn.query(
            `UPDATE purchase_invoices 
             SET amount_paid = ?, balance_due = ?, status = ?
             WHERE id = ?`,
            [newPaid, newBalance, status, d.purchase_invoice_id]
        );

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM vendor_payments WHERE id = ?', [paymentId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error disbursing supplier payment', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});



export default router;
