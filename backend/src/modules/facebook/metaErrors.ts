import type { PageStatusKey } from "./pageStatus.js";

// Maps Meta Graph API errors to an honest Page status + Vietnamese message.
// The raw Meta message/code are kept for logs/audit; tokens are never included.
export class MetaApiError extends Error {
  readonly code: number | null;
  readonly subcode: number | null;
  readonly httpStatus: number;
  readonly status: PageStatusKey;
  readonly messageVi: string;
  constructor(input: { code?: number | null; subcode?: number | null; httpStatus?: number; rawMessage?: string }) {
    const mapped = mapMetaErrorCode(input.code ?? null);
    super(input.rawMessage ?? mapped.messageVi);
    this.name = "MetaApiError";
    this.code = input.code ?? null;
    this.subcode = input.subcode ?? null;
    this.httpStatus = input.httpStatus ?? 502;
    this.status = mapped.status;
    this.messageVi = mapped.messageVi;
  }
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80004, 80001, 80002, 80003, 80005, 80006, 80008, 80009, 80014]);

export function mapMetaErrorCode(code: number | null): { status: PageStatusKey; messageVi: string } {
  if (code === 190) {
    return {
      status: "TOKEN_EXPIRED",
      messageVi: "Token Facebook đã hết hạn hoặc bị thu hồi (lỗi Meta 190). Vui lòng kết nối lại Fanpage.",
    };
  }
  if (code === 200 || code === 10 || code === 803 || code === 294) {
    return {
      status: "MISSING_PERMISSION",
      messageVi:
        "Thiếu quyền truy cập Fanpage (lỗi Meta " + code + "). Kiểm tra quyền pages_manage_posts đã được cấp/duyệt và vai trò của bạn trên Fanpage (cần CREATE_CONTENT), rồi kết nối lại.",
    };
  }
  if (code !== null && RATE_LIMIT_CODES.has(code)) {
    return {
      status: "CONNECTION_ERROR",
      messageVi: "Meta đang giới hạn tần suất gọi API (lỗi Meta " + code + "). Vui lòng thử lại sau ít phút.",
    };
  }
  if (code === 100) {
    return {
      status: "CONNECTION_ERROR",
      messageVi: "Meta từ chối yêu cầu do tham số không hợp lệ (lỗi Meta 100). Kiểm tra lại cấu hình Meta App và Redirect URI.",
    };
  }
  return {
    status: "CONNECTION_ERROR",
    messageVi: "Không kết nối được tới Meta" + (code !== null ? " (lỗi Meta " + code + ")" : "") + ". Vui lòng thử lại sau.",
  };
}

/** Returns a MetaApiError when the Graph response body carries an error, else null. */
export function metaErrorFromBody(body: unknown, httpStatus: number): MetaApiError | null {
  const err = (body as { error?: { message?: string; code?: number; error_subcode?: number } } | null)?.error;
  if (!err) return null;
  return new MetaApiError({
    code: typeof err.code === "number" ? err.code : null,
    subcode: typeof err.error_subcode === "number" ? err.error_subcode : null,
    httpStatus,
    rawMessage: err.message,
  });
}
