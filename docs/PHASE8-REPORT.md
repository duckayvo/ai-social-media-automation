# Báo cáo Phase 8 — Deployment (Triển khai production)

Ngày: 23/12/2026 · Trạng thái: **bộ triển khai production đã đóng gói + kiểm tra; CHƯA chạy trên VPS thật, CHƯA đăng bài thật, CHƯA sẵn sàng production cho tới khi chủ sở hữu hoàn tất các bước bên ngoài ở cuối báo cáo.**

## Đã triển khai

1. **Docker production** (`docker-compose.prod.yml` + `deploy/Caddyfile`): Caddy reverse proxy tự xin/gia hạn HTTPS Let's Encrypt theo `DOMAIN`; chỉ Caddy mở 80/443, PostgreSQL/Redis/MinIO/backend/frontend chỉ trong mạng nội bộ; restart `unless-stopped`, healthcheck, log xoay vòng 3×10 MB, giới hạn CPU/RAM từng service, `no-new-privileges`; `minio-init` tự tạo bucket media; service `migrate` (profile `tools`) chạy `prisma migrate deploy` khi cập nhật. Lần đầu tạo bảng bằng `prisma db push` + seed (mã nguồn chưa kèm file migration — ghi rõ trong DEPLOYMENT.md mục 6).
2. **Cấu hình production**: `.env.production.example` placeholder-only; `scripts/generate-secrets.mjs` sinh mật khẩu PostgreSQL/JWT/khoá mã hoá token/mật khẩu MinIO mạnh vào `.env.production`, không in secret, chạy lại không đổi secret cũ, đặt quyền file 600.
3. **Phiên đăng nhập cookie HttpOnly + CSRF** (đóng mục mở O1 của Phase 7): JWT chỉ trong cookie `asma_session` (HttpOnly, SameSite=Lax, Secure ở production/HTTPS), CSRF double-submit `asma_csrf` + header `X-CSRF-Token` cho mọi request ghi dữ liệu bằng cookie; Bearer vẫn dùng được cho API client/test; `POST /api/auth/logout` xoá cookie; frontend bỏ hẳn JWT khỏi localStorage (tự xoá token cũ), kiểm tra phiên qua `/api/auth/me`.
4. **Trang công khai cho App Review**: `/privacy`, `/terms`, `/data-deletion` tiếng Việt (placeholder `[ĐIỀN: ...]` cho chủ sở hữu điền thông tin thật trước khi nộp duyệt) + callback `POST /api/facebook/data-deletion` xác thực chữ ký `signed_request` HMAC-SHA256 bằng App Secret, xoá tài khoản Facebook/Fanpage/token mã hoá của user, trả `url` + `confirmation_code` đúng định dạng Meta.
5. **Sao lưu/khôi phục**: `scripts/backup.sh` (pg_dump + tar media MinIO + SHA-256, giữ 14 ngày), `scripts/restore.sh` (bắt gõ `RESTORE`, dừng app, khôi phục DB + media, chạy migration, khởi động lại), lịch cron mẫu trong DEPLOYMENT.md.
6. **Giám sát**: `/api/health` kiểm tra sâu PostgreSQL/Redis/nhịp tim worker (worker ghi heartbeat Redis mỗi 15 giây), `/api/health/live` cho uptime bên ngoài; hướng dẫn log/cảnh báo/cập nhật/quay lui trong DEPLOYMENT.md.
7. **Tài liệu**: `DEPLOYMENT.md` viết lại cho người mới (mua VPS, DNS, SSH, Docker, đưa code, sinh secret, HTTPS, tạo Admin, Meta App cá nhân, kết nối Fanpage, test đăng bài, checklist App Review + dàn ý video demo, backup cron, bảng xử lý sự cố) và `FINAL-REPORT.md` tổng kết Phase 1–8. Version 0.8.0.

## Kiểm thử thật đã chạy

| Kiểm tra | Kết quả |
|---|---|
| Unit tests backend: 138 test Phase 1–7 + **9 test Phase 8** (cookie parser/CSRF, signed_request đúng/sai/giả, xoá dữ liệu Facebook bằng DB giả, generate-secrets sinh đủ + idempotent, compose prod chỉ Caddy mở cổng, cookie đăng nhập/CSRF/logout qua API thật, health sâu, data-deletion 503 khi chưa cấu hình Meta) | **147 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` | **Pass** — JS 241.2 kB (gzip 70.1 kB) |
| Parse YAML `docker-compose.yml` + `docker-compose.prod.yml` | **Pass** (9 service production) |
| `bash -n` scripts backup/restore; `node --check` generate-secrets | **Pass** |
| Docker Compose up thật / Caddy xin chứng chỉ / migration trên VPS | **Chưa thực hiện** — môi trường này không có Docker; cần VPS + domain thật |
| OAuth/đăng bài/insights/AI thật | **Chưa thực hiện** — chờ Meta App + khoá AI của chủ sở hữu |

## Còn chờ chủ sở hữu (theo thứ tự)

1. Mua VPS + tên miền, trỏ DNS, làm theo `DEPLOYMENT.md` mục 1–7.
2. Tạo Meta App cá nhân, điền App ID/Secret vào `.env.production` trên VPS (không qua chat), đăng ký redirect URI + 3 URL chính sách/xoá dữ liệu.
3. Điền thông tin thật vào trang `/privacy`, `/terms`, `/data-deletion` (thay mọi `[ĐIỀN: ...]`).
4. Điền `AI_API_KEY` vào `.env.production` nếu dùng sinh caption AI.
5. Test đăng bài thật trên Fanpage test theo `MANUAL-TEST-GUIDE.md` (chữ/ảnh/album/video/hẹn giờ).
6. App Review nếu cho người ngoài app kết nối Page; xác minh doanh nghiệp nếu Meta yêu cầu.
7. Bật sao lưu cron + tải backup ra ngoài VPS; tập khôi phục thử một lần.
