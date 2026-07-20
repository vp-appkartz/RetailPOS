import * as fs from 'fs';
import * as path from 'path';
import { pool } from '../config/db';
import { v4 as uuidv4 } from 'uuid';

async function migrate_sow_v2() {
    console.log('Running SOW V2 database migrations...');
    const sqlPath = path.join(__dirname, 'migrate_sow_v2.sql');
    if (!fs.existsSync(sqlPath)) {
        console.error(`❌ Migration SQL file not found at: ${sqlPath}`);
        process.exit(1);
    }
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const sqlWithoutComments = sql.replace(/\-\-.*$/gm, '');
    const statements = sqlWithoutComments
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0);

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Run all DDL statements
        for (const stmt of statements) {
            console.log('Executing:', stmt.substring(0, 100) + '...');
            try {
                await conn.query(stmt);
            } catch (err: any) {
                const lowerStmt = stmt.toLowerCase();
                const isAlter = lowerStmt.includes('alter table');
                const isDuplicate = err.message.includes('Duplicate column') || 
                                    err.message.includes('Duplicate key') || 
                                    err.message.includes('already exists') ||
                                    err.message.includes('Duplicate entry') ||
                                    err.message.includes('Duplicate foreign key');
                
                if (isAlter && isDuplicate) {
                    console.log('⚠️ ALTER column/constraint already exists, skipping statement.');
                } else if (err.message.includes('Multiple primary key defined')) {
                    console.log('⚠️ Primary key already defined, skipping statement.');
                } else {
                    console.error(`❌ Error executing statement: ${stmt}`);
                    throw err;
                }
            }
        }
        console.log('✅ SOW V2 Base tables and columns created/verified.');

        // 2. Map existing stocks to warehouse_location_stocks and initialize DEFAULT locations
        const [orgs] = await conn.query<any[]>('SELECT id FROM organizations');
        for (const org of orgs) {
            const orgId = org.id;

            // Fetch all warehouses for this org
            const [warehouses] = await conn.query<any[]>(
                'SELECT id, code, name FROM warehouses WHERE organization_id = ?',
                [orgId]
            );

            for (const wh of warehouses) {
                const warehouseId = wh.id;
                const whCode = wh.code || 'WH';
                const defaultLocCode = `${whCode}-DEFAULT`;

                // Check if default location already exists
                const [existingLocs] = await conn.query<any[]>(
                    'SELECT id FROM warehouse_locations WHERE organization_id = ? AND warehouse_id = ? AND code = ?',
                    [orgId, warehouseId, defaultLocCode]
                );

                let locationId = '';
                if (!existingLocs.length) {
                    locationId = uuidv4();
                    await conn.query(
                        `INSERT INTO warehouse_locations (id, organization_id, warehouse_id, zone, aisle, rack, shelf, code, name)
                         VALUES (?, ?, ?, 'Zone A', 'Aisle 1', 'Rack 1', 'Shelf 1', ?, 'Default Storage Location')`,
                        [locationId, orgId, warehouseId, defaultLocCode]
                    );
                    console.log(`Created default location ${defaultLocCode} for warehouse ${wh.name} (${warehouseId})`);
                } else {
                    locationId = existingLocs[0].id;
                }

                // Get existing stocks from warehouse_item_stocks
                const [whStocks] = await conn.query<any[]>(
                    'SELECT item_id, quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ?',
                    [warehouseId]
                );

                for (const stock of whStocks) {
                    const itemId = stock.item_id;
                    const qty = parseFloat(stock.quantity_on_hand) || 0;

                    // Check if location stock entry already exists
                    const [existingLocStock] = await conn.query<any[]>(
                        'SELECT quantity_on_hand FROM warehouse_location_stocks WHERE location_id = ? AND item_id = ?',
                        [locationId, itemId]
                    );

                    if (!existingLocStock.length) {
                        await conn.query(
                            `INSERT INTO warehouse_location_stocks (organization_id, warehouse_id, location_id, item_id, quantity_on_hand)
                             VALUES (?, ?, ?, ?, ?)`,
                            [orgId, warehouseId, locationId, itemId, qty]
                        );
                        console.log(`Initialized default location stock for Item ${itemId} in Warehouse ${wh.name}: ${qty}`);
                    }
                }
            }

            // Sync sequence counter rows for new features
            const [seqRows] = await conn.query<any[]>(
                'SELECT last_so_seq FROM invoice_sequences WHERE organization_id = ?',
                [orgId]
            );
            if (!seqRows.length) {
                await conn.query(
                    `INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq, last_po_seq, last_sales_return_seq, last_purchase_return_seq, last_transfer_seq, last_so_seq, last_dn_seq, last_grn_seq, last_pinv_seq, last_vendor_quote_seq)
                     VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
                    [orgId]
                );
            } else {
                await conn.query(
                    `UPDATE invoice_sequences 
                     SET last_so_seq = IFNULL(last_so_seq, 0),
                         last_dn_seq = IFNULL(last_dn_seq, 0),
                         last_grn_seq = IFNULL(last_grn_seq, 0),
                         last_pinv_seq = IFNULL(last_pinv_seq, 0),
                         last_vendor_quote_seq = IFNULL(last_vendor_quote_seq, 0)
                     WHERE organization_id = ?`,
                    [orgId]
                );
            }
        }

        await conn.commit();
        console.log('✅ SOW V2 Database migration completed and initialized successfully.');
    } catch (err: any) {
        await conn.rollback();
        console.error('❌ Migration failed:', err.message);
        process.exit(1);
    } finally {
        conn.release();
        pool.end();
    }
}

migrate_sow_v2();
