const mysql = require('mysql2/promise');
require('dotenv').config({ path: '/Users/vp/Invoice App/backend/.env' });

async function main() {
    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'invoice_portal',
    });
    
    try {
        const [rows] = await pool.query("SHOW TABLES LIKE 'item_unit_conversions'");
        console.log("item_unit_conversions exists:", rows.length > 0);
        
        const [rows2] = await pool.query("SHOW TABLES LIKE 'item_barcodes'");
        console.log("item_barcodes exists:", rows2.length > 0);
    } catch (e) {
        console.error(e);
    } finally {
        pool.end();
    }
}
main();
