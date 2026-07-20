import { pool } from '../config/db';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
dotenv.config({ path: '../../.env' }); // Adjust if needed

async function run() {
    const [users] = await pool.query('SELECT * FROM users LIMIT 1') as any[];
    if (!users.length) {
        console.log("No users found in database!");
        process.exit(1);
    }
    const user = users[0];
    const token = jwt.sign(
        { userId: user.id, orgId: user.organization_id, role: user.role },
        process.env.JWT_SECRET || 'fallback-secret',
        { expiresIn: '7d' }
    );
    console.log("TEST_TOKEN=" + token);
    process.exit(0);
}
run();
