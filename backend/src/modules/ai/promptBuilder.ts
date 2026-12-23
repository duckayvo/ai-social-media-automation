// Phase 4 — prompt construction (pure, unit-tested).
// Hard rule: the model may ONLY use facts the user supplied (brand profile +
// generation form). It must never invent specs, certifications, prices,
// discounts, reviews or medical claims.
import { categoryLabelVi } from "../posts/postValidation.js";
import { toneLabelVi, type NormalizedGenerateInput } from "./aiValidation.js";

export interface BrandProfileFacts {
  brandName: string;
  industry?: string | null;
  targetCustomers?: string | null;
  positioning?: string | null;
  toneOfVoice?: string | null;
  productInfo?: string | null;
  forbiddenExpressions?: string | null;
  preferredExpressions?: string | null;
  contactInfo?: string | null;
  website?: string | null;
  defaultHashtags?: string[] | null;
  defaultCta?: string | null;
}

export const NO_INVENTION_RULES = [
  "CHỈ dùng thông tin được cung cấp trong phần DỮ LIỆU NGƯỜI DÙNG CUNG CẤP bên dưới. Không tự thêm bất kỳ dữ kiện nào ngoài phần đó.",
  "TUYỆT ĐỐI KHÔNG bịa: thông số kỹ thuật, thành phần, công dụng, chứng nhận, giấy phép, số công bố, giá bán, giá khuyến mãi, mức giảm giá, quà tặng, số lượng khách hàng, đánh giá/feedback của khách, giải thưởng, năm thành lập, số năm kinh nghiệm.",
  "Không khẳng định y tế/chữa bệnh (chữa khỏi, trị dứt điểm, đặc trị, phòng chống bệnh...) và không cam kết kết quả tuyệt đối (cam kết 100%, chắc chắn hiệu quả...).",
  "Không dùng khẳng định tuyệt đối như \"số 1\", \"tốt nhất\", \"duy nhất\", \"hàng đầu\" trừ khi dữ kiện đó nằm nguyên văn trong thông tin người dùng cung cấp.",
  "Nếu thiếu thông tin (ví dụ giá, liên hệ), hãy bỏ qua chi tiết đó thay vì tự nghĩ ra. Không chèn số điện thoại/địa chỉ/website nào ngoài thông tin được cung cấp.",
  "Viết bằng tiếng Việt tự nhiên, phù hợp đăng Facebook. Không chèn ghi chú giải thích ngoài nội dung bài.",
].join("\n- ");

export function buildPrompt(
  input: NormalizedGenerateInput,
  profile: BrandProfileFacts | null,
  pageName: string | null,
): { system: string; user: string } {
  const system = [
    "Bạn là trợ lý viết nội dung Facebook tiếng Việt cho doanh nghiệp Việt Nam.",
    "Quy tắc bắt buộc:",
    "- " + NO_INVENTION_RULES,
    profile?.forbiddenExpressions
      ? "- Không dùng các từ/cụm từ sau: " + profile.forbiddenExpressions
      : null,
    "Chỉ trả về JSON hợp lệ đúng định dạng yêu cầu, không kèm markdown, không kèm lời giải thích.",
  ].filter(Boolean).join("\n");

  const facts: string[] = [];
  if (pageName) facts.push("Tên Fanpage: " + pageName);
  if (profile) {
    facts.push("Thương hiệu: " + profile.brandName);
    if (profile.industry) facts.push("Ngành hàng: " + profile.industry);
    if (profile.targetCustomers) facts.push("Khách hàng mục tiêu: " + profile.targetCustomers);
    if (profile.positioning) facts.push("Định vị: " + profile.positioning);
    if (profile.toneOfVoice) facts.push("Giọng điệu thương hiệu: " + profile.toneOfVoice);
    if (profile.productInfo) facts.push("Thông tin sản phẩm/dịch vụ (người dùng cung cấp):\n" + profile.productInfo);
    if (profile.preferredExpressions) facts.push("Từ/cụm từ nên dùng: " + profile.preferredExpressions);
    if (profile.contactInfo) facts.push("Thông tin liên hệ (chỉ dùng nguyên văn nếu cần): " + profile.contactInfo);
    if (profile.website) facts.push("Website (chỉ dùng nguyên văn nếu cần): " + profile.website);
  }
  facts.push("Chủ đề bài viết: " + input.topic);
  if (input.productInfo) {
    facts.push("Thông tin sản phẩm/chủ đề cho bài này (người dùng cung cấp):\n" + input.productInfo);
  }

  const hashtags = input.hashtagPreference.length
    ? input.hashtagPreference
    : profile?.defaultHashtags ?? [];
  const cta = input.ctaPreference ?? profile?.defaultCta ?? null;

  const user = [
    "=== DỮ LIỆU NGƯỜI DÙNG CUNG CẤP (nguồn sự thật duy nhất) ===",
    facts.join("\n"),
    "=== YÊU CẦU ===",
    "- Nhóm nội dung: " + (categoryLabelVi(input.category) ?? input.category),
    "- Giọng điệu: " + (toneLabelVi(input.tone) ?? profile?.toneOfVoice ?? "thân thiện, gần gũi"),
    "- Số biến thể: " + input.variantCount + " biến thể khác nhau rõ rệt về cách mở đầu và cấu trúc.",
    cta ? "- CTA mong muốn (dùng nguyên văn hoặc gần nguyên văn): " + cta : "- CTA: một câu kêu gọi hành động ngắn, không hứa hẹn điều chưa được cung cấp.",
    hashtags.length
      ? "- Hashtag ưu tiên (chỉ dùng các hashtag này, tối đa thêm 2 hashtag chung về chủ đề): " + hashtags.join(" ")
      : "- Hashtag: 3–5 hashtag tiếng Việt không dấu liên quan trực tiếp tới chủ đề, không chứa khẳng định tuyệt đối.",
    input.extraInstructions ? "- Yêu cầu bổ sung của người dùng: " + input.extraInstructions : null,
    "- Mỗi caption dài khoảng 80–220 từ, có thể dùng emoji vừa phải ở đầu dòng/tiêu đề.",
    "=== ĐỊNH DẠNG TRẢ VỀ (JSON duy nhất) ===",
    '{"variants":[{"caption":"...","hashtags":["#..."],"cta":"..."}]}',
  ].filter(Boolean).join("\n");

  return { system, user };
}
