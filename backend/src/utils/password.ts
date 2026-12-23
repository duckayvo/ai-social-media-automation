import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;
// scrypt (Node built-in, memory-hard). Format: scrypt$N$r$p$saltB64$hashB64 — params fixed for Phase 1.
const N = 16384, R = 8, P = 1, KEYLEN = 64;
export function validatePasswordPolicy(password: string): void {
  if (!password || password.length < 10) throw new Error("Mật khẩu phải có ít nhất 10 ký tự");
  if (password.length > 128) throw new Error("Mật khẩu tối đa 128 ký tự");
  if (!/[A-Za-zÀ-ỹ]/.test(password) || !/\d/.test(password)) {
    throw new Error("Mật khẩu phải gồm cả chữ và số");
  }
}
export async function hashPassword(password: string): Promise<string> {
  validatePasswordPolicy(password);
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEYLEN);
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const salt = Buffer.from(parts[4], "base64");
    const expected = Buffer.from(parts[5], "base64");
    const actual = await scryptAsync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}
