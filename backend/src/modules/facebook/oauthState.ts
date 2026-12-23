import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// OAuth `state`: cryptographically random, bound to user+organization in the DB,
// stored only as a SHA-256 hash, single-use, short expiry. The callback must
// present the exact state or the flow is rejected (CSRF protection).
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function generateOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOAuthState(state: string): string {
  return createHash("sha256").update(state, "utf8").digest("hex");
}

export interface OAuthStateRecord {
  stateHash: string;
  userId: string;
  organizationId: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

export type OAuthStateValidation =
  | { ok: true }
  | { ok: false; reasonVi: string };

export function validateOAuthStateRecord(
  record: OAuthStateRecord | null | undefined,
  presentedState: string | null | undefined,
  now: Date = new Date(),
): OAuthStateValidation {
  if (!presentedState) return { ok: false, reasonVi: "Thiếu tham số state trong phản hồi từ Facebook." };
  if (!record) return { ok: false, reasonVi: "Phiên xác thực Facebook không hợp lệ hoặc đã hết hạn. Vui lòng bấm kết nối lại." };
  const presentedHash = Buffer.from(hashOAuthState(presentedState), "utf8");
  const storedHash = Buffer.from(record.stateHash, "utf8");
  if (presentedHash.length !== storedHash.length || !timingSafeEqual(presentedHash, storedHash)) {
    return { ok: false, reasonVi: "Phiên xác thực Facebook không khớp. Vui lòng bấm kết nối lại." };
  }
  if (record.consumedAt) {
    return { ok: false, reasonVi: "Phiên xác thực Facebook đã được sử dụng. Vui lòng bấm kết nối lại." };
  }
  if (record.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reasonVi: "Phiên xác thực Facebook đã hết hạn (10 phút). Vui lòng bấm kết nối lại." };
  }
  return { ok: true };
}
