import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';

const router = Router();

const locationSchema = z.object({
    location_id: z.string().min(1),
    warehouse_id: z.string().min(1),
    zone: z.string().optional(),
    aisle_number: z.string().optional(),
    rack_number: z.string().optional(),
    shelf_level: z.string().optional(),
    bin_position: z.string().optional(),
    location_type: z.string().optional(),
    barcode_qr: z.string().optional(),
    status: z.string().optional(),
    length: z.number().optional().nullable(),
    width: z.number().optional().nullable(),
    height: z.number().optional().nullable(),
    max_weight_capacity: z.number().optional().nullable()
});

// GET /api/locations
// Returns location grids and optionally shelf assignments if `include_inventory=true` is passed.
router.get('/', requireAuth, async (req: Request, res: Response) => {
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT * FROM location_master ORDER BY location_id ASC`
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing locations', err);
        return res.status(500).json({ message: 'Internal server error listing locations.' });
    }
});

// GET /api/locations/inventory
// Returns a joined grid mapping of locations and what items are exactly on them (the dashboard view)
router.get('/inventory', requireAuth, async (req: Request, res: Response) => {
    try {
        const [rows] = await pool.query<any[]>(
            `SELECT 
                lm.location_id,
                lm.zone,
                lm.aisle_number,
                lm.rack_number,
                lm.location_type,
                i.sku as sku,
                isa.batch_number as batch,
                COALESCE(isa.quantity_on_hand, 0) as on_hand,
                COALESCE(isa.quantity_allocated, 0) as allocated,
                lm.current_volume_utilization as capacity_utilization
             FROM location_master lm
             LEFT JOIN item_shelf_assignment isa ON lm.location_id = isa.location_id
             LEFT JOIN items i ON isa.item_id = i.id
             ORDER BY lm.location_id ASC`
        );
        return res.json(rows);
    } catch (err) {
        console.error('Error listing location inventory', err);
        return res.status(500).json({ message: 'Internal server error listing location inventory.' });
    }
});

// POST /api/locations
router.post('/', requireAuth, async (req: Request, res: Response) => {
    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    try {
        // Verify unique location_id
        const [existing] = await pool.query<any[]>(
            'SELECT location_id FROM location_master WHERE location_id = ?',
            [d.location_id]
        );
        if (existing.length) {
            return res.status(400).json({ message: `Location ID '${d.location_id}' is already in use.` });
        }

        await pool.query(
            `INSERT INTO location_master 
             (location_id, warehouse_id, zone, aisle_number, rack_number, shelf_level, bin_position, location_type, barcode_qr, status, length, width, height, max_weight_capacity)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              d.location_id, d.warehouse_id, 
              d.zone || null, d.aisle_number || null, d.rack_number || null, 
              d.shelf_level || null, d.bin_position || null, d.location_type || 'Storage', 
              d.barcode_qr || d.location_id, d.status || 'Active', 
              d.length || null, d.width || null, d.height || null, d.max_weight_capacity || null
            ]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM location_master WHERE location_id = ?', [d.location_id]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        console.error('Error creating location', err);
        return res.status(500).json({ message: 'Internal server error creating location.' });
    }
});

// GET /api/locations/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    try {
        const [rows] = await pool.query<any[]>('SELECT * FROM location_master WHERE location_id = ?', [req.params.id]);
        if (!rows.length) return res.status(404).json({ message: 'Location not found' });
        return res.json(rows[0]);
    } catch (err) {
        console.error('Error fetching location', err);
        return res.status(500).json({ message: 'Internal server error' });
    }
});

// PUT /api/locations/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const d = parsed.data;
    try {
        const [existing] = await pool.query<any[]>('SELECT * FROM location_master WHERE location_id = ?', [req.params.id]);
        if (!existing.length) return res.status(404).json({ message: 'Location not found' });

        // If trying to change location_id, check if new one exists
        if (d.location_id !== req.params.id) {
            const [check] = await pool.query<any[]>('SELECT location_id FROM location_master WHERE location_id = ?', [d.location_id]);
            if (check.length) return res.status(400).json({ message: `Location ID '${d.location_id}' is already in use.` });
        }

        await pool.query(
            `UPDATE location_master SET 
                location_id = ?, warehouse_id = ?, zone = ?, aisle_number = ?, rack_number = ?, shelf_level = ?, bin_position = ?, location_type = ?, barcode_qr = ?, status = ?, length = ?, width = ?, height = ?, max_weight_capacity = ?
             WHERE location_id = ?`,
            [
              d.location_id, d.warehouse_id, 
              d.zone || null, d.aisle_number || null, d.rack_number || null, 
              d.shelf_level || null, d.bin_position || null, d.location_type || 'Storage', 
              d.barcode_qr || d.location_id, d.status || 'Active', 
              d.length || null, d.width || null, d.height || null, d.max_weight_capacity || null,
              req.params.id
            ]
        );

        const [rows] = await pool.query<any[]>('SELECT * FROM location_master WHERE location_id = ?', [d.location_id]);
        return res.json(rows[0]);
    } catch (err) {
        console.error('Error updating location', err);
        return res.status(500).json({ message: 'Internal server error updating location.' });
    }
});

export default router;
