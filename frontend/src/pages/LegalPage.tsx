// Phase 8 — trang công khai cho Meta App Review: /privacy, /terms,
// /data-deletion. CHỦ SỞ HỮU PHẢI ĐIỀN các chỗ [ĐIỀN: ...] bằng thông tin
// thật (tên chủ sở hữu/doanh nghiệp, email liên hệ, tên miền) trước khi nộp
// App Review. Không để nguyên placeholder khi nộp duyệt.
export type LegalKind = "privacy" | "terms" | "data-deletion";

const OWNER = "[ĐIỀN: tên chủ sở hữu / doanh nghiệp vận hành]";
const EMAIL = "[ĐIỀN: email liên hệ, ví dụ lienhe@ten-mien-cua-ban.vn]";
const DOMAIN = "[ĐIỀN: tên miền, ví dụ app.ten-mien-cua-ban.vn]";

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const code = new URLSearchParams(window.location.search).get("code");
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 text-slate-700 dark:text-slate-200">
      <p className="mb-6 text-sm"><a className="text-brand-600 underline" href="/">← Về trang chủ AI Social Media Automation</a></p>
      {kind === "privacy" && (
        <article className="space-y-4">
          <h1 className="text-2xl font-bold">Chính sách quyền riêng tư</h1>
          <p>Cập nhật lần cuối: [ĐIỀN: ngày/tháng/năm]. Đơn vị vận hành: {OWNER}. Liên hệ: {EMAIL}. Website: {DOMAIN}.</p>
          <h2 className="text-lg font-semibold">1. Dữ liệu chúng tôi thu thập</h2>
          <p>Khi bạn đăng ký: họ tên, email, tên tổ chức. Khi bạn kết nối Fanpage qua đăng nhập Facebook chính thức (OAuth): mã định danh tài khoản Facebook, danh sách Fanpage bạn quản lý, quyền bạn cấp cho ứng dụng và token truy cập Fanpage. Token được mã hoá khi lưu trên máy chủ và không bao giờ hiển thị ra giao diện. Nội dung bài viết, hình ảnh/video bạn tải lên và lịch đăng do bạn tạo.</p>
          <h2 className="text-lg font-semibold">2. Mục đích sử dụng</h2>
          <p>Chỉ để vận hành dịch vụ bạn yêu cầu: soạn nội dung, lên lịch và đăng bài lên Fanpage của bạn qua Meta Graph API chính thức, hiển thị số liệu hiệu quả bài viết. Chúng tôi không bán dữ liệu, không dùng dữ liệu Facebook cho quảng cáo, không đăng bài khi bạn chưa cấu hình/duyệt.</p>
          <h2 className="text-lg font-semibold">3. Chia sẻ dữ liệu</h2>
          <p>Dữ liệu chỉ gửi tới Meta (khi đăng bài/đồng bộ số liệu theo yêu cầu của bạn) và nhà cung cấp AI bạn cấu hình (khi bạn dùng tính năng sinh nội dung, chỉ gửi nội dung bạn nhập). Ngoài ra không chia sẻ cho bên thứ ba, trừ khi pháp luật yêu cầu.</p>
          <h2 className="text-lg font-semibold">4. Lưu trữ và bảo mật</h2>
          <p>Dữ liệu lưu trên máy chủ của {OWNER}, token mã hoá AES-256-GCM, truyền qua HTTPS, phân quyền theo vai trò và cách ly theo tổ chức.</p>
          <h2 className="text-lg font-semibold">5. Quyền của bạn</h2>
          <p>Bạn có thể ngắt kết nối Fanpage bất cứ lúc nào trong ứng dụng (token bị xoá), yêu cầu xoá dữ liệu theo trang <a className="text-brand-600 underline" href="/data-deletion">Xoá dữ liệu</a>, hoặc liên hệ {EMAIL}.</p>
        </article>
      )}
      {kind === "terms" && (
        <article className="space-y-4">
          <h1 className="text-2xl font-bold">Điều khoản sử dụng</h1>
          <p>Cập nhật lần cuối: [ĐIỀN: ngày/tháng/năm]. Đơn vị vận hành: {OWNER}. Liên hệ: {EMAIL}.</p>
          <h2 className="text-lg font-semibold">1. Dịch vụ</h2>
          <p>AI Social Media Automation hỗ trợ soạn nội dung, lên lịch và đăng bài lên Fanpage Facebook mà bạn có quyền quản lý, thông qua Meta Graph API chính thức.</p>
          <h2 className="text-lg font-semibold">2. Trách nhiệm của người dùng</h2>
          <p>Bạn chỉ kết nối Fanpage mình có quyền quản lý, chịu trách nhiệm về nội dung đăng tải, tuân thủ Điều khoản nền tảng Meta và pháp luật Việt Nam. Không dùng dịch vụ để spam, đăng nội dung vi phạm pháp luật hoặc xâm phạm quyền của người khác.</p>
          <h2 className="text-lg font-semibold">3. Nội dung do AI hỗ trợ</h2>
          <p>Nội dung AI sinh ra là bản nháp hỗ trợ; bạn phải kiểm tra tính chính xác (thông số, giá, cam kết) trước khi đăng. {OWNER} không chịu trách nhiệm về nội dung bạn phê duyệt đăng.</p>
          <h2 className="text-lg font-semibold">4. Giới hạn trách nhiệm</h2>
          <p>Dịch vụ phụ thuộc vào Meta Graph API và nhà cung cấp AI; gián đoạn từ các nền tảng này có thể làm chậm lịch đăng. Hệ thống ghi rõ trạng thái thất bại và không tự đăng lại khi kết quả không rõ để tránh trùng bài.</p>
          <h2 className="text-lg font-semibold">5. Chấm dứt</h2>
          <p>Bạn có thể ngừng sử dụng và yêu cầu xoá dữ liệu bất cứ lúc nào. {OWNER} có thể tạm dừng tài khoản vi phạm điều khoản này.</p>
        </article>
      )}
      {kind === "data-deletion" && (
        <article className="space-y-4">
          <h1 className="text-2xl font-bold">Xoá dữ liệu người dùng</h1>
          {code && (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">
              Yêu cầu xoá dữ liệu của bạn đã được ghi nhận. Mã xác nhận: <strong>{code}</strong>
            </p>
          )}
          <p>Đơn vị vận hành: {OWNER}. Liên hệ: {EMAIL}.</p>
          <h2 className="text-lg font-semibold">Cách yêu cầu xoá dữ liệu</h2>
          <ol className="list-decimal space-y-2 pl-5">
            <li>Trong ứng dụng: vào <strong>Quản lý Fanpage</strong> → <strong>Ngắt kết nối</strong> từng Fanpage. Token truy cập đã mã hoá bị xoá ngay.</li>
            <li>Trên Facebook: Cài đặt → Ứng dụng và trang web → chọn ứng dụng này → Gỡ. Meta sẽ gửi yêu cầu xoá dữ liệu tự động tới hệ thống của chúng tôi; tài khoản Facebook, Fanpage và token liên quan bị xoá khỏi cơ sở dữ liệu.</li>
            <li>Hoặc gửi email tới {EMAIL} với tiêu đề “Yêu cầu xoá dữ liệu”, kèm email đăng ký. Chúng tôi xử lý trong tối đa 30 ngày và phản hồi xác nhận.</li>
          </ol>
          <p>Dữ liệu bị xoá gồm: thông tin tài khoản, kết nối Fanpage và token, nội dung/ lịch đăng/ media bạn đã tạo. Nhật ký hệ thống tối thiểu có thể được giữ theo yêu cầu pháp luật nếu có.</p>
        </article>
      )}
      <footer className="mt-10 flex gap-4 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
        <a className="text-brand-600 underline" href="/privacy">Chính sách quyền riêng tư</a>
        <a className="text-brand-600 underline" href="/terms">Điều khoản sử dụng</a>
        <a className="text-brand-600 underline" href="/data-deletion">Xoá dữ liệu</a>
      </footer>
    </main>
  );
}
