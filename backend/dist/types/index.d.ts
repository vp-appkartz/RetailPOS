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
declare global {
    namespace Express {
        interface Request {
            user?: JwtPayload;
        }
    }
}
//# sourceMappingURL=index.d.ts.map