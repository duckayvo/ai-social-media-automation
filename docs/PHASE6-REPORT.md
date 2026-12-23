# Báo cáo Phase 6 — Analytics (Phân tích hiệu quả)

Ngày: 23/12/2026 · Trạng thái: **code phân tích + đồng bộ insights Meta + thông báo/nhật ký đã dựng và kiểm chứng bằng unit test (mock Meta chỉ trong test) + smoke API thật; CHƯA đồng bộ số liệu thật lần nào vì chủ sở hữu chưa có Meta App/token Fanpage, CHƯA chạy PostgreSQL/Redis/Docker thật, CHƯA migration Prisma; CHƯA sẵn sàng production.**

Quy tắc tuyệt đối đã giữ: chỉ số tương tác/lượt hiển thị/tiếp cận chỉ đến từ phản hồi thật của Meta Graph API và lưu kèm thời điểm lấy số. Chỉ số Meta không trả (thiếu quyền, metric bị Meta ngừng hỗ trợ, chưa đồng bộ) hiển thị **"Chưa có dữ liệu — thiếu quyền/kết nối"** — không điền 0, không ước tính. Số 0 chỉ xuất hiện ở số đếm nội bộ từ cơ sở dữ liệu của hệ thống (sự thật kiểm chứng được).

## Đã triển khai
1. **Phân tích nội bộ từ DB (không cần Meta):** tổng đã đăng/thất bại/cần xác thực lại/đang chờ/đã lên kế hoạch/nháp/đã hủy, tỉ lệ thành công/thất bại (null khi chưa có lượt đăng nào), lịch đang chờ, job thất bại; so sánh theo Fanpage, đủ 12 nhóm nội dung, theo chiến dịch; chuỗi thời gian ngày/tuần/tháng theo múi giờ `Asia/Ho_Chi_Minh` (tuần tính từ thứ Hai); lọc khoảng ngày tối đa 366 ngày. Mọi truy vấn gắn tổ chức; quyền `analytics:view` cho mọi vai trò kể cả Viewer.
2. **Đồng bộ insights Meta thật:** với mỗi bài đã đăng có `facebookPostId`, gọi Graph API bằng Page token phía máy chủ: cảm xúc/bình luận/chia sẻ (`reactions.summary(true)`, `comments.summary(true)`, `shares` — dùng `pages_read_engagement` đã có) và từng metric insights riêng lẻ `post_impressions`, `post_impressions_unique` (tiếp cận), `post_engaged_users` — metric nào lỗi/bị ngừng hỗ trợ thì chỉ metric đó ghi không khả dụng kèm lý do tiếng Việt, không kéo sập các metric khác. Insights cấp Fanpage (`page_impressions`, `page_post_engagements`) khi có quyền. Kết quả lưu `analytics_snapshots` kèm `fetchedAt`, lý do không khả dụng từng metric trong `raw`. Token hết hạn (190) → Fanpage chuyển Token hết hạn + thông báo; thiếu quyền (200/10) → thông báo mất quyền.
3. **`read_insights` tuỳ chọn, mặc định tắt:** bật `META_INCLUDE_READ_INSIGHTS=true` rồi **kết nối lại Fanpage** mới xin thêm quyền này, để không phá kết nối OAuth cũ. Chưa cấp thì impressions/reach hiện "Chưa có dữ liệu — thiếu quyền/kết nối (chưa cấp quyền read_insights…)", còn cảm xúc/bình luận/chia sẻ vẫn đồng bộ được. Người ngoài app dùng thì `read_insights` cũng cần App Review.
4. **Đồng bộ thủ công + tự động:** `POST /api/analytics/sync` (quyền `facebook:manage` — Super Admin/Admin/Marketing Manager; Creator/Viewer bị 403 vì dùng Page token) trả kết quả trung thực từng bài không có số liệu kèm lý do; chưa cấu hình Meta App → báo rõ "Chưa cấu hình Meta App", không tạo snapshot giả. Worker có job lặp BullMQ đồng bộ mọi tổ chức mỗi `INSIGHTS_SYNC_INTERVAL_HOURS` giờ (mặc định 6; 0 = tắt).
5. **API báo cáo + xuất CSV:** `GET /api/analytics/overview|pages|categories|campaigns|timeseries|posts` (bài hiệu quả nhất theo tương tác đã đồng bộ, bài chưa có số liệu ghi rõ), `GET /api/analytics/export.csv` có BOM UTF-8 để Excel hiện đúng tiếng Việt, ô thiếu số liệu ghi nhãn không khả dụng.
6. **Thông báo + nhật ký hoạt động (Module 11):** chuông thông báo với số chưa đọc, đánh dấu đã đọc từng cái/tất cả; thông báo sinh cho đăng thành công/thất bại, token hết hạn, mất quyền, lịch đăng chậm trên 15 phút, tải media thất bại, tạo nội dung AI thất bại. Màn hình Nhật ký hoạt động: thời gian, người dùng, Fanpage, hành động, kết quả/lỗi, lọc thành công/thất bại, phân trang. Thông báo riêng theo người dùng hoặc toàn tổ chức; cách ly tổ chức mọi truy vấn.
7. **Frontend tiếng Việt:** mục **Phân tích hiệu quả** (thẻ KPI, biểu đồ cột ngày/tuần/tháng, bảng so sánh Fanpage, biểu đồ nhóm nội dung, bài hiệu quả nhất, lọc ngày, nút đồng bộ kèm kết quả/lý do trung thực, tải CSV) và **Nhật ký hoạt động**; trạng thái trống/không khả dụng trung thực.
8. **Schema:** `analytics_snapshots` thêm `organizationId`, `engagedUsers`, `fetchedAt` + index. Cần migration khi dựng DB thật. Version 0.6.0.

## File tạo mới / sửa
- Mới: `backend/src/modules/analytics/{analyticsLogic,metaInsights,analytics.service,analytics.routes}.ts`, `backend/src/modules/notifications/notifications.service.ts`, `backend/src/utils/notify.ts`, `backend/src/queues/insightsQueue.ts`, `backend/tests/analytics.test.mjs`, `frontend/src/pages/{AnalyticsPage,ActivityPage}.tsx`, `frontend/src/components/NotificationBell.tsx`, `docs/PHASE6-REPORT.md`.
- Sửa: `backend/src/app.ts` (mount analytics API), `backend/src/modules/facebook/metaConfig.ts` (`getFacebookScopes`, `read_insights` tuỳ chọn) + `metaClient.ts`, `backend/src/workers/publishingWorker.ts` (worker đồng bộ insights), thông báo bổ sung ở publishing (mất quyền, lịch chậm), media (tải thất bại), AI (sinh nội dung thất bại), facebook refresh (mất quyền, token hết hạn), `backend/prisma/schema.prisma`, `frontend/src/App.tsx`, `frontend/src/lib/api.ts` (tải file có xác thực), `.env.example`, `docs/ROADMAP.md`, `README.md`, version hai `package.json`.
- Phase 1–5 giữ nguyên hành vi (test cũ vẫn xanh).

## Kiểm thử thật đã chạy (VM này, Node v24)
| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` — 96 test Phase 1–5 + **22 test Phase 6** (tổng hợp/tỉ lệ, bucket ngày/tuần/tháng giờ VN, lấp bucket trống, parse khoảng ngày, parse cảm xúc/insights thiếu metric = null, snapshot mới nhất, CSV BOM/escape/nhãn không khả dụng, **mock Meta insights** gồm metric bị ngừng hỗ trợ + token không vào URL, overview/so sánh Page/12 nhóm cách ly tổ chức, đồng bộ mock lưu snapshot + metric thiếu quyền, chưa cấu hình Meta không bịa snapshot, token hết hạn 190 → trạng thái + thông báo, xuất CSV, thông báo hiển thị/đã đọc/cách ly, nhật ký join người dùng/Page + lọc, RBAC, scope `read_insights` tuỳ chọn, cấu hình khoảng đồng bộ) | **118 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` | **Pass** — JS 232.9 kB (gzip 67.9 kB), CSS 19.4 kB |
| Smoke API thật (chưa DB, chưa Meta App, JWT tự ký) | overview chưa đăng nhập **401**; Viewer xem overview/thông báo/nhật ký/xuất CSV qua phân quyền rồi **503** chưa cấu hình DB; Viewer + Content Creator đồng bộ **403**; Marketing Manager đồng bộ 503 (qua được phân quyền) |
| Đồng bộ insights thật, PostgreSQL/Redis/Docker thật, Prisma migration | **Chưa chạy được** — chưa có Meta App/token Fanpage của chủ sở hữu nên chưa gọi Graph API lấy số liệu lần nào (đường gọi mới test bằng mock trong test); VM vẫn không tải được Prisma engine như Phase 1–5 và chưa có DB/Redis thật |

## Chưa hoàn thành / giới hạn
- Chưa kiểm chứng số liệu thật trên Fanpage test, đồng bộ tự động qua Redis thật, migration trên PostgreSQL thật.
- Meta thường xuyên ngừng/thay metric insights (`post_impressions`…): hệ thống đã xử lý từng metric riêng và ghi lý do, nhưng tên metric khả dụng thật chỉ xác nhận được khi gọi API thật với quyền đã duyệt.
- Chưa có biểu đồ đường riêng (biểu đồ cột ngày/tuần/tháng đã có); chưa xuất Excel .xlsx (CSV mở bằng Excel được).

## Cách kiểm thử khi có Meta App
1. Tạo Meta App cá nhân, nhập `META_APP_ID`/`META_APP_SECRET` vào `.env` (không qua chat), dựng PostgreSQL + Redis, chạy migration, khởi động backend + worker.
2. Kết nối Fanpage test, đăng 1–2 bài thật (Phase 5), vào **Phân tích hiệu quả** bấm **Đồng bộ số liệu từ Meta** — cảm xúc/bình luận/chia sẻ phải hiện số thật; impressions/reach hiện không khả dụng nếu chưa bật `read_insights`.
3. Bật `META_INCLUDE_READ_INSIGHTS=true`, khởi động lại backend, kết nối lại Fanpage, đồng bộ lại để kiểm tra impressions/reach.
4. Kiểm tra chuông thông báo (đăng thành công/thất bại), nhật ký hoạt động, xuất CSV mở bằng Excel.
