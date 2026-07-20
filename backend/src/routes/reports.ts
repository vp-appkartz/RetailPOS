import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, requireOrgAdmin, getOrgId } from '../middleware/auth';
import { stringify } from 'csv-stringify/sync';
import PDFDocument from 'pdfkit';

const router = Router();

// GET /api/reports/sales-by-customer
router.get('/sales-by-customer', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const { from, to } = req.query;
    let sql = `
    SELECT c.id, c.display_name, COUNT(i.id) AS invoice_count,
           COALESCE(SUM(i.total), 0) AS total_billed,
           COALESCE(SUM(p.amount_paid), 0) AS total_paid,
           (
             COALESCE(SUM(i.balance_due), 0) - (
               COALESCE((SELECT SUM(amount_received) FROM customer_payments WHERE customer_id = c.id), 0) - 
               COALESCE((SELECT SUM(amount) FROM payments p JOIN customer_payments cp ON p.customer_payment_id = cp.id WHERE cp.customer_id = c.id), 0)
             )
           ) AS outstanding
    FROM customers c
    LEFT JOIN invoices i ON i.customer_id = c.id AND i.organization_id = ?
    LEFT JOIN (SELECT invoice_id, SUM(amount) AS amount_paid FROM payments WHERE organization_id = ? GROUP BY invoice_id) p ON p.invoice_id = i.id
    WHERE c.organization_id = ?
  `;
    const params: any[] = [orgId, orgId, orgId];
    if (from) { sql += ' AND i.issue_date >= ?'; params.push(from); }
    if (to) { sql += ' AND i.issue_date <= ?'; params.push(to); }
    sql += ' GROUP BY c.id, c.display_name ORDER BY total_billed DESC';

    const [rows] = await pool.query<any[]>(sql, params);
    return res.json(rows);
});

// GET /api/reports/stock-valuation
router.get('/stock-valuation', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT w.name as warehouse_name, w.code as warehouse_code, i.name as item_name, i.barcode, 
                    s.quantity_on_hand, i.purchase_price, (s.quantity_on_hand * i.purchase_price) as valuation
             FROM warehouse_item_stocks s
             JOIN items i ON s.item_id = i.id
             JOIN warehouses w ON s.warehouse_id = w.id
             WHERE s.organization_id = ?
             ORDER BY w.name, i.name`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching stock valuation report', err);
        return res.status(500).json({ message: 'Internal server error calculating stock valuation.' });
    }
});

// GET /api/reports/stock-ledger
router.get('/stock-ledger', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT l.*, i.name as item_name, i.barcode
             FROM stock_ledger_transactions l
             JOIN items i ON l.item_id = i.id
             WHERE l.organization_id = ?
             ORDER BY l.created_at DESC
             LIMIT 100`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching stock ledger logs', err);
        return res.status(500).json({ message: 'Internal server error fetching stock ledger logs.' });
    }
});

// GET /api/reports/revenue-over-time
router.get('/revenue-over-time', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const { period = 'monthly' } = req.query;
    const fmt = period === 'quarterly' ? '%Y-Q%q' : '%Y-%m';
    const [rows] = await pool.query<any[]>(
        `SELECT DATE_FORMAT(payment_date, ?) AS period, SUM(amount) AS revenue
     FROM payments WHERE organization_id = ? AND payment_date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
     GROUP BY period ORDER BY period`,
        [fmt, orgId]
    );
    return res.json(rows);
});

// GET /api/reports/item-performance
router.get('/item-performance', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [rows] = await pool.query<any[]>(
        `SELECT ili.item_id, COALESCE(it.name, ili.description) AS item_name,
            SUM(ili.quantity) AS total_qty, SUM(ili.line_total) AS total_revenue,
            COUNT(DISTINCT ili.invoice_id) AS invoice_count
     FROM invoice_line_items ili
     LEFT JOIN items it ON it.id = ili.item_id
     WHERE ili.organization_id = ?
     GROUP BY ili.item_id, item_name
     ORDER BY total_revenue DESC`,
        [orgId]
    );
    return res.json(rows);
});

// GET /api/reports/export/csv?type=sales-by-customer|revenue-over-time|item-performance
router.get('/export/csv', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const type = req.query.type as string;

    let rows: any[] = [];
    let filename = 'report.csv';

    if (type === 'sales-by-customer') {
        filename = 'sales-by-customer.csv';
        const [data] = await pool.query<any[]>(
            `SELECT c.display_name, COUNT(i.id) AS invoice_count, COALESCE(SUM(i.total), 0) AS total_billed,
              COALESCE(SUM(i.amount_paid), 0) AS total_paid, 
              (COALESCE(SUM(i.balance_due), 0) - (COALESCE((SELECT SUM(amount_received) FROM customer_payments WHERE customer_id = c.id), 0) - COALESCE((SELECT SUM(amount) FROM payments p JOIN customer_payments cp ON p.customer_payment_id = cp.id WHERE cp.customer_id = c.id), 0))) AS outstanding
       FROM customers c LEFT JOIN invoices i ON i.customer_id = c.id AND i.organization_id = ?
       WHERE c.organization_id = ? GROUP BY c.id, c.display_name ORDER BY total_billed DESC`,
            [orgId, orgId]
        );
        rows = data;
    } else if (type === 'revenue-over-time') {
        filename = 'revenue-over-time.csv';
        const [data] = await pool.query<any[]>(
            `SELECT DATE_FORMAT(payment_date, '%Y-%m') AS month, SUM(amount) AS revenue
       FROM payments WHERE organization_id = ? GROUP BY month ORDER BY month`,
            [orgId]
        );
        rows = data;
    } else if (type === 'item-performance') {
        filename = 'item-performance.csv';
        const [data] = await pool.query<any[]>(
            `SELECT COALESCE(it.name, ili.description) AS item_name, SUM(ili.quantity) AS total_qty,
              SUM(ili.line_total) AS total_revenue, COUNT(DISTINCT ili.invoice_id) AS invoice_count
       FROM invoice_line_items ili LEFT JOIN items it ON it.id = ili.item_id
       WHERE ili.organization_id = ? GROUP BY ili.item_id, item_name ORDER BY total_revenue DESC`,
            [orgId]
        );
        rows = data;
    } else {
        return res.status(400).json({ message: 'Invalid report type.' });
    }

    if (!rows.length) {
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send('No data available.');
    }

    const csv = stringify(rows, { header: true });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csv);
});

// GET /api/reports/export/pdf?type=...
router.get('/export/pdf', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const type = req.query.type as string;

    let rows: any[] = [];
    let title = 'Report';
    let headers: string[] = [];
    let keys: string[] = [];

    if (type === 'sales-by-customer') {
        title = 'Sales by Customer';
        headers = ['Customer', 'Invoices', 'Total Billed', 'Total Paid', 'Outstanding'];
        keys = ['company_name', 'invoice_count', 'total_billed', 'total_paid', 'outstanding'];
        const [data] = await pool.query<any[]>(
            `SELECT c.display_name, COUNT(i.id) AS invoice_count, COALESCE(SUM(i.total), 0) AS total_billed,
              COALESCE(SUM(i.amount_paid), 0) AS total_paid, 
              (COALESCE(SUM(i.balance_due), 0) - (COALESCE((SELECT SUM(amount_received) FROM customer_payments WHERE customer_id = c.id), 0) - COALESCE((SELECT SUM(amount) FROM payments p JOIN customer_payments cp ON p.customer_payment_id = cp.id WHERE cp.customer_id = c.id), 0))) AS outstanding
       FROM customers c LEFT JOIN invoices i ON i.customer_id = c.id AND i.organization_id = ?
       WHERE c.organization_id = ? GROUP BY c.id, c.display_name ORDER BY total_billed DESC`,
            [orgId, orgId]
        );
        rows = data;
    } else if (type === 'revenue-over-time') {
        title = 'Revenue Over Time';
        headers = ['Month', 'Revenue'];
        keys = ['month', 'revenue'];
        const [data] = await pool.query<any[]>(
            `SELECT DATE_FORMAT(payment_date, '%Y-%m') AS month, SUM(amount) AS revenue
       FROM payments WHERE organization_id = ? GROUP BY month ORDER BY month`,
            [orgId]
        );
        rows = data;
    } else if (type === 'item-performance') {
        title = 'Item Performance';
        headers = ['Item', 'Qty Sold', 'Total Revenue', 'Invoices'];
        keys = ['item_name', 'total_qty', 'total_revenue', 'invoice_count'];
        const [data] = await pool.query<any[]>(
            `SELECT COALESCE(it.name, ili.description) AS item_name, SUM(ili.quantity) AS total_qty,
              SUM(ili.line_total) AS total_revenue, COUNT(DISTINCT ili.invoice_id) AS invoice_count
       FROM invoice_line_items ili LEFT JOIN items it ON it.id = ili.item_id
       WHERE ili.organization_id = ? GROUP BY ili.item_id, item_name ORDER BY total_revenue DESC`,
            [orgId]
        );
        rows = data;
    } else {
        return res.status(400).json({ message: 'Invalid report type.' });
    }

    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${type}.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).fillColor('#1a1a2e').text(title, { align: 'center' });
    doc.moveDown();
    doc.fontSize(10).fillColor('#666').text(`Generated on ${new Date().toLocaleDateString()}`, { align: 'center' });
    doc.moveDown(2);

    // Table header
    const colWidth = (doc.page.width - 100) / headers.length;
    let x = 50;
    doc.fontSize(10).fillColor('#fff');
    doc.rect(50, doc.y, doc.page.width - 100, 20).fill('#4f46e5');
    let headerY = doc.y - 20;
    headers.forEach((h) => {
        doc.fillColor('#fff').text(h, x + 3, headerY + 5, { width: colWidth - 5 });
        x += colWidth;
    });
    doc.moveDown(0.5);

    rows.forEach((row, i) => {
        if (doc.y > doc.page.height - 80) { doc.addPage(); }
        const rowY = doc.y;
        if (i % 2 === 0) {
            doc.rect(50, rowY, doc.page.width - 100, 18).fill('#f8f8ff');
        }
        x = 50;
        keys.forEach((k) => {
            const val = row[k] !== null && row[k] !== undefined ? String(row[k]) : '-';
            doc.fillColor('#333').fontSize(9).text(val, x + 3, rowY + 4, { width: colWidth - 5 });
            x += colWidth;
        });
        doc.moveDown(0.35);
    });

    doc.end();
});

export default router;
