"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const db_1 = require("../config/db");
const uuid_1 = require("uuid");
async function migrate_expansion() {
    console.log('Running corporate ERP database expansion migration...');
    const sql = fs.readFileSync(path.join(__dirname, 'expansion_schema.sql'), 'utf8');
    const sqlWithoutComments = sql.replace(/\-\-.*$/gm, '');
    const statements = sqlWithoutComments
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0);
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // 1. Run all DDL statements
        for (const stmt of statements) {
            console.log('Executing:', stmt.substring(0, 100) + '...');
            if (stmt.toLowerCase().startsWith('alter table')) {
                // ALTER statements might fail if columns already exist, catch gracefully
                try {
                    await conn.query(stmt);
                }
                catch (alterErr) {
                    if (alterErr.message.includes('Duplicate column')) {
                        console.log('⚠️ ALTER column already exists, skipping statement.');
                    }
                    else {
                        throw alterErr;
                    }
                }
            }
            else {
                await conn.query(stmt);
            }
        }
        console.log('✅ Base tables created/verified.');
        // 2. Map existing stocks to a newly provisioned "Main Warehouse" for each organization
        const [orgs] = await conn.query('SELECT id FROM organizations');
        for (const org of orgs) {
            const orgId = org.id;
            // Check if warehouse already exists
            const [existingWH] = await conn.query('SELECT id FROM warehouses WHERE organization_id = ? AND code = ?', [orgId, 'WH-MAIN']);
            let warehouseId = '';
            if (!existingWH.length) {
                warehouseId = (0, uuid_1.v4)();
                await conn.query(`INSERT INTO warehouses (id, organization_id, name, code, address, is_active)
                     VALUES (?, ?, 'Main Warehouse', 'WH-MAIN', 'Primary Corporate Warehouse', TRUE)`, [warehouseId, orgId]);
                console.log(`Provisioned Main Warehouse for Org: ${orgId}`);
            }
            else {
                warehouseId = existingWH[0].id;
            }
            // Sync sequence counter rows for new features
            const [seqRows] = await conn.query('SELECT last_po_seq FROM invoice_sequences WHERE organization_id = ?', [orgId]);
            if (!seqRows.length) {
                await conn.query(`INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq, last_adjustment_seq, last_po_seq, last_sales_return_seq, last_purchase_return_seq, last_transfer_seq)
                     VALUES (?, 0, 0, 0, 0, 0, 0, 0)`, [orgId]);
            }
            else {
                // Columns might be added but set to 0 initially
                await conn.query(`UPDATE invoice_sequences 
                     SET last_po_seq = IFNULL(last_po_seq, 0),
                         last_sales_return_seq = IFNULL(last_sales_return_seq, 0),
                         last_purchase_return_seq = IFNULL(last_purchase_return_seq, 0),
                         last_transfer_seq = IFNULL(last_transfer_seq, 0)
                     WHERE organization_id = ?`, [orgId]);
            }
            // Migrating existing flat item stock into warehouse_item_stocks
            const [items] = await conn.query('SELECT id, quantity_on_hand FROM items WHERE organization_id = ?', [orgId]);
            for (const item of items) {
                const stockQty = parseFloat(item.quantity_on_hand) || 0;
                const [existingStock] = await conn.query('SELECT quantity_on_hand FROM warehouse_item_stocks WHERE warehouse_id = ? AND item_id = ?', [warehouseId, item.id]);
                if (!existingStock.length) {
                    await conn.query(`INSERT INTO warehouse_item_stocks (organization_id, warehouse_id, item_id, quantity_on_hand)
                         VALUES (?, ?, ?, ?)`, [orgId, warehouseId, item.id, stockQty]);
                }
            }
        }
        await conn.commit();
        console.log('✅ Corporate ERP migration completed successfully and stock levels synchronized.');
    }
    catch (err) {
        await conn.rollback();
        console.error('❌ Migration failed:', err.message);
        process.exit(1);
    }
    finally {
        conn.release();
        db_1.pool.end();
    }
}
migrate_expansion();
//# sourceMappingURL=run_expansion.js.map