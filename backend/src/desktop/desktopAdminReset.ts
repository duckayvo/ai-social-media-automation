// Đặt lại mật khẩu quản trị bản Windows khi quên mật khẩu.
// Cơ sở tin cậy: quyền truy cập vật lý máy tính — mã 6 số chỉ ghi vào tệp
// trong thư mục dữ liệu app trên chính máy đó, không gửi qua mạng/email.
// Mã lưu dạng băm (salt + SHA-256), hết hạn 15 phút, tối đa 5 lần thử sai,
// dùng một lần rồi xoá cả tệp mã lẫn trạng thái.
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ADMIN_RESET_CODE_FILE = "ma-dat-lai-mat-khau.txt";
export const ADMIN_RESET_STATE_FILE = "admin-reset.json";
export const ADMIN_RESET_TTL_MS = 15 * 60 * 1000;
export const ADMIN_RESET_MAX_ATTEMPTS = 5;

interface ResetState {
  salt: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
}

function hashCode(salt: string, code: string): string {
  return createHash("sha256").update(salt + ":" + code).digest("hex");
}

function statePath(appDataDir: string): string {
  return join(appDataDir, ADMIN_RESET_STATE_FILE);
}

export function adminResetCodeFilePath(appDataDir: string): string {
  return join(appDataDir, ADMIN_RESET_CODE_FILE);
}

/** Sinh mã mới (mã cũ bị thay thế), ghi mã rõ vào tệp trong app-data để
 *  người ngồi trước máy mở đọc; trạng thái chỉ giữ bản băm. */
export function requestAdminReset(
  appDataDir: string, now: Date = new Date(),
): { codeFile: string; expiresAt: string } {
  mkdirSync(appDataDir, { recursive: true });
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const expiresAt = new Date(now.getTime() + ADMIN_RESET_TTL_MS).toISOString();
  const state: ResetState = { salt, codeHash: hashCode(salt, code), expiresAt, attempts: 0 };
  writeFileSync(statePath(appDataDir), JSON.stringify(state, null, 2), { mode: 0o600 });
  const codeFile = adminResetCodeFilePath(appDataDir);
  writeFileSync(codeFile, [
    "AI Social Media Automation — mã đặt lại mật khẩu quản trị",
    "",
    "Mã của bạn: " + code,
    "Mã hết hạn lúc: " + new Date(expiresAt).toLocaleString("vi-VN"),
    "",
    "Nhập mã này cùng mật khẩu mới trong app (màn hình đăng nhập >",
    "Quên mật khẩu / Đặt lại tài khoản quản trị). Mã chỉ dùng một lần.",
    "Ai mở được tệp này trên máy của bạn đều đặt lại được mật khẩu —",
    "đừng gửi mã cho người khác, xoá tệp sau khi dùng xong.",
    "",
  ].join("\r\n"), { mode: 0o600 });
  return { codeFile, expiresAt };
}

export type AdminResetVerify =
  | { ok: true }
  | { ok: false; reason: "no_code" | "expired" | "wrong_code" | "too_many_attempts"; attemptsLeft?: number };

/** Kiểm tra mã; mỗi lần sai tăng bộ đếm, quá số lần cho phép thì huỷ mã. */
export function verifyAdminResetCode(
  appDataDir: string, code: string, now: Date = new Date(),
): AdminResetVerify {
  let state: ResetState;
  try {
    state = JSON.parse(readFileSync(statePath(appDataDir), "utf8")) as ResetState;
    if (!state.salt || !state.codeHash || !state.expiresAt) throw new Error("bad state");
  } catch {
    return { ok: false, reason: "no_code" };
  }
  if (now.getTime() > new Date(state.expiresAt).getTime()) {
    clearAdminReset(appDataDir);
    return { ok: false, reason: "expired" };
  }
  const expected = Buffer.from(state.codeHash, "hex");
  const actual = Buffer.from(hashCode(state.salt, code.trim()), "hex");
  if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
    return { ok: true };
  }
  state.attempts += 1;
  if (state.attempts >= ADMIN_RESET_MAX_ATTEMPTS) {
    clearAdminReset(appDataDir);
    return { ok: false, reason: "too_many_attempts", attemptsLeft: 0 };
  }
  writeFileSync(statePath(appDataDir), JSON.stringify(state, null, 2), { mode: 0o600 });
  return { ok: false, reason: "wrong_code", attemptsLeft: ADMIN_RESET_MAX_ATTEMPTS - state.attempts };
}

/** Xoá mã + trạng thái sau khi dùng thành công/hết hạn/bị huỷ. */
export function clearAdminReset(appDataDir: string): void {
  for (const file of [statePath(appDataDir), adminResetCodeFilePath(appDataDir)]) {
    if (existsSync(file)) rmSync(file, { force: true });
  }
}
