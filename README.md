# AI Social Media Automation

Nền tảng quản lý nhiều Fanpage Facebook, tạo nội dung AI, lên lịch và đăng bài tự động qua Meta Graph API chính thức. Giao diện tiếng Việt.

**Trạng thái: Phase 1 (Foundation) + Phase 2 (Meta Integration, phần code) + Phase 3 (Content Management, phần code) + Phase 4 (AI Content Generation, phần code) + Phase 5 (Scheduling & Publishing, phần code) + Phase 6 (Analytics, phần code) + Phase 7 (Security & QA, rà soát + sửa lỗi) + Phase 8 (Deployment: Docker production/HTTPS, cookie HttpOnly + CSRF, backup/restore, trang chính sách cho App Review; 147 test) + **bản Windows desktop 0.9.0 (không VPS: Tauri + SQLite + scheduler trong app, 155 test)** hoàn thành phần code + tài liệu. Chưa sẵn sàng production.** OAuth và đăng bài thật chưa kiểm chứng vì chưa có Meta App của chủ sở hữu; sinh caption AI thật chưa kiểm chứng vì chưa có `AI_API_KEY` (nhập qua `.env`, không qua chat); App Review vẫn là phụ thuộc bên ngoài. Hệ thống không mô phỏng đăng bài thành công, không hiển thị trạng thái kết nối giả và không tạo nội dung AI giả khi chưa cấu hình khoá.

## Stack đã chọn
- Frontend: React + Vite + TypeScript + Tailwind CSS (sáng mặc định, có giao diện tối)
- Backend: Node.js + Express + TypeScript (REST API module hoá)
- Database: PostgreSQL + Prisma ORM
- Hàng đợi: Redis + BullMQ (worker phía máy chủ)
- Lưu trữ file: S3-compatible (MinIO trong Docker Compose)
- Triển khai: Docker + Docker Compose

## Chạy nhanh (Docker)
1. `cp .env.example .env` rồi điền mật khẩu/khoá thật (không commit `.env`).
2. `docker compose up --build`
3. Chạy migration: `docker compose exec backend npx prisma migrate deploy` (lần đầu dùng `migrate dev` ở máy dev).
4. Mở http://localhost:5173 — banner sẽ ghi rõ chế độ Demo/Development/Production.

## Bản Windows (không cần VPS)
Cài đặt trên máy Windows như P-Care Auto: dữ liệu SQLite trên máy, lịch đăng chạy nền ở khay hệ thống, máy tắt thì đăng bù khi mở app. Hướng dẫn: `docs/DESKTOP-WINDOWS.md`; báo cáo chuyển đổi: `docs/DESKTOP-REPORT.md`. Bộ cài NSIS build bằng GitHub Actions (`desktop/build-windows.yml`, chủ sở hữu tự tải lên `.github/workflows/`).

## Tài liệu
- `docs/DESKTOP-WINDOWS.md` — hướng dẫn bản Windows cho người dùng
- `docs/DESKTOP-REPORT.md` — báo cáo chuyển đổi desktop, phần chưa kiểm chứng
- `docs/ARCHITECTURE.md` — kiến trúc, quyền Meta, App Review
- `docs/DATABASE.md` — thiết kế cơ sở dữ liệu
- `docs/ROADMAP.md` — lộ trình Phase 1–8
- `docs/DEPLOYMENT.md` — hướng dẫn triển khai từng bước
- `docs/PHASE1-REPORT.md` — báo cáo Phase 1 và kết quả kiểm thử thật
- `docs/PHASE2-REPORT.md` — báo cáo Phase 2 (OAuth Fanpage) và cách kiểm thử khi có Meta App
- `docs/PHASE3-REPORT.md` — báo cáo Phase 3 (soạn bài đa Fanpage + kho media)
- `docs/PHASE4-REPORT.md` — báo cáo Phase 4 (hồ sơ thương hiệu, sinh caption AI, kiểm tra claim, gợi ý lịch nội dung)
- `docs/PHASE5-REPORT.md` — báo cáo Phase 5 (lịch đăng, worker đăng bài Graph API, idempotency, retry)
- `docs/PHASE6-REPORT.md` — báo cáo Phase 6 (phân tích hiệu quả, đồng bộ insights Meta, thông báo, nhật ký hoạt động)
- `docs/PHASE7-REPORT.md` — báo cáo Phase 7 (bảo mật + QA + ma trận nghiệm thu 17 tiêu chí)
- `docs/PHASE8-REPORT.md` — báo cáo Phase 8 (triển khai production)
- `docs/FINAL-REPORT.md` — báo cáo cuối Phase 1–8 + việc còn chờ chủ sở hữu
- `docs/SECURITY-AUDIT.md` — rà soát bảo mật: phát hiện, đã sửa, còn mở
- `docs/MANUAL-TEST-GUIDE.md` — hướng dẫn kiểm thử thủ công tiếng Việt
