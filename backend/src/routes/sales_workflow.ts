import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { adjustStock, getDefaultLocation } from '../utils/stockHelper';
import { resolveAndValidateBatches } from '../services/batchService';

const router = Router();

const orderLineSchema = z.object({
    item_id: z.string().optional().nullable(),
    description: z.string().min(1),
    quantity: z.number().positive(),
    unit_price: z.number().min(0),
    discount_amount: z.number().min(0).default(0),
    is_discount_percent: z.boolean().default(false),
    tax_rate: z.number().min(0).max(100).default(0),
});

const salesOrderSchema = z.object({
    customer_id: z.string().min(1),
    quote_id: z.string().optional().nullable(),
    reference_number: z.string().optional().nullable(),
    salesperson_id: z.string().optional().nullable(),
    project_id: z.string().optional().nullable(),
    subject: z.string().optional().nullable(),
    issue_date: z.string().min(1),
    delivery_date: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    status: z.enum(['Draft', 'Approved']).default('Approved'),
    line_items: z.array(orderLineSchema).min(1),
});

const deliveryNoteLineSchema = z.object({
    sales_order_line_item_id: z.string().min(1),
    item_id: z.string().min(1),
    quantity_shipped: z.number().positive(),
    warehouse_location_id: z.string().optional().nullable(),
    batch_id: z.string().optional().nullable(),
});

const deliveryNoteSchema = z.object({
    sales_order_id: z.string().min(1),
    delivery_date: z.string().min(1),
    warehouse_id: z.string().min(1),
    notes: z.string().optional().nullable(),
    line_items: z.array(deliveryNoteLineSchema).min(1),
});

// Helper sequence numbers
async function getNextSOSequence(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_so_seq = last_so_seq + 1 WHERE organization_id = ?', [orgId]);
    const [rows] = await conn.query('SELECT last_so_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(rows[0].last_so_seq).padStart(4, '0');
    return `SO-${seq}`;
}

async function getNextDNSequence(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_dn_seq = last_dn_seq + 1 WHERE organization_id = ?', [orgId]);
    const [rows] = await conn.query('SELECT last_dn_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(rows[0].last_dn_seq).padStart(4, '0');
    return `DN-${seq}`;
}

async function getNextInvoiceNumber(orgId: string, conn: any): Promise<string> {
    await conn.query('UPDATE invoice_sequences SET last_invoice_seq = last_invoice_seq + 1 WHERE organization_id = ?', [orgId]);
    const [rows] = await conn.query(
        'SELECT last_invoice_seq, o.invoice_prefix FROM invoice_sequences s JOIN organizations o ON o.id = s.organization_id WHERE s.organization_id = ?',
        [orgId]
    );
    const prefix = rows[0].invoice_prefix || 'INV';
    const seq = String(rows[0].last_invoice_seq).padStart(4, '0');
    return `${prefix}-${seq}`;
}

// ────────────────────────────────────────────────────────────────────────────────
// SALES ORDERS
// ────────────────────────────────────────────────────────────────────────────────

// GET /api/sales/next-number
router.get('/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_so_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        const nextSeq = rows.length > 0 ? (rows[0].last_so_seq + 1) : 1;
        const nextNumber = `SO-${String(nextSeq).padStart(4, '0')}`;
        return res.json({ nextNumber });
    } catch (err) {
        console.error('Error fetching next SO number', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/sales/orders
router.get('/orders', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT o.*, c.display_name AS customer_name, q.quote_number
             FROM sales_orders o
             JOIN customers c ON o.customer_id = c.id
             LEFT JOIN quotes q ON o.quote_id = q.id
             WHERE o.organization_id = ?
             ORDER BY o.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching sales orders', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/sales/orders/:id
router.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [orders] = await pool.query<any[]>(
            `SELECT o.*, c.display_name AS customer_name, c.email AS customer_email,
                    c.address_line1 AS customer_address, c.city AS customer_city, c.country AS customer_country
             FROM sales_orders o
             JOIN customers c ON o.customer_id = c.id
             WHERE o.id = ? AND o.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!orders.length) return res.status(404).json({ message: 'Sales Order not found.' });

        const [items] = await pool.query<any[]>(
            `SELECT li.*, 
                    COALESCE((SELECT SUM(quantity_shipped) FROM delivery_note_line_items WHERE sales_order_line_item_id = li.id), 0.00) as quantity_shipped
             FROM sales_order_line_items li
             WHERE li.sales_order_id = ? AND li.organization_id = ?
             ORDER BY li.sort_order`,
            [req.params.id, orgId]
        );

        return res.json({ ...orders[0], line_items: items });
    } catch (err) {
        console.error('Error fetching sales order details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/sales/orders (Quotation conversion / direct creation)
router.post('/orders', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = salesOrderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const soNum = await getNextSOSequence(orgId, conn);
        const soId = uuidv4();

        // Calculate Totals
        let subtotal = 0;
        let taxAmount = 0;
        const lineItemsComputed = d.line_items.map((li, idx) => {
            const base = li.quantity * li.unit_price;
            const discount = li.is_discount_percent ? (base * (li.discount_amount / 100)) : li.discount_amount;
            const discountedBase = Math.max(0, base - discount);
            const tax = discountedBase * (li.tax_rate / 100);
            subtotal += discountedBase;
            taxAmount += tax;

            return {
                ...li,
                tax_amount: tax,
                line_total: discountedBase + tax,
                sort_order: idx
            };
        });

        const total = subtotal + taxAmount;

        const soStatus = d.status || 'Approved';

        // Insert header
        await conn.query(
            `INSERT INTO sales_orders (id, organization_id, customer_id, quote_id, order_number, reference_number, salesperson_id, project_id, subject, status, issue_date, delivery_date, subtotal, tax_amount, total, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                soId,
                orgId,
                d.customer_id,
                d.quote_id || null,
                soNum,
                d.reference_number || null,
                d.salesperson_id || null,
                d.project_id || null,
                d.subject || null,
                soStatus,
                d.issue_date,
                d.delivery_date || null,
                subtotal,
                taxAmount,
                total,
                d.notes || null,
                req.user!.userId
            ]
        );

        // Insert lines
        for (const li of lineItemsComputed) {
            await conn.query(
                `INSERT INTO sales_order_line_items (id, organization_id, sales_order_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_rate, tax_amount, line_total, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    soId,
                    li.item_id || null,
                    li.description,
                    li.quantity,
                    li.unit_price,
                    li.discount_amount,
                    li.is_discount_percent,
                    li.tax_rate,
                    li.tax_amount,
                    li.line_total,
                    li.sort_order
                ]
            );
        }

        // If converted from quote, mark quote status as 'Completed'
        if (d.quote_id) {
            await conn.query(
                "UPDATE quotes SET status = 'Completed' WHERE id = ? AND organization_id = ?",
                [d.quote_id, orgId]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM sales_orders WHERE id = ?', [soId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating sales order', err);
        return res.status(500).json({ message: 'Internal server error.' });
    } finally {
        conn.release();
    }
});

// PUT /api/sales/orders/:id/approve
router.put('/orders/:id/approve', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [orders] = await pool.query<any[]>('SELECT * FROM sales_orders WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!orders.length) return res.status(404).json({ message: 'Sales Order not found.' });
        if (orders[0].status !== 'Draft') return res.status(400).json({ message: 'Only Draft orders can be approved.' });

        await pool.query("UPDATE sales_orders SET status = 'Approved' WHERE id = ? AND organization_id = ?", [req.params.id, orgId]);
        const [updated] = await pool.query<any[]>('SELECT * FROM sales_orders WHERE id = ?', [req.params.id]);
        return res.json(updated[0]);
    } catch (err) {
        console.error('Error approving sales order', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/sales/orders/:id/convert-to-invoice
// Directly converts a Sales Order into a Sales Invoice
// Optional: ?create_delivery_note=true to auto-create a delivery note as well
router.post('/orders/:id/convert-to-invoice', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const createDN = req.body.create_delivery_note === true;
    const warehouseId = req.body.warehouse_id || null;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch SO + line items
        const [orders] = await conn.query<any[]>('SELECT * FROM sales_orders WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!orders.length) { await conn.rollback(); return res.status(404).json({ message: 'Sales Order not found.' }); }
        const so = orders[0];
        if (so.status === 'Draft') { await conn.rollback(); return res.status(400).json({ message: 'Cannot convert a Draft order. Please approve it first.' }); }

        const [soLines] = await conn.query<any[]>(
            'SELECT * FROM sales_order_line_items WHERE sales_order_id = ? AND organization_id = ? ORDER BY sort_order',
            [req.params.id, orgId]
        );

        if (!soLines.length) { await conn.rollback(); return res.status(400).json({ message: 'Sales Order has no line items.' }); }

        // 2. Generate invoice
        const invoiceId = uuidv4();
        const invoiceNumber = await getNextInvoiceNumber(orgId, conn);

        let subtotal = 0;
        let taxAmount = 0;
        const invoiceLines = soLines.map((li: any, idx: number) => {
            const base = parseFloat(li.quantity) * parseFloat(li.unit_price);
            const discount = li.is_discount_percent ? (base * (parseFloat(li.discount_amount) / 100)) : parseFloat(li.discount_amount);
            const discountedBase = Math.max(0, base - discount);
            const tax = discountedBase * (parseFloat(li.tax_rate) / 100);
            subtotal += discountedBase;
            taxAmount += tax;
            return {
                item_id: li.item_id,
                description: li.description,
                quantity: parseFloat(li.quantity),
                unit_price: parseFloat(li.unit_price),
                discount_amount: parseFloat(li.discount_amount),
                is_discount_percent: li.is_discount_percent,
                tax_rate: parseFloat(li.tax_rate),
                tax_amount: tax,
                line_total: discountedBase + tax,
                sort_order: idx
            };
        });
        const total = subtotal + taxAmount;

        // 3. Insert Invoice header
        await conn.query(
            `INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes, created_by, is_active, salesperson_id)
             VALUES (?, ?, ?, ?, 'Unpaid', CURDATE(), DATE_ADD(CURDATE(), INTERVAL 30 DAY), ?, ?, ?, 0, ?, ?, ?, TRUE, ?)`,
            [
                invoiceId, orgId, so.customer_id, invoiceNumber,
                subtotal, taxAmount, total, total,
                so.notes || `Invoiced from Sales Order ${so.order_number}`,
                req.user!.userId, so.salesperson_id || null
            ]
        );

        // 4. Insert invoice line items
        for (const li of invoiceLines) {
            await conn.query(
                `INSERT INTO invoice_line_items (id, organization_id, invoice_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_amount, line_total, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [uuidv4(), orgId, invoiceId, li.item_id || null, li.description, li.quantity, li.unit_price, li.discount_amount, li.is_discount_percent, li.tax_amount, li.line_total, li.sort_order]
            );
        }

        // 5. Optionally auto-create delivery note
        let deliveryNoteId: string | null = null;
        if (createDN && warehouseId) {
            deliveryNoteId = uuidv4();
            const dnNum = await getNextDNSequence(orgId, conn);

            await conn.query(
                `INSERT INTO delivery_notes (id, organization_id, sales_order_id, delivery_number, delivery_date, status, warehouse_id, notes, created_by)
                 VALUES (?, ?, ?, ?, CURDATE(), 'Dispatched', ?, ?, ?)`,
                [deliveryNoteId, orgId, req.params.id, dnNum, warehouseId, `Auto-created from invoice ${invoiceNumber}`, req.user!.userId]
            );

            // Insert DN line items from SO line items
            for (const soLine of soLines) {
                const locationId = await getDefaultLocation(conn, orgId, warehouseId);
                await conn.query(
                    `INSERT INTO delivery_note_line_items (id, organization_id, delivery_note_id, sales_order_line_item_id, item_id, description, quantity_ordered, quantity_shipped, warehouse_location_id)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [uuidv4(), orgId, deliveryNoteId, soLine.id, soLine.item_id, soLine.description, parseFloat(soLine.quantity), parseFloat(soLine.quantity), locationId]
                );
            }

            // Link DN to invoice
            await conn.query('INSERT INTO invoice_delivery_notes (invoice_id, delivery_note_id) VALUES (?, ?)', [invoiceId, deliveryNoteId]);
        }

        // 6. Update SO status to 'Invoiced'
        await conn.query("UPDATE sales_orders SET status = 'Invoiced' WHERE id = ?", [req.params.id]);

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
        return res.status(201).json({ invoice: rows[0], delivery_note_id: deliveryNoteId });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error converting SO to invoice', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

// ────────────────────────────────────────────────────────────────────────────────
// DELIVERY NOTES
// ────────────────────────────────────────────────────────────────────────────────
// GET /api/sales/delivery-notes/next-number
router.get('/delivery-notes/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_dn_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        const nextSeq = rows.length > 0 ? (rows[0].last_dn_seq + 1) : 1;
        const nextNumber = `DN-${String(nextSeq).padStart(4, '0')}`;
        return res.json({ nextNumber });
    } catch (err) {
        console.error('Error fetching next DN number', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/sales/delivery-notes
router.get('/delivery-notes', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT dn.*, so.order_number, c.display_name AS customer_name, w.name as warehouse_name
             FROM delivery_notes dn
             JOIN sales_orders so ON dn.sales_order_id = so.id
             JOIN customers c ON so.customer_id = c.id
             JOIN warehouses w ON dn.warehouse_id = w.id
             WHERE dn.organization_id = ?
             ORDER BY dn.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing delivery notes', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/sales/delivery-notes/:id
router.get('/delivery-notes/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [dns] = await pool.query<any[]>(
            `SELECT dn.*, so.order_number, c.display_name AS customer_name, w.name as warehouse_name
             FROM delivery_notes dn
             JOIN sales_orders so ON dn.sales_order_id = so.id
             JOIN customers c ON so.customer_id = c.id
             JOIN warehouses w ON dn.warehouse_id = w.id
             WHERE dn.id = ? AND dn.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!dns.length) return res.status(404).json({ message: 'Delivery Note not found.' });

        const [items] = await pool.query<any[]>(
            `SELECT dli.*, wl.code as location_code, wl.name as location_name
             FROM delivery_note_line_items dli
             LEFT JOIN warehouse_locations wl ON dli.warehouse_location_id = wl.id
             WHERE dli.delivery_note_id = ? AND dli.organization_id = ?`,
            [req.params.id, orgId]
        );

        return res.json({ ...dns[0], line_items: items });
    } catch (err) {
        console.error('Error fetching delivery note details', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/sales/delivery-notes (Dispatches warehouse stock from shelves)
router.post('/delivery-notes', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = deliveryNoteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch sales order
        const [orders] = await conn.query<any[]>('SELECT * FROM sales_orders WHERE id = ? AND organization_id = ?', [d.sales_order_id, orgId]);
        if (!orders.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Sales order not found.' });
        }

        const dnNum = await getNextDNSequence(orgId, conn);
        const dnId = uuidv4();

        // Fetch organization settings
        const [orgRows] = await conn.query<any[]>('SELECT sales_stock_decrement_trigger FROM organizations WHERE id = ?', [orgId]);
        const trigger = orgRows.length > 0 ? orgRows[0].sales_stock_decrement_trigger : 'delivery_note';

        // 2. Insert Delivery Note header
        await conn.query(
            `INSERT INTO delivery_notes (id, organization_id, sales_order_id, delivery_number, delivery_date, status, warehouse_id, notes, created_by)
             VALUES (?, ?, ?, ?, ?, 'Dispatched', ?, ?, ?)`,
            [
                dnId,
                orgId,
                d.sales_order_id,
                dnNum,
                d.delivery_date,
                d.warehouse_id,
                d.notes || null,
                req.user!.userId
            ]
        );

        // 3. Process line items & validate splits
        for (const line of d.line_items) {
            // Get original order quantity and already shipped quantity
            const [soLine] = await conn.query<any[]>(
                `SELECT quantity, description, unit_price
                 FROM sales_order_line_items
                 WHERE id = ? AND sales_order_id = ?`,
                [line.sales_order_line_item_id, d.sales_order_id]
            );

            if (!soLine.length) {
                await conn.rollback();
                return res.status(400).json({ message: `Sales order line item '${line.sales_order_line_item_id}' not found.` });
            }

            const qtyOrdered = parseFloat(soLine[0].quantity) || 0;
            const [shippedData] = await conn.query<any[]>(
                `SELECT COALESCE(SUM(quantity_shipped), 0.00) as total_shipped
                 FROM delivery_note_line_items
                 WHERE sales_order_line_item_id = ? AND organization_id = ?`,
                [line.sales_order_line_item_id, orgId]
            );

            const qtyAlreadyShipped = parseFloat(shippedData[0].total_shipped) || 0;
            const remainingQty = qtyOrdered - qtyAlreadyShipped;

            if (line.quantity_shipped > remainingQty) {
                await conn.rollback();
                return res.status(400).json({
                    message: `Over-shipping violation on item '${soLine[0].description}'. Ordered: ${qtyOrdered}, Shipped: ${qtyAlreadyShipped}, Remaining: ${remainingQty}, Requesting shipment: ${line.quantity_shipped}`
                });
            }

            // Assign spatial shelf location coordinate
            const locationId = line.warehouse_location_id || await getDefaultLocation(conn, orgId, d.warehouse_id);

            // Insert Delivery Note Line
            await conn.query(
                `INSERT INTO delivery_note_line_items (id, organization_id, delivery_note_id, sales_order_line_item_id, item_id, description, quantity_ordered, quantity_shipped, warehouse_location_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    dnId,
                    line.sales_order_line_item_id,
                    line.item_id,
                    soLine[0].description,
                    qtyOrdered,
                    line.quantity_shipped,
                    locationId
                ]
            );

            // 4. Trigger stock deduction if settings require it
            if (trigger === 'delivery_note' || trigger === 'both') {
                // Batch Policy Enforcement
                const resolvedBatches = await resolveAndValidateBatches(conn, orgId, [{
                    item_id: line.item_id,
                    description: soLine[0].description,
                    requested_quantity: line.quantity_shipped,
                    batch_id: line.batch_id
                }]);

                for (const batch of resolvedBatches) {
                    // Deduct stock from specific shelf and batch
                    await adjustStock(
                        conn,
                        orgId,
                        line.item_id,
                        d.warehouse_id,
                        locationId,
                        -batch.quantity_deducted,
                        'Delivery Note Dispatch',
                        dnId,
                        `Shipped via DN #${dnNum} from shelf location (Batch: ${batch.batch_id})`,
                        soLine[0].unit_price,
                        batch.batch_id
                    );
                }
            }
        }

        // 5. Update Sales Order status if fully shipped
        const [allSoLines] = await conn.query<any[]>(
            `SELECT id, quantity FROM sales_order_line_items WHERE sales_order_id = ?`,
            [d.sales_order_id]
        );

        let fullyShipped = true;
        for (const sol of allSoLines) {
            const ordQty = parseFloat(sol.quantity) || 0;
            const [shRow] = await conn.query<any[]>(
                `SELECT COALESCE(SUM(quantity_shipped), 0.00) as shipped FROM delivery_note_line_items WHERE sales_order_line_item_id = ?`,
                [sol.id]
            );
            const shipQty = parseFloat(shRow[0].shipped) || 0;
            if (shipQty < ordQty) {
                fullyShipped = false;
                break;
            }
        }

        if (fullyShipped) {
            await conn.query("UPDATE sales_orders SET status = 'Completed' WHERE id = ?", [d.sales_order_id]);
        } else {
            await conn.query("UPDATE sales_orders SET status = 'Dispatched' WHERE id = ?", [d.sales_order_id]);
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM delivery_notes WHERE id = ?', [dnId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error creating delivery note', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

// ────────────────────────────────────────────────────────────────────────────────
// SALES INVOICE LINKAGE
// ────────────────────────────────────────────────────────────────────────────────

// POST /api/sales/invoices (Generate invoice by consolidating multiple Delivery Notes)
router.post('/invoices', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        delivery_note_ids: z.array(z.string()).min(1),
        notes: z.string().optional().nullable(),
        due_date: z.string().optional().nullable(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const { delivery_note_ids, notes, due_date } = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch and consolidate Delivery Note Lines
        const [dnLines] = await conn.query<any[]>(
            `SELECT dli.*, dn.warehouse_id, so.customer_id, so.salesperson_id, soli.unit_price, soli.discount_amount, soli.is_discount_percent, soli.tax_rate
             FROM delivery_note_line_items dli
             JOIN delivery_notes dn ON dli.delivery_note_id = dn.id
             JOIN sales_orders so ON dn.sales_order_id = so.id
             JOIN sales_order_line_items soli ON dli.sales_order_line_item_id = soli.id
             WHERE dli.delivery_note_id IN (?) AND dli.organization_id = ?`,
            [delivery_note_ids, orgId]
        );

        if (!dnLines.length) {
            await conn.rollback();
            return res.status(400).json({ message: 'No line items found for the selected delivery notes.' });
        }

        // Verify all belong to same customer
        const customerId = dnLines[0].customer_id;
        const warehouseId = dnLines[0].warehouse_id;
        const salespersonId = dnLines[0].salesperson_id;

        for (const ln of dnLines) {
            if (ln.customer_id !== customerId) {
                await conn.rollback();
                return res.status(400).json({ message: 'All selected delivery notes must belong to the same customer.' });
            }
        }

        const invoiceId = uuidv4();
        const invoiceNumber = await getNextInvoiceNumber(orgId, conn);

        // Fetch organization settings
        const [orgRows] = await conn.query<any[]>('SELECT sales_stock_decrement_trigger FROM organizations WHERE id = ?', [orgId]);
        const trigger = orgRows.length > 0 ? orgRows[0].sales_stock_decrement_trigger : 'delivery_note';

        // Calculate consolidated totals
        let subtotal = 0;
        let taxAmount = 0;
        const invoiceLines = [];

        // Consolidate identical items
        const consolidatedMap = new Map<string, {
            item_id: string | null;
            description: string;
            quantity: number;
            unit_price: number;
            discount_amount: number;
            is_discount_percent: boolean;
            tax_rate: number;
        }>();

        for (const line of dnLines) {
            const key = `${line.item_id || 'no-item'}-${line.unit_price}-${line.discount_amount}-${line.is_discount_percent}-${line.tax_rate}`;
            const existing = consolidatedMap.get(key);
            const shippedQty = parseFloat(line.quantity_shipped) || 0;

            if (existing) {
                existing.quantity += shippedQty;
            } else {
                consolidatedMap.set(key, {
                    item_id: line.item_id,
                    description: line.description,
                    quantity: shippedQty,
                    unit_price: parseFloat(line.unit_price) || 0,
                    discount_amount: parseFloat(line.discount_amount) || 0,
                    is_discount_percent: !!line.is_discount_percent,
                    tax_rate: parseFloat(line.tax_rate) || 0
                });
            }
        }

        let idx = 0;
        for (const [_, item] of consolidatedMap.entries()) {
            const base = item.quantity * item.unit_price;
            const discount = item.is_discount_percent ? (base * (item.discount_amount / 100)) : item.discount_amount;
            const discountedBase = Math.max(0, base - discount);
            const tax = discountedBase * (item.tax_rate / 100);
            subtotal += discountedBase;
            taxAmount += tax;

            invoiceLines.push({
                ...item,
                tax_amount: tax,
                line_total: discountedBase + tax,
                sort_order: idx++
            });
        }

        const total = subtotal + taxAmount;

        // 2. Insert Invoice header
        await conn.query(
            `INSERT INTO invoices (id, organization_id, customer_id, invoice_number, status, issue_date, due_date, subtotal, tax_amount, total, amount_paid, balance_due, notes, created_by, is_active, salesperson_id)
             VALUES (?, ?, ?, ?, 'Unpaid', CURDATE(), ?, ?, ?, ?, 0, ?, ?, ?, TRUE, ?)`,
            [
                invoiceId,
                orgId,
                customerId,
                invoiceNumber,
                due_date || null,
                subtotal,
                taxAmount,
                total,
                total,
                notes || `Invoiced against Delivery Notes: ${delivery_note_ids.join(', ')}`,
                req.user!.userId,
                salespersonId || null
            ]
        );

        // 3. Link Delivery Notes mapping table
        for (const dnId of delivery_note_ids) {
            await conn.query(
                `INSERT INTO invoice_delivery_notes (invoice_id, delivery_note_id) VALUES (?, ?)`,
                [invoiceId, dnId]
            );
        }

        // 4. Create invoice lines & apply conditional stock effects if trigger is 'invoice' or 'both'
        for (const li of invoiceLines) {
            await conn.query(
                `INSERT INTO invoice_line_items (id, organization_id, invoice_id, item_id, description, quantity, unit_price, discount_amount, is_discount_percent, tax_amount, line_total, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    uuidv4(),
                    orgId,
                    invoiceId,
                    li.item_id || null,
                    li.description,
                    li.quantity,
                    li.unit_price,
                    li.discount_amount,
                    li.is_discount_percent,
                    li.tax_amount,
                    li.line_total,
                    li.sort_order
                ]
            );

            // Trigger stock deduction ONLY if trigger is Invoice/Both
            if (li.item_id && (trigger === 'invoice' || trigger === 'both')) {
                const locationId = await getDefaultLocation(conn, orgId, warehouseId);
                const resolvedBatches = await resolveAndValidateBatches(conn, orgId, [{
                    item_id: li.item_id,
                    description: li.description,
                    requested_quantity: li.quantity,
                    batch_id: (li as any).batch_id // Need to be passed if MANUAL, but usually not present in consolidation unless added to payload
                }]);

                for (const batch of resolvedBatches) {
                    await adjustStock(
                        conn,
                        orgId,
                        li.item_id,
                        warehouseId,
                        locationId,
                        -batch.quantity_deducted,
                        'Sales Invoice',
                        invoiceId,
                        `Billed via Invoice #${invoiceNumber} (Batch: ${batch.batch_id})`,
                        li.unit_price,
                        batch.batch_id
                    );
                }
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
        return res.status(201).json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error consolidating delivery notes to invoice', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

export default router;
