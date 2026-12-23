export interface LoginGuardOptions {
    maxFailures?: number;
    lockMs?: number;
    windowMs?: number;
}
export declare class LoginGuard {
    private entries;
    private readonly maxFailures;
    private readonly lockMs;
    private readonly windowMs;
    constructor(options?: LoginGuardOptions);
    private key;
    /** Số giây còn bị khoá (0 = không khoá). */
    lockedForSeconds(ip: string, email: string, now?: number): number;
    recordFailure(ip: string, email: string, now?: number): void;
    recordSuccess(ip: string, email: string): void;
}
export declare const loginGuard: LoginGuard;
