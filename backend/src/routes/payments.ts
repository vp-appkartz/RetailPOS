import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router({ mergeParams: true });

const paymentSchema = z.object({
    amount: z.number().positive(),
    payment_date: z.string().min(1),
    payment_method: z.enum(['cash', 'bank_transfer', 'credit_card', 'check', 'other']).default('bank_transfer'),
    reference: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
});

// GET /api/invoices/:invoiceId/payments
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const { invoiceId } = req.params;
    const [rows] = await pool.query<any[]>(
        'SELECT * FROM payments WHERE invoice_id = ? AND organization_id = ? ORDER BY payment_date',
        [invoiceId, orgId]
    );
    return res.json(rows);
});

// POST /api/invoices/:invoiceId/payments
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const { invoiceId } = req.params;

    const [invoices] = await pool.query<any[]>(
        'SELECT * FROM invoices WHERE id = ? AND organization_id = ?',
        [invoiceId, orgId]
    );
    if (!invoices.length) return res.status(404).json({ message: 'Invoice not found.' });
    const invoice = invoices[0];

    const parsed = paymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const currentPaid = parseFloat(invoice.amount_paid);
    const maxPayable = parseFloat(invoice.total) - currentPaid;
    if (d.amount > maxPayable + 0.001) {
        return res.status(400).json({ message: `Payment exceeds balance due (${maxPayable.toFixed(2)}).` });
    }

    const id = uuidv4();
    await pool.query(
        'INSERT INTO payments (id, organization_id, invoice_id, amount, payment_date, payment_method, reference, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, orgId, invoiceId, d.amount, d.payment_date, d.payment_method, d.reference, d.notes, req.user!.userId]
    );

    // Recompute invoice totals
    const [sumResult] = await pool.query<any[]>(
        'SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payments WHERE invoice_id = ? AND organization_id = ?',
        [invoiceId, orgId]
    );
    const totalPaid = parseFloat(sumResult[0].total_paid);
    const total = parseFloat(invoice.total);
    const balanceDue = total - totalPaid;
    let status: string;
    if (totalPaid >= total) {
        status = 'Paid';
    } else if (totalPaid > 0) {
        status = 'Partially Paid';
    } else if (invoice.due_date && new Date(invoice.due_date) < new Date()) {
        status = 'Overdue';
    } else {
        status = 'Unpaid';
    }

    await pool.query(
        'UPDATE invoices SET amount_paid = ?, balance_due = ?, status = ? WHERE id = ? AND organization_id = ?',
        [totalPaid, balanceDue, status, invoiceId, orgId]
    );

    const [payment] = await pool.query<any[]>('SELECT * FROM payments WHERE id = ?', [id]);
    return res.status(201).json(payment[0]);
});

// DELETE route removed as per requirement.


export default router;
