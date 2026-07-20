import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../config/db';
import { requireAuth } from '../middleware/auth';
import { z } from 'zod';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET!;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET!;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '15m';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';

function signTokens(payload: object) {
    const accessToken = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN } as any);
    const refreshToken = jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: JWT_REFRESH_EXPIRES_IN } as any);
    return { accessToken, refreshToken };
}

// POST /api/auth/register — register new org + admin user
router.post('/register', async (req: Request, res: Response) => {
    const schema = z.object({
        orgName: z.string().min(1),
        name: z.string().min(1),
        email: z.string().email(),
        password: z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });

    const { orgName, name, email, password } = parsed.data;
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // Check if email taken
        const [existing] = await conn.query<any[]>('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            await conn.rollback();
            return res.status(409).json({ message: 'Email already registered.' });
        }

        const orgId = uuidv4();
        const userId = uuidv4();
        const hash = await bcrypt.hash(password, 12);

        await conn.query(
            'INSERT INTO organizations (id, name) VALUES (?, ?)',
            [orgId, orgName]
        );
        await conn.query(
            'INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq) VALUES (?, 0, 0)',
            [orgId]
        );
        await conn.query(
            'INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
            [userId, orgId, name, email, hash, 'org_admin']
        );

        await conn.commit();

        const payload = { userId, orgId, role: 'org_admin', email, name };
        const { accessToken, refreshToken } = signTokens(payload);

        // Store refresh token
        const rtId = uuidv4();
        const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await pool.query(
            'INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)',
            [rtId, userId, orgId, refreshToken, rtExpiry]
        );

        return res.status(201).json({ accessToken, refreshToken, user: payload });
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
});

// POST /api/auth/login
router.post('/login', async (req: Request, res: Response) => {
    const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Invalid input' });

    const { email, password } = parsed.data;
    const [rows] = await pool.query<any[]>(
        'SELECT id, organization_id, name, email, password_hash, role, is_active FROM users WHERE email = ?',
        [email]
    );
    const user = rows[0];
    if (!user || !user.is_active) return res.status(401).json({ message: 'Invalid credentials.' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ message: 'Invalid credentials.' });

    await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);

    const payload = { userId: user.id, orgId: user.organization_id, role: user.role, email: user.email, name: user.name };
    const { accessToken, refreshToken } = signTokens(payload);

    const rtId = uuidv4();
    const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.query(
        'INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)',
        [rtId, user.id, user.organization_id, refreshToken, rtExpiry]
    );

    return res.json({ accessToken, refreshToken, user: payload });
});

// POST /api/auth/refresh
router.post('/refresh', async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ message: 'Refresh token required.' });

    try {
        const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as any;
        const [rows] = await pool.query<any[]>(
            'SELECT id FROM refresh_tokens WHERE token = ? AND is_revoked = FALSE AND expires_at > NOW()',
            [refreshToken]
        );
        if (!rows.length) return res.status(401).json({ message: 'Invalid refresh token.' });

        const payload = { userId: decoded.userId, orgId: decoded.orgId, role: decoded.role, email: decoded.email, name: decoded.name };
        const { accessToken, refreshToken: newRefreshToken } = signTokens(payload);

        // Rotate: revoke old, insert new
        await pool.query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = ?', [refreshToken]);
        const rtId = uuidv4();
        const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await pool.query(
            'INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)',
            [rtId, decoded.userId, decoded.orgId, newRefreshToken, rtExpiry]
        );

        return res.json({ accessToken, refreshToken: newRefreshToken });
    } catch {
        return res.status(401).json({ message: 'Invalid refresh token.' });
    }
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req: Request, res: Response) => {
    const { refreshToken } = req.body;
    if (refreshToken) {
        await pool.query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = ?', [refreshToken]);
    }
    return res.json({ message: 'Logged out successfully.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req: Request, res: Response) => {
    const [rows] = await pool.query<any[]>(
        'SELECT id, organization_id, name, email, role, is_active, last_login_at, created_at FROM users WHERE id = ?',
        [req.user!.userId]
    );
    if (!rows.length) return res.status(404).json({ message: 'User not found.' });
    return res.json(rows[0]);
});

export default router;
