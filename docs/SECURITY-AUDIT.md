# Rà soát bảo mật — Phase 7 (Security & QA)

Ngày: 23/12/2026 · Phạm vi: toàn bộ code Phase 1–6 (backend Express/TypeScript, frontend React, Docker, cấu hình).
Phương pháp: đọc code + grep hệ thống (route/quyền, truy vấn thiếu `organizationId`, log/DTO chứa token, HTML nguy hiểm, SQL thô, fetch tới URL người dùng), viết test tấn công (`backend/tests/security.test.mjs`, 20 test), chạy toàn bộ 138 test.
**Đây là rà soát nội bộ, không phải kiểm thử xâm nhập (penetration test) của bên thứ ba.**

## Kết quả tổng quan

| Mức độ | Phát hiện | Đã sửa | Còn mở |
|---|---|---|---|
| Cao | 0 | 0 | 0 |
| Trung bình | 6 | 6 | 0 |
| Thấp | 8 | 7 | 1 (chấp nhận có ghi chú) |

Không phát hiện: token/secret lộ trong API response, log hay bundle frontend (bundle chỉ chứa *tên* biến trong câu hướng dẫn, không có giá trị); SQL injection (không có `$queryRaw`/`$executeRaw`, toàn bộ qua Prisma tham số hoá); XSS lưu trữ thực thi được (không `dangerouslySetInnerHTML`, React tự escape); truy cập chéo tổ chức (mọi truy vấn theo `id` đều kèm `organizationId` ở bước kiểm tra quyền sở hữu trước khi ghi; test chéo tổ chức Phase 3/5/6 vẫn xanh).

## Phát hiện đã sửa

### Trung bình
1. **Chưa khoá đăng nhập sai nhiều lần** — chỉ có giới hạn tần suất theo IP chung. Đã thêm `LoginGuard`: sai 5 lần trong 15 phút theo (IP + email) → khoá 15 phút, trả 429 tiếng Việt; đăng nhập đúng xoá đếm. Email không tồn tại vẫn chạy kiểm tra mật khẩu với hash giả để thời gian phản hồi không lộ email đã đăng ký hay chưa.
2. **JWT chưa ghim thuật toán** — `jwt.verify` không chỉ định `algorithms`. Đã ghim `HS256` cả khi ký và xác thực, đồng thời kiểm tra đủ claims (`userId`, `organizationId`, `role`, `email`).
3. **Kiểm tra secret production có kẽ hở** — chỉ kích hoạt khi `APP_MODE=production`, giá trị placeholder dài vẫn qua, không kiểm tra độ dài khoá mã hoá/CORS. Đã sửa: kích hoạt khi `APP_MODE` **hoặc** `NODE_ENV` là production; chặn placeholder `CHANGE_ME`, JWT < 32 ký tự, `TOKEN_ENCRYPTION_KEY` không đúng 32 byte, `CORS_ORIGIN=*`, lưu media local ở production (trừ khi chủ động đặt `ALLOW_LOCAL_MEDIA_IN_PRODUCTION=true`). Worker cũng kiểm tra khi khởi động như backend.
4. **SSRF qua `AI_BASE_URL`** — cấu hình sai/độc có thể trỏ tới địa chỉ nội bộ kèm khoá AI. Đã thêm kiểm tra: chỉ `https` công khai, chặn IP riêng/link-local/metadata `169.254.169.254`, chặn credentials trong URL; `http` chỉ cho localhost khi phát triển. URL không hợp lệ → coi như chưa cấu hình AI (503 trung thực).
5. **CSV formula injection** — ô bắt đầu bằng `= + - @` khi mở bằng Excel có thể chạy công thức. Đã thêm dấu `'` vô hiệu hoá khi xuất CSV phân tích.
6. **Chính sách mật khẩu yếu** — tối thiểu 8 ký tự, không giới hạn trên (mật khẩu cực dài gây tốn CPU scrypt). Đã nâng: 10–128 ký tự, gồm cả chữ và số, áp dụng cả ở schema đăng ký và hàm hash. Mật khẩu cũ đã đăng ký không bị ảnh hưởng khi đăng nhập.

### Thấp
7. **Meta config chưa kiểm tra chặt** — secret placeholder vẫn coi như đã cấu hình; `META_GRAPH_API_VERSION` lạ có thể chèn vào URL Graph; redirect/frontend URL không kiểm tra. Đã sửa: placeholder → chưa cấu hình; version phải khớp `v<so>.<so>`; URL phải http/https không credentials; production bắt buộc https.
8. **Link bài viết chứa credentials** (`https://user:pass@...`) được chấp nhận. Đã chặn; `javascript:`/`data:` vốn đã bị chặn từ Phase 3.
9. **Header bảo mật chưa tường minh** — đã cấu hình Helmet CSP `default-src 'none'` cho API, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS ở production; nginx frontend thêm CSP, `server_tokens off`. File media trả thêm `nosniff` + CSP sandbox.
10. **JSON hỏng/quá lớn trả 500** — đã trả 400/413 tiếng Việt.
11. **Docker chạy root, MinIO mở cổng, nginx chặn upload lớn** — backend chạy `USER node` + healthcheck; bỏ mở cổng MinIO 9000/9001 ra ngoài (chỉ nội bộ Docker); Redis thêm healthcheck; `no-new-privileges` cho mọi service; nginx `client_max_body_size 210m` (trước đây mặc định 1 MB sẽ chặn upload video qua frontend — lỗi thật), thêm timeout proxy 300 giây.
12. **CORS origin có khoảng trắng** không khớp. Đã trim từng origin. Thêm `TRUST_PROXY` tuỳ chọn (mặc định tắt; chỉ bật sau reverse proxy tin cậy để rate-limit/khoá đăng nhập thấy đúng IP).
13. **Email phân biệt hoa/thường** khi đăng ký/đăng nhập. Đã chuẩn hoá chữ thường + trim.

## Còn mở / chấp nhận có ghi chú

| # | Nội dung | Mức | Ghi chú |
|---|---|---|---|
| O1 | JWT phiên lưu `localStorage` phía frontend | Thấp | Nếu có XSS, token phiên bị đọc được. Hiện không có điểm XSS đã biết + CSP chặt. **Đã xử lý ở Phase 8:** phiên chuyển sang cookie `HttpOnly` + CSRF double-submit, frontend bỏ JWT khỏi localStorage, có endpoint đăng xuất xoá cookie. Token Facebook/AI không bao giờ ở frontend. |
| O2 | `LoginGuard` lưu trong bộ nhớ tiến trình | Thấp | Chạy nhiều replica backend thì mỗi replica đếm riêng. Chuyển sang Redis khi scale ngang (Phase 8). |
| O3 | Đăng ký mở: ai cũng tạo được tổ chức và thành ADMIN của tổ chức đó | Thấp | Đúng mô hình SaaS tự đăng ký; cách ly tổ chức vẫn giữ. Nếu bán cho khách chọn lọc, thêm duyệt đăng ký/mã mời ở Phase 8. |
| O4 | `npm audit` không chạy được trong môi trường này (registry chặn endpoint audit, HTTP 403) | — | Chưa kiểm chứng lỗ hổng dependency đã biết. Chạy `npm audit` trên máy/VPS có mạng đầy đủ trước production; dependency đều là bản chính thức, khoá version bằng package-lock. |
| O5 | Chưa penetration test bên thứ ba, chưa test trên DB/Redis/Docker thật | — | Ghi rõ trong PHASE7-REPORT; không gọi là sẵn sàng production. |

## Điểm đã đúng sẵn (kiểm chứng lại ở Phase 7)

- **RBAC mọi route:** 59 route; trừ health, đăng ký/đăng nhập và callback OAuth (bảo vệ bằng state dùng một lần, hash SHA-256, hết hạn 10 phút, so khớp timing-safe), mọi route đều `requireAuth` + `requirePermission` đúng quyền; thông báo yêu cầu đăng nhập và chỉ hiện của người dùng/tổ chức mình.
- **Cách ly tổ chức:** truy vấn danh sách/chi tiết/ghi đều gắn `organizationId`; cập nhật theo `id` trần chỉ xảy ra sau khi đã kiểm tra sở hữu thuộc tổ chức trong cùng luồng.
- **Token/secret:** Page/user token mã hoá AES-256-GCM, chỉ giải mã phía máy chủ; DTO không chứa ciphertext/storageKey; log chỉ ghi mã lỗi/thông điệp đã làm sạch, không ghi URL chứa secret; `.env.example` chỉ placeholder.
- **Upload:** kiểm tra đuôi + MIME + magic bytes + dung lượng; SVG/HTML/exe đổi tên bị chặn; tên file làm sạch path traversal; khoá lưu trữ sinh ngẫu nhiên, đường dẫn local kiểm tra không thoát thư mục gốc; file chỉ tải qua endpoint có xác thực + kiểm tra tổ chức.
- **CSRF (cập nhật Phase 8):** phiên cookie HttpOnly kèm CSRF double-submit cho mọi request ghi dữ liệu; Bearer cho API client/test không có bề mặt CSRF; OAuth có state chống CSRF.
- **Giới hạn tần suất:** toàn cục + riêng auth/Facebook/AI/nội dung/đăng bài/phân tích; payload JSON tối đa 1 MB, upload tối đa theo cấu hình media.
