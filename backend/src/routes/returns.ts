import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { adjustStock, getDefaultLocation } from '../utils/stockHelper';

const router = Router();

const returnLineSchema = z.object({
    item_id: z.string().min(1),
    description: z.string().min(1),
    quantity: z.number().positive(),
    unit_price: z.number().nonnegative(),
    warehouse_location_id: z.string().optional().nullable(),
});

const salesReturnSchema = z.object({
    customer_id: z.string().min(1),
    invoice_id: z.string().optional().nullable(),
    return_date: z.string().min(1),
    refund_amount: z.number().default(0),
    notes: z.string().optional().nullable(),
    warehouse_id: z.string().min(1), // warehouse receiving the returned items
    affect_inventory: z.boolean().default(true),
    line_items: z.array(returnLineSchema).min(1),
});

const purchaseReturnSchema = z.object({
    vendor_id: z.string().min(1),
    purchase_order_id: z.string().optional().nullable(),
    return_date: z.string().min(1),
    refund_amount: z.number().default(0),
    notes: z.string().optional().nullable(),
    warehouse_id: z.string().min(1), // warehouse shipping back the returned items
    affect_inventory: z.boolean().default(true),
    line_items: z.array(returnLineSchema).min(1),
});

const allocateSchema = z.object({
    allocations: z.array(z.object({
        invoice_id: z.string().min(1),
        amount: z.number().positive(),
    })).min(1),
});

// Helper for sequence counter auto-generation
async function getNextReturnNumber(orgId: string, type: 'sales' | 'purchase', conn: any): Promise<string> {
    const field = type === 'sales' ? 'last_sales_return_seq' : 'last_purchase_return_seq';
    const prefix = type === 'sales' ? 'SR' : 'PR';

    const [rows] = await conn.query(`SELECT ${field} FROM invoice_sequences WHERE organization_id = ?`, [orgId]);
    if (!rows.length) {
        await conn.query(`INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq, last_po_seq, last_sales_return_seq, last_purchase_return_seq, last_transfer_seq) VALUES (?, 0, 0, 0, 0, ${type === 'sales' ? 1 : 0}, ${type === 'purchase' ? 1 : 0}, 0)`, [orgId]);
        return `${prefix}-0001`;
    }
    
    await conn.query(`UPDATE invoice_sequences SET ${field} = ${field} + 1 WHERE organization_id = ?`, [orgId]);
    const [updatedRows] = await conn.query(`SELECT ${field} FROM invoice_sequences WHERE organization_id = ?`, [orgId]);
    const seq = String(updatedRows[0][field]).padStart(4, '0');
    return `${prefix}-${seq}`;
}

// GET /api/returns/sales
router.get('/sales', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT r.*, c.display_name as customer_name, u.name as creator_name
             FROM sales_returns r
             JOIN customers c ON r.customer_id = c.id
             LEFT JOIN users u ON r.created_by = u.id
             WHERE r.organization_id = ?
             ORDER BY r.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching sales returns', err);
        return res.status(500).json({ message: 'Internal server error listing sales returns.' });
    }
});

// GET /api/returns/sales/:id
router.get('/sales/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const returnId = req.params.id;
    try {
        const [returns] = await pool.query<any[]>(
            `SELECT r.*, c.display_name AS customer_name, c.email AS customer_email,
                c.address_line1 AS customer_address, c.city AS customer_city, c.country AS customer_country,
                u.name as creator_name
             FROM sales_returns r
             JOIN customers c ON r.customer_id = c.id
             LEFT JOIN users u ON r.created_by = u.id
             WHERE r.id = ? AND r.organization_id = ?`,
            [returnId, orgId]
        );
        if (!returns.length) return res.status(404).json({ message: 'Credit Note not found.' });

        const [lineItems] = await pool.query<any[]>(
            `SELECT li.*, i.name as item_name, w.name as warehouse_name, wl.name as location_name, wl.warehouse_id as warehouse_id
             FROM sales_return_line_items li
             LEFT JOIN items i ON li.item_id = i.id
             LEFT JOIN warehouse_locations wl ON li.warehouse_location_id = wl.id
             LEFT JOIN warehouses w ON wl.warehouse_id = w.id
             WHERE li.sales_return_id = ? AND li.organization_id = ?`,
            [returnId, orgId]
        );

        const [allocations] = await pool.query<any[]>(
            `SELECT a.*, i.invoice_number
             FROM credit_note_allocations a
             JOIN invoices i ON a.invoice_id = i.id
             WHERE a.sales_return_id = ? AND a.organization_id = ?`,
            [returnId, orgId]
        );

        return res.json({ ...returns[0], line_items: lineItems, allocations });
    } catch (err) {
        console.error('Error fetching sales return details', err);
        return res.status(500).json({ message: 'Internal server error fetching credit note details.' });
    }
});

// PUT /api/returns/sales/:id
router.put('/sales/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const returnId = req.params.id;
    const parsed = salesReturnSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch the existing return record to make sure it exists
        const [existingRows] = await conn.query<any[]>(
            'SELECT * FROM sales_returns WHERE id = ? AND organization_id = ? FOR UPDATE',
            [returnId, orgId]
        );
        if (!existingRows.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Credit Note not found.' });
        }
        const existing = existingRows[0];

        // 2. Fetch existing line items to revert inventory
        const [oldLines] = await conn.query<any[]>(
            'SELECT * FROM sales_return_line_items WHERE sales_return_id = ? AND organization_id = ?',
            [returnId, orgId]
        );

        if (existing.affect_inventory) {
            // Revert stock adjustments (subtract return quantities from stock)
            for (const oldLine of oldLines) {
                if (oldLine.item_id && oldLine.warehouse_location_id) {
                    const [locRow] = await conn.query<any[]>('SELECT warehouse_id FROM warehouse_locations WHERE id = ?', [oldLine.warehouse_location_id]);
                    const whId = locRow[0]?.warehouse_id;
                    if (whId) {
                        await adjustStock(
                            conn,
                            orgId,
                            oldLine.item_id,
                            whId,
                            oldLine.warehouse_location_id,
                            -oldLine.quantity,
                            'Sales Return',
                            returnId,
                            `Reverted items for Return #${existing.return_number} adjustment`,
                            oldLine.unit_price
                        );
                    }
                }
            }
        }

        // 3. Delete old line items
        await conn.query(
            'DELETE FROM sales_return_line_items WHERE sales_return_id = ? AND organization_id = ?',
            [returnId, orgId]
        );

        // 4. Update sales_returns header
        await conn.query(
            `UPDATE sales_returns 
             SET customer_id = ?, invoice_id = ?, return_date = ?, refund_amount = ?, notes = ?, affect_inventory = ?
             WHERE id = ? AND organization_id = ?`,
            [
                d.customer_id,
                d.invoice_id || null,
                d.return_date,
                d.refund_amount,
                d.notes || null,
                d.affect_inventory,
                returnId,
                orgId
            ]
        );

        const [whNameRow] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [d.warehouse_id]);
        const whName = whNameRow[0]?.name || 'Warehouse';

        // 5. Insert new line items and apply stock adjustments
        for (const line of d.line_items) {
            const lineId = uuidv4();
            const total = line.quantity * line.unit_price;
            const locationId = line.warehouse_location_id || await getDefaultLocation(conn, orgId, d.warehouse_id);

            await conn.query(
                `INSERT INTO sales_return_line_items (id, organization_id, sales_return_id, item_id, description, quantity, unit_price, line_total, warehouse_location_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [lineId, orgId, returnId, line.item_id, line.description, line.quantity, line.unit_price, total, locationId]
            );

            if (d.affect_inventory) {
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.warehouse_id,
                    locationId,
                    line.quantity,
                    'Sales Return',
                    returnId,
                    `Customer returned items via Return #${existing.return_number} into ${whName}`,
                    line.unit_price
                );
            }
        }

        await conn.commit();
        const [updatedRows] = await pool.query<any[]>('SELECT * FROM sales_returns WHERE id = ?', [returnId]);
        return res.json(updatedRows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error updating sales return', err);
        return res.status(500).json({ message: 'Internal server error updating credit note.' });
    } finally {
        conn.release();
    }
});

// GET /api/returns/purchase
router.get('/purchase', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT r.*, v.company_name as vendor_name, u.name as creator_name
             FROM purchase_returns r
             JOIN vendors v ON r.vendor_id = v.id
             LEFT JOIN users u ON r.created_by = u.id
             WHERE r.organization_id = ?
             ORDER BY r.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching purchase returns', err);
        return res.status(500).json({ message: 'Internal server error listing purchase returns.' });
    }
});

// POST /api/returns/sales (Customer Sales Return - Transactional)
router.post('/sales', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = salesReturnSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const returnId = uuidv4();
        const returnNum = await getNextReturnNumber(orgId, 'sales', conn);
        const [whNameRow] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [d.warehouse_id]);
        const whName = whNameRow[0]?.name || 'Warehouse';

        // 1. Insert sales_returns header
        await conn.query(
            `INSERT INTO sales_returns (id, organization_id, customer_id, invoice_id, return_number, return_date, refund_amount, notes, created_by, affect_inventory)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                returnId,
                orgId,
                d.customer_id,
                d.invoice_id || null,
                returnNum,
                d.return_date,
                d.refund_amount,
                d.notes || null,
                req.user!.userId,
                d.affect_inventory
            ]
        );

        // 2. Insert lines, adjust warehouse stocks, cached item stock and write ledger audit
        for (const line of d.line_items) {
            const lineId = uuidv4();
            const total = line.quantity * line.unit_price;
            const locationId = line.warehouse_location_id || await getDefaultLocation(conn, orgId, d.warehouse_id);

            await conn.query(
                `INSERT INTO sales_return_line_items (id, organization_id, sales_return_id, item_id, description, quantity, unit_price, line_total, warehouse_location_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [lineId, orgId, returnId, line.item_id, line.description, line.quantity, line.unit_price, total, locationId]
            );

            if (d.affect_inventory) {
                // Add back to item stock, warehouse stock, location stock and ledger using shared helper
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.warehouse_id,
                    locationId,
                    line.quantity,
                    'Sales Return',
                    returnId,
                    `Customer returned items via Return #${returnNum} into ${whName}`,
                    line.unit_price
                );
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM sales_returns WHERE id = ?', [returnId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating sales return', err);
        return res.status(500).json({ message: 'Internal server error processing customer return.' });
    } finally {
        conn.release();
    }
});

// POST /api/returns/purchase (Supplier Purchase Return - Transactional)
router.post('/purchase', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = purchaseReturnSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const returnId = uuidv4();
        const returnNum = await getNextReturnNumber(orgId, 'purchase', conn);
        const [whNameRow] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [d.warehouse_id]);
        const whName = whNameRow[0]?.name || 'Warehouse';

        // 1. Insert purchase_returns header
        await conn.query(
            `INSERT INTO purchase_returns (id, organization_id, vendor_id, purchase_order_id, return_number, return_date, refund_amount, notes, created_by, affect_inventory)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                returnId,
                orgId,
                d.vendor_id,
                d.purchase_order_id || null,
                returnNum,
                d.return_date,
                d.refund_amount,
                d.notes || null,
                req.user!.userId,
                d.affect_inventory
            ]
        );

        // 2. Insert lines, adjust warehouse stocks, cached item stock and write ledger audit
        for (const line of d.line_items) {
            const lineId = uuidv4();
            const total = line.quantity * line.unit_price;
            const locationId = line.warehouse_location_id || await getDefaultLocation(conn, orgId, d.warehouse_id);

            if (d.affect_inventory) {
                // Check warehouse stock levels first to ensure we have enough stock to return to supplier on specific shelf location
                const [existStock] = await conn.query<any[]>(
                    'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                    [locationId, line.item_id]
                );

                const sourceQty = existStock.length ? parseFloat(existStock[0].quantity_on_hand) : 0;
                if (sourceQty < line.quantity) {
                    const [itemInfo] = await conn.query<any[]>('SELECT name FROM items WHERE id = ?', [line.item_id]);
                    await conn.rollback();
                    return res.status(400).json({ 
                        message: `Insufficient stock for item '${itemInfo[0]?.name || 'Unknown'}' at location shelf. Available to return: ${sourceQty.toFixed(2)}, required: ${line.quantity.toFixed(2)}.`
                    });
                }
            }

            await conn.query(
                `INSERT INTO purchase_return_line_items (id, organization_id, purchase_return_id, item_id, description, quantity, unit_price, line_total, warehouse_location_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [lineId, orgId, returnId, line.item_id, line.description, line.quantity, line.unit_price, total, locationId]
            );

            if (d.affect_inventory) {
                // Deduct from warehouse shelf location stock, warehouse stock, global item stock and write ledger log
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.warehouse_id,
                    locationId,
                    -line.quantity,
                    'Purchase Return',
                    returnId,
                    `Returned items to supplier via Return #${returnNum} out of ${whName}`,
                    line.unit_price
                );
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM purchase_returns WHERE id = ?', [returnId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating purchase return', err);
        return res.status(500).json({ message: 'Internal server error processing supplier return.' });
    } finally {
        conn.release();
    }
});

// POST /api/returns/sales/:id/allocate
router.post('/sales/:id/allocate', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const returnId = req.params.id;
    const parsed = allocateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Fetch the credit note
        const [cnRows] = await conn.query<any[]>(
            'SELECT customer_id, return_number, refund_amount, allocated_amount FROM sales_returns WHERE id = ? AND organization_id = ? FOR UPDATE',
            [returnId, orgId]
        );
        if (!cnRows.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Credit Note not found' });
        }

        const cn = cnRows[0];
        const availableCredit = parseFloat(cn.refund_amount) - parseFloat(cn.allocated_amount);
        let totalAllocatedNow = 0;

        for (const alloc of parsed.data.allocations) {
            totalAllocatedNow += alloc.amount;
        }

        if (totalAllocatedNow > availableCredit) {
            await conn.rollback();
            return res.status(400).json({ message: `Cannot allocate more than available credit. Available: $${availableCredit.toFixed(2)}` });
        }

        for (const alloc of parsed.data.allocations) {
            // 2. Fetch Invoice
            const [invRows] = await conn.query<any[]>(
                'SELECT id, balance_due, amount_paid FROM invoices WHERE id = ? AND customer_id = ? AND organization_id = ? FOR UPDATE',
                [alloc.invoice_id, cn.customer_id, orgId]
            );

            if (!invRows.length) {
                await conn.rollback();
                return res.status(404).json({ message: `Invoice ${alloc.invoice_id} not found or belongs to different customer.` });
            }

            const inv = invRows[0];
            const newBalance = Math.max(0, parseFloat(inv.balance_due) - alloc.amount);
            const newPaid = parseFloat(inv.amount_paid) + alloc.amount;
            const newStatus = newBalance <= 0 ? 'Paid' : 'Partially Paid';

            // 3. Update Invoice
            await conn.query(
                'UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?',
                [newPaid, newBalance, newStatus, inv.id]
            );

            // 4. Create Payment record
            const paymentId = uuidv4();
            await conn.query(
                `INSERT INTO payments (id, organization_id, invoice_id, amount, payment_date, payment_method, reference, created_by)
                 VALUES (?, ?, ?, ?, CURDATE(), 'credit_note', ?, ?)`,
                [paymentId, orgId, inv.id, alloc.amount, cn.return_number, req.user!.userId]
            );

            // 5. Create Allocation record
            const allocId = uuidv4();
            await conn.query(
                `INSERT INTO credit_note_allocations (id, organization_id, sales_return_id, invoice_id, amount)
                 VALUES (?, ?, ?, ?, ?)`,
                [allocId, orgId, returnId, inv.id, alloc.amount]
            );
        }

        // 6. Update Credit Note allocated_amount
        await conn.query(
            'UPDATE sales_returns SET allocated_amount = allocated_amount + ?, invoice_id = COALESCE(invoice_id, ?) WHERE id = ?',
            [totalAllocatedNow, parsed.data.allocations[0].invoice_id, returnId]
        );

        await conn.commit();
        return res.json({ message: 'Allocations successful' });
    } catch (err) {
        await conn.rollback();
        console.error('Error allocating credit note', err);
        return res.status(500).json({ message: 'Internal server error processing allocations.' });
    } finally {
        conn.release();
    }
});

export default router;
