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
        const [rows] = await pool.query("DESCRIBE item_unit_conversions");
        console.log("item_unit_conversions:", rows);
        
        const [rows2] = await pool.query("DESCRIBE item_barcodes");
        console.log("item_barcodes:", rows2);
    } catch (e) {
        console.error(e);
    } finally {
        pool.end();
    }
}
main();
