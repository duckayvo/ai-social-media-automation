# Thiết kế cơ sở dữ liệu — PostgreSQL + Prisma

Schema đầy đủ tại `backend/prisma/schema.prisma`, bao phủ toàn bộ 22 entity của Module 14.

## Nguyên tắc
- Khoá chính `cuid()`, `createdAt/updatedAt` mọi bảng chính, `deletedAt` (soft-delete) cho dữ liệu nghiệp vụ cần khôi phục/kiểm toán.
- **Cách ly tổ chức**: bảng thuộc tổ chức đều có `organizationId` + index; tầng ứng dụng bắt buộc scope theo tổ chức của người gọi (xem `utils/tenant.ts`).
- Token chỉ lưu dạng mã hoá (`encrypted_page_tokens.ciphertext`, AES-256-GCM, có `keyVersion`, `expiresAt`, `revokedAt`); không cột nào lưu token gốc.
- `facebookPostId` chỉ được ghi từ response thành công thật của Meta; metric analytics để `null` khi Meta không trả — không bịa số.
- Unique constraint chống trùng: `(organizationId,pageId)`, `(postId,facebookPageId)`, `publishing_jobs.idempotencyKey`, `(organizationId,facebookUserId)`, `(organizationId,userId)` thành viên, email người dùng.

## Nhóm bảng
| Nhóm | Bảng |
|---|---|
| Tài khoản & tổ chức | `users`, `organizations`, `organization_members` (role tại đây), `roles` (danh mục vai trò) |
| Facebook | `facebook_accounts`, `facebook_pages` (status, permissions, tasks snapshot, `publishCapable` — chỉ true khi đã xác minh `CREATE_CONTENT`), `encrypted_page_tokens`, `oauth_states` (Phase 2: state OAuth lưu dạng SHA-256 hash, gắn user+organization, dùng một lần, hết hạn 10 phút) |
| Thương hiệu & sản phẩm | `brand_profiles` (1-1 với Fanpage hoặc mặc định tổ chức `isOrgDefault`; Phase 4 thêm `defaultHashtags/defaultCta/language`), `products` (giá chỉ do người dùng nhập) |
| Nội dung | `content_posts`, `post_variations`, `post_page_targets` (nội dung/link/CTA/media riêng từng Page, `plannedScheduledAt` giờ dự kiến Phase 3, trạng thái, facebookPostId), `campaigns` |
| Media | `media_assets` (storageKey nội bộ không lộ ra API, storageProvider local/s3, folder, tags, brand/product/campaign/Page, checksum SHA-256, kích thước) |
| Lên lịch & đăng | `publishing_schedules` (UTC + timezone + RRULE), `publishing_jobs` (idempotency, retryCount, lastError), `publishing_logs` (mã lỗi Meta) |
| Vận hành | `analytics_snapshots`, `notifications`, `audit_logs`, `ai_generation_history` (Phase 4: `brandProfileId/category/variantCount`, input/output org-scoped, **không bao giờ chứa API key**), `system_settings` |

## Trạng thái (enum)
- Kết nối Page: `CONNECTED / NOT_CONNECTED / AUTHENTICATING / TOKEN_EXPIRED / MISSING_PERMISSION / CONNECTION_ERROR` → hiển thị: Đã kết nối / Chưa kết nối / Đang xác thực / Token hết hạn / Thiếu quyền truy cập / Lỗi kết nối.
- Bài viết: `DRAFT / PLANNED (Phase 3: đã lưu giờ dự kiến, chưa đăng) / PENDING_PUBLISH / PROCESSING / PUBLISHED / FAILED / CANCELLED / NEEDS_REAUTH` → Bản nháp / Đang chờ đăng / Đang xử lý / Đã đăng thành công / Đăng thất bại / Đã hủy / Cần xác thực lại.
- Job: `QUEUED / PROCESSING / SUCCEEDED / FAILED / CANCELLED`.

## Migration, seed, backup
- Dev: `npx prisma migrate dev` (tạo migration), `npx prisma db seed` (nạp danh mục 5 vai trò — không tạo user demo, không dữ liệu Facebook giả).
- Production: `npx prisma migrate deploy`.
- Backup: `pg_dump` định kỳ + lưu ngoài máy chủ; khôi phục bằng `pg_restore` vào DB mới rồi chạy `migrate deploy`. Chi tiết ở DEPLOYMENT.md.
- Lưu ý Phase 1: schema đã viết đầy đủ nhưng **chưa chạy migration thật** trong môi trường kiểm thử này (thiếu PostgreSQL + Prisma engine không tải được qua mạng VM — xem PHASE1-REPORT.md). Chạy migration là bước đầu tiên khi dựng Docker ở máy/VPS của người dùng.
