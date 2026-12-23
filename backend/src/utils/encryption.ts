import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
// AES-256-GCM for Facebook Page tokens at rest. Key: 32 bytes, base64 in TOKEN_ENCRYPTION_KEY (env only).
// Ciphertext format: v1.<ivB64>.<authTagB64>.<cipherB64>
export function loadEncryptionKey(raw: string | undefined): Buffer {
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY chưa được cấu hình");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY phải là 32 byte mã hoá base64");
  return key;
}
export function encryptToken(plaintext: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("Khoá mã hoá phải dài 32 byte");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}
export function decryptToken(payload: string, key: Buffer): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Định dạng token đã mã hoá không hợp lệ");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64"));
  decipher.setAuthTag(Buffer.from(parts[2], "base64"));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64")), decipher.final()]).toString("utf8");
}
