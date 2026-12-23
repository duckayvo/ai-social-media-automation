import type { NextFunction, Request, Response } from "express";
import { type Permission } from "../utils/rbac.js";
export interface AuthUser {
    userId: string;
    organizationId: string;
    role: string;
    email: string;
}
declare global {
    namespace Express {
        interface Request {
            auth?: AuthUser;
        }
    }
}
export declare function requireAuth(req: Request, res: Response, next: NextFunction): void;
export declare function requirePermission(permission: Permission): (req: Request, res: Response, next: NextFunction) => void;
export declare function requireSameOrganization(req: Request, res: Response, next: NextFunction): void;
