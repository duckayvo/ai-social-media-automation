export class LoginGuard {
    entries = new Map();
    maxFailures;
    lockMs;
    windowMs;
    constructor(options = {}) {
        this.maxFailures = options.maxFailures ?? 5;
        this.lockMs = options.lockMs ?? 15 * 60 * 1000;
        this.windowMs = options.windowMs ?? 15 * 60 * 1000;
    }
    key(ip, email) {
        return (ip || "unknown") + "|" + email.trim().toLowerCase();
    }
    /** Số giây còn bị khoá (0 = không khoá). */
    lockedForSeconds(ip, email, now = Date.now()) {
        const e = this.entries.get(this.key(ip, email));
        if (!e || e.lockedUntil <= now)
            return 0;
        return Math.ceil((e.lockedUntil - now) / 1000);
    }
    recordFailure(ip, email, now = Date.now()) {
        const k = this.key(ip, email);
        let e = this.entries.get(k);
        if (!e || now - e.firstAt > this.windowMs) {
            e = { failures: 0, firstAt: now, lockedUntil: 0 };
        }
        e.failures += 1;
        if (e.failures >= this.maxFailures)
            e.lockedUntil = now + this.lockMs;
        this.entries.set(k, e);
        if (this.entries.size > 10000) { // chặn phình bộ nhớ
            for (const [key, v] of this.entries)
                if (v.lockedUntil <= now && now - v.firstAt > this.windowMs)
                    this.entries.delete(key);
        }
    }
    recordSuccess(ip, email) {
        this.entries.delete(this.key(ip, email));
    }
}
export const loginGuard = new LoginGuard();
