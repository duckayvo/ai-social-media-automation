# Báo cáo Phase 7 — Security & QA (Bảo mật và kiểm thử)

Ngày: 23/12/2026 · Trạng thái: **rà soát bảo mật toàn bộ code Phase 1–6 đã xong, các lỗi tìm thấy đã sửa và có test; CHƯA kiểm thử xâm nhập bên thứ ba, CHƯA chạy DB/Redis/Docker thật, CHƯA đăng bài/sinh AI/đồng bộ số liệu thật; CHƯA sẵn sàng production.**

Chi tiết rà soát: `SECURITY-AUDIT.md`. Hướng dẫn test thủ công: `MANUAL-TEST-GUIDE.md`.

## Đã triển khai / đã sửa

1. **Chống dò mật khẩu:** khoá tạm 15 phút sau 5 lần đăng nhập sai theo (IP + email), phản hồi đồng nhất thời gian cho email không tồn tại, chuẩn hoá email chữ thường.
2. **JWT chặt hơn:** ghim thuật toán HS256 khi ký/xác thực, kiểm tra đủ claims; chính sách mật khẩu 10–128 ký tự gồm chữ và số.
3. **Cổng kiểm tra secret production:** kích hoạt theo `APP_MODE` hoặc `NODE_ENV`; chặn placeholder, JWT ngắn, khoá mã hoá sai độ dài, `CORS_ORIGIN=*`, media local ở production; worker cũng kiểm tra.
4. **Chống SSRF/CSV injection/XSS bổ sung:** kiểm tra `AI_BASE_URL` (https công khai, chặn IP nội bộ/metadata/credentials), vô hiệu hoá công thức khi xuất CSV, chặn link bài viết chứa mật khẩu, kiểm tra chặt cấu hình Meta (placeholder/version/redirect https ở production).
5. **Header & lỗi:** Helmet CSP/frameguard/referrer/HSTS production, nginx CSP + `server_tokens off`, file media `nosniff` + CSP sandbox, JSON hỏng 400 / quá lớn 413 tiếng Việt, CORS trim origin, `TRUST_PROXY` tuỳ chọn.
6. **Docker:** backend chạy non-root + healthcheck, bỏ mở cổng MinIO ra ngoài, Redis healthcheck, `no-new-privileges` mọi service, nginx cho upload tới 210 MB (sửa lỗi chặn video) + timeout proxy 300 giây.
7. **Tài liệu:** `SECURITY-AUDIT.md` (phát hiện theo mức độ, đã sửa/còn mở), `MANUAL-TEST-GUIDE.md` (test thủ công giao diện/backend/Meta/AI/bảo mật, chế độ test mock tách biệt, quy trình test production có kiểm soát trên Fanpage test). Version 0.7.0. Hành vi Phase 1–6 giữ nguyên (test cũ vẫn xanh).

## Kiểm thử thật đã chạy

| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` — 118 test Phase 1–6 + **20 test bảo mật Phase 7** (chính sách mật khẩu, khoá đăng nhập, cổng secret production, leo thang quyền Viewer/Creator/vai trò lạ, XSS/link độc, CSV injection, SSRF AI/Meta config, upload exe/SVG/HTML/path traversal, token không lộ trong DTO, smoke ma trận: health + header, 401 mọi module, JWT giả/hết hạn/sai secret, 403 theo vai trò, 503 trung thực khi chưa cấu hình Meta/AI/DB, 400/413/404) | **138 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` | **Pass** — JS 232.9 kB (gzip 67.9 kB) |
| Quét bundle frontend tìm secret | Chỉ có *tên* biến trong câu hướng dẫn; không có giá trị secret/token |
| `npm audit` | **Không chạy được** — registry trong môi trường này chặn endpoint audit (HTTP 403). Cần chạy lại trên máy/VPS có mạng đầy đủ |
| Penetration test bên thứ ba; DB/Redis/Docker thật; Prisma migration; Meta/AI thật | **Chưa thực hiện** — chưa có Meta App/token/khoá AI của chủ sở hữu; VM vẫn không tải được Prisma engine |

Ghi chú responsive: giao diện dùng Tailwind responsive từ Phase 1–6 và build đạt; kiểm tra trực quan trên thiết bị thật nằm trong `MANUAL-TEST-GUIDE.md` mục 1, chưa chụp kiểm chứng trong Phase 7.

## Ma trận nghiệm thu cuối (Module 18 — 17 tiêu chí)

Trạng thái: ✅ đã xong + đã kiểm chứng · 🟡 code xong, chưa kiểm chứng thật · ⛔ chặn bởi bên ngoài.

| # | Tiêu chí | Trạng thái | Bằng chứng / còn thiếu |
|---|---|---|---|
| 1 | Đăng ký và đăng nhập | 🟡 | Code + test chính sách mật khẩu/khoá đăng nhập; chưa chạy trên PostgreSQL thật |
| 2 | Kết nối tài khoản Facebook được uỷ quyền | ⛔ | Code OAuth xong (Phase 2); chờ chủ sở hữu tạo Meta App cá nhân |
| 3 | Lấy nhiều Fanpage đủ điều kiện | 🟡 | Code `/me/accounts` + test mock; chưa gọi thật |
| 4 | Chọn nhiều Fanpage | ✅ | Composer đa Page + test Phase 3 |
| 5 | Sinh nội dung tiếng Việt bằng AI | 🟡 | Code + test mock (Phase 4); chờ `AI_API_KEY` để gọi thật |
| 6 | Sửa và lưu nội dung | ✅ | Nháp/tuỳ biến từng Page + test Phase 3 (DB thật chưa chạy) |
| 7 | Tải lên và quản lý ảnh/video | ✅ | Kho media + kiểm tra magic bytes + test Phase 3/7 (S3 thật chưa chạy) |
| 8 | Lên lịch bài viết | ✅ | Lịch ngày/tuần/tháng, lặp, đổi/huỷ + test Phase 5 (Redis thật chưa chạy) |
| 9 | Scheduler chạy độc lập trình duyệt | 🟡 | BullMQ worker + nạp lại job khi khởi động; chưa chạy worker/Redis thật 24/7 |
| 10 | Đăng bài thật qua Meta Graph API | ⛔ | Code đăng chữ/ảnh/album/video xong; chờ Meta App + token + App Review cho người ngoài app |
| 11 | Ghi mã bài đăng thật | 🟡 | Chỉ ghi khi Meta trả ID, có test mock; chưa có ID thật |
| 12 | Báo lỗi đăng bài chính xác | ✅ | Map lỗi Meta tiếng Việt + test Phase 5/7 |
| 13 | Phát hiện token hết hạn/bị thu hồi | 🟡 | Xử lý 190/thiếu quyền + test mock; chưa gặp token thật hết hạn |
| 14 | Xem lịch sử đăng bài | ✅ | Nhật ký đăng bài + hoạt động, test Phase 5/6 |
| 15 | Không lộ token/secret ra frontend | ✅ | Rà soát Phase 7 + test DTO/bundle |
| 16 | Test tự động đạt | ✅ | 138/138, type-check + build đạt |
| 17 | Tài liệu triển khai production đầy đủ | 🟡 | DEPLOYMENT + hướng dẫn test đã có; Phase 8 (VPS/HTTPS/backup/giám sát) chưa làm |

**Kết luận:** chưa sẵn sàng production. Điều kiện còn thiếu: Meta App cá nhân của chủ sở hữu (+ App Review nếu cho người ngoài dùng), khoá AI, chạy thật trên VPS + HTTPS + PostgreSQL/Redis/S3 với migration, test đăng bài thật trên Fanpage test theo `MANUAL-TEST-GUIDE.md`, `npm audit` trên mạng đầy đủ, và Phase 8 triển khai/vận hành.
