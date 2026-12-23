// Phase 4 — deterministic claim checker (pure, unit-tested).
// Flags risky marketing claims for human review. It only WARNS in Vietnamese;
// it never silently rewrites text and never declares text "safe".
export interface ClaimWarning {
  type: string;
  labelVi: string;
  excerpt: string;
  messageVi: string;
}

interface ClaimRule {
  type: string;
  labelVi: string;
  pattern: RegExp;
  messageVi: string;
}

const RULES: ClaimRule[] = [
  {
    type: "superlative",
    labelVi: "Khẳng định tuyệt đối / số một",
    pattern: /(số\s*1|#\s*1|top\s*1|tốt nhất|duy nhất|hàng đầu|rẻ nhất|chất lượng nhất|bán chạy nhất|uy tín nhất|hiệu quả nhất)/i,
    messageVi: "Khẳng định \"nhất/số 1\" cần bằng chứng kiểm chứng được; nếu không có số liệu thật do bạn cung cấp, hãy bỏ hoặc viết lại thận trọng hơn.",
  },
  {
    type: "guarantee",
    labelVi: "Cam kết kết quả tuyệt đối",
    pattern: /(cam kết\s*100\s*%|đảm bảo\s*100\s*%|hiệu quả\s*100\s*%|chắc chắn\s+(khỏi|hiệu quả|thành công|đẹp|giảm)|không hiệu quả hoàn tiền|bảo hành trọn đời)/i,
    messageVi: "Cam kết kết quả tuyệt đối dễ gây hiểu lầm và có thể vi phạm chính sách quảng cáo; chỉ giữ khi bạn có chính sách thật và văn bản chứng minh.",
  },
  {
    type: "medical",
    labelVi: "Khẳng định y tế / chữa bệnh",
    pattern: /(chữa khỏi|trị dứt điểm|đặc trị|khỏi bệnh|thần dược|không tác dụng phụ|giảm cân thần tốc|trị mụn tận gốc|phòng chống đột quỵ|ngăn ngừa ung thư)/i,
    messageVi: "Khẳng định chữa/trị bệnh cần giấy phép và bằng chứng y tế; mỹ phẩm/thực phẩm chức năng không được quảng cáo như thuốc chữa bệnh.",
  },
  {
    type: "discount_price",
    labelVi: "Giá / khuyến mãi cần kiểm chứng",
    pattern: /(giảm\s*(giá\s*)?\d{1,3}\s*%|giảm tới\s*\d|chỉ còn\s*[\d.,]+\s*(đ|vnđ|k\b|nghìn|triệu)|giá chỉ\s*[\d.,]+|mua\s*1\s*tặng\s*1|miễn phí\s*100\s*%|sale\s*\d{1,3}\s*%|ưu đãi\s*\d{1,3}\s*%)/i,
    messageVi: "Giá/khuyến mãi phải khớp thông tin thật bạn cung cấp và còn hiệu lực; AI không được tự bịa giá hay mức giảm — hãy đối chiếu trước khi đăng.",
  },
  {
    type: "fake_review",
    labelVi: "Số lượng đánh giá / khách hàng cần kiểm chứng",
    pattern: /([\d.,]+\+?\s*(khách hàng|người|khách)\s*(đã mua|tin dùng|đánh giá|hài lòng)|[\d.,]+\+\s*đã mua|đánh giá\s*5\s*sao|5\s*sao\s*từ|hàng nghìn khách|hàng ngàn khách|feedback thật 100\s*%)/i,
    messageVi: "Số lượng khách hàng/đánh giá/feedback phải là số liệu thật bạn cung cấp; không dùng số bịa để tạo niềm tin.",
  },
  {
    type: "certification",
    labelVi: "Chứng nhận / cấp phép cần kiểm chứng",
    pattern: /(được\s*(bộ y tế|fda|cục an toàn thực phẩm)\s*(cấp phép|chứng nhận|kiểm định)|chứng nhận\s*(iso|gmp|haccp|fda)|đạt chuẩn\s*(iso|gmp|fda)|số công bố|giấy phép số)/i,
    messageVi: "Chứng nhận/cấp phép/số công bố phải khớp giấy tờ thật của sản phẩm; không để AI tự thêm chứng nhận chưa được cung cấp.",
  },
  {
    type: "false_scarcity",
    labelVi: "Khan hiếm / thúc ép cần kiểm chứng",
    pattern: /(chỉ còn\s*\d+\s*(suất|sản phẩm|chiếc|hộp)|sắp hết hàng|duy nhất hôm nay|chỉ hôm nay|hết hạn trong\s*\d+\s*giờ)/i,
    messageVi: "Thông tin khan hiếm/thời hạn phải đúng thực tế tồn kho và chương trình; tránh thúc ép gây hiểu lầm.",
  },
];

function excerptAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 25);
  const end = Math.min(text.length, index + length + 25);
  return (start > 0 ? "…" : "") + text.slice(start, end).replace(/\s+/g, " ").trim() + (end < text.length ? "…" : "");
}

/**
 * Check text for risky claims. `forbiddenExpressions` (from the brand profile,
 * user-supplied, separated by lines/commas/semicolons) are flagged too.
 */
export function checkClaims(text: string, forbiddenExpressions?: string | null): ClaimWarning[] {
  const warnings: ClaimWarning[] = [];
  const source = typeof text === "string" ? text : "";
  if (!source.trim()) return warnings;
  for (const rule of RULES) {
    const global = new RegExp(rule.pattern.source, "gi");
    let match: RegExpExecArray | null;
    let count = 0;
    while ((match = global.exec(source)) !== null && count < 3) {
      warnings.push({
        type: rule.type,
        labelVi: rule.labelVi,
        excerpt: excerptAround(source, match.index, match[0].length),
        messageVi: rule.messageVi,
      });
      count += 1;
      if (match.index === global.lastIndex) global.lastIndex += 1;
    }
  }
  const forbidden = (forbiddenExpressions ?? "")
    .split(/[\n,;]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
  const lower = source.toLocaleLowerCase("vi-VN");
  for (const word of forbidden) {
    const idx = lower.indexOf(word.toLocaleLowerCase("vi-VN"));
    if (idx >= 0) {
      warnings.push({
        type: "forbidden_expression",
        labelVi: "Từ/cụm từ bị cấm trong hồ sơ thương hiệu",
        excerpt: excerptAround(source, idx, word.length),
        messageVi: "Nội dung chứa \"" + word + "\" — cụm từ bạn đã liệt kê là không được dùng cho thương hiệu này.",
      });
    }
  }
  return warnings;
}
