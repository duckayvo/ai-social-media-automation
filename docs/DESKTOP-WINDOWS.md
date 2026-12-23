# AI Social Media Automation — Bản Windows (không cần VPS)

Bản này cài đặt trên máy Windows của anh, giống P-Care Auto: cửa sổ riêng,
biểu tượng khay hệ thống, dữ liệu nằm trên máy anh. Không thuê máy chủ,
không tên miền.

**Giới hạn thật, đọc trước:** máy tắt hoặc thoát hẳn app thì bài hẹn giờ
không đăng được — mở app lại hệ thống tự đăng bù và báo số bài quá hạn.
Đóng cửa sổ app (dấu X) chỉ thu xuống khay hệ thống, lịch đăng vẫn chạy.
Bản này dùng cho một máy, một tổ chức/thương hiệu. Đăng bài thật vẫn cần
Meta App cá nhân của anh (miễn phí, tạo một lần).

## 1. Cài đặt

1. Tải bộ cài `AI Social Media Automation_0.9.1_x64-setup.exe` từ trang
   Releases của kho GitHub `duckayvo/ai-social-media-automation`.
2. Bấm đúp chạy. Bộ cài chưa có chữ ký số nên Windows SmartScreen có thể
   hiện cảnh báo "Windows protected your PC": bấm **More info → Run anyway**
   (Thông tin thêm → Vẫn chạy). Đây là cảnh báo mặc định với phần mềm chưa
   mua chứng chỉ ký số, giống P-Care Auto.
3. Cài xong, mở app từ Desktop hoặc menu Start.

## 2. Thiết lập lần đầu

Màn hình đầu tiên yêu cầu tạo tài khoản quản trị: họ tên, tên thương hiệu,
email và mật khẩu anh tự đặt (ít nhất 10 ký tự, có chữ và số). Không có
mật khẩu mặc định. Các lần sau mở app chỉ cần đăng nhập.

## 3. Tạo Meta App cá nhân và nhập vào app

1. Vào developers.facebook.com bằng tài khoản Facebook của anh, **My Apps →
   Create App**, đặt tên "AI Social Media Automation", chọn mục đích
   **Manage everything on your Page** nếu màn hình hiện mục đó. App thuộc cá
   nhân anh, không gắn Hoa Anh hay JP Bùi Đặng.
2. Trong app vừa tạo: **Add Product → Facebook Login for Business → Set Up**.
3. Vào **Facebook Login for Business → Settings**, mục **Valid OAuth
   Redirect URIs**, dán nguyên văn địa chỉ này rồi lưu:

   ```
   http://localhost:47821/api/facebook/oauth/callback
   ```

4. Vào **App Settings → Basic**, chép **App ID**. App Secret bấm **Show**
   để xem — chỉ nhập vào app ở bước sau, không gửi qua chat cho bất kỳ ai.
5. Mở app AI Social Media Automation → **Cài đặt hệ thống** → nhập Meta App
   ID và App Secret → **Lưu cài đặt**. Secret lưu mã hoá trên máy anh và
   không hiển thị lại.
6. Vào **Quản lý Fanpage → Kết nối Fanpage**, đăng nhập Facebook và cấp
   quyền cho các Page anh quản lý. Chỉ Page anh có quyền tạo nội dung mới
   đăng bài được.

Lưu ý: app Meta ở chế độ Development chỉ tài khoản có vai trò trong app
(chính anh) kết nối được — đủ dùng cho Page của anh. Muốn người ngoài kết
nối Page của họ mới cần App Review.

## 4. Nhập khoá AI (nếu dùng tạo nội dung AI)

**Cài đặt hệ thống** → mục AI tạo nội dung → nhập khoá API của nhà cung cấp
AI (tương thích OpenAI) → Lưu. Không nhập thì app báo "Chưa cấu hình AI"
và không tạo nội dung giả; các chức năng khác vẫn dùng bình thường.

## 5. Dùng hằng ngày

- Soạn bài, chọn nhiều Fanpage, đăng ngay hoặc hẹn giờ trong **Quản lý bài
  viết** và **Lịch đăng bài**.
- Đóng cửa sổ: app thu xuống khay hệ thống (góc dưới phải màn hình), lịch
  đăng vẫn chạy. Bấm biểu tượng khay để mở lại.
- Chuột phải biểu tượng khay: **Mở ứng dụng**, **Tự khởi động cùng
  Windows** (bật để mở máy là app tự chạy nền, đăng bù bài quá hạn),
  **Thoát hẳn** (dừng cả lịch đăng).
- Tắt máy qua đêm: bài hẹn giờ sáng mở app sẽ tự đăng bù, app báo số bài
  quá hạn ở thanh thông báo trên cùng.

## 6. Sao lưu và cập nhật

- Thư mục dữ liệu hiện trong **Cài đặt hệ thống** (thường là
  `%APPDATA%\vn.duckayvo.ai-social-media-automation`). Sao lưu = thoát hẳn
  app rồi sao chép cả thư mục này. Khôi phục = chép đè lại đúng vị trí.
- Cập nhật tự động trong app (từ bản 0.9.1, giống P-Care Auto): **Cài đặt
  hệ thống → Kiểm tra bản cập nhật → Cập nhật ngay**. App tự tải bản mới từ
  kho GitHub chính thức, kiểm tra SHA-256 từng tệp, áp dụng và tự khởi động
  lại; dữ liệu, Fanpage đã kết nối và token giữ nguyên, không cần cài lại
  hay bấm Run workflow. Có nút **Quay lui** về bản trước; bản mới khởi động
  lỗi thì app tự quay lui. Chỉ khi đổi vỏ app/thư viện/cấu trúc dữ liệu mới
  cần cài bộ cài mới một lần — app sẽ báo rõ trường hợp đó.

## 7. Sự cố thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| SmartScreen chặn bộ cài | More info → Run anyway (bộ cài chưa ký số) |
| Mở app trắng/trống lâu | Đợi thêm vài giây lần đầu (tạo cơ sở dữ liệu); vẫn trắng thì thoát hẳn ở khay hệ thống rồi mở lại |
| Kết nối Fanpage lỗi redirect | Kiểm tra Redirect URI trong Meta App đúng nguyên văn `http://localhost:47821/api/facebook/oauth/callback` |
| Báo chưa cấu hình Meta App | Nhập App ID/Secret trong Cài đặt hệ thống rồi kết nối lại |
| Bài hẹn giờ không đăng | Máy có tắt/thoát hẳn app không; mở app để đăng bù, xem Nhật ký hoạt động |
| Token hết hạn | Quản lý Fanpage → Kết nối lại |
| Quên mật khẩu quản trị | Màn hình đăng nhập → **Quên mật khẩu / Đặt lại tài khoản quản trị** → lấy mã (app ghi mã 6 số vào tệp `ma-dat-lai-mat-khau.txt` trong thư mục dữ liệu trên chính máy này) → mở tệp, nhập mã + mật khẩu mới. Mã hết hạn 15 phút, dùng một lần. Ai mở được thư mục dữ liệu trên máy đều đặt lại được — đừng gửi mã cho người khác |
| Mở app báo chưa mở được dữ liệu | Thoát hẳn ở khay hệ thống rồi mở lại; vẫn lỗi thì bấm **Kiểm tra bản cập nhật** ngay trên màn hình lỗi để nhận bản sửa, hoặc cài đè bộ cài mới (dữ liệu giữ nguyên) |
| Chưa tạo tài khoản mà app đòi đăng nhập | Từ bản 0.9.2 app tự hiện màn hình thiết lập lần đầu khi chưa có tài khoản; bản cũ hơn hãy cập nhật hoặc cài đè bộ cài mới |
