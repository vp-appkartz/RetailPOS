"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const uuid_1 = require("uuid");
const db_1 = require("../config/db");
const auth_1 = require("../middleware/auth");
const zod_1 = require("zod");
const router = (0, express_1.Router)();
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '15m';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '7d';
function signTokens(payload) {
    const accessToken = jsonwebtoken_1.default.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    const refreshToken = jsonwebtoken_1.default.sign(payload, JWT_REFRESH_SECRET, { expiresIn: JWT_REFRESH_EXPIRES_IN });
    return { accessToken, refreshToken };
}
// POST /api/auth/register — register new org + admin user
router.post('/register', async (req, res) => {
    const schema = zod_1.z.object({
        orgName: zod_1.z.string().min(1),
        name: zod_1.z.string().min(1),
        email: zod_1.z.string().email(),
        password: zod_1.z.string().min(8),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
    const { orgName, name, email, password } = parsed.data;
    const conn = await db_1.pool.getConnection();
    try {
        await conn.beginTransaction();
        // Check if email taken
        const [existing] = await conn.query('SELECT id FROM users WHERE email = ?', [email]);
        if (existing.length > 0) {
            await conn.rollback();
            return res.status(409).json({ message: 'Email already registered.' });
        }
        const orgId = (0, uuid_1.v4)();
        const userId = (0, uuid_1.v4)();
        const hash = await bcryptjs_1.default.hash(password, 12);
        await conn.query('INSERT INTO organizations (id, name) VALUES (?, ?)', [orgId, orgName]);
        await conn.query('INSERT INTO invoice_sequences (organization_id, last_invoice_seq, last_quote_seq) VALUES (?, 0, 0)', [orgId]);
        await conn.query('INSERT INTO users (id, organization_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)', [userId, orgId, name, email, hash, 'org_admin']);
        await conn.commit();
        const payload = { userId, orgId, role: 'org_admin', email, name };
        const { accessToken, refreshToken } = signTokens(payload);
        // Store refresh token
        const rtId = (0, uuid_1.v4)();
        const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await db_1.pool.query('INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)', [rtId, userId, orgId, refreshToken, rtExpiry]);
        return res.status(201).json({ accessToken, refreshToken, user: payload });
    }
    catch (err) {
        await conn.rollback();
        throw err;
    }
    finally {
        conn.release();
    }
});
// POST /api/auth/login
router.post('/login', async (req, res) => {
    const schema = zod_1.z.object({
        email: zod_1.z.string().email(),
        password: zod_1.z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success)
        return res.status(400).json({ message: 'Invalid input' });
    const { email, password } = parsed.data;
    const [rows] = await db_1.pool.query('SELECT id, organization_id, name, email, password_hash, role, is_active FROM users WHERE email = ?', [email]);
    const user = rows[0];
    if (!user || !user.is_active)
        return res.status(401).json({ message: 'Invalid credentials.' });
    const valid = await bcryptjs_1.default.compare(password, user.password_hash);
    if (!valid)
        return res.status(401).json({ message: 'Invalid credentials.' });
    await db_1.pool.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    const payload = { userId: user.id, orgId: user.organization_id, role: user.role, email: user.email, name: user.name };
    const { accessToken, refreshToken } = signTokens(payload);
    const rtId = (0, uuid_1.v4)();
    const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db_1.pool.query('INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)', [rtId, user.id, user.organization_id, refreshToken, rtExpiry]);
    return res.json({ accessToken, refreshToken, user: payload });
});
// POST /api/auth/refresh
router.post('/refresh', async (req, res) => {
    const { refreshToken } = req.body;
    if (!refreshToken)
        return res.status(400).json({ message: 'Refresh token required.' });
    try {
        const decoded = jsonwebtoken_1.default.verify(refreshToken, JWT_REFRESH_SECRET);
        const [rows] = await db_1.pool.query('SELECT id FROM refresh_tokens WHERE token = ? AND is_revoked = FALSE AND expires_at > NOW()', [refreshToken]);
        if (!rows.length)
            return res.status(401).json({ message: 'Invalid refresh token.' });
        const payload = { userId: decoded.userId, orgId: decoded.orgId, role: decoded.role, email: decoded.email, name: decoded.name };
        const { accessToken, refreshToken: newRefreshToken } = signTokens(payload);
        // Rotate: revoke old, insert new
        await db_1.pool.query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = ?', [refreshToken]);
        const rtId = (0, uuid_1.v4)();
        const rtExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await db_1.pool.query('INSERT INTO refresh_tokens (id, user_id, organization_id, token, expires_at) VALUES (?, ?, ?, ?, ?)', [rtId, decoded.userId, decoded.orgId, newRefreshToken, rtExpiry]);
        return res.json({ accessToken, refreshToken: newRefreshToken });
    }
    catch {
        return res.status(401).json({ message: 'Invalid refresh token.' });
    }
});
// POST /api/auth/logout
router.post('/logout', auth_1.requireAuth, async (req, res) => {
    const { refreshToken } = req.body;
    if (refreshToken) {
        await db_1.pool.query('UPDATE refresh_tokens SET is_revoked = TRUE WHERE token = ?', [refreshToken]);
    }
    return res.json({ message: 'Logged out successfully.' });
});
// GET /api/auth/me
router.get('/me', auth_1.requireAuth, async (req, res) => {
    const [rows] = await db_1.pool.query('SELECT id, organization_id, name, email, role, is_active, last_login_at, created_at FROM users WHERE id = ?', [req.user.userId]);
    if (!rows.length)
        return res.status(404).json({ message: 'User not found.' });
    return res.json(rows[0]);
});
exports.default = router;
//# sourceMappingURL=auth.js.map