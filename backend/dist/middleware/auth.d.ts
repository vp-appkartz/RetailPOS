import { Request, Response, NextFunction } from 'express';
export declare function requireAuth(req: Request, res: Response, next: NextFunction): Response<any, Record<string, any>> | undefined;
export declare function requireOrgAdmin(req: Request, res: Response, next: NextFunction): void;
export declare function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void;
export declare function getOrgId(req: Request): string;
//# sourceMappingURL=auth.d.ts.map