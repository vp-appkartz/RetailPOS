export interface JwtPayload {
    userId: string;
    orgId: string | null;
    role: 'super_admin' | 'org_admin' | 'user';
    email: string;
    name: string;
}

export interface AuthenticatedRequest extends Express.Request {
    user?: JwtPayload;
}

// Extend Express Request
declare global {
    namespace Express {
        interface Request {
            user?: JwtPayload;
        }
    }
}
