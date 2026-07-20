import { v4 as uuidv4 } from 'uuid';

export async function adjustStock(
    conn: any,
    orgId: string,
    itemId: string,
    warehouseId: string,
    locationId: string,
    qty: number, // positive for increment, negative for decrement
    transactionType: string,
    referenceId: string,
    notes: string,
    rate: number = 0,
    batchId?: string
) {
    if (!itemId || qty === 0) return;

    // 1. Update warehouse_location_stocks
    const [locStock] = await conn.query(
        'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
        [locationId, itemId]
    );

    if (locStock.length > 0) {
        await conn.query(
            'UPDATE warehouse_location_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE location_id = ? AND item_id = ?',
            [qty, locationId, itemId]
        );
    } else {
        await conn.query(
            `INSERT INTO warehouse_location_stocks (organization_id, warehouse_id, location_id, item_id, quantity_on_hand)
             VALUES (?, ?, ?, ?, ?)`,
            [orgId, warehouseId, locationId, itemId, qty]
        );
    }

    // 2. Update warehouse_item_stocks
    const [whStock] = await conn.query(
        'SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?',
        [warehouseId, itemId]
    );

    if (whStock.length > 0) {
        await conn.query(
            'UPDATE warehouse_item_stocks SET quantity_on_hand = quantity_on_hand + ? WHERE warehouse_id = ? AND item_id = ?',
            [qty, warehouseId, itemId]
        );
    } else {
        await conn.query(
            `INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
             VALUES (?, ?, ?, ?)`,
            [orgId, warehouseId, itemId, qty]
        );
    }

    // 3. Update global items quantity_on_hand
    await conn.query(
        'UPDATE items SET quantity_on_hand = quantity_on_hand + ? WHERE id = ? AND organization_id = ?',
        [qty, itemId, orgId]
    );

    // 3.5 Update batch quantity if batchId is provided
    if (batchId) {
        await conn.query(
            'UPDATE inventory_batches SET quantity = quantity + ? WHERE id = ? AND organization_id = ? AND item_id = ?',
            [qty, batchId, orgId, itemId]
        );
    }

    // 4. Record stock ledger transaction
    const ledgerId = uuidv4();
    await conn.query(
        `INSERT INTO stock_ledger_transactions (id, organization_id, item_id, transaction_type, reference_id, quantity_change, rate, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [ledgerId, orgId, itemId, transactionType, referenceId, qty, rate, notes]
    );
}

export async function getDefaultLocation(conn: any, orgId: string, warehouseId: string): Promise<string> {
    const [locs] = await conn.query(
        'SELECT id FROM warehouse_locations WHERE organization_id = ? AND warehouse_id = ? ORDER BY code LIMIT 1',
        [orgId, warehouseId]
    );
    if (locs.length > 0) {
        return locs[0].id;
    }
    
    // Dynamically provision a default location if none exists
    const [wh] = await conn.query('SELECT code FROM warehouses WHERE id = ?', [warehouseId]);
    const whCode = wh.length > 0 ? wh[0].code : 'WH';
    const locId = uuidv4();
    await conn.query(
        `INSERT INTO warehouse_locations (id, organization_id, warehouse_id, zone, aisle, rack, shelf, code, name)
         VALUES (?, ?, ?, 'Zone A', 'Aisle 1', 'Rack 1', 'Shelf 1', ?, 'Default Storage Location')`,
        [locId, orgId, warehouseId, `${whCode}-DEFAULT`]
    );
    return locId;
}
