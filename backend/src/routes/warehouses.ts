import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const warehouseSchema = z.object({
    name: z.string().min(1),
    code: z.string().min(1),
    address: z.string().optional().nullable(),
});

const transferLineSchema = z.object({
    item_id: z.string().min(1),
    quantity: z.number().positive(),
});

const transferSchema = z.object({
    source_warehouse_id: z.string().min(1),
    destination_warehouse_id: z.string().min(1),
    source_location_id: z.string().optional().nullable(),
    destination_location_id: z.string().optional().nullable(),
    transfer_date: z.string().min(1),
    notes: z.string().optional().nullable(),
    status: z.enum(['Draft', 'Transit', 'Completed']).default('Completed'),
    line_items: z.array(transferLineSchema).min(1),
});

// Helper for sequence counter auto-generation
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

// GET /api/warehouses
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT w.*, 
                    COALESCE(COUNT(s.item_id), 0) as total_products, 
                    COALESCE(SUM(s.quantity_on_hand), 0.00) as total_quantity
             FROM warehouses w
             LEFT JOIN warehouse_item_stocks s ON w.id = s.warehouse_id
             WHERE w.organization_id = ? AND w.is_active = TRUE
             GROUP BY w.id
             ORDER BY w.name`,
            [orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing warehouses', err);
        return res.status(500).json({ message: 'Internal server error listing warehouses.' });
    }
});

// POST /api/warehouses
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = warehouseSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const id = uuidv4();
    try {
        // Verify unique warehouse code per organization
        const [existing] = await pool.query<any[]>(
            'SELECT id FROM warehouses WHERE organization_id = ? AND code = ?',
            [orgId, d.code.toUpperCase()]
        );
        if (existing.length) {
            return res.status(400).json({ message: `Warehouse code '${d.code.toUpperCase()}' is already in use.` });
        }

        await pool.query(
            `INSERT INTO warehouses (id, organization_id, name, code, address, is_active)
             VALUES (?, ?, ?, ?, ?, TRUE)`,
            [id, orgId, d.name, d.code.toUpperCase(), d.address || null]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM warehouses WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        console.error('Error creating warehouse', err);
        return res.status(500).json({ message: 'Internal server error creating warehouse.' });
    }
});

// GET /api/warehouses/:id/stock
router.get('/:id/stock', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [stocks] = await pool.query<any[]>(
            `SELECT s.quantity_on_hand, i.id as item_id, i.name as item_name, i.description, 
                    i.unit_price, i.barcode, c.name as category_name, u.short_name as unit
             FROM warehouse_item_stocks s
             JOIN items i ON s.item_id = i.id
             LEFT JOIN item_categories c ON i.category_id = c.id
             LEFT JOIN uoms u ON i.uom_id = u.id
             WHERE s.warehouse_id = ? AND s.organization_id = ?
             ORDER BY i.name`,
            [req.params.id, orgId]
        );
        return res.json(stocks);
    } catch (err) {
        console.error('Error retrieving warehouse stock', err);
        return res.status(500).json({ message: 'Internal server error retrieving warehouse stock.' });
    }
});

// POST /api/warehouses/transfer (Transactional Stock Transfer - Pathway A & B)
router.post('/transfer', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    if (d.source_warehouse_id === d.destination_warehouse_id) {
        return res.status(400).json({ message: 'Source and destination warehouses must be different.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Verify warehouses exist
        const [sourceWH] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ? AND organization_id = ?', [d.source_warehouse_id, orgId]);
        const [destWH] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ? AND organization_id = ?', [d.destination_warehouse_id, orgId]);

        if (!sourceWH.length || !destWH.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Source or destination warehouse not found.' });
        }

        const transferId = uuidv4();
        const trfNumber = await getNextTransferNumber(orgId, conn);
        const { getDefaultLocation, adjustStock } = require('../utils/stockHelper');

        // Resolve shelf location coordinates
        const sourceLocId = d.source_location_id || await getDefaultLocation(conn, orgId, d.source_warehouse_id);
        const destLocId = d.destination_location_id || await getDefaultLocation(conn, orgId, d.destination_warehouse_id);

        // 2. Insert Stock Transfer header
        await conn.query(
            `INSERT INTO warehouse_transfers (id, organization_id, transfer_number, source_warehouse_id, destination_warehouse_id, source_location_id, destination_location_id, status, transfer_date, notes, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [transferId, orgId, trfNumber, d.source_warehouse_id, d.destination_warehouse_id, sourceLocId, destLocId, d.status, d.transfer_date, d.notes || null, req.user!.userId]
        );

        // 3. Process each line item
        for (const line of d.line_items) {
            // Insert line item transfer row
            const lineId = uuidv4();
            await conn.query(
                `INSERT INTO warehouse_transfer_line_items (id, organization_id, warehouse_transfer_id, item_id, description, quantity)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [lineId, orgId, transferId, line.item_id, `Stock Transfer line item`, line.quantity]
            );

            const [itemData] = await conn.query<any[]>('SELECT purchase_price, name FROM items WHERE id = ?', [line.item_id]);
            const itemPrice = itemData[0]?.purchase_price || 0.00;
            const itemName = itemData[0]?.name || 'Item';

            // Deduct stock from source shelf if status is Transit or Completed (Pathway B / Direct or pathway A mid stage)
            if (d.status === 'Transit' || d.status === 'Completed') {
                const [sourceStock] = await conn.query<any[]>(
                    'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                    [sourceLocId, line.item_id]
                );

                const sourceQty = sourceStock.length ? parseFloat(sourceStock[0].quantity_on_hand) : 0;
                if (sourceQty < line.quantity) {
                    await conn.rollback();
                    return res.status(400).json({ 
                        message: `Insufficient stock for item '${itemName}' at source shelf. Available: ${sourceQty.toFixed(2)}, required: ${line.quantity.toFixed(2)}.`
                    });
                }

                // Deduct stock from source shelf location
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.source_warehouse_id,
                    sourceLocId,
                    -line.quantity,
                    'Transfer Out',
                    transferId,
                    `Warehouse Transfer #${trfNumber} - Out of ${sourceWH[0].name} into ${destWH[0].name}`,
                    itemPrice
                );
            }

            // Add stock to destination shelf if status is Completed
            if (d.status === 'Completed') {
                // Add stock to destination shelf location
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    d.destination_warehouse_id,
                    destLocId,
                    line.quantity,
                    'Transfer In',
                    transferId,
                    `Warehouse Transfer #${trfNumber} - Into ${destWH[0].name} from ${sourceWH[0].name}`,
                    itemPrice
                );
            }
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ?', [transferId]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        console.error('Error executing stock transfer', err);
        return res.status(500).json({ message: 'Internal server error executing stock transfer.' });
    } finally {
        conn.release();
    }
});

// PUT /api/warehouses/transfer/:id/status (Transition status for multi-stage Pathway A Requisition)
router.put('/transfer/:id/status', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.object({
        status: z.enum(['Transit', 'Completed', 'Cancelled']),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const newStatus = parsed.data.status;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Fetch current transfer
        const [transfers] = await conn.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
        if (!transfers.length) {
            await conn.rollback();
            return res.status(404).json({ message: 'Transfer record not found.' });
        }

        const trf = transfers[0];
        const oldStatus = trf.status;

        if (oldStatus === newStatus) {
            await conn.rollback();
            return res.status(400).json({ message: `Transfer is already in '${newStatus}' status.` });
        }

        if (oldStatus === 'Completed' || oldStatus === 'Cancelled') {
            await conn.rollback();
            return res.status(400).json({ message: `Cannot change status of a completed or cancelled transfer.` });
        }

        const [lines] = await conn.query<any[]>('SELECT * FROM warehouse_transfer_line_items WHERE warehouse_transfer_id = ?', [trf.id]);
        const { adjustStock } = require('../utils/stockHelper');

        // Verify warehouses exist names
        const [sourceWH] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [trf.source_warehouse_id]);
        const [destWH] = await conn.query<any[]>('SELECT name FROM warehouses WHERE id = ?', [trf.destination_warehouse_id]);

        // Stage 1: Transitioning Draft -> Transit
        if (oldStatus === 'Draft' && newStatus === 'Transit') {
            for (const line of lines) {
                // Verify source stock level
                const [sourceStock] = await conn.query<any[]>(
                    'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                    [trf.source_location_id, line.item_id]
                );

                const sourceQty = sourceStock.length ? parseFloat(sourceStock[0].quantity_on_hand) : 0;
                if (sourceQty < line.quantity) {
                    const [itemInfo] = await conn.query<any[]>('SELECT name, purchase_price FROM items WHERE id = ?', [line.item_id]);
                    await conn.rollback();
                    return res.status(400).json({ 
                        message: `Insufficient stock for item '${itemInfo[0]?.name || 'Unknown'}'. Available: ${sourceQty.toFixed(2)}, required: ${line.quantity.toFixed(2)}.`
                    });
                }

                const [itemInfo] = await conn.query<any[]>('SELECT purchase_price FROM items WHERE id = ?', [line.item_id]);
                const itemPrice = itemInfo[0]?.purchase_price || 0.00;

                // Deduct stock from source shelf location
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    trf.source_warehouse_id,
                    trf.source_location_id,
                    -line.quantity,
                    'Transfer Out',
                    trf.id,
                    `Warehouse Requisition #${trf.transfer_number} - Dispatched out of ${sourceWH[0].name}`,
                    itemPrice
                );
            }
        }

        // Stage 2: Transitioning Transit -> Completed
        if (oldStatus === 'Transit' && newStatus === 'Completed') {
            for (const line of lines) {
                const [itemInfo] = await conn.query<any[]>('SELECT purchase_price FROM items WHERE id = ?', [line.item_id]);
                const itemPrice = itemInfo[0]?.purchase_price || 0.00;

                // Add stock to destination shelf location
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    trf.destination_warehouse_id,
                    trf.destination_location_id,
                    line.quantity,
                    'Transfer In',
                    trf.id,
                    `Warehouse Requisition #${trf.transfer_number} - Received into ${destWH[0].name}`,
                    itemPrice
                );
            }
        }

        // Stage 3: Transitioning Draft -> Completed directly
        if (oldStatus === 'Draft' && newStatus === 'Completed') {
            for (const line of lines) {
                // Verify source stock level
                const [sourceStock] = await conn.query<any[]>(
                    'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                    [trf.source_location_id, line.item_id]
                );

                const sourceQty = sourceStock.length ? parseFloat(sourceStock[0].quantity_on_hand) : 0;
                if (sourceQty < line.quantity) {
                    const [itemInfo] = await conn.query<any[]>('SELECT name FROM items WHERE id = ?', [line.item_id]);
                    await conn.rollback();
                    return res.status(400).json({ 
                        message: `Insufficient stock for item '${itemInfo[0]?.name || 'Unknown'}'. Available: ${sourceQty.toFixed(2)}, required: ${line.quantity.toFixed(2)}.`
                    });
                }

                const [itemInfo] = await conn.query<any[]>('SELECT purchase_price FROM items WHERE id = ?', [line.item_id]);
                const itemPrice = itemInfo[0]?.purchase_price || 0.00;

                // Deduct from source
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    trf.source_warehouse_id,
                    trf.source_location_id,
                    -line.quantity,
                    'Transfer Out',
                    trf.id,
                    `Warehouse Transfer #${trf.transfer_number} - Out of ${sourceWH[0].name}`,
                    itemPrice
                );

                // Add to destination
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    trf.destination_warehouse_id,
                    trf.destination_location_id,
                    line.quantity,
                    'Transfer In',
                    trf.id,
                    `Warehouse Transfer #${trf.transfer_number} - Into ${destWH[0].name}`,
                    itemPrice
                );
            }
        }

        // Stage 4: Transitioning Transit -> Cancelled (Return stock to source)
        if (oldStatus === 'Transit' && newStatus === 'Cancelled') {
            for (const line of lines) {
                const [itemInfo] = await conn.query<any[]>('SELECT purchase_price FROM items WHERE id = ?', [line.item_id]);
                const itemPrice = itemInfo[0]?.purchase_price || 0.00;

                // Return stock to source shelf location
                await adjustStock(
                    conn,
                    orgId,
                    line.item_id,
                    trf.source_warehouse_id,
                    trf.source_location_id,
                    line.quantity,
                    'Transfer Cancelled Inward',
                    trf.id,
                    `Warehouse Requisition #${trf.transfer_number} - Cancelled, stock returned to ${sourceWH[0].name}`,
                    itemPrice
                );
            }
        }

        // Update database transfer record status
        await conn.query('UPDATE warehouse_transfers SET status = ? WHERE id = ?', [newStatus, trf.id]);

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM warehouse_transfers WHERE id = ?', [trf.id]);
        return res.json(rows[0]);
    } catch (err: any) {
        await conn.rollback();
        console.error('Error transitioning stock transfer status', err);
        return res.status(500).json({ message: 'Internal server error.', error: err.message });
    } finally {
        conn.release();
    }
});

// GET /api/warehouses/:id/locations — List all spatial locations
router.get('/:id/locations', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT l.*, 
                    COALESCE(SUM(s.quantity_on_hand), 0) as total_quantity, 
                    COUNT(s.item_id) as total_items
             FROM warehouse_locations l
             LEFT JOIN warehouse_location_stocks s ON l.id = s.location_id
             WHERE l.warehouse_id = ? AND l.organization_id = ?
             GROUP BY l.id
             ORDER BY l.zone, l.aisle, l.rack, l.shelf`,
            [req.params.id, orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing warehouse locations', err);
        return res.status(500).json({ message: 'Internal server error listing warehouse locations.' });
    }
});

// POST /api/warehouses/:id/locations — Create a spatial location shelf
router.post('/:id/locations', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const warehouseId = req.params.id;
    const locationSchema = z.object({
        zone: z.string().min(1).default('Zone A'),
        aisle: z.string().min(1).default('Aisle 1'),
        rack: z.string().min(1).default('Rack 1'),
        shelf: z.string().min(1).default('Shelf 1'),
        code: z.string().min(1),
        name: z.string().min(1)
    });

    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    const id = uuidv4();
    try {
        const [existing] = await pool.query<any[]>(
            'SELECT id FROM warehouse_locations WHERE organization_id = ? AND code = ?',
            [orgId, d.code.toUpperCase()]
        );
        if (existing.length) {
            return res.status(400).json({ message: `Location code '${d.code.toUpperCase()}' is already in use.` });
        }

        await pool.query(
            `INSERT INTO warehouse_locations (id, organization_id, warehouse_id, zone, aisle, rack, shelf, code, name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, orgId, warehouseId, d.zone, d.aisle, d.rack, d.shelf, d.code.toUpperCase(), d.name]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM warehouse_locations WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        console.error('Error creating warehouse location', err);
        return res.status(500).json({ message: 'Internal server error creating warehouse location.' });
    }
});

// GET /api/warehouses/:id/locations/stock — Retrieve shelf stocks for a specific location
router.get('/:id/locations/stock', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT s.quantity_on_hand, i.id as item_id, i.name as item_name, i.description, 
                    i.unit_price, i.barcode, u.short_name as unit,
                    l.id as location_id, l.code as location_code, l.name as location_name
             FROM warehouse_location_stocks s
             JOIN items i ON s.item_id = i.id
             LEFT JOIN uoms u ON i.uom_id = u.id
             JOIN warehouse_locations l ON s.location_id = l.id
             WHERE s.warehouse_id = ? AND s.organization_id = ?
             ORDER BY l.code, i.name`,
            [req.params.id, orgId]
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error retrieving location stock details', err);
        return res.status(500).json({ message: 'Internal server error retrieving location stock details.' });
    }
});

export default router;
