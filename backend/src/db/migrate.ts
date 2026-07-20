import * as fs from 'fs';
import * as path from 'path';
import { pool } from '../config/db';

async function migrate() {
    console.log('Running database migrations...');
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    const statements = sql
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !s.startsWith('--'));

    const conn = await pool.getConnection();
    try {
        for (const stmt of statements) {
            await conn.query(stmt);
        }
        console.log('✅ Database migration completed successfully.');
    } catch (err: any) {
        console.error('❌ Migration failed:', err.message);
        process.exit(1);
    } finally {
        conn.release();
        pool.end();
    }
}

migrate();
