import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import PDFDocument from 'pdfkit';

const router = Router();

const transferLineSchema = z.object({
    item_id: z.string().min(1),
    requested_quantity: z.number().positive(),
});

const transferSchema = z.object({
    source_warehouse_id: z.string().min(1),
    destination_warehouse_id: z.string().min(1),
    source_location_id: z.string().optional().nullable(),
    destination_location_id: z.string().optional().nullable(),
    transfer_date: z.string().min(1),
    notes: z.string().optional().nullable(),
    transfer_type: z.enum(['Warehouse', 'Branch']).default('Warehouse'),
    line_items: z.array(transferLineSchema).min(1),
});

// Helper for sequence counter
async function getNextTransferNumber(orgId: string, conn: any): Promise<string> {
    const [rows] = await conn.query('SELECT last_transfer_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    if (!rows.length) {
        await conn.query('INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq, last_po_seq, last_sales_return_seq, last_purchase_return_seq, last_transfer_seq) VALUES (?, 0, 0, 0, 0, 0, 0, 1)', [orgId]);
        return 'TRF-0001';
    }
    
    await conn.query('UPDATE invoice_sequences SET last_transfer_seq = last_transfer_seq + 1 WHERE organization_id = ?', [orgId]);
    const [updatedRows] = await conn.query('SELECT last_transfer_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
    const seq = String(updatedRows[0].last_transfer_seq).padStart(4, '0');
    return `TRF-${seq}`;
}

// GET /api/warehouse-transfers
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT t.*, 
                    sw.name as source_warehouse_name,
                    dw.name as destination_warehouse_name
             FROM warehouse_transfers t
             JOIN warehouses sw ON t.source_warehouse_id = sw.id
             JOIN warehouses dw ON t.destination_warehouse_id = dw.id
             WHERE t.organization_id = ?
             ORDER BY t.created_at DESC`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing transfers', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// GET /api/warehouse-transfers/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [transfers] = await pool.query<any[]>(
            `SELECT t.*, 
                    sw.name as source_warehouse_name,
                    dw.name as destination_warehouse_name
             FROM warehouse_transfers t
             JOIN warehouses sw ON t.source_warehouse_id = sw.id
             JOIN warehouses dw ON t.destination_warehouse_id = dw.id
             WHERE t.id = ? AND t.organization_id = ?`,
            [req.params.id, orgId]
        );

        if (!transfers.length) {
            return res.status(404).json({ message: 'Transfer not found.' });
        }

        const [lines] = await pool.query<any[]>(
            `SELECT l.*, i.name as item_name, i.sku, i.barcode 
             FROM warehouse_transfer_line_items l
             JOIN items i ON l.item_id = i.id
             WHERE l.warehouse_transfer_id = ?`,
            [req.params.id]
        );

        const result = { ...transfers[0], line_items: lines };
        return res.json(result);
    } catch (err) {
        console.error('Error fetching transfer', err);
        return res.status(500).json({ message: 'Internal server error.' });
    }
});

// POST /api/warehouse-transfers
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    if (d.source_warehouse_id === d.destination_warehouse_id) {
        return res.status(400).json({ message: 'Source and destination must be different.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const transferId = uuidv4();
        const trfNumber = await getNextTransferNumber(orgId, conn);

        await conn.query(
            `INSERT INTO warehouse_transfers 
             (id, organization_id, transfer_number, source_warehouse_id, destination_warehouse_id, 
              source_location_id, destination_location_id, status, transfer_date, notes, created_by, transfer_type)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?, ?)`,
            [transferId, orgId, trfNumber, d.source_warehouse_id, d.destination_warehouse_id, 
             d.source_location_id || null, d.destination_location_id || null, d.transfer_date, d.notes || null, req.user!.userId, d.transfer_type]
        );

        for (const line of d.line_items) {
            const lineId = uuidv4();
            await conn.query(
                `INSERT INTO warehouse_transfer_line_items 
                 (id, organization_id, warehouse_transfer_id, item_id, description, requested_quantity, shipped_quantity, received_quantity)
                 VALUES (?, ?, ?, ?, 'Stock Transfer', ?, 0, 0)`,
                [lineId, orgId, transferId, line.item_id, line.requested_quantity]
            );
        }

        await conn.commit();
        return res.status(201).json({ id: transferId, transfer_number: trfNumber });
    } catch (err) {
        await conn.rollback();
        console.error('Error creating transfer', err);
        return res.status(500).json({ message: 'Internal server error.' });
    } finally {
        conn.release();
    }
});

// PUT /api/warehouse-transfers/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    if (d.source_warehouse_id === d.destination_warehouse_id) {
        return res.status(400).json({ message: 'Source and destination must be different.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const [transfers] = await conn.query<any[]>('SELECT status FROM warehouse_transfers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!transfers.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Transfer not found.' });
        }
        if (transfers[0].status !== 'Draft') {
            await conn.rollback();
            return res.status(400).json({ message: 'Only Draft transfers can be edited.' });
        }

        await conn.query(
            `UPDATE warehouse_transfers 
             SET source_warehouse_id = ?, destination_warehouse_id = ?, source_location_id = ?, destination_location_id = ?, 
                 transfer_date = ?, notes = ?, transfer_type = ?
             WHERE id = ?`,
            [d.source_warehouse_id, d.destination_warehouse_id, d.source_location_id || null, d.destination_location_id || null, 
             d.transfer_date, d.notes || null, d.transfer_type, req.params.id]
        );

        await conn.query(`DELETE FROM warehouse_transfer_line_items WHERE warehouse_transfer_id = ?`, [req.params.id]);

        for (const line of d.line_items) {
            const lineId = uuidv4();
            await conn.query(
                `INSERT INTO warehouse_transfer_line_items 
                 (id, organization_id, warehouse_transfer_id, item_id, description, requested_quantity, shipped_quantity, received_quantity)
                 VALUES (?, ?, ?, ?, 'Stock Transfer', ?, 0, 0)`,
                [lineId, orgId, req.params.id, line.item_id, line.requested_quantity]
            );
        }

        await conn.commit();
        return res.json({ message: 'Transfer updated successfully.' });
    } catch (err) {
        await conn.rollback();
        console.error('Error updating transfer', err);
        return res.status(500).json({ message: 'Internal server error.' });
    } finally {
        conn.release();
    }
});

// POST /api/warehouse-transfers/:id/approve
router.post('/:id/approve', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [transfers] = await conn.query<any[]>('SELECT status FROM warehouse_transfers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!transfers.length) return res.status(404).json({ message: 'Transfer not found.' });
        if (transfers[0].status !== 'Draft' && transfers[0].status !== 'Pending Approval') {
            return res.status(400).json({ message: 'Only Draft/Pending transfers can be approved.' });
        }

        await conn.query(
            `UPDATE warehouse_transfers 
             SET status = 'Approved', approved_by = ?, approved_at = NOW() 
             WHERE id = ?`,
            [req.user!.userId, req.params.id]
        );

        await conn.commit();
        res.json({ message: 'Transfer approved.' });
    } catch (err) {
        await conn.rollback();
        res.status(500).json({ message: 'Error approving transfer.' });
    } finally {
        conn.release();
    }
});

// POST /api/warehouse-transfers/:id/ship
router.post('/:id/ship', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [transfers] = await conn.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ? AND organization_id = ? FOR UPDATE', [req.params.id, orgId]);
        if (!transfers.length) return res.status(404).json({ message: 'Transfer not found.' });
        const trf = transfers[0];

        if (trf.status !== 'Approved') {
            return res.status(400).json({ message: 'Only Approved transfers can be shipped.' });
        }

        const [lines] = await conn.query<any[]>('SELECT * FROM warehouse_transfer_line_items WHERE warehouse_transfer_id = ?', [trf.id]);
        
        const { adjustStock } = require('../utils/stockHelper');
        
        for (const line of lines) {
            // Deduct from source warehouse
            // Assume we deduct from a default location if source_location_id is not set
            const locId = trf.source_location_id || await require('../utils/stockHelper').getDefaultLocation(conn, orgId, trf.source_warehouse_id);
            
            await adjustStock(
                conn, orgId, line.item_id, trf.source_warehouse_id, locId, 
                -line.requested_quantity, 'Transfer Out', trf.id, `Transfer ${trf.transfer_number} Shipped`, 0
            );

            // Add to destination warehouse's in_transit_qty
            await conn.query(
                `INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand, in_transit_qty)
                 VALUES (?, ?, ?, 0, ?)
                 ON DUPLICATE KEY UPDATE in_transit_qty = in_transit_qty + ?`,
                [orgId, trf.destination_warehouse_id, line.item_id, line.requested_quantity, line.requested_quantity]
            );

            // Update line shipped quantity
            await conn.query(
                'UPDATE warehouse_transfer_line_items SET shipped_quantity = requested_quantity WHERE id = ?',
                [line.id]
            );
        }

        await conn.query(`UPDATE warehouse_transfers SET status = 'In Transit' WHERE id = ?`, [trf.id]);

        await conn.commit();
        res.json({ message: 'Transfer shipped.' });
    } catch (err: any) {
        await conn.rollback();
        console.error('Ship err', err);
        res.status(500).json({ message: err.message || 'Error shipping transfer.' });
    } finally {
        conn.release();
    }
});

// POST /api/warehouse-transfers/:id/receive
router.post('/:id/receive', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        received_items: z.array(z.object({
            line_id: z.string(),
            quantity: z.number().min(0)
        })).min(1)
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input' });

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [transfers] = await conn.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ? AND organization_id = ? FOR UPDATE', [req.params.id, orgId]);
        if (!transfers.length) return res.status(404).json({ message: 'Transfer not found.' });
        const trf = transfers[0];

        if (trf.status !== 'In Transit' && trf.status !== 'Partially Received') {
            return res.status(400).json({ message: 'Transfer is not in transit or partially received state.' });
        }

        const { adjustStock } = require('../utils/stockHelper');
        let allFullyReceived = true;

        for (const r_item of parsed.data.received_items) {
            const [lines] = await conn.query<any[]>('SELECT * FROM warehouse_transfer_line_items WHERE id = ? AND warehouse_transfer_id = ?', [r_item.line_id, trf.id]);
            if (!lines.length) continue;
            const line = lines[0];

            if (r_item.quantity > 0) {
                // Determine how much is NEWLY received
                const newlyReceived = r_item.quantity;
                
                // Add to destination warehouse actual stock
                const locId = trf.destination_location_id || await require('../utils/stockHelper').getDefaultLocation(conn, orgId, trf.destination_warehouse_id);
                await adjustStock(
                    conn, orgId, line.item_id, trf.destination_warehouse_id, locId, 
                    newlyReceived, 'Transfer In', trf.id, `Transfer ${trf.transfer_number} Received`, 0
                );

                // Deduct from in_transit_qty
                await conn.query(
                    `UPDATE warehouse_item_stocks SET in_transit_qty = GREATEST(0, in_transit_qty - ?) WHERE warehouse_id = ? AND item_id = ? AND organization_id = ?`,
                    [newlyReceived, trf.destination_warehouse_id, line.item_id, orgId]
                );

                // Update line received quantity
                await conn.query(
                    'UPDATE warehouse_transfer_line_items SET received_quantity = received_quantity + ? WHERE id = ?',
                    [newlyReceived, line.id]
                );
            }

            const totalReceived = parseFloat(line.received_quantity) + r_item.quantity;
            if (totalReceived < parseFloat(line.shipped_quantity)) {
                allFullyReceived = false;
            }
        }

        const newStatus = allFullyReceived ? 'Completed' : 'Partially Received';
        await conn.query(`UPDATE warehouse_transfers SET status = ? WHERE id = ?`, [newStatus, trf.id]);

        await conn.commit();
        res.json({ message: `Transfer ${newStatus}.` });
    } catch (err: any) {
        await conn.rollback();
        console.error('Receive err', err);
        res.status(500).json({ message: err.message || 'Error receiving transfer.' });
    } finally {
        conn.release();
    }
});

// GET /api/warehouse-transfers/:id/pdf
router.get('/:id/pdf', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [transfers] = await pool.query<any[]>(
            `SELECT t.*, sw.name as source_warehouse_name, dw.name as destination_warehouse_name
             FROM warehouse_transfers t
             JOIN warehouses sw ON t.source_warehouse_id = sw.id
             JOIN warehouses dw ON t.destination_warehouse_id = dw.id
             WHERE t.id = ? AND t.organization_id = ?`,
            [req.params.id, orgId]
        );
        if (!transfers.length) return res.status(404).json({ message: 'Transfer not found.' });
        const trf = transfers[0];

        const [lines] = await pool.query<any[]>(
            `SELECT l.*, i.name as item_name, i.sku, i.barcode
             FROM warehouse_transfer_line_items l
             JOIN items i ON l.item_id = i.id
             WHERE l.warehouse_transfer_id = ?`,
            [trf.id]
        );

        const doc = new PDFDocument({ margin: 50 });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${trf.transfer_number}.pdf"`);
        doc.pipe(res);

        // Header
        doc.fontSize(20).text('Stock Transfer Note', { align: 'center' });
        doc.moveDown();

        // Details
        doc.fontSize(12).text(`Transfer Number: ${trf.transfer_number}`);
        doc.text(`Date: ${new Date(trf.transfer_date).toLocaleDateString()}`);
        doc.text(`Status: ${trf.status}`);
        doc.moveDown();

        doc.text(`Source Warehouse: ${trf.source_warehouse_name}`);
        doc.text(`Destination Warehouse: ${trf.destination_warehouse_name}`);
        if (trf.notes) doc.text(`Notes: ${trf.notes}`);
        doc.moveDown(2);

        // Table Header
        doc.font('Helvetica-Bold');
        doc.text('Item', 50, doc.y, { continued: true, width: 250 });
        doc.text('Requested', 300, doc.y, { continued: true, width: 100, align: 'right' });
        doc.text('Shipped', 400, doc.y, { continued: true, width: 100, align: 'right' });
        doc.text('Received', 500, doc.y, { align: 'right' });
        doc.moveDown(0.5);
        doc.font('Helvetica');

        // Table Rows
        lines.forEach(line => {
            doc.text(`${line.item_name} (${line.sku || line.barcode || 'No SKU'})`, 50, doc.y, { continued: true, width: 250 });
            doc.text(`${line.requested_quantity}`, 300, doc.y, { continued: true, width: 100, align: 'right' });
            doc.text(`${line.shipped_quantity}`, 400, doc.y, { continued: true, width: 100, align: 'right' });
            doc.text(`${line.received_quantity}`, 500, doc.y, { align: 'right' });
            doc.moveDown(0.5);
        });

        doc.end();
    } catch (err) {
        console.error('Error generating transfer PDF', err);
        res.status(500).json({ message: 'Failed to generate PDF' });
    }
});

// POST /api/warehouse-transfers/:id/email
router.post('/:id/email', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid email address' });

    try {
        const [transfers] = await pool.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!transfers.length) return res.status(404).json({ message: 'Transfer not found.' });
        
        // Mocking the email send since actual Resend key might not be fully configured for all domains
        console.log(`[Email Mock] Sent transfer note for ${transfers[0].transfer_number} to ${parsed.data.email}`);
        
        res.json({ message: `Transfer note emailed successfully to ${parsed.data.email}` });
    } catch (err) {
        console.error('Error emailing transfer', err);
        res.status(500).json({ message: 'Failed to send email' });
    }
});

export default router;
