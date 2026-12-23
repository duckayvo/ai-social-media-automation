// Phase 7 — chống dò mật khẩu: khoá tạm theo (IP + email) sau nhiều lần sai.
// Bộ nhớ trong tiến trình (đủ cho 1 backend; nhiều replica nên chuyển Redis —
// ghi trong SECURITY-AUDIT.md). Không lưu mật khẩu, chỉ đếm lần thất bại.
export interface LoginGuardOptions { maxFailures?: number; lockMs?: number; windowMs?: number }
interface Entry { failures: number; firstAt: number; lockedUntil: number }

export class LoginGuard {
  private entries = new Map<string, Entry>();
  private readonly maxFailures: number;
  private readonly lockMs: number;
  private readonly windowMs: number;
  constructor(options: LoginGuardOptions = {}) {
    this.maxFailures = options.maxFailures ?? 5;
    this.lockMs = options.lockMs ?? 15 * 60 * 1000;
    this.windowMs = options.windowMs ?? 15 * 60 * 1000;
  }
  private key(ip: string, email: string): string {
    return (ip || "unknown") + "|" + email.trim().toLowerCase();
  }
  /** Số giây còn bị khoá (0 = không khoá). */
  lockedForSeconds(ip: string, email: string, now = Date.now()): number {
    const e = this.entries.get(this.key(ip, email));
    if (!e || e.lockedUntil <= now) return 0;
    return Math.ceil((e.lockedUntil - now) / 1000);
  }
  recordFailure(ip: string, email: string, now = Date.now()): void {
    const k = this.key(ip, email);
    let e = this.entries.get(k);
    if (!e || now - e.firstAt > this.windowMs) {
      e = { failures: 0, firstAt: now, lockedUntil: 0 };
    }
    e.failures += 1;
    if (e.failures >= this.maxFailures) e.lockedUntil = now + this.lockMs;
    this.entries.set(k, e);
    if (this.entries.size > 10000) { // chặn phình bộ nhớ
      for (const [key, v] of this.entries) if (v.lockedUntil <= now && now - v.firstAt > this.windowMs) this.entries.delete(key);
    }
  }
  recordSuccess(ip: string, email: string): void {
    this.entries.delete(this.key(ip, email));
  }
}
export const loginGuard = new LoginGuard();
