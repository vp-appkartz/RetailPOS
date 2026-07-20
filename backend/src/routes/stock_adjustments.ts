import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const lineItemSchema = z.object({
    item_id: z.string().min(1),
    quantity_adjusted: z.number(), // discrepancy quantity (e.g. -2.00 or +5.00)
    notes: z.string().optional().nullable(),
});

const adjustmentSchema = z.object({
    adjustment_date: z.string().min(1),
    reason: z.string().min(1),
    notes: z.string().optional().nullable(),
    line_items: z.array(lineItemSchema).min(1),
});

// Helper for sequence counter auto-generation
async function getNextAdjustmentNumber(orgId: string, conn: any): Promise<string> {
    // Check if a sequence row exists first
    const [rows] = await conn.query('SELECT last_adjustment_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    if (!rows.length) {
        await conn.query('INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq) VALUES (?, 0, 0, 1)', [orgId]);
        return 'ADJ-0001';
    }
    
    await conn.query('UPDATE invoice_sequences SET last_adjustment_seq = last_adjustment_seq + 1 WHERE organization_id = ?', [orgId]);
    const [updatedRows] = await conn.query('SELECT last_adjustment_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(updatedRows[0].last_adjustment_seq).padStart(4, '0');
    return `ADJ-${seq}`;
}

// GET /api/stock-adjustments/next-number
router.get('/next-number', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>('SELECT last_adjustment_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
        if (!rows.length) return res.json({ nextNumber: 'ADJ-0001' });
        const nextSeq = String(rows[0].last_adjustment_seq + 1).padStart(4, '0');
        return res.json({ nextNumber: `ADJ-${nextSeq}` });
    } catch (err) {
        return res.status(500).json({ message: 'Internal server error calculating sequence.' });
    }
});

// GET /api/stock-adjustments
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        // Return stock adjustments listing joined with creator name
        const [rows] = await pool.query<any[]>(
            `SELECT a.*, u.name as creator_name, 
                    (SELECT COALESCE(SUM(ABS(quantity_adjusted)), 0) 
                     FROM stock_adjustment_line_items 
                     WHERE stock_adjustment_id = a.id) as total_adjusted_qty
             FROM stock_adjustments a
             LEFT JOIN users u ON a.created_by = u.id
             WHERE a.organization_id = ?
             ORDER BY a.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error fetching adjustments', err);
        return res.status(500).json({ message: 'Internal server error fetching stock adjustments.' });
    }
});

// GET /api/stock-adjustments/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [adjustments] = await pool.query<any[]>(
            `SELECT a.*, u.name as creator_name 
             FROM stock_adjustments a 
             LEFT JOIN users u ON a.created_by = u.id 
             WHERE a.id = ? AND a.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!adjustments.length) return res.status(404).json({ message: 'Adjustment record not found.' });
        
        const [lineItems] = await pool.query<any[]>(
            `SELECT l.*, i.name as item_name, i.barcode, i.quantity_on_hand as system_stock 
             FROM stock_adjustment_line_items l 
             JOIN items i ON l.item_id = i.id 
             WHERE l.stock_adjustment_id = ? AND l.organization_id = ?`,
            [req.params.id, orgId]
        );
        
        return res.json({ ...adjustments[0], line_items: lineItems });
    } catch (err) {
        return res.status(500).json({ message: 'Internal server error retrieving details.' });
    }
});

// POST /api/stock-adjustments (transactional creation)
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = adjustmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const adjustmentId = uuidv4();
        const adjNumber = await getNextAdjustmentNumber(orgId, conn);

        // 1. Create Stock Adjustment base header
        await conn.query(
            `INSERT INTO stock_adjustments (id, organization_id, adjustment_number, adjustment_date, reason, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [adjustmentId, orgId, adjNumber, d.adjustment_date, d.reason, d.notes || null, req.user!.userId]
        );

        // 2. Insert line items, update live quantity_on_hand, and write stock ledger audit transaction logs
        for (const item of d.line_items) {
            const lineId = uuidv4();
            await conn.query(
                `INSERT INTO stock_adjustment_line_items (id, organization_id, stock_adjustment_id, item_id, quantity_adjusted, notes)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [lineId, orgId, adjustmentId, item.item_id, item.quantity_adjusted, item.notes || null]
            );

            // Update item quantity on hand
            await conn.query(
                `UPDATE items SET quantity_on_hand = quantity_on_hand + ? WHERE id = ? AND organization_id = ?`,
                [item.quantity_adjusted, item.item_id, orgId]
            );

            // Write Stock Ledger transaction log
            const ledgerId = uuidv4();
            // Determine transaction type inside ledger (either Stock Adjustment or Stock Take)
            const ledgerType = d.reason.toLowerCase().includes('take') ? 'Stock Take' : 'Stock Adjustment';
            
            // Get item unit price / purchase price as benchmark value
            const [itemData] = await conn.query<any[]>('SELECT purchase_price FROM items WHERE id = ?', [item.item_id]);
            const itemPrice = itemData[0]?.purchase_price || 0.00;

            await conn.query(
                `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    ledgerId, 
                    orgId, 
                    item.item_id, 
                    ledgerType, 
                    adjustmentId, 
                    item.quantity_adjusted, 
                    itemPrice, 
                    `Manual adjustment entry #${adjNumber} - ${d.reason}`
                ]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM stock_adjustments WHERE id = ?', [adjustmentId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error creating stock adjustment', err);
        return res.status(500).json({ message: 'Internal server error processing stock adjustment transaction.' });
    } finally {
        conn.release();
    }
});

export default router;
