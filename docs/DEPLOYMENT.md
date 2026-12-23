# Hướng dẫn triển khai production — AI Social Media Automation

> Dành cho người mới dùng VPS. Làm đúng thứ tự, copy nguyên văn từng lệnh.
> **Nguyên tắc vàng:** secret (mật khẩu, App Secret, API key, khoá mã hoá) chỉ nằm trong file `.env.production` trên VPS. Không gửi qua chat, không chụp màn hình chứa secret, không đưa lên git/GitHub công khai.
>
> Trạng thái thật: bộ triển khai này đã đóng gói + kiểm tra cú pháp/test, nhưng **chưa chạy thử trên VPS thật** và chưa đăng bài thật (chờ Meta App của chủ sở hữu). Đọc `FINAL-REPORT.md` để biết phần nào còn chờ bạn.

---

## 0. Bạn cần chuẩn bị gì

| Thứ | Gợi ý |
|---|---|
| VPS | Ubuntu 24.04, tối thiểu **2 CPU / 4 GB RAM / 40 GB SSD** (chạy cả DB + Redis + MinIO + worker). Nhà cung cấp nào cũng được (Vultr, DigitalOcean, Hetzner, Vietnix, AZdigi...). Chọn khu vực gần Việt Nam (Singapore) cho nhanh. |
| Tên miền | 1 domain bạn sở hữu, ví dụ `ten-mien-cua-ban.vn`. Hệ thống sẽ chạy ở `app.ten-mien-cua-ban.vn`. |
| Meta App | App thuộc **cá nhân bạn** (mục 8). Chưa có vẫn triển khai được, chỉ chưa kết nối Fanpage. |
| Khoá AI | API key nhà cung cấp AI tương thích OpenAI (mục 7). Chưa có vẫn chạy, chỉ chưa sinh caption AI. |
| Máy cá nhân | Có trình duyệt + phần mềm SSH (Windows: PowerShell có sẵn `ssh`; hoặc PuTTY). |

---

## 1. Trỏ tên miền về VPS (DNS)

1. Nhà cung cấp VPS sẽ cho bạn **địa chỉ IP** của VPS, ví dụ `203.0.113.10`.
2. Vào trang quản lý DNS của tên miền → thêm bản ghi:
   - Loại: `A`
   - Tên/Host: `app`
   - Giá trị: IP của VPS
   - TTL: để mặc định (300 hoặc 3600)
3. Chờ 5–30 phút, kiểm tra trên máy cá nhân:
   ```bash
   ping app.ten-mien-cua-ban.vn
   ```
   Thấy IP của VPS hiện ra là đúng. **Chưa trỏ đúng thì HTTPS sẽ không cấp được** — đừng làm tiếp bước 6 khi DNS chưa đúng.

## 2. Đăng nhập VPS lần đầu + bảo mật cơ bản

Trên máy cá nhân (thay IP bằng IP thật):
```bash
ssh root@203.0.113.10
```
Lần đầu máy hỏi `Are you sure...` → gõ `yes`. Nhập mật khẩu nhà cung cấp gửi (gõ không hiện ký tự là bình thường).

Trên VPS, chạy lần lượt:
```bash
apt update && apt upgrade -y
adduser deploy
usermod -aG sudo deploy
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
```
- `adduser deploy` sẽ hỏi đặt mật khẩu cho user `deploy` — đặt mật khẩu mạnh, ghi lại.
- Từ nay đăng nhập bằng `ssh deploy@203.0.113.10`. Chỉ mở cổng 22 (SSH), 80, 443. **Không mở cổng database/Redis/MinIO.**

## 3. Cài Docker

Đăng nhập bằng user `deploy`, chạy:
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker deploy
```
Đăng xuất rồi đăng nhập lại SSH để quyền Docker có hiệu lực, kiểm tra:
```bash
docker --version
docker compose version
```
Cả hai hiện số phiên bản là đạt.

## 4. Đưa mã nguồn lên VPS

Cách đơn giản nhất: trên máy cá nhân, dùng `scp` gửi file zip bản final lên:
```bash
scp ai-social-media-automation-final.zip deploy@203.0.113.10:~/
```
Trên VPS:
```bash
sudo apt install -y unzip
unzip ai-social-media-automation-final.zip
cd ai-social-media-automation
ls
```
Thấy `docker-compose.prod.yml`, thư mục `backend`, `frontend`, `scripts`, `docs` là đúng.

## 5. Tạo file cấu hình + sinh secret tự động

```bash
cp .env.production.example .env.production
node scripts/generate-secrets.mjs
```
- Nếu VPS chưa có Node: `sudo apt install -y nodejs` rồi chạy lại lệnh trên. (Script chỉ sinh secret, không cần Node để chạy hệ thống.)
- Script tự sinh mật khẩu PostgreSQL, khoá đăng nhập, khoá mã hoá token, mật khẩu kho media — **không in secret ra màn hình**.
- Mở file để điền phần còn lại:
  ```bash
  nano .env.production
  ```
  Sửa các dòng sau (thay `app.ten-mien-cua-ban.vn` bằng tên miền thật của bạn ở **mọi** dòng có nó):
  - `DOMAIN=app.ten-mien-cua-ban.vn`
  - `CORS_ORIGIN=https://app.ten-mien-cua-ban.vn`
  - `FRONTEND_URL=https://app.ten-mien-cua-ban.vn`
  - `META_REDIRECT_URI=https://app.ten-mien-cua-ban.vn/api/facebook/oauth/callback`
  - `META_APP_ID=...` và `META_APP_SECRET=...` (mục 8; chưa có thì để trống App ID, hệ thống báo "Chưa cấu hình Meta App" — không sao)
  - `AI_API_KEY=...` (chưa có thì giữ nguyên, tính năng AI báo "Chưa cấu hình AI")
  Lưu file: `Ctrl+O`, Enter, `Ctrl+X`.
- **Lưu bản sao `TOKEN_ENCRYPTION_KEY` và toàn bộ `.env.production` vào trình quản lý mật khẩu của bạn.** Mất khoá mã hoá = không giải mã được token Fanpage đã lưu, phải kết nối lại từng Fanpage.

## 6. Khởi động hệ thống + tạo bảng dữ liệu lần đầu

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```
Lần đầu build mất vài phút (tải image + cài thư viện + tải Prisma engine — bước này cần mạng VPS bình thường). Cột STATUS các service phải là `Up`/`healthy`; `minio-init` là `Exited (0)` là đúng (nó tạo bucket rồi thoát).

Tạo bảng dữ liệu lần đầu (bộ mã nguồn chưa kèm file migration sẵn nên lần đầu dùng `db push` để tạo bảng đúng schema; các lần cập nhật sau dùng `migrate deploy` ở mục 11):
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production --profile tools run --rm migrate npx prisma db push
docker compose -f docker-compose.prod.yml --env-file .env.production --profile tools run --rm migrate npx tsx prisma/seed.ts
docker compose -f docker-compose.prod.yml --env-file .env.production restart backend worker
```

Kiểm tra:
```bash
curl https://app.ten-mien-cua-ban.vn/api/health
```
Kết quả đúng có `"status":"ok"`, `checks.database.status` và `checks.redis.status` là `"ok"`, `checks.worker.status` là `"ok"` (worker mới chạy có thể cần ~30 giây). Mở trình duyệt vào `https://app.ten-mien-cua-ban.vn` — phải thấy ổ khoá HTTPS và banner **Chế độ Production**.

> HTTPS do Caddy tự xin chứng chỉ Let's Encrypt. Nếu trình duyệt báo lỗi chứng chỉ: kiểm tra lại DNS (mục 1) và tường lửa cổng 80/443, xem log `docker compose -f docker-compose.prod.yml --env-file .env.production logs caddy`.

## 7. Tạo tài khoản quản trị đầu tiên

Mở `https://app.ten-mien-cua-ban.vn` → **Đăng ký** → điền họ tên, tên tổ chức, email, mật khẩu (tối thiểu 10 ký tự, gồm chữ và số) → **Đăng nhập**. Tài khoản đầu tiên của tổ chức là Admin.

Trước khi mời người khác: điền thông tin thật vào 3 trang công khai trong mã nguồn `frontend/src/pages/LegalPage.tsx` (các chỗ `[ĐIỀN: ...]`: tên chủ sở hữu/doanh nghiệp, email liên hệ, tên miền, ngày cập nhật), rồi build lại frontend:
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build frontend
```
Ba trang: `/privacy`, `/terms`, `/data-deletion` — Meta yêu cầu khi nộp App Review.

## 8. Tạo Meta App (cá nhân) + kết nối Fanpage

1. Vào https://developers.facebook.com → đăng nhập Facebook cá nhân → **My Apps → Create App**.
2. Chọn loại app hỗ trợ Facebook Login + quản lý Page (giao diện Meta thay đổi theo thời gian; thường là use case quản lý Page/nội dung hoặc loại "Business"). Đặt tên app, email liên hệ của bạn. **Không gắn Business Portfolio của công ty khác.**
3. **Settings → Basic**: ghi **App ID**; bấm Show để xem **App Secret**. Điền cả hai vào `.env.production` trên VPS (mục 5), không gửi qua chat. Điền luôn:
   - Privacy Policy URL: `https://app.ten-mien-cua-ban.vn/privacy`
   - Terms of Service URL: `https://app.ten-mien-cua-ban.vn/terms`
   - Data Deletion Request URL: `https://app.ten-mien-cua-ban.vn/api/facebook/data-deletion`
   - App icon, danh mục ứng dụng.
4. Thêm sản phẩm **Facebook Login** → Settings: bật Client OAuth Login + Web OAuth Login. **Valid OAuth Redirect URIs** dán nguyên văn:
   ```
   https://app.ten-mien-cua-ban.vn/api/facebook/oauth/callback
   ```
5. Khởi động lại backend để nhận cấu hình mới:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.production restart backend worker
   curl https://app.ten-mien-cua-ban.vn/api/health
   ```
   `metaIntegration` phải là `"configured"`.
6. Trong ứng dụng: **Quản lý Fanpage → Kết nối Fanpage** → đăng nhập Facebook → cấp quyền `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`. Chỉ Fanpage bạn có vai trò tạo nội dung (CREATE_CONTENT) mới ghi "Đủ quyền đăng bài".
7. **Test đăng bài thật trên Fanpage test trước** (tạo một Page thử riêng): soạn 1 bài chữ → Đăng ngay → kiểm tra bài hiện trên Page và hệ thống ghi mã bài thật. Sau đó test 1 ảnh, album, video, và 1 bài hẹn giờ 10 phút. Quy trình chi tiết: `MANUAL-TEST-GUIDE.md`.

### App Review (khi cho người ngoài app dùng)
- App ở **Development mode** chỉ tài khoản có vai trò trong app (Admin/Developer/Tester ở App Roles) mới kết nối được — đủ cho chính bạn dùng.
- Muốn khách/người ngoài kết nối Page của họ: **App Review → Permissions** xin Advanced Access cho `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` (và `read_insights` nếu bật). Chuẩn bị: mô tả mục đích từng quyền, **video quay màn hình** luồng đăng nhập → chọn Page → soạn bài → đăng/lên lịch → xem số liệu, tài khoản test cho người duyệt, 3 URL chính sách ở trên. Meta có thể yêu cầu **xác minh doanh nghiệp** tuỳ trường hợp.
- Chỉ chuyển app sang **Live** sau khi quyền được duyệt và đã test đăng thật thành công.

## 9. Sao lưu tự động + khôi phục

Sao lưu tay bất cứ lúc nào:
```bash
bash scripts/backup.sh
```
File nằm trong `backups/` (DB + media + checksum), tự xoá bản cũ hơn 14 ngày.

Đặt lịch sao lưu hằng đêm 2 giờ sáng:
```bash
crontab -e
```
Thêm dòng (sửa đường dẫn đúng thư mục của bạn):
```
0 2 * * * cd /home/deploy/ai-social-media-automation && bash scripts/backup.sh >> backups/backup.log 2>&1
```
**Quan trọng:** định kỳ tải thư mục `backups/` về máy cá nhân hoặc kho lưu trữ khác. Backup chỉ nằm trên VPS thì mất VPS là mất cả backup.

Khôi phục (ghi đè dữ liệu hiện tại, script bắt gõ `RESTORE` để xác nhận):
```bash
bash scripts/restore.sh backups/db-YYYYMMDD-HHMMSS.dump backups/media-YYYYMMDD-HHMMSS.tar.gz
```
Tập khôi phục thử ít nhất một lần trên VPS thử nghiệm trước khi tin tưởng bản sao lưu.

## 10. Giám sát + xem log

```bash
# Sức khoẻ hệ thống (DB/Redis/worker)
curl https://app.ten-mien-cua-ban.vn/api/health
# Log trực tiếp
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f backend worker
# Trạng thái container + tài nguyên
docker compose -f docker-compose.prod.yml --env-file .env.production ps
docker stats --no-stream
df -h
```
- Gắn giám sát uptime miễn phí (UptimeRobot/Better Stack) vào `https://app.ten-mien-cua-ban.vn/api/health/live`, cảnh báo qua email khi sập.
- Log container tự xoay vòng (tối đa 3 file × 10 MB mỗi service).
- Trong ứng dụng: chuông thông báo báo đăng thất bại/token hết hạn/lịch chậm; mục **Nhật ký hoạt động** xem mọi thao tác.

## 11. Cập nhật phiên bản + quay lui

Trước mỗi lần cập nhật: `bash scripts/backup.sh`.

Cập nhật:
```bash
# Giải nén bản mới đè lên thư mục cũ (giữ nguyên .env.production và backups/)
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production --profile tools run --rm migrate
```
Lệnh cuối chạy `prisma migrate deploy` (áp migration mới nếu bản cập nhật có kèm). Kiểm tra `/api/health` + đăng nhập thử + xem lịch đăng đang chờ.

Quay lui: giải nén lại bản cũ, build lại như trên; nếu bản mới đã đổi cấu trúc DB không tương thích, khôi phục DB từ bản sao lưu trước cập nhật bằng `scripts/restore.sh`.

## 12. Xử lý sự cố thường gặp

| Dấu hiệu | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Trình duyệt báo lỗi chứng chỉ / không vào được HTTPS | DNS chưa trỏ đúng, cổng 80/443 bị chặn | Kiểm tra mục 1 + `ufw status`; xem log caddy |
| `curl /api/health` ra `degraded` | DB hoặc Redis lỗi | `docker compose ... ps`, xem log postgres/redis, kiểm tra đĩa đầy `df -h` |
| Đăng nhập báo chưa cấu hình DB | Chưa tạo bảng lần đầu | Chạy lại 2 lệnh `db push` + seed ở mục 6 |
| OAuth báo redirect_uri mismatch | URI trong Meta App khác `.env.production` | So khớp từng ký tự, gồm cả `https://` và không có `/` cuối |
| Không thấy Fanpage khi kết nối | Thiếu quyền `pages_show_list` hoặc bạn không có vai trò trên Page | Kiểm tra vai trò Page, cấp lại quyền khi OAuth |
| Page ghi "Thiếu quyền truy cập" | Thiếu task CREATE_CONTENT hoặc `pages_manage_posts` | Nhờ quản trị Page cấp quyền tạo nội dung, kết nối lại |
| Bài đăng thất bại lỗi 190 | Token hết hạn/bị thu hồi | Quản lý Fanpage → Kết nối lại |
| Bài hẹn giờ không đăng | Worker không chạy | `/api/health` xem `checks.worker`; log worker; `restart worker` |
| AI báo "Chưa cấu hình AI" | Chưa điền `AI_API_KEY` | Điền vào `.env.production`, restart backend |
| Upload video lớn thất bại | Vượt giới hạn 200 MB hoặc mạng chậm | Giảm dung lượng video; kiểm tra `MEDIA_MAX_VIDEO_MB` |
| Đĩa VPS đầy | Media/backup/log phình | `df -h`, `docker system df`, tải backup ra ngoài rồi xoá bớt |

## 13. Chạy thử trên máy cá nhân (không production)

```bash
cp .env.example .env   # điền mật khẩu/khoá dev
docker compose up --build
docker compose exec backend npx prisma db push
```
Mở http://localhost:5173. Banner ghi **Development** — đúng thiết kế. OAuth dev đăng ký redirect `http://localhost:4000/api/facebook/oauth/callback` trong Meta App.

---

Tài liệu liên quan: `FINAL-REPORT.md` (tổng kết + việc còn chờ bạn), `MANUAL-TEST-GUIDE.md` (test thủ công), `SECURITY-AUDIT.md` (bảo mật), `ARCHITECTURE.md`, `DATABASE.md`.
