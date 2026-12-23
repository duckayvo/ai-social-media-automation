# Báo cáo Phase 1 — Foundation

Ngày: 22/12/2026 · Trạng thái: **nền tảng đã dựng và kiểm chứng một phần thật; CHƯA sẵn sàng production; chưa kết nối Facebook (Phase 2).**

## Stack đã chọn
React + Vite + TypeScript + Tailwind CSS · Node.js + Express + TypeScript · PostgreSQL + Prisma · Redis + BullMQ · S3-compatible (MinIO) · Docker Compose.

## Đã triển khai
1. **Frontend tiếng Việt**: 10 mục điều hướng (Tổng quan, Quản lý Fanpage, Tạo nội dung AI, Quản lý bài viết, Lịch đăng bài, Kho hình ảnh và video, Chiến dịch nội dung, Phân tích hiệu quả, Nhật ký hoạt động, Cài đặt hệ thống), sáng mặc định + nút giao diện tối, banner chế độ Demo/Development/Production, màn hình đăng ký/đăng nhập gọi API thật, trạng thái máy chủ từ `/api/health`. Mục thuộc phase sau ghi rõ phase + lý do chưa bật; Fanpage hiển thị "Chưa kết nối" — không trạng thái giả, không mô phỏng đăng thành công.
2. **Backend REST module hoá**: `GET /api/health`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`; scrypt hash mật khẩu, JWT, RBAC 5 vai trò (Super Admin/Admin/Marketing Manager/Content Creator/Viewer), middleware cách ly tổ chức, Helmet, CORS, rate limit (auth 30/15 phút), validate Zod, audit log đăng ký/đăng nhập. Chưa cấu hình DB/JWT → trả 503 kèm hướng dẫn, không giả lập thành công.
3. **Database**: Prisma schema đủ 22 entity Module 14 (users, organizations, organization_members, roles, facebook_accounts, facebook_pages, encrypted_page_tokens, brand_profiles, products, media_assets, content_posts, post_variations, post_page_targets, publishing_schedules, publishing_jobs, publishing_logs, campaigns, analytics_snapshots, notifications, audit_logs, ai_generation_history, system_settings) với PK/FK/index/unique/timestamp/soft-delete; seed danh mục vai trò.
4. **Bảo mật token**: util AES-256-GCM (IV ngẫu nhiên, auth tag, key 32 byte từ env, format có version) + test.
5. **Scheduler skeleton**: định nghĩa queue BullMQ `publishing`, idempotency key SHA-256, retry 5 lần exponential backoff, timezone mặc định Asia/Ho_Chi_Minh; worker skeleton **cố ý fail** mọi job (Phase 5 mới đăng thật) để không bao giờ giả lập thành công.
6. **Docker**: `docker-compose.yml` (frontend/nginx, backend, worker, postgres:16, redis:7, minio) + Dockerfile từng phần + `.env.example` placeholder (META_APP_ID/SECRET, META_GRAPH_API_VERSION, AI key, S3, encryption key...). Không secret thật trong mã nguồn.
7. **Tài liệu tiếng Việt**: ARCHITECTURE, DATABASE, ROADMAP, DEPLOYMENT (gồm tạo Meta App, OAuth redirect, App Review, backup, troubleshooting), báo cáo này.

## Kiểm thử thật đã chạy (môi trường VM này, Node v24)
| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` (node:test) — mật khẩu scrypt 5, mã hoá AES-256-GCM 5, RBAC + tenant isolation 8, scheduler idempotency/backoff/timezone 6 | **24 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** (sau khi sửa import ioredis + lazy Prisma client) |
| Build frontend `npm run build` (tsc + vite) | **Pass** — dist JS 152.5 kB (gzip 49.6 kB), CSS 11.2 kB |
| Smoke API thật (tsx, chưa cấu hình DB) | `/api/health` 200 đúng mode; login 503 "chưa cấu hình DB/JWT"; `/api/auth/me` không token 401; route lạ 404 |
| `npm install` backend đầy đủ | **Fail tại postinstall `@prisma/engines`** — mạng VM không tải được Prisma engine. Cài `--ignore-scripts` thành công (133 gói) để type-check/test. Trên máy/VPS có mạng bình thường, `npm install` + `prisma generate` (Dockerfile đã gồm) là bước bắt buộc |
| `prisma generate` / `prisma validate` / migration / Docker Compose up | **Chưa chạy được tại đây** (Prisma engine không tải được + không dựng Postgres/Redis/Docker trong VM này). Schema chưa được validate bằng Prisma CLI và chưa có migration nào được tạo/chạy — nói rõ, không tuyên bố đã xong |

## Chưa hoàn thành / giới hạn Phase 1
- Chưa kết nối Facebook/OAuth (Phase 2), chưa AI (Phase 4), chưa soạn bài/media (Phase 3), chưa đăng bài/lịch thật (Phase 5), chưa analytics (Phase 6).
- Đăng ký/đăng nhập chưa test end-to-end với PostgreSQL thật (logic + hash + JWT đã có; DB chưa dựng tại đây).
- Chưa có migration files — chạy `prisma migrate dev` lần đầu khi dựng môi trường thật.
- Worker chưa chạy với Redis thật tại đây; mới kiểm chứng logic queue/idempotency/backoff bằng unit test.
- Frontend mới có khung dashboard + auth; các màn hình nghiệp vụ là placeholder ghi rõ phase.

## Cách kiểm thử Phase 1 (máy/VPS của bạn)
```bash
cp .env.example .env   # điền mật khẩu DB/MinIO, JWT_SECRET, TOKEN_ENCRYPTION_KEY
docker compose up --build -d
docker compose exec backend npx prisma migrate dev --name init
docker compose exec backend npx prisma db seed
curl http://localhost:4000/api/health
# Mở http://localhost:5173 → banner Development → Đăng ký → Đăng nhập → thấy 10 mục điều hướng
cd backend && npm test   # 24 unit tests
```

## Cần cho Phase 2 (Meta Integration)
1. Tạo Meta App theo DEPLOYMENT.md mục 2 (app thuộc cá nhân chủ sở hữu), thêm Facebook Login, đặt OAuth Redirect URI.
2. Nhập `META_APP_ID` + `META_APP_SECRET` vào `.env` trên máy chủ — **không gửi qua chat**.
3. Xác nhận domain/HTTPS sẽ dùng cho callback (dev localhost được; production cần VPS + domain).
4. Chuẩn bị App Review cho `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` + xác minh doanh nghiệp nếu Meta yêu cầu; trong lúc chờ, test bằng tài khoản có vai trò trong app + Fanpage test.
