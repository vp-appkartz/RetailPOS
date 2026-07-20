import { pool } from '../config/db';
import { resolveAndValidateBatches } from '../services/batchService';
import { v4 as uuidv4 } from 'uuid';

async function runTest() {
    console.log('--- Starting FEFO / MANUAL test ---');
    const orgId = uuidv4();
    const itemId = uuidv4();
    
    // Setup dummy org and item to satisfy foreign keys if needed, or bypass FKs for test
    await pool.query('SET FOREIGN_KEY_CHECKS = 0');
    
    // Clear test data
    await pool.query('DELETE FROM organization_settings WHERE organization_id = ?', [orgId]);
    await pool.query('DELETE FROM inventory_batches WHERE organization_id = ? AND item_id = ?', [orgId, itemId]);

    // Insert batches (Batch A expires first)
    const batchAId = uuidv4();
    const batchBId = uuidv4();
    await pool.query(
        'INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)',
        [batchAId, orgId, itemId, 'BATCH-A', '2027-01-01', 5]
    );
    await pool.query(
        'INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)',
        [batchBId, orgId, itemId, 'BATCH-B', '2028-01-01', 10]
    );

    const conn = await pool.getConnection();

    try {
        console.log('\\n1. Test FEFO mode (Auto-selecting Batch A first)');
        await pool.query('INSERT INTO organization_settings (organization_id, batch_strategy) VALUES (?, ?)', [orgId, 'FEFO']);
        
        const resolvedFEFO = await resolveAndValidateBatches(conn, orgId, [{
            item_id: itemId,
            requested_quantity: 7
        }]);
        console.log('FEFO Resolved:', resolvedFEFO);
        if (resolvedFEFO.length === 2 && resolvedFEFO[0].quantity_deducted === 5 && resolvedFEFO[1].quantity_deducted === 2) {
            console.log('✅ FEFO Test passed!');
        } else {
            console.error('❌ FEFO Test failed');
        }

        console.log('\\n2. Test MANUAL mode (Valid batch)');
        await pool.query('UPDATE organization_settings SET batch_strategy = ? WHERE organization_id = ?', ['MANUAL', orgId]);
        
        const resolvedManual = await resolveAndValidateBatches(conn, orgId, [{
            item_id: itemId,
            requested_quantity: 3,
            batch_id: batchBId
        }]);
        console.log('MANUAL Resolved:', resolvedManual);
        if (resolvedManual.length === 1 && resolvedManual[0].batch_id === batchBId && resolvedManual[0].quantity_deducted === 3) {
            console.log('✅ MANUAL Valid Test passed!');
        } else {
            console.error('❌ MANUAL Valid Test failed');
        }

        console.log('\\n3. Test MANUAL mode (Expired batch exception)');
        // Insert expired batch
        const batchExpId = uuidv4();
        await pool.query(
            'INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)',
            [batchExpId, orgId, itemId, 'BATCH-EXP', '2020-01-01', 10]
        );
        
        try {
            await resolveAndValidateBatches(conn, orgId, [{
                item_id: itemId,
                requested_quantity: 3,
                batch_id: batchExpId
            }]);
            console.error('❌ MANUAL Expired Test failed: Should have thrown an error');
        } catch (err: any) {
            if (err.message.includes('expired')) {
                console.log('✅ MANUAL Expired Test passed! (Caught expected error: ' + err.message + ')');
            } else {
                console.error('❌ MANUAL Expired Test failed with unexpected error: ' + err.message);
            }
        }

    } finally {
        await pool.query('SET FOREIGN_KEY_CHECKS = 1');
        conn.release();
        pool.end();
    }
}

runTest().catch(console.error);
