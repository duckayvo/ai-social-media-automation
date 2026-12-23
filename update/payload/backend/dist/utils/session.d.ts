import type { Request, Response } from "express";
export declare const SESSION_COOKIE = "asma_session";
export declare const CSRF_COOKIE = "asma_csrf";
export declare const CSRF_HEADER = "x-csrf-token";
export declare function parseCookies(header: string | undefined): Record<string, string>;
export declare function sessionMaxAgeSeconds(expiresIn?: string): number;
/** Đặt cookie phiên + CSRF sau đăng nhập. Trả về CSRF token cho frontend. */
export declare function setSessionCookies(req: Request, res: Response, jwtToken: string): string;
export declare function clearSessionCookies(req: Request, res: Response): void;
export declare function csrfMatches(req: Request): boolean;
export declare const MUTATING_METHODS: Set<string>;
