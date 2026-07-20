import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JwtPayload } from '../types';

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';

export function requireAuth(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Unauthorized: No token provided.' });
    }
    const token = header.split(' ')[1];
    try {
        const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
        req.user = decoded;
        next();
    } catch {
        return res.status(401).json({ message: 'Unauthorized: Invalid or expired token.' });
    }
}

export function requireOrgAdmin(req: Request, res: Response, next: NextFunction) {
    requireAuth(req, res, () => {
        if (req.user?.role === 'super_admin' || req.user?.role === 'org_admin') {
            return next();
        }
        return res.status(403).json({ message: 'Forbidden: Insufficient permissions.' });
    });
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction) {
    requireAuth(req, res, () => {
        if (req.user?.role === 'super_admin') {
            return next();
        }
        return res.status(403).json({ message: 'Forbidden: Super admin access required.' });
    });
}

// Tenant isolation helper – returns orgId from JWT, throws if not found
export function getOrgId(req: Request): string {
    const orgId = req.user?.orgId;
    if (!orgId) {
        throw new Error('Organization context not found in token.');
    }
    return orgId;
}
