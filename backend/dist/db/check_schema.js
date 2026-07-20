"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const db_1 = require("../config/db");
async function check() {
    const conn = await db_1.pool.getConnection();
    try {
        const [columns] = await conn.query('SHOW FULL COLUMNS FROM vendors');
        console.log('vendors columns:', JSON.stringify(columns, null, 2));
    }
    catch (err) {
        console.error('Error:', err.message);
    }
    finally {
        conn.release();
        db_1.pool.end();
    }
}
check();
//# sourceMappingURL=check_schema.js.map