// Phase 4 tests — AI config, claim checker, prompt rules, variant parsing,
// brand profiles, generation, calendar suggestions, RBAC, org isolation.
// MOCK AI PROVIDER IS USED ONLY IN THIS TEST FILE (injected fetchFn);
// production code always calls the real provider from AI_API_KEY in .env.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getAiConfig, aiStatus, AI_NOT_CONFIGURED_MESSAGE } from "../src/modules/ai/aiConfig.ts";
import { checkClaims } from "../src/modules/ai/claimChecker.ts";
import {
  validateBrandProfileInput, validateGenerateInput, validateCalendarInput,
  normalizeHashtags,
} from "../src/modules/ai/aiValidation.ts";
import { buildPrompt, NO_INVENTION_RULES } from "../src/modules/ai/promptBuilder.ts";
import { parseVariants, callAiProvider, AiProviderError } from "../src/modules/ai/aiProvider.ts";
import { buildCalendarSuggestions, todayInHoChiMinh } from "../src/modules/ai/calendarSuggestions.ts";
import {
  createBrandProfile, listBrandProfiles, generateContent, deleteBrandProfile,
} from "../src/modules/ai/ai.service.ts";
import { hasPermission } from "../src/utils/rbac.ts";

// ---------- AI config ----------
test("chưa có AI_API_KEY thì chưa cấu hình, thông báo tiếng Việt trung thực", () => {
  assert.equal(getAiConfig({}), null);
  assert.equal(getAiConfig({ AI_API_KEY: "CHANGE_ME" }), null);
  const status = aiStatus({});
  assert.equal(status.configured, false);
  assert.match(status.message, /Chưa cấu hình AI/);
  assert.match(AI_NOT_CONFIGURED_MESSAGE, /không gửi qua chat/);
});
test("có key thì dùng mặc định OpenAI-compatible, status không lộ key", () => {
  const config = getAiConfig({ AI_API_KEY: "sk-test-secret-value" });
  assert.equal(config.baseUrl, "https://api.openai.com/v1");
  assert.equal(config.model, "gpt-4o-mini");
  const status = aiStatus({ AI_API_KEY: "sk-test-secret-value", AI_MODEL: "model-x" });
  assert.equal(status.configured, true);
  assert.equal(status.model, "model-x");
  assert.ok(!JSON.stringify(status).includes("sk-test-secret-value"));
  const custom = getAiConfig({ AI_API_KEY: "k", AI_BASE_URL: "https://example.com/v1/", AI_TIMEOUT_MS: "999999" });
  assert.equal(custom.baseUrl, "https://example.com/v1");
  assert.equal(custom.timeoutMs, 180000);
});

// ---------- Claim checker ----------
test("claim checker bắt khẳng định số 1 / tốt nhất / duy nhất", () => {
  const w = checkClaims("Sản phẩm số 1 Việt Nam, tốt nhất thị trường, công thức duy nhất");
  assert.ok(w.filter((x) => x.type === "superlative").length >= 3);
  assert.match(w[0].messageVi, /bằng chứng/);
});
test("claim checker bắt cam kết 100% và chắc chắn khỏi", () => {
  const w = checkClaims("Cam kết 100% hiệu quả, chắc chắn khỏi sau 7 ngày");
  assert.ok(w.some((x) => x.type === "guarantee"));
  assert.ok(w.some((x) => x.type === "medical") || w.some((x) => x.type === "guarantee"));
});
test("claim checker bắt khẳng định y tế chữa bệnh", () => {
  const w = checkClaims("Đặc trị mụn, chữa khỏi dứt điểm, không tác dụng phụ");
  assert.ok(w.some((x) => x.type === "medical"));
});
test("claim checker bắt giá/khuyến mãi và feedback số lượng", () => {
  const w = checkClaims("Giảm 50% chỉ còn 199.000đ, 1000+ đã mua, 5000 khách hàng tin dùng, đánh giá 5 sao");
  assert.ok(w.some((x) => x.type === "discount_price"));
  assert.ok(w.some((x) => x.type === "fake_review"));
});
test("claim checker bắt chứng nhận và từ cấm của thương hiệu", () => {
  const w = checkClaims("Được Bộ Y tế cấp phép, đạt chuẩn ISO. Hàng xách tay giá rẻ", "xách tay");
  assert.ok(w.some((x) => x.type === "certification"));
  assert.ok(w.some((x) => x.type === "forbidden_expression"));
});
test("nội dung bình thường không bị cảnh báo oan; checker không sửa văn bản", () => {
  const text = "Chào buổi sáng! Hôm nay shop chia sẻ cách chăm sóc da cơ bản tại nhà.";
  assert.deepEqual(checkClaims(text), []);
  assert.deepEqual(checkClaims(""), []);
});

// ---------- Validation ----------
test("hồ sơ thương hiệu hợp lệ + hashtag chuẩn hoá; thiếu tên bị chặn", () => {
  const p = validateBrandProfileInput({
    brandName: "Thương hiệu A", defaultHashtags: "chamsocda, #DuongAm",
    defaultCta: "Nhắn tin cho shop", isOrgDefault: true,
  });
  assert.deepEqual(p.defaultHashtags, ["#chamsocda", "#DuongAm"]);
  assert.equal(p.language, "vi");
  assert.throws(() => validateBrandProfileInput({}), /tên thương hiệu/);
  assert.throws(
    () => validateBrandProfileInput({ brandName: "A", isOrgDefault: true, facebookPageId: "p1" }),
    /không gắn với một Fanpage/,
  );
  assert.throws(() => validateBrandProfileInput({ brandName: "A", website: "javascript:x" }), /http\/https/);
  assert.deepEqual(normalizeHashtags(["#a", "a", "b c"]), ["#a", "#bc"]);
});
test("yêu cầu sinh nội dung: nhóm phải thuộc 12 nhóm, biến thể 1-5, cần chủ đề", () => {
  const ok = validateGenerateInput({ category: "sales", topic: "Giới thiệu kem dưỡng", variantCount: 3 });
  assert.equal(ok.variantCount, 3);
  assert.throws(() => validateGenerateInput({ category: "sai", topic: "x" }), /12 nhóm/);
  assert.throws(() => validateGenerateInput({ category: "sales" }), /chủ đề/);
  assert.throws(() => validateGenerateInput({ category: "sales", topic: "x", variantCount: 9 }), /1 đến 5/);
  assert.throws(() => validateGenerateInput({ category: "sales", topic: "x", tone: "sai" }), /Giọng điệu/);
});

// ---------- Prompt ----------
test("prompt chứa luật không bịa và chỉ chứa dữ kiện người dùng cung cấp", () => {
  const input = validateGenerateInput({
    category: "product_intro", topic: "Kem dưỡng ẩm 50ml",
    productInfo: "Dung tích 50ml, dùng buổi tối.", variantCount: 2, tone: "than_thien",
  });
  const profile = {
    brandName: "Thương hiệu A", productInfo: "Sản phẩm do người dùng mô tả.",
    forbiddenExpressions: "thần thánh", defaultHashtags: ["#ThuongHieuA"], defaultCta: "Inbox shop",
  };
  const prompt = buildPrompt(input, profile, "Fanpage A");
  assert.match(prompt.system, /KHÔNG bịa/);
  assert.match(prompt.system, /chứng nhận/);
  assert.match(prompt.system, /thần thánh/);
  assert.ok(NO_INVENTION_RULES.includes("feedback"));
  assert.match(prompt.user, /Dung tích 50ml/);
  assert.match(prompt.user, /Giới thiệu sản phẩm/);
  assert.match(prompt.user, /#ThuongHieuA/);
  assert.match(prompt.user, /Inbox shop/);
  assert.ok(!prompt.user.includes("199.000")); // không tự chèn giá
});

// ---------- Variant parsing + provider errors (MOCK fetch, tests only) ----------
test("parse biến thể từ JSON, bỏ rào markdown, giới hạn số lượng", () => {
  const raw = "```json\n" + JSON.stringify({ variants: [
    { caption: "Caption 1", hashtags: ["chamsocda", "#DuongAm"], cta: "Inbox ngay" },
    { caption: "Caption 2", hashtags: [], cta: null },
    { caption: "Caption 3 thừa", hashtags: [], cta: null },
  ] }) + "\n```";
  const variants = parseVariants(raw, 2);
  assert.equal(variants.length, 2);
  assert.deepEqual(variants[0].hashtags, ["#chamsocda", "#DuongAm"]);
  assert.equal(variants[0].cta, "Inbox ngay");
});
test("AI trả rác/trống thì lỗi trung thực, không bịa biến thể", () => {
  assert.throws(() => parseVariants("", 3), AiProviderError);
  assert.throws(() => parseVariants("xin chào không phải json", 3), /không đọc được/);
  assert.throws(() => parseVariants('{"variants":[]}', 3), /không trả về/);
});
test("provider lỗi 401/429 được dịch tiếng Việt, không lộ key", async () => {
  const config = { apiKey: "sk-secret-xyz", baseUrl: "https://example.com/v1", model: "m", timeoutMs: 5000 };
  const mock401 = async () => new Response("unauthorized sk-secret-xyz", { status: 401 });
  await assert.rejects(
    () => callAiProvider(config, { system: "s", user: "u" }, mock401),
    (err) => err instanceof AiProviderError && /không hợp lệ/.test(err.message) && !err.message.includes("sk-secret-xyz"),
  );
  const mock429 = async () => new Response("rate", { status: 429 });
  await assert.rejects(
    () => callAiProvider(config, { system: "s", user: "u" }, mock429),
    (err) => err.status === 429 && /rate limit/.test(err.message),
  );
});

// ---------- Calendar suggestions ----------
test("gợi ý tuần: 3 bài/tuần luân phiên nhóm, múi giờ VN, chỉ là gợi ý", () => {
  const input = validateCalendarInput({ period: "week", startDate: "2026-12-21", postsPerWeek: 3 });
  const result = buildCalendarSuggestions(input, { brandName: "A", productInfo: "Kem dưỡng 50ml" });
  assert.equal(result.timezone, "Asia/Ho_Chi_Minh");
  assert.equal(result.suggestions.length, 3); // Mon/Wed/Fri from Mon 21/12/2026
  assert.equal(result.suggestions[0].date, "2026-12-21");
  assert.equal(result.suggestions[0].weekdayVi, "Thứ hai");
  assert.notEqual(result.suggestions[0].category, result.suggestions[1].category);
  assert.match(result.suggestions[0].topicPlaceholder, /Kem dưỡng 50ml/);
  assert.match(result.noteVi, /không phải lịch đăng tự động/);
});
test("gợi ý tháng phủ tới cuối tháng; ngày mặc định theo giờ Việt Nam", () => {
  const input = validateCalendarInput({ period: "month", startDate: "2026-12-01", postsPerWeek: 7 });
  const result = buildCalendarSuggestions(input, null);
  assert.equal(result.endDate, "2026-12-31");
  assert.equal(result.suggestions.length, 31);
  assert.match(result.suggestions[0].topicPlaceholder, /điền chủ đề/);
  assert.match(todayInHoChiMinh(new Date("2026-12-22T18:00:00Z")), /^2026-12-23$/); // 01:00 VN hôm sau
  assert.throws(() => validateCalendarInput({ period: "year" }), /tuần.*tháng/);
  assert.throws(() => validateCalendarInput({ postsPerWeek: 8 }), /1 đến 7/);
});

// ---------- RBAC ----------
test("RBAC AI: Viewer chỉ xem, Creator sinh được nhưng không cấu hình hồ sơ", () => {
  assert.equal(hasPermission("VIEWER", "ai:view"), true);
  assert.equal(hasPermission("VIEWER", "ai:generate"), false);
  assert.equal(hasPermission("VIEWER", "ai:configure"), false);
  assert.equal(hasPermission("CONTENT_CREATOR", "ai:generate"), true);
  assert.equal(hasPermission("CONTENT_CREATOR", "ai:configure"), false);
  assert.equal(hasPermission("MARKETING_MANAGER", "ai:configure"), true);
  assert.equal(hasPermission("ADMIN", "ai:generate"), true);
});

// ---------- Service with fake DB (mock provider fetch, tests only) ----------
function fakeDb() {
  const profiles = [];
  const history = [];
  const audits = [];
  const pages = [
    { id: "page-1", organizationId: "org-1", name: "Fanpage A", deletedAt: null },
    { id: "page-2", organizationId: "org-2", name: "Fanpage B", deletedAt: null },
  ];
  let seq = 0;
  const match = (row, where) => Object.entries(where).every(([k, v]) => {
    if (v === null) return row[k] === null || row[k] === undefined;
    if (typeof v === "object") return true;
    return row[k] === v;
  });
  return {
    _profiles: profiles, _history: history, _audits: audits,
    facebookPage: {
      findFirst: async ({ where }) => pages.find((p) => match(p, where)) ?? null,
    },
    brandProfile: {
      findMany: async ({ where }) => profiles.filter((p) => match(p, where)),
      findFirst: async ({ where }) => profiles.find((p) => match(p, where)) ?? null,
      create: async ({ data }) => {
        const row = { id: "bp-" + (++seq), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, page: null, ...data };
        profiles.push(row); return row;
      },
      update: async ({ where, data }) => {
        const row = profiles.find((p) => p.id === where.id);
        Object.assign(row, data); return row;
      },
    },
    aiGenerationHistory: {
      create: async ({ data }) => {
        const row = { id: "hist-" + (++seq), createdAt: new Date(), ...data };
        history.push(row); return row;
      },
      findMany: async ({ where }) => history.filter((h) => match(h, where)),
    },
    auditLog: { create: async ({ data }) => { audits.push(data); return data; } },
  };
}

test("hồ sơ thương hiệu: tạo/list theo tổ chức, Page tổ chức khác bị từ chối", async () => {
  const db = fakeDb();
  const created = await createBrandProfile(db, {
    organizationId: "org-1", userId: "u1",
    input: { brandName: "A", facebookPageId: "page-1", defaultHashtags: ["#A"] },
  });
  assert.equal(created.brandName, "A");
  assert.deepEqual(created.defaultHashtags, ["#A"]);
  assert.equal((await listBrandProfiles(db, "org-1")).length, 1);
  assert.equal((await listBrandProfiles(db, "org-2")).length, 0);
  await assert.rejects(
    () => createBrandProfile(db, {
      organizationId: "org-1", userId: "u1",
      input: { brandName: "B", facebookPageId: "page-2" },
    }),
    /không thuộc tổ chức/,
  );
  await assert.rejects(
    () => createBrandProfile(db, {
      organizationId: "org-1", userId: "u1",
      input: { brandName: "A2", facebookPageId: "page-1" },
    }),
    /đã có hồ sơ/,
  );
  const deleted = await deleteBrandProfile(db, { organizationId: "org-2", userId: "u2", id: created.id });
  assert.equal(deleted, null); // tổ chức khác không xoá được
});

test("sinh nội dung với MOCK provider: biến thể + cảnh báo claim + lịch sử không chứa key", async () => {
  const db = fakeDb();
  await createBrandProfile(db, {
    organizationId: "org-1", userId: "u1",
    input: { brandName: "A", facebookPageId: "page-1", productInfo: "Kem dưỡng 50ml", forbiddenExpressions: "thần thánh" },
  });
  const config = { apiKey: "sk-secret-xyz", baseUrl: "https://example.com/v1", model: "mock-model", timeoutMs: 5000 };
  // MOCK provider response — tests only, never used in production.
  const mockFetch = async (url, init) => {
    assert.equal(url, "https://example.com/v1/chat/completions");
    const body = JSON.parse(init.body);
    assert.match(body.messages[0].content, /KHÔNG bịa/);
    assert.match(body.messages[1].content, /Kem dưỡng 50ml/);
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ variants: [
        { caption: "Kem dưỡng 50ml cho buổi tối, sản phẩm số 1 thần thánh", hashtags: ["#A"], cta: "Inbox shop" },
        { caption: "Chia sẻ cách dùng kem dưỡng buổi tối", hashtags: ["#A"], cta: "Nhắn tin để được tư vấn" },
      ] }) } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const result = await generateContent(db, config, {
    organizationId: "org-1", userId: "u1",
    input: { category: "product_intro", topic: "Kem dưỡng", facebookPageId: "page-1", variantCount: 2 },
  }, { fetchFn: mockFetch });
  assert.equal(result.variants.length, 2);
  assert.ok(result.variants[0].claimWarnings.some((w) => w.type === "superlative"));
  assert.ok(result.variants[0].claimWarnings.some((w) => w.type === "forbidden_expression"));
  assert.equal(result.variants[1].claimWarnings.length, 0);
  assert.equal(db._history.length, 1);
  assert.equal(db._history[0].status, "SUCCEEDED");
  assert.ok(!JSON.stringify(db._history).includes("sk-secret-xyz"));
  assert.ok(!JSON.stringify(result).includes("sk-secret-xyz"));
});

test("sinh nội dung: hồ sơ/Page tổ chức khác bị từ chối trước khi gọi AI", async () => {
  const db = fakeDb();
  const profile = await createBrandProfile(db, {
    organizationId: "org-2", userId: "u2", input: { brandName: "B", isOrgDefault: true },
  });
  const config = { apiKey: "k", baseUrl: "https://example.com/v1", model: "m", timeoutMs: 5000 };
  let called = false;
  const mockFetch = async () => { called = true; throw new Error("không được gọi"); };
  await assert.rejects(
    () => generateContent(db, config, {
      organizationId: "org-1", userId: "u1",
      input: { category: "sales", topic: "x", brandProfileId: profile.id },
    }, { fetchFn: mockFetch }),
    /không thuộc tổ chức/,
  );
  await assert.rejects(
    () => generateContent(db, config, {
      organizationId: "org-1", userId: "u1",
      input: { category: "sales", topic: "x", facebookPageId: "page-2" },
    }, { fetchFn: mockFetch }),
    /không thuộc tổ chức/,
  );
  assert.equal(called, false);
});

test("provider lỗi thì ghi lịch sử FAILED và ném lỗi trung thực", async () => {
  const db = fakeDb();
  const config = { apiKey: "k", baseUrl: "https://example.com/v1", model: "m", timeoutMs: 5000 };
  const mockFetch = async () => new Response("err", { status: 500 });
  await assert.rejects(
    () => generateContent(db, config, {
      organizationId: "org-1", userId: "u1",
      input: { category: "sales", topic: "x" },
    }, { fetchFn: mockFetch }),
    /trả lỗi \(mã 500\)/,
  );
  assert.equal(db._history[0].status, "FAILED");
});
