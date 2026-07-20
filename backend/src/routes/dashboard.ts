import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';

const router = Router();

// GET /api/dashboard
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);

    const [totalRevenue] = await pool.query<any[]>(
        `SELECT COALESCE(SUM(amount), 0) AS total_revenue FROM payments WHERE organization_id = ?`,
        [orgId]
    );

    const [outstanding] = await pool.query<any[]>(
        `SELECT COALESCE(SUM(balance_due), 0) - (
           COALESCE((SELECT SUM(amount_received) FROM customer_payments WHERE organization_id = ?), 0) - 
           COALESCE((SELECT SUM(amount) FROM payments WHERE organization_id = ?), 0)
         ) AS outstanding FROM invoices WHERE organization_id = ? AND status IN ('Unpaid','Partially Paid','Overdue')`,
        [orgId, orgId, orgId]
    );

    const [overdue] = await pool.query<any[]>(
        `SELECT COUNT(*) AS overdue_count, COALESCE(SUM(balance_due), 0) AS overdue_amount
     FROM invoices WHERE organization_id = ? AND status = 'Overdue'`,
        [orgId]
    );

    const [invoiceStats] = await pool.query<any[]>(
        `SELECT
       COUNT(*) AS total_invoices,
       SUM(CASE WHEN status='Draft' THEN 1 ELSE 0 END) AS draft,
       SUM(CASE WHEN status='Unpaid' THEN 1 ELSE 0 END) AS unpaid,
       SUM(CASE WHEN status='Partially Paid' THEN 1 ELSE 0 END) AS partially_paid,
       SUM(CASE WHEN status='Paid' THEN 1 ELSE 0 END) AS paid,
       SUM(CASE WHEN status='Overdue' THEN 1 ELSE 0 END) AS overdue
     FROM invoices WHERE organization_id = ?`,
        [orgId]
    );

    const [recentInvoices] = await pool.query<any[]>(
        `SELECT i.id, i.invoice_number, i.total, i.status, i.due_date, i.created_at, c.display_name AS customer_name
     FROM invoices i JOIN customers c ON c.id = i.customer_id
     WHERE i.organization_id = ? ORDER BY i.created_at DESC LIMIT 5`,
        [orgId]
    );

    const [recentPayments] = await pool.query<any[]>(
        `SELECT p.id, p.amount, p.payment_date, p.payment_method, i.invoice_number, c.display_name AS customer_name
     FROM payments p
     JOIN invoices i ON i.id = p.invoice_id
     JOIN customers c ON c.id = i.customer_id
     WHERE p.organization_id = ? ORDER BY p.created_at DESC LIMIT 5`,
        [orgId]
    );

    const [monthlyRevenue] = await pool.query<any[]>(
        `SELECT DATE_FORMAT(payment_date, '%Y-%m') AS month, SUM(amount) AS revenue
     FROM payments WHERE organization_id = ? AND payment_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
     GROUP BY month ORDER BY month`,
        [orgId]
    );

    return res.json({
        total_revenue: parseFloat(totalRevenue[0].total_revenue),
        outstanding: parseFloat(outstanding[0].outstanding),
        overdue_count: overdue[0].overdue_count,
        overdue_amount: parseFloat(overdue[0].overdue_amount),
        invoice_stats: invoiceStats[0],
        recent_invoices: recentInvoices,
        recent_payments: recentPayments,
        monthly_revenue: monthlyRevenue,
    });
});

export default router;
