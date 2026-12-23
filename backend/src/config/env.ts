// Central env access. Secrets come from environment only — never frontend, never git.
export type AppMode = "demo" | "development" | "production";
export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  appMode: ((process.env.APP_MODE ?? "development") as AppMode),
  port: Number(process.env.BACKEND_PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? "",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  jwtSecret: process.env.JWT_SECRET ?? "",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "12h",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  metaGraphApiVersion: process.env.META_GRAPH_API_VERSION ?? "v21.0",
  // Meta App credentials are read dynamically in modules/facebook/metaConfig.ts
  // (META_APP_ID / META_APP_SECRET / META_REDIRECT_URI) so endpoints can answer
  // an honest 503 "Chưa cấu hình Meta App" when they are absent.
  defaultTimezone: process.env.DEFAULT_TIMEZONE ?? "Asia/Ho_Chi_Minh",
};
export function isProduction(envVars: NodeJS.ProcessEnv = process.env): boolean {
  return envVars.APP_MODE === "production" || envVars.NODE_ENV === "production";
}
const PLACEHOLDER = /CHANGE_ME|placeholder|example/i;
export function assertProductionSecrets(envVars: NodeJS.ProcessEnv = process.env): void {
  if (!isProduction(envVars)) return;
  const missing = ["DATABASE_URL","JWT_SECRET","TOKEN_ENCRYPTION_KEY"].filter((k) => !envVars[k]?.trim());
  if (missing.length) throw new Error("Thiếu biến môi trường production: " + missing.join(", "));
  for (const k of ["JWT_SECRET","TOKEN_ENCRYPTION_KEY","DATABASE_URL"]) {
    if (PLACEHOLDER.test(envVars[k] ?? "")) throw new Error(k + " vẫn là giá trị placeholder ở production");
  }
  if ((envVars.JWT_SECRET ?? "").length < 32) throw new Error("JWT_SECRET phải dài ít nhất 32 ký tự ở production");
  if (Buffer.from(envVars.TOKEN_ENCRYPTION_KEY ?? "", "base64").length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY phải là 32 byte mã hoá base64 ở production");
  }
  const cors = (envVars.CORS_ORIGIN ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  if (!cors.length || cors.includes("*")) throw new Error("CORS_ORIGIN production phải là danh sách tên miền cụ thể, không dùng *");
  if ((envVars.MEDIA_STORAGE ?? "local") === "local" && envVars.ALLOW_LOCAL_MEDIA_IN_PRODUCTION !== "true") {
    throw new Error("Production phải dùng MEDIA_STORAGE=s3 (hoặc đặt ALLOW_LOCAL_MEDIA_IN_PRODUCTION=true nếu chủ động chấp nhận lưu đĩa)");
  }
}
