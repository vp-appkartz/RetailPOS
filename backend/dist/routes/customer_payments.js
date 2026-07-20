"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const uuid_1 = require("uuid");
const router = (0, express_1.Router)();
const paymentAllocationSchema = zod_1.z.object({
    invoice_id: zod_1.z.string().uuid(),
    amount: zod_1.z.number().positive()
});
const customerPaymentSchema = zod_1.z.object({
    customer_id: zod_1.z.string().uuid(),
    payment_number: zod_1.z.string().min(1),
    amount_received: zod_1.z.number().positive(),
    bank_charges: zod_1.z.number().min(0).default(0),
    payment_date: zod_1.z.string().min(1),
    payment_mode: zod_1.z.enum(['Cash', 'Bank Remittance', 'Bank Transfer', 'Credit Card', 'Check', 'Other']).default('Bank Transfer'),
    reference: zod_1.z.string().optional().nullable(),
    allocations: zod_1.z.array(paymentAllocationSchema).default([])
});
// GET /api/customer_payments
router.get('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query(`SELECT cp.*, c.display_name as customer_name 
         FROM customer_payments cp
         JOIN customers c ON cp.customer_id = c.id
         WHERE cp.organization_id = ? 
         ORDER BY cp.payment_date DESC`, [orgId]);
    return res.json(rows);
});
// POST /api/customer_payments
router.post('/', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = customerPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    }
    const d = parsed.data;
    const cpId = (0, uuid_1.v4)();
    const connection = await db_1.pool.getConnection();
    try {
        await connection.beginTransaction();
        // 1. Validate total allocations do not exceed amount received
        const totalAllocated = d.allocations.reduce((sum, a) => sum + a.amount, 0);
        // Add a small epsilon for floating point math errors
        if (totalAllocated > d.amount_received + 0.001) {
            throw new Error("Total allocated amount exceeds amount received.");
        }
        // 2. Insert main customer_payment record
        await connection.query(`INSERT INTO customer_payments 
             (id, organization_id, customer_id, payment_number, amount_received, bank_charges, payment_date, payment_mode, reference, created_by) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [cpId, orgId, d.customer_id, d.payment_number, d.amount_received, d.bank_charges, d.payment_date, d.payment_mode, d.reference, req.user.userId]);
        // 3. Process each allocation
        for (const alloc of d.allocations) {
            // Check invoice bounds
            const [invoices] = await connection.query('SELECT * FROM invoices WHERE id = ? AND organization_id = ? FOR UPDATE', [alloc.invoice_id, orgId]);
            if (!invoices.length) {
                throw new Error(`Invoice ${alloc.invoice_id} not found.`);
            }
            const invoice = invoices[0];
            const currentPaid = parseFloat(invoice.amount_paid);
            const total = parseFloat(invoice.total);
            const maxPayable = total - currentPaid;
            if (alloc.amount > maxPayable + 0.001) {
                throw new Error(`Allocation of ${alloc.amount} exceeds balance due for invoice ${invoice.invoice_number}.`);
            }
            // Insert sub payment associated to invoice
            const paymentId = (0, uuid_1.v4)();
            await connection.query(`INSERT INTO payments 
                 (id, organization_id, invoice_id, customer_payment_id, amount, payment_date, payment_method, reference, created_by) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [paymentId, orgId, alloc.invoice_id, cpId, alloc.amount, d.payment_date, d.payment_mode, d.payment_number, req.user.userId]);
            // Update invoice totals
            const newTotalPaid = currentPaid + alloc.amount;
            const balanceDue = total - newTotalPaid;
            let status = 'Unpaid';
            if (newTotalPaid >= total - 0.001) {
                status = 'Paid';
            }
            else if (newTotalPaid > 0) {
                status = 'Partially Paid';
            }
            else if (invoice.due_date && new Date(invoice.due_date) < new Date(d.payment_date)) {
                status = 'Overdue';
            }
            await connection.query('UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?', [newTotalPaid, balanceDue, status, alloc.invoice_id]);
        }
        await connection.commit();
        const [payment] = await connection.query('SELECT * FROM customer_payments WHERE id = ?', [cpId]);
        res.status(201).json(payment[0]);
    }
    catch (e) {
        await connection.rollback();
        console.error('Record Payment Error:', e);
        res.status(400).json({ message: e.message || 'Error processing payment' });
    }
    finally {
        connection.release();
    }
});
// GET /api/customer_payments/:id
router.get('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const [rows] = await db_1.pool.query(`SELECT cp.*, c.display_name as customer_name 
         FROM customer_payments cp
         JOIN customers c ON cp.customer_id = c.id
         WHERE cp.id = ? AND cp.organization_id = ?`, [req.params.id, orgId]);
    if (!rows.length)
        return res.status(404).json({ message: 'Receipt not found' });
    const cp = rows[0];
    const [allocations] = await db_1.pool.query(`SELECT p.invoice_id, p.amount, i.invoice_number, i.total, i.balance_due 
         FROM payments p
         JOIN invoices i ON p.invoice_id = i.id
         WHERE p.customer_payment_id = ? AND p.organization_id = ?`, [cp.id, orgId]);
    cp.allocations = allocations;
    return res.json(cp);
});
// PUT /api/customer_payments/:id
router.put('/:id', auth_1.requireAuth, async (req, res) => {
    const orgId = (0, auth_1.getOrgId)(req);
    const parsed = customerPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    }
    const d = parsed.data;
    const cpId = req.params.id;
    const connection = await db_1.pool.getConnection();
    try {
        await connection.beginTransaction();
        // Verify receipt exists
        const [receipts] = await connection.query('SELECT * FROM customer_payments WHERE id = ? AND organization_id = ? FOR UPDATE', [cpId, orgId]);
        if (!receipts.length)
            throw new Error('Receipt not found');
        // 1. Validate total allocations do not exceed amount received
        const totalAllocated = d.allocations.reduce((sum, a) => sum + a.amount, 0);
        if (totalAllocated > d.amount_received + 0.001) {
            throw new Error("Total allocated amount exceeds amount received.");
        }
        // 2. REVERSE EXISTING ALLOCATIONS
        const [oldPayments] = await connection.query('SELECT * FROM payments WHERE customer_payment_id = ? AND organization_id = ? FOR UPDATE', [cpId, orgId]);
        for (const oldPay of oldPayments) {
            const [invoices] = await connection.query('SELECT * FROM invoices WHERE id = ? FOR UPDATE', [oldPay.invoice_id]);
            if (!invoices.length)
                continue;
            const invoice = invoices[0];
            const currentPaid = parseFloat(invoice.amount_paid);
            const total = parseFloat(invoice.total);
            const refundAmount = parseFloat(oldPay.amount);
            const newTotalPaid = Math.max(0, currentPaid - refundAmount);
            const balanceDue = total - newTotalPaid;
            let status = 'Unpaid';
            if (newTotalPaid >= total - 0.001) {
                status = 'Paid';
            }
            else if (newTotalPaid > 0) {
                status = 'Partially Paid';
            }
            else if (invoice.due_date && new Date(invoice.due_date) < new Date()) {
                status = 'Overdue';
            }
            await connection.query('UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?', [newTotalPaid, balanceDue, status, oldPay.invoice_id]);
        }
        // Delete old payments
        await connection.query('DELETE FROM payments WHERE customer_payment_id = ? AND organization_id = ?', [cpId, orgId]);
        // 3. Update main customer_payment record
        await connection.query(`UPDATE customer_payments 
             SET amount_received = ?, bank_charges = ?, payment_date = ?, payment_mode = ?, reference = ?
             WHERE id = ? AND organization_id = ?`, [d.amount_received, d.bank_charges, d.payment_date, d.payment_mode, d.reference, cpId, orgId]);
        // 4. APPLY NEW ALLOCATIONS
        for (const alloc of d.allocations) {
            const [invoices] = await connection.query('SELECT * FROM invoices WHERE id = ? AND organization_id = ? FOR UPDATE', [alloc.invoice_id, orgId]);
            if (!invoices.length)
                throw new Error(`Invoice ${alloc.invoice_id} not found.`);
            const invoice = invoices[0];
            const currentPaid = parseFloat(invoice.amount_paid);
            const total = parseFloat(invoice.total);
            const maxPayable = total - currentPaid;
            if (alloc.amount > maxPayable + 0.001) {
                throw new Error(`Allocation of ${alloc.amount} exceeds balance due for invoice ${invoice.invoice_number}.`);
            }
            const paymentId = (0, uuid_1.v4)();
            await connection.query(`INSERT INTO payments 
                 (id, organization_id, invoice_id, customer_payment_id, amount, payment_date, payment_method, reference, created_by) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [paymentId, orgId, alloc.invoice_id, cpId, alloc.amount, d.payment_date, d.payment_mode, d.payment_number, req.user.userId]);
            const newTotalPaid = currentPaid + alloc.amount;
            const balanceDue = total - newTotalPaid;
            let status = 'Unpaid';
            if (newTotalPaid >= total - 0.001) {
                status = 'Paid';
            }
            else if (newTotalPaid > 0) {
                status = 'Partially Paid';
            }
            else if (invoice.due_date && new Date(invoice.due_date) < new Date(d.payment_date)) {
                status = 'Overdue';
            }
            await connection.query('UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ?', [newTotalPaid, balanceDue, status, alloc.invoice_id]);
        }
        await connection.commit();
        const [payment] = await connection.query('SELECT * FROM customer_payments WHERE id = ?', [cpId]);
        res.status(200).json(payment[0]);
    }
    catch (e) {
        await connection.rollback();
        console.error('Update Payment Error:', e);
        res.status(400).json({ message: e.message || 'Error updating payment' });
    }
    finally {
        connection.release();
    }
});
exports.default = router;
//# sourceMappingURL=customer_payments.js.map