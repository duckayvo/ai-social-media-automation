import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { env } from "./config/env.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { facebookRouter } from "./modules/facebook/facebook.routes.js";
import { postsRouter } from "./modules/posts/posts.routes.js";
import { mediaRouter } from "./modules/media/media.routes.js";
import { aiRouter } from "./modules/ai/ai.routes.js";
import { publishingRouter } from "./modules/publishing/publishing.routes.js";
import { analyticsRouter } from "./modules/analytics/analytics.routes.js";
import { desktopRouter } from "./desktop/desktop.routes.js";
import { isDesktopMode } from "./desktop/desktopConfig.js";
import { existsSync } from "node:fs";
import path from "node:path";
export function createApp() {
    const app = express();
    app.disable("x-powered-by");
    if (process.env.TRUST_PROXY === "true")
        app.set("trust proxy", 1); // chỉ bật sau reverse proxy tin cậy
    const desktop = isDesktopMode();
    app.use(helmet({
        // Bản Windows phục vụ luôn giao diện từ localhost nên CSP cho phép 'self';
        // bản máy chủ API thuần giữ CSP chặt default-src 'none'.
        contentSecurityPolicy: { directives: desktop
                ? { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
                    imgSrc: ["'self'", "data:", "blob:", "https:"], mediaSrc: ["'self'", "blob:"],
                    connectSrc: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'self'"] }
                : { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] } },
        frameguard: { action: "deny" },
        referrerPolicy: { policy: "no-referrer" },
        hsts: env.appMode === "production" || env.nodeEnv === "production"
            ? { maxAge: 31536000, includeSubDomains: true } : false,
    }));
    const corsOrigins = env.corsOrigin.split(",").map((v) => v.trim()).filter(Boolean);
    app.use(cors({ origin: corsOrigins, credentials: true })); // cookie phiên HttpOnly (Phase 8); origin vẫn là danh sách cụ thể
    app.use(express.json({ limit: "1mb" }));
    app.use(express.urlencoded({ extended: false, limit: "64kb" })); // Meta signed_request
    app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu, vui lòng thử lại sau" } }));
    const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều lần thử đăng nhập, vui lòng thử lại sau" } });
    app.use("/api", healthRouter);
    app.use("/api/auth", authLimiter, authRouter);
    const facebookLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu kết nối Fanpage, vui lòng thử lại sau" } });
    app.use("/api/facebook", facebookLimiter, facebookRouter);
    const contentLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu nội dung, vui lòng thử lại sau" } });
    app.use("/api/posts", contentLimiter, postsRouter);
    app.use("/api/media", contentLimiter, mediaRouter);
    const aiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu AI, vui lòng thử lại sau" } });
    app.use("/api/ai", aiLimiter, aiRouter);
    const publishingLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu đăng bài/lên lịch, vui lòng thử lại sau" } });
    app.use("/api", publishingLimiter, publishingRouter);
    const analyticsLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
        message: { error: "Quá nhiều yêu cầu phân tích, vui lòng thử lại sau" } });
    app.use("/api", analyticsLimiter, analyticsRouter);
    app.use("/api/desktop", desktopRouter);
    // Bản Windows: backend phục vụ giao diện đã build (FRONTEND_DIST đóng gói kèm app).
    const frontendDist = (process.env.FRONTEND_DIST ?? "").trim();
    if (desktop && frontendDist && existsSync(path.join(frontendDist, "index.html"))) {
        app.use(express.static(frontendDist));
        app.get("*", (req, res, next) => {
            if (req.path.startsWith("/api/")) {
                next();
                return;
            }
            res.sendFile(path.join(frontendDist, "index.html"));
        });
    }
    app.use((_req, res) => res.status(404).json({ error: "Không tìm thấy tài nguyên" }));
    app.use((err, _req, res, _next) => {
        if (err.type === "entity.too.large") {
            res.status(413).json({ error: "Dữ liệu gửi lên quá lớn" });
            return;
        }
        if (err.type === "entity.parse.failed") {
            res.status(400).json({ error: "Dữ liệu JSON không hợp lệ" });
            return;
        }
        console.error("[api] unhandled", err.message); // never log tokens/secrets
        res.status(500).json({ error: "Đã xảy ra lỗi máy chủ" });
    });
    return app;
}
