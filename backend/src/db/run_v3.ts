import * as fs from 'fs';
import * as path from 'path';
import { pool } from '../config/db';

async function migrate_v3() {
    console.log('Running v3 migration...');
    const sql = fs.readFileSync(path.join(__dirname, 'migrate_customers_v3.sql'), 'utf8');
    const statements = sql
        .split(';')
        .map(s => s.trim())
        .filter(s => s.length > 0 && !s.startsWith('--'));

    const conn = await pool.getConnection();
    try {
        for (const stmt of statements) {
            await conn.query(stmt);
        }
        console.log('✅ V3 migration completed successfully.');
    } catch (err: any) {
        if (err.message.includes('Duplicate column name')) {
            console.log('⚠️ Migration already applied (Duplicate columns).');
        } else {
            console.error('❌ Migration failed:', err.message);
            process.exit(1);
        }
    } finally {
        conn.release();
        pool.end();
    }
}

migrate_v3();
