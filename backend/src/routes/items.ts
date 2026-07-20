import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { RowDataPacket } from 'mysql2';
import { requireAuth, getOrgId } from '../middleware/auth';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

const router = Router();

const baseItemSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional().nullable(),
    unit_price: z.number().min(0),
    tax_id: z.string().optional().nullable(),
    uom_id: z.string().optional().nullable(),
    category_id: z.string().optional().nullable(),
    subcategory_id: z.string().optional().nullable(),
    brand_id: z.string().optional().nullable(),
    barcode: z.string().optional().nullable(),
    alternate_barcode: z.string().optional().nullable(),
    qr_code: z.string().optional().nullable(),
    sku: z.string().min(1),
    short_name: z.string().optional().nullable(),
    item_type: z.enum(['Stock', 'Service', 'Combo', 'Gift Card', 'Non-Stock']).default('Stock'),
    image_url: z.string().optional().nullable(),
    is_active: z.boolean().optional(),
    
    // Inventory tracking additions
    opening_stock: z.number().default(0),
    opening_stock_rate: z.number().default(0),
    purchase_price: z.number().default(0),
    has_batch_tracking: z.boolean().default(false),
    batch_strategy: z.enum(['FEFO', 'FIFO', 'MANUAL']).default('MANUAL'),
    inventory_tracking_enabled: z.boolean().default(true),
    purchase_uom_id: z.string().optional().nullable(),
    sales_uom_id: z.string().optional().nullable(),
    uom_conversion_factor: z.number().optional().nullable(),
    minimum_stock_level: z.number().default(0),
    reorder_level: z.number().default(0),
    reorder_quantity: z.number().default(0),
    maximum_stock_level: z.number().default(0),
    safety_stock: z.number().default(0),
    default_warehouse_id: z.string().optional().nullable(),
    default_location: z.string().optional().nullable(),
    expiry_tracking_enabled: z.boolean().default(false),
    serial_number_tracking_enabled: z.boolean().default(false),
    lot_number_tracking_enabled: z.boolean().default(false),
    negative_stock_allowed: z.boolean().default(false),
    weight: z.number().optional().nullable(),
    volume: z.number().optional().nullable(),
    dimensions: z.string().optional().nullable(),
    
    // Pricing
    cost_price: z.number().default(0),
    wholesale_price: z.number().default(0),
    online_price: z.number().default(0),
    franchise_price: z.number().default(0),
    promotional_price: z.number().default(0),
    effective_from_date: z.string().optional().nullable(),
    effective_to_date: z.string().optional().nullable(),
    markup_percentage: z.number().default(0),
    tax_inclusive_price: z.boolean().default(false),
    multi_price_levels: z.boolean().default(false),
    currency: z.string().default('KES'),
    
    // Purchase Workflow
    preferred_vendor_id: z.string().optional().nullable(),
    vendor_item_code: z.string().optional().nullable(),
    vendor_barcode: z.string().optional().nullable(),
    purchase_tax_id: z.string().optional().nullable(),
    minimum_order_quantity: z.number().default(0),
    vendor_lead_time_days: z.number().default(0),
    vendor_warranty_days: z.number().default(0),
    returnable_to_vendor: z.boolean().default(false),
    
    // Sales & POS Configuration
    pos_enabled: z.boolean().default(true),
    purchase_enabled: z.boolean().default(true),
    sales_enabled: z.boolean().default(true),
    online_ordering_enabled: z.boolean().default(false),
    discount_allowed: z.boolean().default(true),
    open_price_allowed: z.boolean().default(false),
    refund_allowed: z.boolean().default(true),
    loyalty_eligible: z.boolean().default(true),
    commission_eligible: z.boolean().default(false),
    age_restricted: z.boolean().default(false),
    weighing_scale_enabled: z.boolean().default(false),
    is_combo_item: z.boolean().default(false),
    has_variants: z.boolean().default(false),
    printer_group_id: z.string().optional().nullable(),
    default_printer_routing: z.string().optional().nullable(),
    preparation_time_mins: z.number().default(0),
    touch_pos_position: z.number().default(0),
    color_code: z.string().optional().nullable(),

    // Variant & Matrix Management
    variant_parent_id: z.string().optional().nullable(),
    variant_attribute: z.string().optional().nullable(),
    variant_value: z.string().optional().nullable(),
    matrix_item_enabled: z.boolean().default(false),
    is_default_variant: z.boolean().default(false),

    // Tax & Compliance
    custom_tax_percentage: z.number().optional().nullable(),
    hsn_code: z.string().optional().nullable(),
    country_of_origin: z.string().optional().nullable(),
    deposit_fee: z.number().default(0),
    environmental_fee: z.number().default(0),

    // Multi-Branch & Warehouse
    available_in_all_branches: z.boolean().default(true),
    branch_pricing_enabled: z.boolean().default(false),
    branch_reorder_level_enabled: z.boolean().default(false),
    warehouse_assignment_id: z.string().optional().nullable(),
    transferable_item: z.boolean().default(true),
    transfer_cost: z.number().default(0),
    default_dispatch_warehouse_id: z.string().optional().nullable(),

    // AR/AP Workflow
    credit_sale_allowed: z.boolean().default(true),
    customer_return_allowed: z.boolean().default(true),
    item_credit_limit_override: z.number().optional().nullable(),
    backorder_allowed: z.boolean().default(false),
    purchase_approval_required: z.boolean().default(false),
    preferred_purchase_branch_id: z.string().optional().nullable(),

    // Migration & Import Fields
    legacy_item_code: z.string().optional().nullable(),
    legacy_barcode: z.string().optional().nullable(),
    old_system_qty: z.number().optional().nullable(),
    old_system_value: z.number().optional().nullable(),
    migration_batch_id: z.string().optional().nullable(),
    import_source: z.string().optional().nullable(),
    imported_date: z.string().optional().nullable(),
    data_validation_status: z.string().default('Pending'),

    // Multiple barcodes
    barcodes: z.array(z.object({
        id: z.string().optional(),
        barcode: z.string(),
        uom_id: z.string()
    })).optional().nullable(),

    // Multiple Unit Conversions
    unit_conversions: z.array(z.object({
        id: z.string().optional(),
        uom_id: z.string(),
        conversion_factor: z.number().min(0.0001),
        cost_price: z.number().optional().nullable(),
        retail_price: z.number().optional().nullable(),
        barcode: z.string().optional().nullable()
    })).optional().nullable(),
    
    // Explicit shelf mapping
    shelf_location_id: z.string().optional().nullable(),
});

const itemSchema = baseItemSchema.superRefine((data, ctx) => {
    // Classification Matrix Rules
    if (data.item_type === 'Stock') {
        if (!data.inventory_tracking_enabled || !data.pos_enabled || !data.purchase_enabled || !data.sales_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Stock items must have Inventory, POS, Purchase, and Sales enabled."});
        }
    } else if (data.item_type === 'Service') {
        if (data.inventory_tracking_enabled || data.purchase_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Service items cannot have Inventory or Purchase enabled."});
        }
        if (!data.pos_enabled || !data.sales_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Service items must have POS and Sales enabled."});
        }
    } else if (data.item_type === 'Combo') {
        if (!data.pos_enabled || !data.sales_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Combo items must have POS and Sales enabled."});
        }
    } else if (data.item_type === 'Gift Card') {
        if (data.inventory_tracking_enabled || data.purchase_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Gift Cards cannot have Inventory or Purchase enabled."});
        }
        if (!data.pos_enabled || !data.sales_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Gift Cards must have POS and Sales enabled."});
        }
    } else if (data.item_type === 'Non-Stock') {
        if (data.inventory_tracking_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Non-Stock items cannot have Inventory enabled."});
        }
        if (!data.purchase_enabled || !data.sales_enabled) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Non-Stock items must have Purchase and Sales enabled."});
        }
    }
});

// GET /api/items
router.get('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const search = req.query.search as string | undefined;
    const customerId = req.query.customer_id as string | undefined;
    const includeInactive = req.query.includeInactive === 'true';
    
    let sql = `
      SELECT i.*, 
             c.name as category_name, 
             sc.name as subcategory_name, 
             b.name as brand_name,
             u.short_name as unit
    `;

    if (customerId) {
        sql += `
             , COALESCE(pli.custom_price, i.unit_price) as unit_price
        `;
    }

    sql += `
      FROM items i
      LEFT JOIN item_groups c ON i.category_id = c.id
      LEFT JOIN item_categories sc ON i.subcategory_id = sc.id
      LEFT JOIN brands b ON i.brand_id = b.id
      LEFT JOIN uoms u ON i.uom_id = u.id
    `;

    if (customerId) {
        sql += `
          LEFT JOIN price_list_customers plc ON plc.customer_id = ?
          LEFT JOIN price_lists pl ON pl.id = plc.price_list_id AND pl.is_active = TRUE AND pl.effective_from <= CURRENT_DATE()
          LEFT JOIN price_list_items pli ON pli.item_id = i.id AND pli.price_list_id = pl.id
        `;
    }

    sql += ` WHERE i.organization_id = ?`;

    const params: any[] = customerId ? [customerId, orgId] : [orgId];

    if (!includeInactive) {
        sql += ' AND i.is_active = TRUE';
    }

    if (search) {
        sql += ' AND (i.name LIKE ? OR i.description LIKE ? OR i.barcode LIKE ? OR i.sku LIKE ? OR i.short_name LIKE ? OR EXISTS (SELECT 1 FROM item_barcodes ib WHERE ib.item_id = i.id AND ib.barcode LIKE ?))';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    
    if (customerId) {
        // Group by item to avoid duplicates if multiple price lists apply (though they shouldn't)
        sql += ' GROUP BY i.id';
    }

    sql += ' ORDER BY i.name';
    const [rows] = await pool.query<any[]>(sql, params);
    
    // Fetch warehouse stocks and merge into rows
    const [stockRows] = await pool.query<any[]>('SELECT item_id, warehouse_id, quantity_on_hand FROM warehouse_item_stocks WHERE organization_id = ?', [orgId]);
    const stockMap: Record<string, Record<string, number>> = {};
    for (const sr of stockRows) {
        if (!stockMap[sr.item_id]) stockMap[sr.item_id] = {};
        stockMap[sr.item_id][sr.warehouse_id] = parseFloat(sr.quantity_on_hand) || 0;
    }
    
    for (const r of rows) {
        r.location_stocks = stockMap[r.id] || {};
    }

    return res.json(rows);
});

// GET /api/items/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const sql = `
      SELECT i.*, c.name as category_name, sc.name as subcategory_name, b.name as brand_name, u.short_name as unit,
        (SELECT location_id FROM item_shelf_assignment WHERE item_id = i.id LIMIT 1) as shelf_location_id
      FROM items i 
      LEFT JOIN item_groups c ON i.category_id = c.id
      LEFT JOIN item_categories sc ON i.subcategory_id = sc.id 
      LEFT JOIN brands b ON i.brand_id = b.id
      LEFT JOIN uoms u ON i.uom_id = u.id
      WHERE i.id = ? AND i.organization_id = ?
    `;
    const [rows] = await pool.query<any[]>(sql, [req.params.id, orgId]);
    if (!rows.length) return res.status(404).json({ message: 'Item not found.' });
    
    const item = rows[0];
    const [barcodes] = await pool.query<any[]>(
        'SELECT id, barcode, uom_id FROM item_barcodes WHERE item_id = ?', 
        [item.id]
    );
    item.barcodes = barcodes;
    
    const [conversions] = await pool.query<any[]>(
        'SELECT id, uom_id, conversion_factor, cost_price, retail_price, barcode FROM item_unit_conversions WHERE item_id = ?', 
        [item.id]
    );
    item.unit_conversions = conversions;
    
    return res.json(item);
});

// POST /api/items
// Bulk Validate
router.post('/bulk-validate', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = (req as any).user.orgId;
        const items = req.body.items;
        if (!Array.isArray(items)) {
            return res.status(400).json({ error: 'items must be an array' });
        }

        // Fetch existing SKUs and Barcodes
        const [existingRows] = await pool.query<RowDataPacket[]>('SELECT sku, barcode FROM items WHERE org_id = ?', [orgId]);
        const existingSkus = new Set(existingRows.map(r => r.sku));
        const existingBarcodes = new Set(existingRows.map(r => r.barcode).filter(Boolean));

        const validatedItems = items.map((item, index) => {
            const errors: string[] = [];
            
            // Missing mandatory fields
            if (!item.name) errors.push('Item Name is required');
            if (!item.sku) errors.push('SKU is required');
            if (item.unit_price === undefined || item.unit_price === null) errors.push('Unit Price is required');
            if (!item.item_type) errors.push('Item Type is required');

            // Negative price prevention
            if (item.unit_price < 0) errors.push('Unit Price cannot be negative');
            if (item.cost_price && item.cost_price < 0) errors.push('Cost Price cannot be negative');

            // Duplicate SKU check
            if (item.sku && existingSkus.has(item.sku)) {
                errors.push(`SKU ${item.sku} already exists in the database`);
            }
            // Check duplicates within the payload
            const duplicateSkuInPayload = items.filter((i, idx) => idx !== index && i.sku === item.sku).length > 0;
            if (item.sku && duplicateSkuInPayload) {
                errors.push(`SKU ${item.sku} is duplicated in the upload file`);
            }

            // Duplicate barcode check
            if (item.barcode && existingBarcodes.has(item.barcode)) {
                errors.push(`Barcode ${item.barcode} already exists in the database`);
            }
            const duplicateBarcodeInPayload = items.filter((i, idx) => idx !== index && i.barcode && i.barcode === item.barcode).length > 0;
            if (item.barcode && duplicateBarcodeInPayload) {
                errors.push(`Barcode ${item.barcode} is duplicated in the upload file`);
            }

            return { ...item, errors, isValid: errors.length === 0 };
        });

        res.json({ items: validatedItems });
    } catch (error) {
        console.error('Bulk validation error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Bulk Import
router.post('/bulk-import', requireAuth, async (req: Request, res: Response) => {
    const connection = await pool.getConnection();
    try {
        const orgId = (req as any).user.orgId;
        const userId = (req as any).user.id;
        const items = req.body.items;
        const batchName = req.body.batch_name || `Import_${new Date().toISOString()}`;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'items array is required and must not be empty' });
        }

        await connection.beginTransaction();

        const batchId = uuidv4();
        await connection.execute(
            `INSERT INTO item_import_batches (id, org_id, batch_name, status, total_records, successful_records, failed_records, imported_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [batchId, orgId, batchName, 'Pending', items.length, 0, 0, userId]
        );

        let successfulRecords = 0;
        let failedRecords = 0;
        const failedItems = [];

        for (const item of items) {
            try {
                const d = itemSchema.parse(item);
                const id = uuidv4();
                
                await connection.execute(
                    `INSERT INTO items (
                        id, org_id, name, description, unit_price, tax_id, uom_id, category_id, subcategory_id, brand_id, barcode, alternate_barcode, qr_code, sku, short_name, item_type, image_url, is_active, opening_stock, current_stock, opening_stock_rate, purchase_price, has_batch_tracking, batch_strategy,
                        inventory_tracking_enabled, purchase_uom_id, sales_uom_id, uom_conversion_factor, minimum_stock_level, reorder_level, reorder_quantity, maximum_stock_level, safety_stock, default_warehouse_id, default_location, expiry_tracking_enabled, serial_number_tracking_enabled, lot_number_tracking_enabled, negative_stock_allowed, weight, volume, dimensions,
                        cost_price, wholesale_price, online_price, franchise_price, promotional_price, effective_from_date, effective_to_date, markup_percentage, tax_inclusive_price, multi_price_levels, currency,
                        preferred_vendor_id, vendor_item_code, vendor_barcode, purchase_tax_id, minimum_order_quantity, vendor_lead_time_days, vendor_warranty_days,
                        pos_enabled, purchase_enabled, sales_enabled, online_ordering_enabled, discount_allowed, open_price_allowed, refund_allowed, loyalty_eligible, commission_eligible, age_restricted, weighing_scale_enabled, is_combo_item, has_variants, printer_group_id, default_printer_routing, preparation_time_mins, touch_pos_position, color_code,
                        variant_parent_id, variant_attribute, variant_value, matrix_item_enabled, is_default_variant,
                        custom_tax_percentage, hsn_code, country_of_origin, deposit_fee, environmental_fee,
                        available_in_all_branches, branch_pricing_enabled, branch_reorder_level_enabled, warehouse_assignment_id, transferable_item, transfer_cost, default_dispatch_warehouse_id,
                        credit_sale_allowed, customer_return_allowed, item_credit_limit_override, backorder_allowed, purchase_approval_required, preferred_purchase_branch_id,
                        legacy_item_code, legacy_barcode, old_system_qty, old_system_value, migration_batch_id, import_source, imported_date, data_validation_status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        id, orgId, d.name, d.description || null, d.unit_price, d.tax_id || null, d.uom_id || null, d.category_id || null, d.subcategory_id || null, d.brand_id || null, d.barcode || null, d.alternate_barcode || null, d.qr_code || null, d.sku, d.short_name || null, d.item_type, d.image_url || null, d.is_active ?? true, d.opening_stock, d.opening_stock, d.opening_stock_rate, d.purchase_price, d.has_batch_tracking, d.batch_strategy,
                        d.inventory_tracking_enabled, d.purchase_uom_id || null, d.sales_uom_id || null, d.uom_conversion_factor || null, d.minimum_stock_level, d.reorder_level, d.reorder_quantity, d.maximum_stock_level, d.safety_stock, d.default_warehouse_id || null, d.default_location || null, d.expiry_tracking_enabled, d.serial_number_tracking_enabled, d.lot_number_tracking_enabled, d.negative_stock_allowed, d.weight || null, d.volume || null, d.dimensions || null,
                        d.cost_price, d.wholesale_price || null, d.online_price || null, d.franchise_price || null, d.promotional_price || null, d.effective_from_date || null, d.effective_to_date || null, d.markup_percentage, d.tax_inclusive_price, d.multi_price_levels, d.currency || null,
                        d.preferred_vendor_id || null, d.vendor_item_code || null, d.vendor_barcode || null, d.purchase_tax_id || null, d.minimum_order_quantity, d.vendor_lead_time_days, d.vendor_warranty_days,
                        d.pos_enabled, d.purchase_enabled, d.sales_enabled, d.online_ordering_enabled, d.discount_allowed, d.open_price_allowed, d.refund_allowed, d.loyalty_eligible, d.commission_eligible, d.age_restricted, d.weighing_scale_enabled, d.is_combo_item, d.has_variants, d.printer_group_id || null, d.default_printer_routing || null, d.preparation_time_mins, d.touch_pos_position, d.color_code || null,
                        d.variant_parent_id || null, d.variant_attribute || null, d.variant_value || null, d.matrix_item_enabled, d.is_default_variant,
                        d.custom_tax_percentage || null, d.hsn_code || null, d.country_of_origin || null, d.deposit_fee, d.environmental_fee,
                        d.available_in_all_branches, d.branch_pricing_enabled, d.branch_reorder_level_enabled, d.warehouse_assignment_id || null, d.transferable_item, d.transfer_cost, d.default_dispatch_warehouse_id || null,
                        d.credit_sale_allowed, d.customer_return_allowed, d.item_credit_limit_override || null, d.backorder_allowed, d.purchase_approval_required, d.preferred_purchase_branch_id || null,
                        d.legacy_item_code || null, d.legacy_barcode || null, d.old_system_qty || null, d.old_system_value || null, batchId, d.import_source || null, new Date(), 'Valid'
                    ]
                );
                successfulRecords++;
            } catch (err: any) {
                console.error('Failed to import item:', item.sku, err);
                failedRecords++;
                failedItems.push({ ...item, errors: [err.message || 'Database insert failed'] });
            }
        }

        await connection.execute(
            `UPDATE item_import_batches SET status = ?, successful_records = ?, failed_records = ? WHERE id = ?`,
            [failedRecords === 0 ? 'Completed' : (successfulRecords === 0 ? 'Failed' : 'Partial'), successfulRecords, failedRecords, batchId]
        );

        await connection.commit();

        res.json({
            message: 'Import processed',
            batchId,
            total: items.length,
            successful: successfulRecords,
            failed: failedRecords,
            failedItems
        });

    } catch (error) {
        await connection.rollback();
        console.error('Bulk import error:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

// Get Item Import Batches
router.get('/import-batches', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = (req as any).user.orgId;
        const [rows] = await pool.query('SELECT * FROM item_import_batches WHERE org_id = ? ORDER BY created_at DESC', [orgId]);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Bulk Update
router.put('/bulk-update', requireAuth, async (req: Request, res: Response) => {
    const connection = await pool.getConnection();
    try {
        const orgId = (req as any).user.orgId;
        const items = req.body.items;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'items array is required and must not be empty' });
        }

        await connection.beginTransaction();

        for (const item of items) {
            if (!item.id) continue;
            // Only update fields provided, we'll do a simple update of core fields for mass edit
            await connection.execute(
                `UPDATE items SET 
                    name = COALESCE(?, name),
                    sku = COALESCE(?, sku),
                    unit_price = COALESCE(?, unit_price),
                    is_active = COALESCE(?, is_active)
                 WHERE id = ? AND org_id = ?`,
                [item.name, item.sku, item.unit_price, item.is_active !== undefined ? item.is_active : null, item.id, orgId]
            );
        }

        await connection.commit();
        res.json({ message: 'Bulk update successful' });
    } catch (error) {
        await connection.rollback();
        console.error('Bulk update error:', error);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        connection.release();
    }
});

router.post('/', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const parsed = itemSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const id = uuidv4();
    const d = parsed.data;
    
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        
        // Insert item with live stock levels and pricing
        await conn.query(
            `INSERT INTO items (
                id, organization_id, name, description, unit_price, tax_id, uom_id, category_id, subcategory_id, brand_id, barcode, alternate_barcode, qr_code, sku, short_name, item_type, image_url, is_active, quantity_on_hand, opening_stock, opening_stock_rate, purchase_price, has_batch_tracking, batch_strategy,
                inventory_tracking_enabled, purchase_uom_id, sales_uom_id, uom_conversion_factor, minimum_stock_level, reorder_level, reorder_quantity, maximum_stock_level, safety_stock, default_warehouse_id, default_location, expiry_tracking_enabled, serial_number_tracking_enabled, lot_number_tracking_enabled, negative_stock_allowed, weight, volume, dimensions,
                cost_price, wholesale_price, online_price, franchise_price, promotional_price, effective_from_date, effective_to_date, markup_percentage, tax_inclusive_price, multi_price_levels, currency,
                preferred_vendor_id, vendor_item_code, vendor_barcode, purchase_tax_id, minimum_order_quantity, vendor_lead_time_days, vendor_warranty_days, returnable_to_vendor,
                pos_enabled, purchase_enabled, sales_enabled, online_ordering_enabled, discount_allowed, open_price_allowed, refund_allowed, loyalty_eligible, commission_eligible, age_restricted, weighing_scale_enabled, is_combo_item, has_variants, printer_group_id, default_printer_routing, preparation_time_mins, touch_pos_position, color_code,
                variant_parent_id, variant_attribute, variant_value, matrix_item_enabled, is_default_variant,
                custom_tax_percentage, hsn_code, country_of_origin, deposit_fee, environmental_fee,
                available_in_all_branches, branch_pricing_enabled, branch_reorder_level_enabled, warehouse_assignment_id, transferable_item, transfer_cost, default_dispatch_warehouse_id,
                credit_sale_allowed, customer_return_allowed, item_credit_limit_override, backorder_allowed, purchase_approval_required, preferred_purchase_branch_id,
                legacy_item_code, legacy_barcode, old_system_qty, old_system_value, migration_batch_id, import_source, imported_date, data_validation_status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                id, orgId, d.name, d.description, d.unit_price, d.tax_id || null, d.uom_id || null, d.category_id || null, d.subcategory_id || null, d.brand_id || null, d.barcode || null, d.alternate_barcode || null, d.qr_code || null, d.sku, d.short_name || null, d.item_type, d.image_url || null, d.is_active ?? true, d.opening_stock, d.opening_stock, d.opening_stock_rate, d.purchase_price, d.has_batch_tracking, d.batch_strategy,
                d.inventory_tracking_enabled, d.purchase_uom_id || null, d.sales_uom_id || null, d.uom_conversion_factor || null, d.minimum_stock_level, d.reorder_level, d.reorder_quantity, d.maximum_stock_level, d.safety_stock, d.default_warehouse_id || null, d.default_location || null, d.expiry_tracking_enabled, d.serial_number_tracking_enabled, d.lot_number_tracking_enabled, d.negative_stock_allowed, d.weight || null, d.volume || null, d.dimensions || null,
                d.cost_price, d.wholesale_price, d.online_price, d.franchise_price, d.promotional_price, d.effective_from_date || null, d.effective_to_date || null, d.markup_percentage, d.tax_inclusive_price, d.multi_price_levels, d.currency,
                d.preferred_vendor_id || null, d.vendor_item_code || null, d.vendor_barcode || null, d.purchase_tax_id || null, d.minimum_order_quantity, d.vendor_lead_time_days, d.vendor_warranty_days, d.returnable_to_vendor,
                d.pos_enabled, d.purchase_enabled, d.sales_enabled, d.online_ordering_enabled, d.discount_allowed, d.open_price_allowed, d.refund_allowed, d.loyalty_eligible, d.commission_eligible, d.age_restricted, d.weighing_scale_enabled, d.is_combo_item, d.has_variants, d.printer_group_id || null, d.default_printer_routing || null, d.preparation_time_mins, d.touch_pos_position, d.color_code || null,
                d.variant_parent_id || null, d.variant_attribute || null, d.variant_value || null, d.matrix_item_enabled, d.is_default_variant,
                d.custom_tax_percentage || null, d.hsn_code || null, d.country_of_origin || null, d.deposit_fee, d.environmental_fee,
                d.available_in_all_branches, d.branch_pricing_enabled, d.branch_reorder_level_enabled, d.warehouse_assignment_id || null, d.transferable_item, d.transfer_cost, d.default_dispatch_warehouse_id || null,
                d.credit_sale_allowed, d.customer_return_allowed, d.item_credit_limit_override || null, d.backorder_allowed, d.purchase_approval_required, d.preferred_purchase_branch_id || null,
                d.legacy_item_code || null, d.legacy_barcode || null, d.old_system_qty || null, d.old_system_value || null, d.migration_batch_id || null, d.import_source || null, d.imported_date || null, d.data_validation_status
            ]
        );
        
        // Record Opening Balance transaction inside the stock ledger
        if (d.opening_stock > 0) {
            const ledgerId = uuidv4();
            await conn.query(
                `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                 VALUES (?, ?, ?, 'Opening Balance', ?, ?, ?, 'Opening Stock Initial Balance')`,
                [ledgerId, orgId, id, id, d.opening_stock, d.opening_stock_rate]
            );
        }

        // Insert multiple barcodes
        if (d.barcodes && d.barcodes.length > 0) {
            for (const bc of d.barcodes) {
                await conn.query(
                    `INSERT INTO item_barcodes (id, item_id, barcode, uom_id) VALUES (?, ?, ?, ?)`,
                    [bc.id || uuidv4(), id, bc.barcode, bc.uom_id]
                );
            }
        }
        
        // Insert unit conversions
        if (d.unit_conversions && d.unit_conversions.length > 0) {
            for (const uc of d.unit_conversions) {
                await conn.query(
                    `INSERT INTO item_unit_conversions (id, item_id, uom_id, conversion_factor, cost_price, retail_price, barcode) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [uc.id || uuidv4(), id, uc.uom_id, uc.conversion_factor, uc.cost_price || null, uc.retail_price || null, uc.barcode || null]
                );
            }
        }
        
        // Initial Shelf Assignment
        if (d.shelf_location_id) {
            await conn.query(
                `INSERT INTO item_shelf_assignment (id, location_id, item_id, quantity_on_hand, quantity_allocated) VALUES (?, ?, ?, ?, 0)`,
                [uuidv4(), d.shelf_location_id, id, d.opening_stock || 0]
            );
        }

        await conn.commit();
        const [rows] = await pool.query<any[]>('SELECT * FROM items WHERE id = ?', [id]);
        return res.status(201).json(rows[0]);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

// PUT /api/items/:id
router.put('/:id', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const [existing] = await pool.query<any[]>('SELECT id FROM items WHERE id = ? AND organization_id = ?', [req.params.id, orgId]);
    if (!existing.length) return res.status(404).json({ message: 'Item not found.' });

    const parsed = baseItemSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const fields = parsed.data;
    const barcodesData = fields.barcodes;
    const unitConversionsData = fields.unit_conversions;
    const shelfLocationId = fields.shelf_location_id;
    delete fields.barcodes; // Prevent updating barcodes array directly in items table
    delete fields.unit_conversions; // Prevent updating unit_conversions array directly
    delete fields.shelf_location_id; // Prevent updating non-existent shelf_location_id column

    const keys = Object.keys(fields);
    
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        if (keys.length > 0) {
            const setClauses = keys.map(k => `\`${k}\` = ?`).join(', ');
            await conn.query(
                `UPDATE items SET ${setClauses} WHERE id = ? AND organization_id = ?`, 
                [...keys.map(k => (fields as any)[k]), req.params.id, orgId]
            );
        }

        if (barcodesData !== undefined) {
            // Re-sync barcodes: delete existing and insert new
            await conn.query('DELETE FROM item_barcodes WHERE item_id = ?', [req.params.id]);
            if (barcodesData && barcodesData.length > 0) {
                for (const bc of barcodesData) {
                    await conn.query(
                        `INSERT INTO item_barcodes (id, item_id, barcode, uom_id) VALUES (?, ?, ?, ?)`,
                        [bc.id || uuidv4(), req.params.id, bc.barcode, bc.uom_id]
                    );
                }
            }
        }

        if (unitConversionsData !== undefined) {
            await conn.query('DELETE FROM item_unit_conversions WHERE item_id = ?', [req.params.id]);
            if (unitConversionsData && unitConversionsData.length > 0) {
                for (const uc of unitConversionsData) {
                    await conn.query(
                        `INSERT INTO item_unit_conversions (id, item_id, uom_id, conversion_factor, cost_price, retail_price, barcode) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                        [uc.id || uuidv4(), req.params.id, uc.uom_id, uc.conversion_factor, uc.cost_price || null, uc.retail_price || null, uc.barcode || null]
                    );
                }
            }
        }

        if (shelfLocationId !== undefined) {
            await conn.query('DELETE FROM item_shelf_assignment WHERE item_id = ?', [req.params.id]);
            if (shelfLocationId) {
                await conn.query(
                    `INSERT INTO item_shelf_assignment (id, location_id, item_id, quantity_on_hand, quantity_allocated) VALUES (?, ?, ?, ?, 0)`,
                    [uuidv4(), shelfLocationId, req.params.id, (fields as any).current_stock || 0]
                );
            }
        }

        await conn.commit();
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }

    const [rows] = await pool.query<any[]>('SELECT * FROM items WHERE id = ?', [req.params.id]);
    return res.json(rows[0]);
});

// POST /api/items/bulk-init — Bulk spatial opening stock csv parser/initializer
router.post('/bulk-init', requireAuth, async (req: Request, res: Response) => {
    const orgId = getOrgId(req);
    const schema = z.array(z.object({
        item_code: z.string().min(1),
        item_name: z.string().min(1),
        description: z.string().optional().nullable(),
        unit_price: z.number().default(0),
        purchase_price: z.number().default(0),
        warehouse_code: z.string().min(1),
        location_code: z.string().min(1),
        opening_stock: z.number().default(0),
        opening_stock_rate: z.number().default(0),
    }));

    const parsed = schema.safeParse(req.body.items);
    if (!parsed.success) {
        return res.status(400).json({ message: 'Invalid input data format.', errors: parsed.error.flatten() });
    }

    const rows = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const results = [];

        for (const row of rows) {
            // 1. Find or create item
            let [items] = await conn.query<any[]>(
                'SELECT id, quantity_on_hand FROM items WHERE organization_id = ? AND (barcode = ? OR name = ?)',
                [orgId, row.item_code, row.item_name]
            );

            let itemId = '';
            let isNewItem = false;

            if (items.length > 0) {
                itemId = items[0].id;
            } else {
                itemId = uuidv4();
                isNewItem = true;
                await conn.query(
                    `INSERT INTO items (id, organization_id, name, description, unit_price, barcode, is_active, quantity_on_hand, opening_stock, opening_stock_rate, purchase_price)
                     VALUES (?, ?, ?, ?, ?, ?, TRUE, 0, ?, ?, ?)`,
                    [
                        itemId,
                        orgId,
                        row.item_name,
                        row.description || null,
                        row.unit_price,
                        row.item_code,
                        row.opening_stock,
                        row.opening_stock_rate,
                        row.purchase_price
                    ]
                );
            }

            // 2. Find or create warehouse
            let [warehouses] = await conn.query<any[]>(
                'SELECT id FROM warehouses WHERE organization_id = ? AND code = ?',
                [orgId, row.warehouse_code.toUpperCase()]
            );

            let warehouseId = '';
            if (warehouses.length > 0) {
                warehouseId = warehouses[0].id;
            } else {
                warehouseId = uuidv4();
                await conn.query(
                    `INSERT INTO warehouses (id, organization_id, name, code, is_active)
                     VALUES (?, ?, ?, ?, TRUE)`,
                    [warehouseId, orgId, `${row.warehouse_code.toUpperCase()} Warehouse`, row.warehouse_code.toUpperCase()]
                );
                console.log(`Dynamically created warehouse ${row.warehouse_code}`);
            }

            // 3. Find or create warehouse location
            let [locations] = await conn.query<any[]>(
                'SELECT id FROM warehouse_locations WHERE organization_id = ? AND warehouse_id = ? AND code = ?',
                [orgId, warehouseId, row.location_code.toUpperCase()]
            );

            let locationId = '';
            if (locations.length > 0) {
                locationId = locations[0].id;
            } else {
                locationId = uuidv4();
                await conn.query(
                    `INSERT INTO warehouse_locations (id, organization_id, warehouse_id, zone, aisle, rack, shelf, code, name)
                     VALUES (?, ?, ?, 'Zone A', 'Aisle 1', 'Rack 1', 'Shelf 1', ?, ?)`,
                    [locationId, orgId, warehouseId, row.location_code.toUpperCase(), `Shelf ${row.location_code.toUpperCase()}`]
                );
                console.log(`Dynamically created location ${row.location_code}`);
            }

            // 4. Update warehouse_location_stocks
            const [existingLocStock] = await conn.query<any[]>(
                'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                [locationId, itemId]
            );

            const rowQty = row.opening_stock;
            if (existingLocStock.length > 0) {
                await conn.query(
                    'UPDATE warehouse_location_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE location_id = ? AND item_id = ?',
                    [rowQty, locationId, itemId]
                );
            } else {
                await conn.query(
                    `INSERT INTO warehouse_location_stocks (organization_id, warehouse_id, location_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?, ?)`,
                    [orgId, warehouseId, locationId, itemId, rowQty]
                );
            }

            // 5. Sync warehouse_item_stocks (warehouse-level total)
            const [existingWhStock] = await conn.query<any[]>(
                'SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?',
                [warehouseId, itemId]
            );

            if (existingWhStock.length > 0) {
                await conn.query(
                    'UPDATE warehouse_item_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE warehouse_id = ? AND item_id = ?',
                    [rowQty, warehouseId, itemId]
                );
            } else {
                await conn.query(
                    `INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
                     VALUES (?, ?, ?, ?)`,
                    [orgId, warehouseId, itemId, rowQty]
                );
            }

            // 6. Update global items quantity_on_hand
            await conn.query(
                'UPDATE items SET quantity_on_hand = quantity_on_hand + ? WHERE id = ?',
                [rowQty, itemId]
            );

            // 7. Record opening balance stock ledger transaction
            if (rowQty > 0) {
                const ledgerId = uuidv4();
                await conn.query(
                    `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
                     VALUES (?, ?, ?, 'Opening Balance', ?, ?, ?, ?)`,
                    [
                        ledgerId,
                        orgId,
                        itemId,
                        locationId, // link to location_id
                        rowQty,
                        row.opening_stock_rate || row.purchase_price || 0,
                        `Bulk opening stock init at shelf ${row.location_code.toUpperCase()}`
                    ]
                );
            }

            results.push({
                item_name: row.item_name,
                item_code: row.item_code,
                warehouse: row.warehouse_code,
                location: row.location_code,
                added_stock: rowQty,
                is_new: isNewItem
            });
        }

        await conn.commit();
        return res.json({ message: `Successfully processed ${results.length} opening stock rows.`, results });
    } catch (err: any) {
        await conn.rollback();
        console.error('Error in bulk item initialization', err);
        return res.status(500).json({ message: 'Internal server error in bulk item initialization.', error: err.message });
    } finally {
        conn.release();
    }
});

// GET /api/items/:id/recent-transactions
router.get('/:id/recent-transactions', requireAuth, async (req: Request, res: Response) => {
    try {
        const orgId = getOrgId(req);
        const itemId = req.params.id;
        const customerId = req.query.customer_id as string;

        if (!customerId) {
            return res.status(400).json({ message: 'customer_id query parameter is required' });
        }

        const [rows] = await pool.query<any[]>(
            `SELECT i.issue_date, i.invoice_number, i.id as invoice_id, ili.quantity, ili.unit_price, ili.discount_amount, ili.is_discount_percent
             FROM invoice_line_items ili
             JOIN invoices i ON ili.invoice_id = i.id
             WHERE ili.item_id = ? AND i.customer_id = ? AND i.organization_id = ? AND i.status != 'Draft'
             ORDER BY i.issue_date DESC, i.created_at DESC
             LIMIT 5`,
            [itemId, customerId, orgId]
        );

        if (rows.length > 0) {
            return res.json(rows);
        }

        // If no sales invoices are found, check purchase invoices (customerId may be a vendor_id)
        const [pRows] = await pool.query<any[]>(
            `SELECT pi.issue_date, pi.invoice_number, pi.id as invoice_id, pili.quantity, pili.unit_price, 0 as discount_amount, 0 as is_discount_percent
             FROM purchase_invoice_line_items pili
             JOIN purchase_invoices pi ON pili.purchase_invoice_id = pi.id
             WHERE pili.item_id = ? AND pi.vendor_id = ? AND pi.organization_id = ? AND pi.status != 'Draft'
             ORDER BY pi.issue_date DESC, pi.created_at DESC
             LIMIT 5`,
            [itemId, customerId, orgId]
        );

        return res.json(pRows);
    } catch (err) {
        console.error('Error fetching recent transactions', err);
        return res.status(500).json({ message: 'Internal server error fetching recent transactions' });
    }
});

export default router;
