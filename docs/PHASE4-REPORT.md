# Báo cáo Phase 4 — AI Content Generation

Ngày: 22/12/2026 · Trạng thái: **code hồ sơ thương hiệu + sinh caption AI + kiểm tra claim + gợi ý lịch nội dung đã dựng và kiểm chứng bằng unit test/smoke thật; CHƯA gọi AI thật (chưa có `AI_API_KEY` của chủ sở hữu), CHƯA kiểm chứng end-to-end trên PostgreSQL thật; CHƯA sẵn sàng production. Phase 4 không đăng/lên lịch gì lên Facebook** — biến thể/gợi ý chỉ lưu thành **bản nháp** qua API bài viết Phase 3; đăng thật thuộc Phase 5.

## Đã triển khai
1. **Hồ sơ thương hiệu** (`backend/src/modules/ai/`): CRUD `brand_profiles` theo từng Fanpage hoặc hồ sơ mặc định của tổ chức (`isOrgDefault`); giọng điệu, khách hàng mục tiêu, định vị, thông tin sản phẩm/dịch vụ **do người dùng cung cấp**, từ cấm dùng/nên dùng, hashtag/CTA mặc định, ngôn ngữ `vi`. Mọi truy vấn gắn `organizationId`; Page/hồ sơ tổ chức khác bị từ chối; mỗi Page tối đa 1 hồ sơ, mỗi tổ chức tối đa 1 hồ sơ mặc định. RBAC mới: `ai:view` (mọi vai trò, Viewer chỉ xem), `ai:generate` (Admin/Quản lý marketing/Content Creator), `ai:configure` (Admin/Quản lý marketing — tạo/sửa/xoá hồ sơ).
2. **AI provider qua `.env`**: `AI_API_KEY` (bắt buộc để sinh nội dung), `AI_BASE_URL` (mặc định `https://api.openai.com/v1`, OpenAI-compatible chat completions), `AI_MODEL` (mặc định `gpt-4o-mini`), `AI_TIMEOUT_MS` (mặc định 60000). Khoá không bao giờ xuất hiện ở frontend, response, log, lịch sử hay file zip. **Chưa cấu hình khoá → API sinh nội dung trả 503 tiếng Việt "Chưa cấu hình AI…"**, không tạo nội dung giả; không có bản nháp theo mẫu giả danh AI.
3. **Sinh caption**: chọn Fanpage/hồ sơ, 1 trong đúng **12 nhóm nội dung** Phase 3, chủ đề + thông tin sản phẩm người dùng cung cấp, giọng điệu (6 lựa chọn), 1–5 biến thể, CTA/hashtag mong muốn. Prompt bắt buộc model **chỉ dùng dữ kiện được cung cấp — tuyệt đối không bịa thông số/thành phần/chứng nhận/giấy phép/giá/khuyến mãi/feedback/giải thưởng**, không khẳng định y tế/cam kết tuyệt đối, tôn trọng từ cấm của thương hiệu. Output được parse/validate thành biến thể `{caption, hashtags, cta}`; lỗi provider (401/403 khoá sai, 404 model, 429 rate limit, timeout 504, lỗi mạng) đều trả lỗi tiếng Việt trung thực, không mô phỏng thành công. Lịch sử sinh (`ai_generation_history`, gồm cả lần FAILED) lưu org-scoped, **không chứa API key**.
4. **Kiểm tra claim** (deterministic, không cần AI): bắt khẳng định "số 1/tốt nhất/duy nhất", cam kết 100%/chắc chắn khỏi, khẳng định y tế/chữa bệnh, giá/khuyến mãi, số lượng feedback/đánh giá, chứng nhận/cấp phép, khan hiếm giả, và từ cấm trong hồ sơ thương hiệu. Trả danh sách cảnh báo tiếng Việt kèm đoạn trích; **chỉ cảnh báo, không tự sửa văn bản**; không phát hiện mẫu rủi ro không đồng nghĩa nội dung đúng. Áp dụng cho cả biến thể AI sinh ra và văn bản người dùng dán vào (`POST /api/ai/claim-check`).
5. **Gợi ý lịch nội dung tuần/tháng**: luân phiên 12 nhóm, ngày/giờ gợi ý theo `Asia/Ho_Chi_Minh`, số bài/tuần 1–7, chủ đề gợi ý lấy từ hồ sơ thương hiệu hoặc placeholder "[điền chủ đề…]". Chỉ là **gợi ý** — không lên lịch, không đăng; người dùng lưu từng gợi ý thành bản nháp qua API bài viết hiện có (đã làm ở frontend).
6. **Frontend tiếng Việt**: bật mục **Tạo nội dung AI** (4 tab: Sinh caption AI / Hồ sơ thương hiệu / Kiểm tra claim / Gợi ý lịch nội dung) và mục **Chiến dịch nội dung** mở thẳng tab gợi ý lịch. Banner trạng thái AI trung thực (đã/chưa cấu hình), sao chép từng biến thể, "Lưu thành bài nháp", hiển thị cảnh báo claim. Giữ nguyên giao diện sáng/tối và banner chế độ.
7. **Schema**: `brand_profiles` thêm `defaultHashtags/defaultCta/language/isOrgDefault`; `ai_generation_history` thêm `brandProfileId/category/variantCount` + quan hệ tổ chức/hồ sơ. Cần migration khi dựng DB thật.
8. **Tài liệu/cấu hình**: `.env.example` thêm biến AI; ROADMAP/README/DATABASE cập nhật; version 0.4.0.

## File tạo mới / sửa
- Mới: `backend/src/modules/ai/{aiConfig,aiValidation,promptBuilder,aiProvider,claimChecker,calendarSuggestions,ai.service,ai.routes}.ts`, `backend/tests/ai.test.mjs`, `frontend/src/pages/AiPage.tsx`, `docs/PHASE4-REPORT.md`.
- Sửa: `backend/src/app.ts` (mount `/api/ai` + rate limit riêng), `backend/src/utils/rbac.ts` (thêm `ai:view/ai:generate`), `backend/src/modules/health/health.routes.ts` (`aiIntegration`), `backend/prisma/schema.prisma`, `frontend/src/App.tsx`, `.env.example`, `docs/{ROADMAP,DATABASE}.md`, `README.md`, version hai `package.json` (+ lockfile).
- Phase 1–3 giữ nguyên hành vi (auth/OAuth/Fanpage/bài viết/media không đổi; test cũ vẫn xanh).

## Kiểm thử thật đã chạy (VM này, Node v24)
| Kiểm tra | Kết quả |
|---|---|
| Unit tests `backend`: `npm test` — 58 test Phase 1–3 + **21 test Phase 4** (chưa cấu hình AI + status không lộ key, claim checker 7 nhóm rủi ro + từ cấm + không cảnh báo oan, validation hồ sơ/12 nhóm/1–5 biến thể, prompt chứa luật không bịa và chỉ chứa dữ kiện cung cấp, parse biến thể + output rác bị từ chối, lỗi provider 401/429 tiếng Việt không lộ key, gợi ý tuần/tháng + múi giờ VN, RBAC Viewer/Creator, hồ sơ org-scoped + Page tổ chức khác bị từ chối, sinh nội dung với **mock provider chỉ trong test** + cảnh báo claim + lịch sử không chứa key, cross-org bị chặn trước khi gọi AI, provider lỗi ghi FAILED) | **79 pass / 0 fail** |
| Type-check backend `npx tsc --noEmit` | **Pass** |
| Build frontend `npm run build` | **Pass** — JS 202.1 kB (gzip 60.9 kB), CSS 16.8 kB |
| Smoke API thật (chưa cấu hình DB, chưa có AI key, JWT tự ký) | `/api/health` 200 (`aiIntegration: not_configured`), `/api/ai/status` chưa đăng nhập **401**, Viewer xem status 200 "Chưa cấu hình AI", Viewer sinh nội dung **403**, Content Creator sinh nội dung **503 "Chưa cấu hình AI"** (không nội dung giả), nhóm sai 400, claim-check Viewer 200 có cảnh báo, gợi ý lịch tuần Viewer 200 (3 gợi ý, Asia/Ho_Chi_Minh), Viewer/Creator tạo hồ sơ **403**, Admin tạo hồ sơ chưa có DB 503 |
| Gọi AI thật, PostgreSQL thật, Prisma migration/validate | **Chưa chạy được** — chưa có `AI_API_KEY` của chủ sở hữu nên chưa gọi provider thật lần nào (đường gọi mới test bằng mock trong test); VM vẫn không tải được Prisma engine (403 từ binaries.prisma.sh, như Phase 1–3) và chưa có DB thật |

## Chưa hoàn thành / giới hạn
- Chưa kiểm chứng chất lượng caption với model thật và chưa test end-to-end hồ sơ → sinh nội dung → lưu nháp trên PostgreSQL thật; chờ `AI_API_KEY` + dựng DB/migration.
- Kiểm tra claim là danh sách mẫu cố định — bắt được các mẫu phổ biến nhưng không thay thế việc người dùng đối chiếu dữ kiện/giấy tờ thật.
- Gợi ý lịch là luân phiên nhóm cố định (không phải AI phân tích hiệu quả); tối ưu theo số liệu thuộc Phase 6.
- Đăng bài/lên lịch thật, lịch ngày/tuần/tháng kéo-thả: Phase 5.

## Cần từ người dùng (bước tiếp theo duy nhất)
Nhập **`AI_API_KEY`** vào file `.env` trên máy chủ/máy chạy backend (**không gửi qua chat**), tuỳ chọn chỉnh `AI_BASE_URL`/`AI_MODEL` nếu dùng provider OpenAI-compatible khác, rồi khởi động lại backend. Sau đó đăng nhập → **Tạo nội dung AI** → tạo hồ sơ thương hiệu → sinh thử caption và kiểm tra cảnh báo claim trước khi lưu nháp.
