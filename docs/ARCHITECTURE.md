# Kiến trúc hệ thống — AI Social Media Automation

## 1. Stack đã chọn (không tự ý thay đổi)
| Lớp | Công nghệ | Lý do |
|---|---|---|
| Frontend | React + Vite + TypeScript + Tailwind CSS | Dashboard tiếng Việt, sáng mặc định + giao diện tối, responsive |
| Backend | Node.js + Express + TypeScript | REST API module hoá, dễ mở rộng theo phase |
| Database | PostgreSQL + Prisma ORM | Quan hệ chặt, migration, cách ly tổ chức |
| Hàng đợi | Redis + BullMQ | Worker đăng bài phía máy chủ, retry/backoff, không phụ thuộc trình duyệt |
| Lưu trữ file | S3-compatible (MinIO khi tự host) | Ảnh/video, bucket private, URL ký hạn |
| Triển khai | Docker + Docker Compose | frontend, backend, worker, postgres, redis, minio |

## 2. Cấu trúc thư mục
```
ai-social-media-automation/
  frontend/src/        App.tsx (10 mục điều hướng), pages/AuthPage, components/ModeBanner, lib/api
  backend/src/
    config/            env.ts, prisma.ts (lazy client)
    middleware/        auth.ts (JWT, RBAC, tenant guard)
    modules/           health/, auth/  (facebook/content/media/... ở phase sau)
    queues/            publishingQueue.ts (BullMQ, idempotency)
    workers/           publishingWorker.ts (skeleton Phase 1 — không đăng gì)
    utils/             password (scrypt), encryption (AES-256-GCM), rbac, tenant, scheduler
  backend/prisma/      schema.prisma (toàn bộ Module 14), seed.ts (role catalogue)
  backend/tests/       unit tests (node:test, không cần DB)
  docs/                ARCHITECTURE / DATABASE / ROADMAP / DEPLOYMENT / PHASE1-REPORT
  docker-compose.yml, .env.example
```

## 3. Ba chế độ — không bao giờ nguỵ trang
- **Demo**: dữ liệu minh hoạ, banner vàng, không kết nối Facebook thật.
- **Development**: đang phát triển, banner xanh dương; Meta App ở chế độ Development chỉ dùng được với tài khoản có vai trò trong app (admin/developer/tester).
- **Production**: banner xanh lá; chỉ bật sau App Review + kiểm thử đăng bài thật trên Fanpage test thành công.
`APP_MODE` (backend) và `VITE_APP_MODE` (frontend) điều khiển banner + `/api/health` trả về `mode` thật. Không mô phỏng đăng bài thành công, không hiển thị trạng thái kết nối giả ở bất kỳ chế độ nào.

## 4. Dịch vụ ngoài và thông tin cần chuẩn bị
| Dịch vụ | Cần gì | Phase |
|---|---|---|
| Meta Developer | Meta App (App ID + App Secret), Facebook Login, OAuth redirect URI | 2 |
| Meta App Review | Duyệt quyền Fanpage + xác minh doanh nghiệp (nếu Meta yêu cầu) | 2 |
| AI provider | API key (OpenAI hoặc tương đương), model | 4 |
| VPS + domain + HTTPS | Máy chủ chạy 24/7 cho scheduler/OAuth callback | 8 (dev dùng localhost) |
| S3 storage | MinIO tự host hoặc S3/R2 + access key | 3 |
Secret chỉ nhập qua `.env`/cấu hình bảo mật trên máy chủ — **không gửi qua chat, không đưa vào frontend, không commit git**.

## 5. Quyền Meta và điều kiện đăng bài (Phase 2 kiểm chứng lại với tài liệu Meta hiện hành)
Quyền tối thiểu dự kiến xin:
- `pages_show_list` — liệt kê Fanpage người dùng quản lý.
- `pages_read_engagement` — đọc thông tin/tương tác Fanpage.
- `pages_manage_posts` — tạo/sửa/xoá bài viết trên Fanpage.
Điều kiện bắt buộc trước khi bật nút đăng:
1. Người dùng OAuth phải có **Page task `CREATE_CONTENT`** trên Fanpage đó (kiểm tra qua Graph API, không suy đoán).
2. Token Page được lưu mã hoá AES-256-GCM ở backend, không bao giờ trả về frontend/log.
3. App ở Live mode + quyền đã qua App Review mới dùng được cho người dùng ngoài app; Development mode chỉ cho tài khoản có vai trò trong app.
4. Phiên bản Graph API cấu hình qua `META_GRAPH_API_VERSION`, kiểm tra lại với tài liệu chính thức mỗi lần nâng cấp.
Luồng đăng dự kiến (Phase 5): `POST /{page-id}/feed` (text/link), `POST /{page-id}/photos` (ảnh, gồm album nhiều ảnh qua unpublished photos + attached_media), `POST /{page-id}/videos` (video). Chỉ đánh dấu "Đã đăng thành công" khi Meta trả về post ID hợp lệ; lỗi Meta hiển thị nguyên nhân bằng tiếng Việt kèm mã lỗi.

## 6. Bảo mật nền tảng (Phase 1 đã có)
- Mật khẩu: scrypt (memory-hard, salt ngẫu nhiên) — không lưu mật khẩu gốc.
- JWT phiên đăng nhập, hết hạn cấu hình được; production bắt buộc `JWT_SECRET` ≥ 32 ký tự.
- RBAC 5 vai trò: Super Admin, Admin, Marketing Manager, Content Creator, Viewer (ma trận quyền trong `utils/rbac.ts`).
- Cách ly tổ chức (tenant isolation): mọi truy vấn dữ liệu tổ chức phải gắn `organizationId`; middleware chặn truy cập chéo tổ chức.
- Token Fanpage: AES-256-GCM, khoá 32 byte từ env, có version để xoay khoá.
- Helmet security headers, CORS theo danh sách, rate limit (auth chặt hơn), validate input bằng Zod, giới hạn body 1MB.
- Audit log cho đăng ký/đăng nhập; log không bao giờ chứa token/secret.
- Không dùng browser automation/scraping/cookie extraction; chỉ Meta Graph API chính thức. Không bao giờ xin mật khẩu Facebook.

## 7. Scheduler (thiết kế, Phase 5 hoàn thiện)
- Job lưu PostgreSQL (`publishing_jobs`) + hàng đợi Redis/BullMQ; worker chạy độc lập trình duyệt/máy người dùng.
- Idempotency key = SHA-256(postId|pageId|thời điểm đăng UTC) — dùng làm BullMQ jobId và unique constraint DB, chống đăng trùng.
- Retry tối đa 5 lần, exponential backoff từ 30 giây, trần 30 phút; lỗi cuối cùng ghi `lastError` + `publishing_logs`.
- Múi giờ mặc định `Asia/Ho_Chi_Minh`, lưu UTC + giữ timezone cho hiển thị/lặp lịch.
- Skeleton Phase 1: worker **cố ý fail** mọi job với thông báo chưa triển khai Phase 5 — không đăng, không đánh dấu thành công giả.
