# Báo cáo chuyển đổi bản Windows desktop (không VPS)

Ngày: 23/12/2026 · Phiên bản: 0.9.1 · Bản web/VPS (Phase 1–8) giữ nguyên,
desktop là chế độ bổ sung `DESKTOP_MODE=true` trong cùng mã nguồn.

## Đã chuyển đổi

- **Dữ liệu trên máy:** SQLite (`app.db`) + media trong thư mục app-data
  (`%APPDATA%\vn.duckayvo.ai-social-media-automation` khi chạy qua Tauri).
  Schema SQLite sinh tự động từ schema PostgreSQL bằng
  `scripts/generate-sqlite-schema.mjs`: enum → String có default chuỗi
  (SQLite không hỗ trợ enum; code đã dùng chuỗi ở mọi nơi), bỏ
  `@db.Decimal`, giữ Json (Prisma hỗ trợ trên SQLite). Bảng tạo lần đầu từ
  `init.sql` sinh lúc build (`prisma migrate diff`), đóng gói kèm app.
- **Không Redis/BullMQ:** scheduler trong tiến trình backend quét DB mỗi
  20 giây, đăng job đến hạn, đăng bù job quá hạn kèm thông báo trên giao
  diện, lỗi tạm thời của Meta thử lại theo backoff. Đồng bộ insights chạy
  định kỳ trong tiến trình. Queue adapter desktop là no-op vì DB là nguồn
  sự thật.
- **Không .env:** khoá máy (JWT + khoá mã hoá token) tự sinh lần đầu trong
  app-data. Meta App ID/Secret + khoá AI nhập trong màn hình **Cài đặt hệ
  thống**, lưu mã hoá AES-256-GCM, API chỉ trả dạng che.
- **Thiết lập lần đầu:** một tổ chức duy nhất + tài khoản quản trị anh tự
  đặt mật khẩu, không mật khẩu mặc định; đăng ký mở bị chặn ở desktop mode.
- **OAuth localhost:** redirect URI cố định
  `http://localhost:47821/api/facebook/oauth/callback`, backend chỉ nghe
  127.0.0.1 và phục vụ luôn giao diện.
- **Vỏ Tauri** (`desktop/`): cửa sổ riêng, khay hệ thống (Mở ứng dụng / Tự
  khởi động cùng Windows / Thoát hẳn), đóng cửa sổ thu xuống khay, một
  instance duy nhất, bộ cài NSIS currentUser. Backend đóng gói dạng Node
  sidecar (`node.exe` kèm bộ cài + `resources/backend`), giao diện trong
  `resources/frontend-dist`.
- **Build trên GitHub:** `desktop/build-windows.yml` build trên
  windows-latest (backend SQLite + test, giao diện, staging resources, tải
  Node sidecar, Tauri NSIS) và đăng Release khi đẩy thẻ `v*`.
- **Cập nhật tự động trong app (0.9.1, kiểu P-Care Auto):** payload lớp
  tính năng (backend/dist + frontend/dist + prisma init/migrations, khoảng
  0,7 MB, không gồm vỏ Tauri/Node/node_modules) nằm trong repo tại
  `update/manifest.json` + `update/payload/`, sinh bằng
  `scripts/publish-update.mjs`. App kiểm tra/tải qua HTTPS từ
  raw.githubusercontent.com, kiểm SHA-256 từng tệp (tệp không đổi tái dùng
  tại chỗ), staging rồi hoán đổi nguyên tử vào `app-data/app-override`,
  giữ `app-override-prev` để quay lui; backend thoát mã 42, vỏ Tauri khởi
  động lại và ưu tiên override mới hơn bản đóng gói (node_modules dùng
  chung qua junction). Bản mới sập trong 30 giây đầu thì vỏ tự quay lui và
  ghi `updates/last-failed.json`. Migration SQLite đánh số trong payload
  chạy một lần lúc khởi động (`_asma_migrations`). Đổi vỏ app, thư viện
  hoặc schema DB (depsFingerprint/minShellVersion) thì app chặn cập nhật
  tại chỗ và báo cần bộ cài mới. Sau bộ cài 0.9.1 (lần thủ công cuối),
  sửa lỗi/tính năng thường ngày không cần Run workflow/cài lại.

## Khác bản VPS

| | Bản Windows | Bản VPS |
|---|---|---|
| Máy tắt | Bài đăng bù khi mở app | Đăng đúng giờ 24/7 |
| Người dùng | Một máy, một tổ chức | Nhiều người, nhiều tổ chức |
| Chi phí | Không thuê máy chủ | VPS + tên miền hằng tháng |
| Cấu hình Meta/AI | Nhập trong app | File .env trên máy chủ |
| Cơ sở dữ liệu | SQLite trên máy | PostgreSQL + Redis + S3 |

## Kiểm chứng thật

- Test tự động: **155/155 đạt** (147 cũ + 8 desktop: đường dẫn app-data,
  khoá máy, bootstrap env, cài đặt mã hoá/che, scheduler đăng bù + backoff,
  queue adapter, chuyển schema SQLite, API status/chặn đăng ký/settings
  401/health desktop).
- Backend type-check đạt; build giao diện đạt; chạy thử desktop mode thật:
  bootstrap tạo thư mục dữ liệu + khoá máy, phục vụ giao diện tại
  localhost:47821, `/api/desktop/status` và `/api/health` trả đúng.
- Workflow YAML parse đạt.

## Chưa kiểm chứng (nói rõ)

- **Chưa build/cài/chạy trên Windows thật:** môi trường làm việc không có
  Windows/Rust; bộ cài NSIS chỉ sinh khi GitHub Actions chạy workflow sau
  khi anh tải tệp workflow lên repo. Lỗi biên dịch Rust/Tauri (nếu có) sẽ
  lộ ở lần chạy đầu tiên đó.
- Prisma SQLite engine + `init.sql` sinh trên máy build GitHub; tại đây
  Prisma engine không tải được nên schema SQLite chưa qua `prisma validate`,
  và smoke desktop tại đây báo cơ sở dữ liệu lỗi đúng kỳ vọng (chưa có
  client SQLite/init.sql) — phần còn lại chạy đúng.
- Đăng bài/OAuth/insights/AI thật vẫn chờ Meta App cá nhân + khoá AI của anh.
- Bộ cài chưa ký số: SmartScreen cảnh báo, chọn More info → Run anyway.

## Việc anh cần làm, theo thứ tự

1. Tạo repo GitHub `ai-social-media-automation` (nếu chưa có), đẩy mã nguồn
   trong gói này lên, rồi tải tệp `ai-social-media-build-windows.yml` lên
   đúng đường dẫn `.github/workflows/build-windows.yml` trong repo
   (GitHub không cho Muse tạo thư mục workflows, giống P-Care Auto).
2. Vào tab **Actions → Build Windows Installer → Run workflow** (hoặc đẩy
   thẻ `v0.9.0` để tự đăng Release). Tải bộ cài `.exe` về cài.
3. Mở app, thiết lập tài khoản quản trị lần đầu.
4. Tạo Meta App cá nhân, đăng ký redirect URI localhost ở trên, nhập App
   ID/Secret trong **Cài đặt hệ thống**, kết nối Fanpage, đăng thử một bài.
5. Bật **Tự khởi động cùng Windows** ở khay hệ thống nếu muốn mở máy là
   lịch đăng chạy nền.
