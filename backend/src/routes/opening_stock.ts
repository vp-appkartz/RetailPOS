import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../config/db';
import { RowDataPacket, ResultSetHeader } from 'mysql2';

const router = Router();

// GET all opening stock batches
router.get('/', async (req: Request, res: Response) => {
    try {
        const orgId = req.user?.orgId || 'default-org';
        const [rows] = await pool.query(
            `SELECT * FROM opening_stock_batches WHERE organization_id = ? ORDER BY created_at DESC`,
            [orgId]
        );
        res.json(rows);
    } catch (error: any) {
        console.error('Error fetching opening stock batches:', error);
        res.status(500).json({ message: 'Failed to fetch opening stock batches' });
    }
});

// GET a specific opening stock batch details
router.get('/:id', async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const [batches] = await pool.query<RowDataPacket[]>(
            `SELECT * FROM opening_stock_batches WHERE id = ?`,
            [id]
        );
        if (batches.length === 0) {
            return res.status(404).json({ message: 'Batch not found' });
        }

        const [items] = await pool.query<RowDataPacket[]>(
            `SELECT osi.*, i.name as item_name, i.item_code, i.sku, w.name as warehouse_name, l.name as location_name 
             FROM opening_stock_items osi
             LEFT JOIN items i ON osi.item_id = i.id
             LEFT JOIN warehouses w ON osi.warehouse_id = w.id
             LEFT JOIN location_master l ON osi.location_id = l.id
             WHERE osi.batch_id = ?`,
            [id]
        );

        res.json({ ...batches[0], items });
    } catch (error: any) {
        console.error('Error fetching batch:', error);
        res.status(500).json({ message: 'Failed to fetch batch details' });
    }
});

// POST to save an opening stock batch and post to ledger
router.post('/save', async (req: Request, res: Response) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const orgId = req.user?.orgId || 'default-org';
        const userId = req.user?.userId || 'system';
        const { items, notes } = req.body;

        if (!items || items.length === 0) {
            return res.status(400).json({ message: 'No items provided' });
        }

        // Generate OSB code
        const [countResult] = await connection.query<RowDataPacket[]>(
            `SELECT COUNT(*) as count FROM opening_stock_batches WHERE organization_id = ?`,
            [orgId]
        );
        const nextNum = (countResult[0].count + 1).toString().padStart(4, '0');
        const batchNumber = `OSB-${nextNum}`;

        const batchId = uuidv4();
        let totalQty = 0;
        let totalVal = 0;

        for (const item of items) {
            totalQty += Number(item.quantity) || 0;
            totalVal += (Number(item.quantity) || 0) * (Number(item.rate) || 0);
        }

        // Insert batch
        await connection.query(
            `INSERT INTO opening_stock_batches (id, organization_id, batch_number, status, total_items, total_value, notes)
             VALUES (?, ?, ?, 'Posted', ?, ?, ?)`,
            [batchId, orgId, batchNumber, totalQty, totalVal, notes || '']
        );

        // Insert items and ledger transactions
        for (const item of items) {
            const osiId = uuidv4();
            const qty = Number(item.quantity) || 0;
            const rate = Number(item.rate) || 0;
            
            // Wait, we need item_id. The frontend will map item_code or item_name to an item_id.
            // Let's assume frontend passes item_id.
            if (!item.item_id) continue;

            await connection.query(
                `INSERT INTO opening_stock_items (id, batch_id, item_id, warehouse_id, location_id, quantity, rate)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [osiId, batchId, item.item_id, item.warehouse_id || null, item.location_id || null, qty, rate]
            );

            // Post to ledger
            const txnId = uuidv4();
            await connection.query(
                `INSERT INTO stock_ledger_transactions (id, item_id, transaction_type, reference_id, reference_type, quantity_change, unit_cost, new_quantity, new_average_cost, transaction_date, warehouse_id, location_id, created_by)
                 VALUES (?, ?, 'Opening Stock', ?, 'opening_stock', ?, ?, 
                    (SELECT current_stock + ? FROM items WHERE id = ?),
                    ?, NOW(), ?, ?, ?
                 )`,
                [
                    txnId, item.item_id, batchId, qty, rate,
                    qty, item.item_id,
                    rate, // simplified average cost for opening stock
                    item.warehouse_id || null, item.location_id || null, userId
                ]
            );

            // Update item master stock
            await connection.query(
                `UPDATE items SET current_stock = current_stock + ? WHERE id = ?`,
                [qty, item.item_id]
            );
        }

        await connection.commit();
        res.json({ message: 'Opening Stock posted successfully', batch_id: batchId, batch_number: batchNumber });
    } catch (error: any) {
        await connection.rollback();
        console.error('Error saving opening stock:', error);
        res.status(500).json({ message: error.message || 'Failed to save opening stock' });
    } finally {
        connection.release();
    }
});

export default router;
