# Hướng dẫn kiểm thử thủ công — AI Social Media Automation

Dùng cho người kiểm thử không cần đọc code. Mỗi mục ghi: thao tác → kết quả đúng phải thấy. Thấy khác là ghi lại màn hình + thời gian + tài khoản đang dùng.

## 0. Chuẩn bị

- Chạy hệ thống theo `DEPLOYMENT.md` (Docker Compose hoặc backend + frontend + worker + PostgreSQL + Redis).
- Tạo 2 tài khoản thuộc **2 tổ chức khác nhau** (A và B) để test cách ly; trong tổ chức A tạo thêm người dùng vai trò Viewer và Content Creator nếu đã có chức năng mời (chưa có thì test bằng API theo mục 5).
- Chế độ hiển thị trên banner phải đúng môi trường đang chạy (Demo/Development/Production), không được hiện Production khi chưa qua App Review.

## 1. Giao diện & điều hướng

1. Mở trang chủ → thấy đủ 10 mục: Tổng quan, Quản lý Fanpage, Tạo nội dung AI, Quản lý bài viết, Lịch đăng bài, Kho hình ảnh và video, Chiến dịch nội dung, Phân tích hiệu quả, Nhật ký hoạt động, Cài đặt hệ thống.
2. Bấm lần lượt từng mục → không trắng trang, không lỗi đỏ; mục chưa có dữ liệu hiện trạng thái trống tiếng Việt.
3. Bật/tắt giao diện tối → chữ vẫn đọc rõ, không mất nút.
4. Thu nhỏ trình duyệt cỡ điện thoại (hoặc mở trên điện thoại) → menu dùng được, bảng cuộn ngang được, nút bấm không chồng nhau.
5. Đăng ký mật khẩu 8 ký tự → bị từ chối, báo cần ít nhất 10 ký tự gồm chữ và số. Đăng ký đúng → đăng nhập được. Đăng nhập sai 5 lần liên tiếp → lần tiếp theo bị khoá tạm, báo thời gian chờ.

## 2. Fanpage (cần Meta App)

1. Chưa nhập `META_APP_ID`/`META_APP_SECRET` vào `.env` → màn hình Fanpage báo "Chưa cấu hình Meta App", không hiện Page giả nào.
2. Đã cấu hình → bấm Kết nối Fanpage → sang trang đăng nhập chính thức của Facebook, xin đúng các quyền Page. Hủy cấp quyền → quay về hệ thống, báo đã hủy, không có Page nào được thêm.
3. Cấp quyền → thấy danh sách Page mình quản lý (tên, ảnh, Page ID, trạng thái). Page mình chỉ có quyền xem (không có quyền tạo nội dung) phải hiện "Thiếu quyền truy cập".
4. Bấm Kiểm tra lại → trạng thái cập nhật. Ngắt kết nối một Page → Page chuyển "Chưa kết nối"; kết nối lại được.
5. Tài khoản tổ chức B đăng nhập → không thấy Page của tổ chức A.

## 3. Nội dung, media, AI

1. Soạn bài chọn 2 Fanpage, nội dung chung → xem trước hiện đúng cho từng Page. Bật tuỳ biến cho 1 Page, sửa nội dung riêng → xem trước của Page đó đổi, Page còn lại giữ nguyên.
2. Lưu nháp → bài ở trạng thái Bản nháp; đặt giờ dự kiến → "Đã lên kế hoạch — chưa đăng". Nhân bản, sửa, xoá nháp đều hoạt động; tìm kiếm/lọc theo nhóm nội dung đúng.
3. Tải ảnh jpg/png thật → vào kho media, xem trước được. Đổi tên file `.exe` thành `.png` rồi tải → bị từ chối. Tải ảnh quá 10 MB → bị từ chối kèm dung lượng tối đa. Tải video mp4 → xem được trong kho.
4. Chưa có `AI_API_KEY` → bấm sinh nội dung báo "Chưa cấu hình AI", không có caption giả. Có khoá → sinh 1–5 biến thể tiếng Việt kèm hashtag/CTA; kiểm tra AI không bịa giá/chứng nhận ngoài thông tin đã nhập; sửa được trước khi lưu thành nháp.
5. Dán nội dung chứa cụm "cam kết 100%" vào kiểm tra claim → có cảnh báo. Gợi ý lịch tuần/tháng → lưu từng mục thành nháp được.

## 4. Lịch đăng & đăng bài (cần Meta App + Fanpage test)

> Chỉ test đăng thật trên **Fanpage test** do mình sở hữu, trong Development Mode với tài khoản có vai trò trong Meta App. Không test trên Page khách hàng thật.

1. Soạn bài chữ, bấm Đăng ngay, xác nhận danh sách Fanpage đích → bài xuất hiện thật trên Fanpage test; hệ thống hiện "Đã đăng thành công" kèm link/mã bài. Mở link kiểm chứng.
2. Đăng bài 1 ảnh, album nhiều ảnh, video ngắn → đều lên đúng Fanpage, đúng nội dung từng Page nếu có tuỳ biến.
3. Hẹn giờ sau 5 phút, đóng trình duyệt → đến giờ bài vẫn tự đăng (worker máy chủ). Đổi giờ một lịch, hủy một lịch → lịch đã hủy không đăng.
4. Tạo lịch lặp hằng ngày → thấy các lượt tiếp theo trên lịch ngày/tuần/tháng. Tạm dừng chiến dịch → các bài của chiến dịch không đăng cho đến khi tiếp tục.
5. Ngắt kết nối Page rồi tới giờ đăng → bài báo Đăng thất bại/Cần xác thực lại kèm lý do tiếng Việt, không báo thành công. Kết nối lại, bấm thử lại → đăng được, không trùng bài.
6. Viewer đăng nhập → không thấy/không bấm được Đăng ngay; Content Creator lên lịch được nhưng không đăng ngay được.

## 5. Phân tích, thông báo, nhật ký

1. Sau khi có bài đã đăng thật → Phân tích hiệu quả hiện số bài, tỉ lệ thành công; bấm Đồng bộ số liệu → cảm xúc/bình luận/chia sẻ hiện số thật. Chỉ số chưa có quyền hiện "Chưa có dữ liệu — thiếu quyền/kết nối", không hiện 0 giả.
2. Lọc khoảng ngày, xem so sánh Fanpage/nhóm nội dung, xuất CSV mở bằng Excel → tiếng Việt đúng, số khớp màn hình.
3. Chuông thông báo có mục đăng thành công/thất bại; đánh dấu đã đọc → số chưa đọc giảm.
4. Nhật ký hoạt động ghi đúng người dùng, Fanpage, hành động, kết quả; tổ chức B không thấy nhật ký tổ chức A.

## 6. Bảo mật (kiểm tra nhanh)

1. Đăng xuất, dán thẳng địa chỉ các màn hình/API → bị yêu cầu đăng nhập (401), không lộ dữ liệu.
2. Lấy ID bài viết/media của tổ chức A, dùng tài khoản B gọi xem/sửa/xoá → 404/không thấy, không sửa được.
3. Tải file `.svg`, `.html`, script đổi tên `.png` → đều bị từ chối.
4. Nhập nội dung bài chứa `<script>alert(1)</script>` rồi xem lại → hiện dạng chữ, không bật hộp thoại.
5. Kiểm tra không nơi nào trên giao diện hiện token Fanpage, App Secret hay khoá AI.

## 7. Chế độ test (mock Meta) và test production có kiểm soát

- **Chế độ test tự động:** chạy `npm test` trong `backend/` — toàn bộ gọi Meta/AI đều là mock ghi nhãn rõ trong file test, **không thể đăng lên Facebook thật** vì không dùng token/mạng thật. Kết quả đúng: mọi test đạt (Phase 7: 138/138).
- **Test production có kiểm soát:** chỉ sau khi có Meta App cá nhân + Fanpage test + `.env` đầy đủ trên máy chủ/VPS HTTPS: làm lần lượt mục 2 → 4 → 5 ở trên, mỗi loại bài (chữ/ảnh/album/video) đăng 1 lần trên Fanpage test, đối chiếu mã bài hệ thống lưu với bài thật trên Facebook, thử 1 lịch hẹn giờ và 1 lần token hết hạn/ngắt kết nối. Chỉ khi các bước này đạt và App Review xong cho người dùng ngoài app mới được coi là sẵn sàng production.
