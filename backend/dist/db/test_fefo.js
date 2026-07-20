"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("../config/db");
const batchService_1 = require("../services/batchService");
const uuid_1 = require("uuid");
async function runTest() {
    console.log('--- Starting FEFO / MANUAL test ---');
    const orgId = (0, uuid_1.v4)();
    const itemId = (0, uuid_1.v4)();
    // Setup dummy org and item to satisfy foreign keys if needed, or bypass FKs for test
    await db_1.pool.query('SET FOREIGN_KEY_CHECKS = 0');
    // Clear test data
    await db_1.pool.query('DELETE FROM organization_settings WHERE organization_id = ?', [orgId]);
    await db_1.pool.query('DELETE FROM inventory_batches WHERE organization_id = ? AND item_id = ?', [orgId, itemId]);
    // Insert batches (Batch A expires first)
    const batchAId = (0, uuid_1.v4)();
    const batchBId = (0, uuid_1.v4)();
    await db_1.pool.query('INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)', [batchAId, orgId, itemId, 'BATCH-A', '2027-01-01', 5]);
    await db_1.pool.query('INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)', [batchBId, orgId, itemId, 'BATCH-B', '2028-01-01', 10]);
    const conn = await db_1.pool.getConnection();
    try {
        console.log('\\n1. Test FEFO mode (Auto-selecting Batch A first)');
        await db_1.pool.query('INSERT INTO organization_settings (organization_id, batch_strategy) VALUES (?, ?)', [orgId, 'FEFO']);
        const resolvedFEFO = await (0, batchService_1.resolveAndValidateBatches)(conn, orgId, [{
                item_id: itemId,
                requested_quantity: 7
            }]);
        console.log('FEFO Resolved:', resolvedFEFO);
        if (resolvedFEFO.length === 2 && resolvedFEFO[0].quantity_deducted === 5 && resolvedFEFO[1].quantity_deducted === 2) {
            console.log('✅ FEFO Test passed!');
        }
        else {
            console.error('❌ FEFO Test failed');
        }
        console.log('\\n2. Test MANUAL mode (Valid batch)');
        await db_1.pool.query('UPDATE organization_settings SET batch_strategy = ? WHERE organization_id = ?', ['MANUAL', orgId]);
        const resolvedManual = await (0, batchService_1.resolveAndValidateBatches)(conn, orgId, [{
                item_id: itemId,
                requested_quantity: 3,
                batch_id: batchBId
            }]);
        console.log('MANUAL Resolved:', resolvedManual);
        if (resolvedManual.length === 1 && resolvedManual[0].batch_id === batchBId && resolvedManual[0].quantity_deducted === 3) {
            console.log('✅ MANUAL Valid Test passed!');
        }
        else {
            console.error('❌ MANUAL Valid Test failed');
        }
        console.log('\\n3. Test MANUAL mode (Expired batch exception)');
        // Insert expired batch
        const batchExpId = (0, uuid_1.v4)();
        await db_1.pool.query('INSERT INTO inventory_batches (id, organization_id, item_id, batch_number, expiry_date, quantity) VALUES (?, ?, ?, ?, ?, ?)', [batchExpId, orgId, itemId, 'BATCH-EXP', '2020-01-01', 10]);
        try {
            await (0, batchService_1.resolveAndValidateBatches)(conn, orgId, [{
                    item_id: itemId,
                    requested_quantity: 3,
                    batch_id: batchExpId
                }]);
            console.error('❌ MANUAL Expired Test failed: Should have thrown an error');
        }
        catch (err) {
            if (err.message.includes('expired')) {
                console.log('✅ MANUAL Expired Test passed! (Caught expected error: ' + err.message + ')');
            }
            else {
                console.error('❌ MANUAL Expired Test failed with unexpected error: ' + err.message);
            }
        }
    }
    finally {
        await db_1.pool.query('SET FOREIGN_KEY_CHECKS = 1');
        conn.release();
        db_1.pool.end();
    }
}
runTest().catch(console.error);
//# sourceMappingURL=test_fefo.js.map