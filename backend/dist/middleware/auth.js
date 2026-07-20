"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = requireAuth;
exports.requireOrgAdmin = requireOrgAdmin;
exports.requireSuperAdmin = requireSuperAdmin;
exports.getOrgId = getOrgId;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';
function requireAuth(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Unauthorized: No token provided.' });
    }
    const token = header.split(' ')[1];
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    }
    catch {
        return res.status(401).json({ message: 'Unauthorized: Invalid or expired token.' });
    }
}
function requireOrgAdmin(req, res, next) {
    requireAuth(req, res, () => {
        if (req.user?.role === 'super_admin' || req.user?.role === 'org_admin') {
            return next();
        }
        return res.status(403).json({ message: 'Forbidden: Insufficient permissions.' });
    });
}
function requireSuperAdmin(req, res, next) {
    requireAuth(req, res, () => {
        if (req.user?.role === 'super_admin') {
            return next();
        }
        return res.status(403).json({ message: 'Forbidden: Super admin access required.' });
    });
}
// Tenant isolation helper – returns orgId from JWT, throws if not found
function getOrgId(req) {
    const orgId = req.user?.orgId;
    if (!orgId) {
        throw new Error('Organization context not found in token.');
    }
    return orgId;
}
//# sourceMappingURL=auth.js.map