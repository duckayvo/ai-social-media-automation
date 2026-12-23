# Báo cáo Phase 3 — Content Management

Ngày: 22/12/2026 · Trạng thái: **code soạn bài đa Fanpage + kho media đã dựng và kiểm chứng bằng unit test/smoke thật; CHƯA kiểm chứng end-to-end trên PostgreSQL/S3 thật; CHƯA sẵn sàng production. Phase 3 không đăng gì lên Facebook** — bài chỉ ở trạng thái **Bản nháp (DRAFT)** hoặc **Đã lên kế hoạch — chưa đăng (PLANNED**, chỉ lưu giờ dự kiến); đăng thật thuộc Phase 5.

## Đã triển khai
1. **Backend bài viết** (`backend/src/modules/posts/`): CRUD `content_posts` (tên nội bộ, nội dung, link, CTA, 1 trong đúng **12 nhóm nội dung** Module 4, chiến dịch tuỳ chọn), nhân bản (bản sao là nháp mới, xoá giờ dự kiến), xoá mềm (chỉ nháp/kế hoạch), danh sách tìm kiếm + lọc trạng thái/nhóm/chiến dịch + phân trang. Mọi truy vấn gắn `organizationId`; RBAC mới `content:view/create/edit/delete` (Viewer chỉ xem). Tạo chiến dịch tối thiểu (`GET/POST /api/posts/campaigns`) để gắn/lọc bài.
2. **Đa Fanpage**: `post_page_targets` chọn nhiều Page đã kết nối; cùng nội dung cho tất cả **hoặc** tuỳ biến từng Page (nội dung/link/CTA/media riêng + giờ dự kiến riêng + múi giờ, mặc định Asia/Ho_Chi_Minh). Page/media/chiến dịch không thuộc tổ chức bị từ chối; Page chưa `publishCapable` (thiếu CREATE_CONTENT/`pages_manage_posts`) trả **cảnh báo tiếng Việt rõ ràng** trong response và giao diện, không im lặng cho qua. Giờ dự kiến phải ở tương lai.
3. **Kho media backend** (`backend/src/modules/media/`): upload raw-body với kiểm tra chặt 3 lớp — đuôi tệp (jpg/png/webp/gif, mp4/mov) + MIME + **magic bytes** (tệp thực thi/script đổi tên bị từ chối), giới hạn dung lượng cấu hình được (mặc định ảnh 10 MB, video 200 MB qua `MEDIA_MAX_IMAGE_MB`/`MEDIA_MAX_VIDEO_MB`). Metadata: dung lượng, định dạng, kích thước ảnh (đọc từ header PNG/GIF/JPEG/WebP), folder, thẻ, thương hiệu, sản phẩm, chiến dịch, Fanpage liên kết, checksum SHA-256. Danh sách/tìm/lọc, đổi tên, xoá mềm + xoá object, gắn media vào bài/target (nhiều ảnh = album theo thứ tự).
4. **Lưu trữ**: `MEDIA_STORAGE=local` (mặc định, **chỉ cho phát triển**, giao diện ghi rõ) hoặc `MEDIA_STORAGE=s3` cho S3-compatible (MinIO/AWS) bằng SigV4 tự ký với `node:crypto`, không thêm dependency. `storageKey`/credential không bao giờ ra API; file chỉ tải qua `GET /api/media/:id/file` có xác thực + kiểm tra tổ chức. Chưa cấu hình S3 khi chọn s3 → 503 trung thực.
5. **Frontend tiếng Việt**: màn hình **Quản lý bài viết** (tìm/lọc/nhân bản/xoá, badge trạng thái) + trình soạn bài (chọn nhiều Fanpage, tuỳ biến từng Page, chọn media từ kho, **xem trước từng Page** giống bài Facebook với tên/avatar Page, lưu nháp/kế hoạch) và **Kho hình ảnh và video** (upload nhiều tệp, lưới xem trước qua blob có xác thực, tìm/lọc folder/thẻ/loại, đổi tên, xoá). Trạng thái trống trung thực. Nút "Đăng ngay / Lên lịch đăng thật" **bị vô hiệu hoá kèm ghi chú thuộc Phase 5** — không mô phỏng đăng thành công.
6. **Schema**: thêm `PLANNED` vào enum trạng thái bài; `post_page_targets` thêm `customLinkUrl/customCtaText/plannedScheduledAt/timezone`; `media_assets` thêm `tags/facebookPageId/storageProvider/checksumSha256/uploadedById`. Cần migration khi dựng DB thật.
7. **Tài liệu/cấu hình**: `.env.example` thêm biến media/storage; ROADMAP/README/DATABASE cập nhật; version 0.3.0.

## File tạo mới / sửa
- Mới: `backend/src/modules/posts/{postValidation,posts.service,posts.routes}.ts`, `backend/src/modules/media/{mediaValidation,mediaStorage,media.service,media.routes}.ts`, `backend/tests/content.test.mjs`, `frontend/src/pages/{PostsPage,MediaPage}.tsx`, `frontend/src/components/MediaThumb.tsx`, `docs/PHASE3-REPORT.md`.
- Sửa: `backend/src/app.ts` (mount `/api/posts`, `/api/media`), `backend/src/utils/rbac.ts` (thêm content:view/delete, media:view), `backend/prisma/schema.prisma`, `frontend/src/App.tsx`, `frontend/src/lib/api.ts` (upload raw-body + blob preview), `.env.example`, `.gitignore`, `docs/{ROADMAP,DATABASE}.md`, `README.md`, version hai `package.json`.
- Phase 1–2 giữ nguyên hành vi (auth/OAuth/Fanpage không đổi; test cũ vẫn xanh).

## Kiểm thử thật đã chạy (VM này, Node v24)
| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` — 42 test Phase 1–2 + **16 test Phase 3** (12 nhóm nội dung, nháp/kế hoạch không bao giờ PUBLISHED, giờ quá khứ/nhóm sai/link javascript/Page trùng bị chặn tiếng Việt, tuỳ biến từng Page, media PNG/mp4 hợp lệ + đọc kích thước, đuôi/MIME/dung lượng sai bị chặn, **exe/script đổi tên .png/.jpg bị chặn bởi magic bytes**, giới hạn mặc định 10/200 MB, chống path traversal, ký S3 SigV4, RBAC Viewer/Creator, cảnh báo Page thiếu quyền, Page/media tổ chức khác bị từ chối, nhân bản xoá giờ dự kiến, upload local lưu file thật + DTO không lộ storageKey + org khác không tải được + xoá mềm xoá file) | **58 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` | **Pass** — JS 182.4 kB (gzip 56.8 kB), CSS 15.7 kB |
| Smoke API thật (chưa cấu hình DB, JWT tự ký) | `/api/posts` chưa đăng nhập **401**, Admin chưa có DB **503** tiếng Việt, Viewer tạo bài **403**, `/api/posts/categories` 200 đủ 12 nhóm; `/api/media` chưa đăng nhập 401, `storage-status` 200 (local/dev + giới hạn 10/200 MB), Viewer upload 403, Admin upload chưa có DB 503, tải file chưa đăng nhập 401, Viewer xoá bài 403 |
| PostgreSQL/S3 thật, Prisma migration, Docker Compose | **Chưa chạy được** — VM vẫn không tải được Prisma engine (như Phase 1–2) và chưa có DB/S3 thật; service layer đã test với DB giả, storage local đã test với đĩa thật, đường S3 mới test phần ký SigV4 chứ chưa PUT/GET thật lên MinIO/AWS |

## Chưa hoàn thành / giới hạn
- Chưa test end-to-end soạn bài → lưu DB thật → xem lại; chờ dựng PostgreSQL + chạy migration (gồm thay đổi schema Phase 2–3).
- Thời lượng video (`durationSec`) chưa đọc được (cần parser MP4 đầy đủ/ffprobe — để Phase 5 khi đăng video); kích thước ảnh đọc best-effort từ header.
- Thumbnail riêng chưa tạo (xem trước dùng chính file gốc qua endpoint có xác thực).
- Giao diện nhật ký hoạt động chưa làm (audit log đã ghi ở backend cho mọi thao tác content/media; màn hình xem dời Phase 6/7).
- Đăng bài/lên lịch thật, lịch ngày/tuần/tháng: Phase 5. AI tạo nội dung: Phase 4.

## Cách kiểm thử Phase 3
1. Dựng DB (Docker Compose), chạy migration, điền `.env` (`DATABASE_URL`, `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`; media để `MEDIA_STORAGE=local` khi dev hoặc cấu hình S3/MinIO + `MEDIA_STORAGE=s3`).
2. Đăng nhập → **Kho hình ảnh và video**: tải lên ảnh jpg/png và video mp4; thử tải một tệp `.exe` đổi tên `.png` — phải bị từ chối; thử tìm/lọc/đổi tên/xoá.
3. **Quản lý bài viết**: soạn bài, chọn nhiều Fanpage (cần Phase 2 kết nối Page thật; chưa có Page vẫn lưu nháp được), bật tuỳ biến cho một Page, đặt giờ dự kiến tương lai, chọn vài ảnh làm album, xem trước từng Page, lưu — trạng thái phải là Bản nháp hoặc Đã lên kế hoạch — chưa đăng.
4. Thử nhân bản, sửa, xoá; đăng nhập Viewer kiểm tra chỉ xem được, không tạo/xoá/upload được.
