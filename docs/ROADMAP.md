# Lộ trình phát triển — Phase 1 đến 8

Mỗi phase kết thúc bằng báo cáo: đã làm gì, file nào, cái gì chạy được, cái gì chưa, test đã chạy + kết quả, lỗi còn tồn, cách kiểm thử. Không bỏ phase, không tuyên bố hoàn thành khi chưa test với dịch vụ thật.

## Phase 1 — Foundation ✅ (đợt này)
Cấu trúc dự án, schema PostgreSQL/Prisma toàn bộ Module 14, đăng ký/đăng nhập (scrypt + JWT), RBAC 5 vai trò, cách ly tổ chức, dashboard tiếng Việt 10 mục + banner chế độ, mã hoá token AES-256-GCM, skeleton Redis/BullMQ, Docker Compose, tài liệu. Chi tiết: PHASE1-REPORT.md.

## Phase 2 — Meta Integration ✅ code xong, ⏳ chờ Meta App để test thật
OAuth Facebook Login (state chống CSRF lưu hash, dùng một lần, hết hạn 10 phút), đổi code → token dài hạn, lấy danh sách Fanpage + quyền đã cấp, kiểm tra Page task `CREATE_CONTENT` trước khi đánh dấu đủ quyền đăng, lưu token mã hoá AES-256-GCM, trạng thái kết nối thật 6 mức tiếng Việt, refresh qua `/me/accounts` + `debug_token`, ngắt kết nối xoá token, audit log. Chi tiết: PHASE2-REPORT.md. **Chưa kiểm chứng OAuth thật** vì chủ sở hữu chưa tạo Meta App.
**Cần từ người dùng:** tạo Meta App (hướng dẫn ở DEPLOYMENT.md), nhập App ID/Secret vào `.env` trên máy chủ (không qua chat), chuẩn bị hồ sơ App Review + xác minh doanh nghiệp nếu Meta yêu cầu.

## Phase 3 — Content Management ✅ code xong, ⏳ chờ DB thật để test end-to-end
Trình soạn bài đa Page (cùng nội dung / tuỳ biến từng Page / giờ dự kiến khác nhau), bản nháp + kế hoạch giờ đăng (chưa đăng thật — Phase 5), nhân bản, xoá mềm, xem trước từng Page, kho media (upload kiểm tra đuôi/MIME/magic bytes/dung lượng, folder/thẻ/thương hiệu/sản phẩm/chiến dịch, tìm kiếm, đổi tên, xoá; lưu local khi dev hoặc S3-compatible khi production, tải file qua endpoint có xác thực). Chi tiết: PHASE3-REPORT.md. Giao diện nhật ký hoạt động dời sang Phase 6/7.

## Phase 4 — AI Content Generation ✅ code xong, ⏳ chờ AI_API_KEY + DB thật để test thật
Hồ sơ thương hiệu từng Page (+ mặc định tổ chức), sinh caption tiếng Việt 12 nhóm nội dung, 1–5 biến thể, hashtag/CTA, kiểm tra claim gây hiểu lầm, gợi ý lịch nội dung tuần/tháng (chỉ gợi ý, lưu nháp được). AI chỉ dùng thông tin sản phẩm người dùng cung cấp — không bịa thông số/chứng nhận/giá/feedback; chưa có khoá thì trả 503 "Chưa cấu hình AI", không nội dung giả. Chi tiết: PHASE4-REPORT.md. **Cần:** `AI_API_KEY` nhập qua `.env` trên máy chủ (không qua chat), tuỳ chọn `AI_BASE_URL`/`AI_MODEL`.

## Phase 5 — Scheduling & Publishing ✅ code xong, ⏳ chờ Meta App + Fanpage test để đăng thật
Lịch ngày/tuần/tháng, đổi giờ/huỷ, lịch lặp hằng ngày/hằng tuần, tạm dừng/tiếp tục theo chiến dịch; worker BullMQ đăng thật qua Graph API (text/link, 1 ảnh, album nhiều ảnh, video upload đơn giản), idempotency chống đăng trùng, retry exponential backoff cho lỗi rate limit, kết quả không rõ từ Meta không tự đăng lại, ghi facebookPostId + log lỗi Meta tiếng Việt + thông báo. Chi tiết: PHASE5-REPORT.md. **Chưa kiểm chứng đăng thật** vì chưa có Meta App/token; kiểm thử trên Fanpage test trước khi dùng Page thật.

## Phase 6 — Analytics ✅ code xong, ⏳ chờ Meta App + token + DB thật để đồng bộ số liệu thật
Báo cáo nội bộ từ DB (đã đăng/thất bại/tỉ lệ thành công, so sánh Page/12 nhóm nội dung/chiến dịch, chuỗi ngày/tuần/tháng giờ VN, lọc khoảng ngày, xuất CSV), đồng bộ insights Meta thật (cảm xúc/bình luận/chia sẻ + impressions/reach/engaged khi có `read_insights` tuỳ chọn), snapshot lưu thời điểm lấy số, đồng bộ thủ công + tự động BullMQ, thông báo trong ứng dụng + nhật ký hoạt động (Module 11). Metric thiếu quyền/chưa đồng bộ → "Chưa có dữ liệu — thiếu quyền/kết nối", không điền 0 giả. Chi tiết: PHASE6-REPORT.md.

## Phase 7 — Security & QA ✅ rà soát + sửa lỗi + test xong, ⏳ chờ kiểm chứng thật (Meta/AI/DB/Docker, npm audit, pentest)
Rà soát bảo mật toàn bộ code: khoá đăng nhập sai, JWT HS256, cổng secret production, chống SSRF/CSV injection, header/CSP, Docker non-root, nginx upload lớn. 138/138 test (20 test bảo mật mới). Chi tiết: PHASE7-REPORT.md, SECURITY-AUDIT.md, MANUAL-TEST-GUIDE.md.

## Phase 8 — Deployment (đã đóng gói 23/12/2026)
Docker production + Caddy HTTPS tự động, sinh secret, cookie HttpOnly + CSRF, trang chính sách/xoá dữ liệu + callback Meta, backup/khôi phục, health sâu, hướng dẫn VPS cho người mới (`DEPLOYMENT.md`, `PHASE8-REPORT.md`, `FINAL-REPORT.md`). Chỉ sau khi chạy thật trên VPS + App Review (nếu cho người ngoài dùng) + đăng bài thật thành công mới được gọi là sẵn sàng production.
