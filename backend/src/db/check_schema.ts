import { pool } from '../config/db';

async function check() {
    const conn = await pool.getConnection();
    try {
        const [columns] = await conn.query('SHOW FULL COLUMNS FROM vendors');
        console.log('vendors columns:', JSON.stringify(columns, null, 2));
    } catch (err: any) {
        console.error('Error:', err.message);
    } finally {
        conn.release();
        pool.end();
    }
}
check();
