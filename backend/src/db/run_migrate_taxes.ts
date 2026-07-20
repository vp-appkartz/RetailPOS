import * as fs from 'fs';
import * as path from 'path';
import { pool } from '../config/db';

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

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        for (const stmt of statements) {
            console.log('Executing:', stmt.substring(0, 100) + '...');
            try {
                await conn.query(stmt);
            } catch (err: any) {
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
                } else if (err.message.includes('Multiple primary key defined') || err.message.includes('already exists')) {
                    console.log('⚠️ Table structure element already exists, skipping statement.');
                } else {
                    console.error(`❌ Error executing statement: ${stmt}`);
                    throw err;
                }
            }
        }

        await conn.commit();
        console.log('✅ Taxes Database migration completed successfully.');
    } catch (err: any) {
        await conn.rollback();
        console.error('❌ Migration failed:', err.message);
        process.exit(1);
    } finally {
        conn.release();
        pool.end();
    }
}

migrate_taxes();
