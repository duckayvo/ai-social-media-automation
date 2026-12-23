# Báo cáo Phase 2 — Meta Integration

Ngày: 22/12/2026 · Trạng thái: **code OAuth + quản lý Fanpage đã dựng và kiểm chứng bằng unit test/smoke thật; CHƯA kiểm chứng OAuth thật với Meta (chủ sở hữu chưa tạo Meta App); CHƯA sẵn sàng production.**

## Đã triển khai
1. **Cấu hình Meta từ `.env`**: `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION`, `META_REDIRECT_URI` (đọc cả tên cũ `META_OAUTH_REDIRECT_URI`), `FRONTEND_URL`. Chưa cấu hình → `GET /api/facebook/oauth/start`, `/oauth/callback`, `/status`, `POST /pages/:id/refresh` trả **503 "Chưa cấu hình Meta App…"**. Riêng xem danh sách Page đã lưu và ngắt kết nối (xoá token) vẫn hoạt động không cần Meta App, để người dùng luôn xoá được token đã lưu; phản hồi có cờ `metaConfigured` trung thực.
2. **OAuth chính thức**: `GET /api/facebook/oauth/start` (đăng nhập + quyền `facebook:manage` — Super Admin/Admin/Marketing Manager) sinh `state` ngẫu nhiên mật mã, lưu **SHA-256 hash** gắn user+organization, hết hạn 10 phút, dùng một lần; trả URL Facebook Login với scope tối thiểu `pages_show_list,pages_read_engagement,pages_manage_posts`. `GET /api/facebook/oauth/callback` kiểm tra state nguyên văn (so sánh timing-safe), đổi code → user token → **token dài hạn** phía máy chủ, gọi `/me`, `/me/permissions`, `/me/accounts?fields=id,name,picture,access_token,tasks,category` (theo pagination, chỉ theo host `graph.facebook.com`).
3. **Kiểm tra quyền đăng**: Page chỉ được đánh dấu `publishCapable=true` khi user có task **`CREATE_CONTENT`** trên Page đó và đã cấp `pages_manage_posts`; thiếu → trạng thái "Thiếu quyền truy cập". Không giả định tài khoản nào cũng quản lý được mọi Page.
4. **Lưu trữ an toàn**: `facebook_accounts` + `facebook_pages` + `encrypted_page_tokens` (AES-256-GCM) trong một transaction; user token cũng chỉ lưu dạng mã hoá. Token **không bao giờ** xuất hiện trong API response, DTO, audit log hay log máy chủ (URL chứa secret/token không được ghi log/đưa vào thông điệp lỗi).
5. **API quản lý Fanpage**: `GET /api/facebook/pages` (danh sách theo tổ chức + trạng thái), `GET /api/facebook/status` (tổng hợp theo trạng thái + tài khoản đã kết nối), `POST /api/facebook/pages/:id/refresh` (làm mới info/tasks/token qua user token đã lưu, hoặc kiểm tra token Page bằng `debug_token`; cập nhật trạng thái trung thực khi Meta trả lỗi), `POST /api/facebook/pages/:id/disconnect` (xoá token mã hoá, trạng thái về "Chưa kết nối"). Mọi connect/disconnect/refresh/oauth_start đều ghi audit log. Truy vấn luôn gắn `organizationId` (cách ly tổ chức).
6. **Trạng thái + lỗi tiếng Việt**: đúng 6 nhãn — Đã kết nối / Chưa kết nối / Đang xác thực / Token hết hạn / Thiếu quyền truy cập / Lỗi kết nối. Ánh xạ lỗi Meta: 190 → Token hết hạn; 200/10/803/294 → Thiếu quyền truy cập; 4/17/32/613 (+80001–80014) → giới hạn tần suất; 100 → tham số không hợp lệ; còn lại → Lỗi kết nối kèm mã Meta gốc.
7. **Frontend "Quản lý Fanpage"**: nút Kết nối Fanpage (chuyển sang trang đăng nhập Facebook chính thức), danh sách Page thật (avatar/tên/Page ID/badge trạng thái/tasks/quyền đã cấp/đủ quyền đăng hay chưa), nút Kiểm tra lại, Ngắt kết nối (có xác nhận), nút Kết nối lại khi token hết hạn/thiếu quyền/lỗi, trạng thái trống đúng nguyên văn **"Chưa kết nối Fanpage nào"**, thông báo rõ khi chưa cấu hình Meta App, đọc kết quả OAuth từ `?facebook=connected|error`. Banner chế độ Demo/Development/Production giữ nguyên. Không Fanpage giả.
8. **Schema**: thêm bảng `oauth_states` và cột `facebook_pages.publishCapable` (tổng 23 model). Cần chạy migration khi dựng DB thật.
9. **Tài liệu**: DEPLOYMENT.md ghi rõ đường dẫn callback **`/api/facebook/oauth/callback`** phải đăng ký nguyên văn trong Meta App (dev `http://localhost:4000/api/facebook/oauth/callback`, production `https://ten-mien-cua-ban/api/facebook/oauth/callback`) + mục 10 hướng dẫn kiểm thử Phase 2; ROADMAP/DATABASE/README cập nhật.

## File tạo mới / sửa
- Mới: `backend/src/modules/facebook/{metaConfig,metaErrors,metaClient,oauthState,pageStatus,facebook.service,facebook.routes}.ts`, `backend/tests/facebook.test.mjs`, `frontend/src/pages/FanpagePage.tsx`, `docs/PHASE2-REPORT.md`.
- Sửa: `backend/src/app.ts` (mount `/api/facebook` + rate limit), `backend/src/config/env.ts`, `backend/src/modules/health/health.routes.ts` (`metaIntegration: configured|not_configured` thật), `backend/prisma/schema.prisma`, `backend/package.json` (version 0.2.0; `npm test` chạy qua `tsx` — cần `npm install` trước), `frontend/src/App.tsx`, `frontend/src/lib/api.ts`, `frontend/package.json`, `.env.example`, `docs/DEPLOYMENT.md`, `docs/ROADMAP.md`, `docs/DATABASE.md`, `README.md`.
- Phase 1 giữ nguyên: auth/RBAC/tenant/scheduler/Docker không đổi hành vi.

## Kiểm thử thật đã chạy (VM này, Node v24)
| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` — 24 test Phase 1 + **18 test Phase 2** (config thiếu/đủ, OAuth URL + scope, state hash/hết hạn/đã dùng/dùng một lần qua DB giả, đổi code + token dài hạn với **MOCK fetch ghi nhãn rõ trong test**, parse `/me/accounts` + pagination + bỏ Page không token, `CREATE_CONTENT`, ánh xạ lỗi 190/200/10/4/17/32/613, nhãn trạng thái nguyên văn, RBAC `facebook:manage`, lưu token mã hoá + giải mã đúng + không plaintext trong DB/audit, DTO không chứa token, ngắt kết nối xoá token) | **42 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` (tsc + vite) | **Pass** — JS 159.3 kB (gzip 51.4 kB), CSS 13.2 kB |
| Smoke API thật (tsx, chưa cấu hình Meta App/DB, JWT tự ký cho smoke) | `/api/health` 200 `metaIntegration:"not_configured"`; `GET /api/facebook/pages` chưa đăng nhập **401**; `/status` chưa đăng nhập 401, Admin **503 "Chưa cấu hình Meta App"**; `/oauth/start` Admin 503, Viewer **403**; `POST /pages/:id/refresh` Viewer 403, Admin 503; `POST /pages/:id/disconnect` Viewer 403; `/oauth/callback?code=x&state=y` chưa cấu hình 503 |
| OAuth thật với Meta / migration / Docker Compose / PostgreSQL thật | **Chưa chạy được** — chưa có Meta App + App ID/Secret của chủ sở hữu, và VM này vẫn không tải được Prisma engine (như Phase 1) nên chưa `prisma generate`/migration. Mock Meta chỉ tồn tại trong file test, không có trong code production |

## Chưa hoàn thành / giới hạn
- **Chưa kiểm chứng luồng OAuth thật** (đăng nhập Facebook → cấp quyền → Page thật hiện ra) — chặn bởi việc tạo Meta App cá nhân của chủ sở hữu và nhập App ID/Secret vào `.env`.
- Chưa có migration files (bảng `oauth_states` + cột `publishCapable` sẽ vào migration đầu tiên khi dựng DB thật).
- App Review cho `pages_manage_posts` (Advanced Access) + xác minh doanh nghiệp nếu Meta yêu cầu vẫn là phụ thuộc bên ngoài; Development mode chỉ tài khoản có vai trò trong app mới OAuth được.
- Chưa soạn bài/đăng bài (Phase 3/5) — Phase 2 chỉ kết nối và kiểm tra quyền.

## Cách kiểm thử Phase 2 khi đã có Meta App
1. Tạo Meta App thuộc cá nhân chủ sở hữu (DEPLOYMENT.md mục 2), thêm Facebook Login, đăng ký **Valid OAuth Redirect URI** nguyên văn: dev `http://localhost:4000/api/facebook/oauth/callback` (production: `https://ten-mien-cua-ban/api/facebook/oauth/callback`).
2. Báo lại **App ID** (App ID không phải secret). **App Secret chỉ nhập vào `.env` trên máy/VPS — tuyệt đối không gửi qua chat.**
3. Điền `.env`: `META_APP_ID`, `META_APP_SECRET`, `META_REDIRECT_URI` khớp URI đã đăng ký, `FRONTEND_URL`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL`, `JWT_SECRET`; chạy migration + khởi động backend/frontend.
4. `curl http://localhost:4000/api/health` → `metaIntegration: "configured"`.
5. Đăng nhập Admin/Marketing Manager → **Quản lý Fanpage** → **Kết nối Fanpage** → đăng nhập Facebook (tài khoản có vai trò trong app) → cấp 3 quyền → kiểm tra danh sách Page thật, badge trạng thái, "Đủ quyền đăng bài (CREATE_CONTENT)", rồi thử **Kiểm tra lại** và **Ngắt kết nối**.

## Cần từ người dùng để mở khoá kiểm chứng thật
1. Tạo Meta App cá nhân theo hướng dẫn đã gửi; báo lại **App ID**.
2. Nhập **App Secret vào `.env`** trên máy/VPS (không qua chat) + đăng ký Redirect URI `/api/facebook/oauth/callback` nguyên văn trong Meta App.
3. Chốt nơi chạy (máy dev localhost để test trước, hay VPS + domain HTTPS cho production/scheduler 24/7).
