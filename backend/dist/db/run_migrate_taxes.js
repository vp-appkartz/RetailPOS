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
async function migrate_taxes() {
    console.log('Running Taxes database migrations...');
    const sqlPath = path.join(__dirname, 'migrate_taxes.sql');
    if (!fs.existsSync(sqlPath)) {
        console.error(`❌ Migration SQL file not found at: ${sqlPath}`);
        process.exit(1);
    }
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const sqlWithoutComments = sql.replace(/\-\-.*$/gm, '');
    const statements = sqlWithoutComments
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !s.toLowerCase().startsWith('use '));
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        for (const stmt of statements) {
            console.log('Executing:', stmt.substring(0, 100) + '...');
            try {
                await conn.query(stmt);
            }
            catch (err) {
                const lowerStmt = stmt.toLowerCase();
                const isAlter = lowerStmt.includes('alter table');
                const isDuplicate = err.message.includes('Duplicate column') ||
                    err.message.includes('Duplicate key') ||
                    err.message.includes('already exists') ||
                    err.message.includes('Duplicate entry') ||
                    err.message.includes('Duplicate foreign key') ||
                    err.message.includes('Multiple primary key defined');
                if (isAlter && isDuplicate) {
                    console.log('⚠️ ALTER column/constraint already exists, skipping statement.');
                }
                else if (err.message.includes('Multiple primary key defined') || err.message.includes('already exists')) {
                    console.log('⚠️ Table structure element already exists, skipping statement.');
                }
                else {
                    console.error(`❌ Error executing statement: ${stmt}`);
                    throw err;
                }
            }
        }
        await conn.commit();
        console.log('✅ Taxes Database migration completed successfully.');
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
migrate_taxes();
//# sourceMappingURL=run_migrate_taxes.js.map