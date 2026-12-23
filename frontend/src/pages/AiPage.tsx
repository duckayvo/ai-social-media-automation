import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";

// Tạo nội dung AI + hồ sơ thương hiệu + kiểm tra claim + gợi ý lịch nội dung
// (Phase 4). AI chỉ viết từ thông tin người dùng cung cấp; chưa cấu hình
// AI_API_KEY thì hiển thị trạng thái trung thực, không có nội dung giả.
// Lưu biến thể/gợi ý thành BẢN NHÁP qua API bài viết Phase 3 — không đăng.
const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";
const btnCls = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700";
const primaryCls = "rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const labelCls = "mb-1 block text-sm font-medium";

interface PageDto { id: string; name: string }
interface BrandProfile {
  id: string; facebookPageId: string | null; pageName: string | null;
  brandName: string; industry: string | null; targetCustomers: string | null;
  positioning: string | null; toneOfVoice: string | null; productInfo: string | null;
  forbiddenExpressions: string | null; preferredExpressions: string | null;
  contactInfo: string | null; website: string | null;
  defaultHashtags: string[]; defaultCta: string | null; isOrgDefault: boolean;
}
interface ClaimWarning { type: string; labelVi: string; excerpt: string; messageVi: string }
interface Variant { caption: string; hashtags: string[]; cta: string | null; claimWarnings: ClaimWarning[] }
interface Suggestion {
  date: string; weekdayVi: string; suggestedTime: string; category: string;
  categoryLabel: string; topicPlaceholder: string; noteVi: string;
}

const emptyProfile = {
  brandName: "", facebookPageId: "", isOrgDefault: false, industry: "",
  targetCustomers: "", positioning: "", toneOfVoice: "", productInfo: "",
  forbiddenExpressions: "", preferredExpressions: "", contactInfo: "",
  website: "", defaultHashtags: "", defaultCta: "",
};

export default function AiPage({ defaultTab = "generate" }: { defaultTab?: string }) {
  const [tab, setTab] = useState(defaultTab);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiMessage, setAiMessage] = useState("");
  const [tones, setTones] = useState<Array<{ key: string; labelVi: string }>>([]);
  const [pages, setPages] = useState<PageDto[]>([]);
  const [categories, setCategories] = useState<Array<{ key: string; labelVi: string }>>([]);
  const [profiles, setProfiles] = useState<BrandProfile[]>([]);
  const [profileForm, setProfileForm] = useState({ ...emptyProfile });
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // Generation form
  const [genPageId, setGenPageId] = useState("");
  const [genProfileId, setGenProfileId] = useState("");
  const [genCategory, setGenCategory] = useState("product_intro");
  const [genTopic, setGenTopic] = useState("");
  const [genProductInfo, setGenProductInfo] = useState("");
  const [genTone, setGenTone] = useState("");
  const [genVariants, setGenVariants] = useState(3);
  const [genCta, setGenCta] = useState("");
  const [genHashtags, setGenHashtags] = useState("");
  const [generating, setGenerating] = useState(false);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [genNote, setGenNote] = useState("");

  // Claim check
  const [claimText, setClaimText] = useState("");
  const [claimWarnings, setClaimWarnings] = useState<ClaimWarning[] | null>(null);
  const [claimNote, setClaimNote] = useState("");

  // Calendar suggestions
  const [calPeriod, setCalPeriod] = useState("week");
  const [calStart, setCalStart] = useState("");
  const [calPerWeek, setCalPerWeek] = useState(3);
  const [calPageId, setCalPageId] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [calNote, setCalNote] = useState("");
  const [loadingCal, setLoadingCal] = useState(false);

  const loadProfiles = useCallback(async () => {
    try {
      const data = await apiFetch<{ brandProfiles: BrandProfile[] }>("/api/ai/brand-profiles");
      setProfiles(data.brandProfiles);
    } catch { setProfiles([]); }
  }, []);

  useEffect(() => {
    apiFetch<{ configured: boolean; message: string; tones: Array<{ key: string; labelVi: string }> }>("/api/ai/status")
      .then((d) => { setAiConfigured(d.configured); setAiMessage(d.message); setTones(d.tones); })
      .catch((err) => setError(err instanceof Error ? err.message : "Không kiểm tra được trạng thái AI"));
    apiFetch<{ pages: PageDto[] }>("/api/facebook/pages").then((d) => setPages(d.pages)).catch(() => setPages([]));
    apiFetch<{ categories: Array<{ key: string; labelVi: string }> }>("/api/posts/categories")
      .then((d) => setCategories(d.categories)).catch(() => undefined);
    void loadProfiles();
  }, [loadProfiles]);

  async function saveProfile() {
    setSavingProfile(true); setError(""); setNotice("");
    try {
      const payload = {
        ...profileForm,
        facebookPageId: profileForm.isOrgDefault ? null : profileForm.facebookPageId || null,
      };
      if (editingProfileId) {
        await apiFetch("/api/ai/brand-profiles/" + editingProfileId, { method: "PUT", body: JSON.stringify(payload) });
        setNotice("Đã cập nhật hồ sơ thương hiệu.");
      } else {
        await apiFetch("/api/ai/brand-profiles", { method: "POST", body: JSON.stringify(payload) });
        setNotice("Đã tạo hồ sơ thương hiệu.");
      }
      setProfileForm({ ...emptyProfile }); setEditingProfileId(null);
      await loadProfiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không lưu được hồ sơ thương hiệu");
    } finally { setSavingProfile(false); }
  }

  function editProfile(p: BrandProfile) {
    setEditingProfileId(p.id);
    setProfileForm({
      brandName: p.brandName, facebookPageId: p.facebookPageId ?? "",
      isOrgDefault: p.isOrgDefault, industry: p.industry ?? "",
      targetCustomers: p.targetCustomers ?? "", positioning: p.positioning ?? "",
      toneOfVoice: p.toneOfVoice ?? "", productInfo: p.productInfo ?? "",
      forbiddenExpressions: p.forbiddenExpressions ?? "",
      preferredExpressions: p.preferredExpressions ?? "",
      contactInfo: p.contactInfo ?? "", website: p.website ?? "",
      defaultHashtags: p.defaultHashtags.join(" "), defaultCta: p.defaultCta ?? "",
    });
    setTab("profiles");
  }

  async function deleteProfile(p: BrandProfile) {
    if (!window.confirm("Xoá hồ sơ thương hiệu \"" + p.brandName + "\"?")) return;
    try {
      await apiFetch("/api/ai/brand-profiles/" + p.id, { method: "DELETE" });
      setNotice("Đã xoá hồ sơ thương hiệu.");
      await loadProfiles();
    } catch (err) { setError(err instanceof Error ? err.message : "Không xoá được hồ sơ"); }
  }

  async function generate() {
    setGenerating(true); setError(""); setNotice(""); setVariants([]);
    try {
      const data = await apiFetch<{ variants: Variant[]; noteVi: string }>("/api/ai/generate", {
        method: "POST",
        body: JSON.stringify({
          facebookPageId: genPageId || null,
          brandProfileId: genProfileId || null,
          category: genCategory, topic: genTopic,
          productInfo: genProductInfo || null, tone: genTone || null,
          variantCount: genVariants, ctaPreference: genCta || null,
          hashtagPreference: genHashtags || null,
        }),
      });
      setVariants(data.variants); setGenNote(data.noteVi);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tạo nội dung AI thất bại");
    } finally { setGenerating(false); }
  }

  async function saveVariantAsDraft(variant: Variant) {
    setError(""); setNotice("");
    try {
      const body = variant.caption + (variant.hashtags.length ? "\n\n" + variant.hashtags.join(" ") : "");
      await apiFetch("/api/posts", {
        method: "POST",
        body: JSON.stringify({
          title: "Bản nháp từ AI — " + genTopic.slice(0, 80),
          body, ctaText: variant.cta, category: genCategory,
          targets: genPageId ? [{ facebookPageId: genPageId }] : [],
        }),
      });
      setNotice("Đã lưu biến thể thành bản nháp trong Quản lý bài viết (chưa đăng).");
    } catch (err) { setError(err instanceof Error ? err.message : "Không lưu được bản nháp"); }
  }

  async function runClaimCheck() {
    setError("");
    try {
      const profile = profiles.find((p) => p.id === genProfileId);
      const data = await apiFetch<{ warnings: ClaimWarning[]; noteVi: string }>("/api/ai/claim-check", {
        method: "POST",
        body: JSON.stringify({ text: claimText, forbiddenExpressions: profile?.forbiddenExpressions ?? null }),
      });
      setClaimWarnings(data.warnings); setClaimNote(data.noteVi);
    } catch (err) { setError(err instanceof Error ? err.message : "Kiểm tra claim thất bại"); }
  }

  async function loadSuggestions() {
    setLoadingCal(true); setError("");
    try {
      const data = await apiFetch<{ suggestions: Suggestion[]; noteVi: string }>("/api/ai/calendar-suggestions", {
        method: "POST",
        body: JSON.stringify({
          period: calPeriod, startDate: calStart || null,
          postsPerWeek: calPerWeek, facebookPageId: calPageId || null,
        }),
      });
      setSuggestions(data.suggestions); setCalNote(data.noteVi);
    } catch (err) { setError(err instanceof Error ? err.message : "Không tạo được gợi ý lịch"); }
    finally { setLoadingCal(false); }
  }

  async function saveSuggestionAsDraft(s: Suggestion) {
    setError(""); setNotice("");
    try {
      await apiFetch("/api/posts", {
        method: "POST",
        body: JSON.stringify({
          title: "Gợi ý " + s.date + " — " + s.categoryLabel,
          body: s.topicPlaceholder, category: s.category,
          targets: calPageId ? [{ facebookPageId: calPageId }] : [],
        }),
      });
      setNotice("Đã lưu gợi ý ngày " + s.date + " thành bản nháp (chưa lên lịch, chưa đăng).");
    } catch (err) { setError(err instanceof Error ? err.message : "Không lưu được bản nháp"); }
  }

  const tabs = [
    { key: "generate", label: "Sinh caption AI" },
    { key: "profiles", label: "Hồ sơ thương hiệu" },
    { key: "claim", label: "Kiểm tra claim" },
    { key: "calendar", label: "Gợi ý lịch nội dung" },
  ];

  return (
    <div className="mt-4 space-y-4">
      <div className={"rounded-xl border p-3 text-sm " + (aiConfigured
        ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
        : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100")}>
        {aiConfigured === null ? "Đang kiểm tra trạng thái AI…" : aiMessage}
        <span className="mt-1 block">AI chỉ dùng thông tin sản phẩm bạn cung cấp — không bịa thông số, chứng nhận, giá khuyến mãi hay feedback khách hàng. Nội dung AI tạo ra vẫn cần bạn kiểm tra trước khi đăng.</span>
      </div>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-100">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">{notice}</p>}

      <div className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={"rounded-lg px-3 py-1.5 text-sm " + (tab === t.key
              ? "bg-brand-500 font-semibold text-white" : "hover:bg-slate-200 dark:hover:bg-slate-800")}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "profiles" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Hồ sơ thương hiệu cho từng Fanpage (hoặc hồ sơ mặc định của tổ chức). Chỉ điền thông tin thật —
            đây là nguồn dữ kiện duy nhất AI được dùng. Tạo/sửa/xoá cần quyền cấu hình AI (Admin/Quản lý marketing); Viewer chỉ xem.
          </p>
          {profiles.length === 0
            ? <p className="text-sm text-slate-500">Chưa có hồ sơ thương hiệu nào.</p>
            : (
              <ul className="space-y-2">
                {profiles.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                    <div className="text-sm">
                      <span className="font-semibold">{p.brandName}</span>
                      <span className="text-slate-500"> · {p.isOrgDefault ? "Mặc định của tổ chức" : p.pageName ?? "Chưa gắn Fanpage"}</span>
                      {p.defaultHashtags.length > 0 && <span className="block text-slate-500">{p.defaultHashtags.join(" ")}</span>}
                    </div>
                    <div className="flex gap-2">
                      <button className={btnCls} onClick={() => editProfile(p)}>Sửa</button>
                      <button className={btnCls} onClick={() => void deleteProfile(p)}>Xoá</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className={labelCls}>Tên thương hiệu *</label>
              <input className={inputCls} value={profileForm.brandName}
                onChange={(e) => setProfileForm({ ...profileForm, brandName: e.target.value })} /></div>
            <div><label className={labelCls}>Fanpage</label>
              <select className={inputCls} value={profileForm.facebookPageId} disabled={profileForm.isOrgDefault}
                onChange={(e) => setProfileForm({ ...profileForm, facebookPageId: e.target.value })}>
                <option value="">— Chưa gắn Fanpage —</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={profileForm.isOrgDefault}
                onChange={(e) => setProfileForm({ ...profileForm, isOrgDefault: e.target.checked })} />
              Hồ sơ mặc định của tổ chức (dùng khi Page chưa có hồ sơ riêng)
            </label>
            <div><label className={labelCls}>Ngành hàng</label>
              <input className={inputCls} value={profileForm.industry}
                onChange={(e) => setProfileForm({ ...profileForm, industry: e.target.value })} /></div>
            <div><label className={labelCls}>Khách hàng mục tiêu</label>
              <textarea className={inputCls} rows={2} value={profileForm.targetCustomers}
                onChange={(e) => setProfileForm({ ...profileForm, targetCustomers: e.target.value })} /></div>
            <div><label className={labelCls}>Định vị thương hiệu</label>
              <textarea className={inputCls} rows={2} value={profileForm.positioning}
                onChange={(e) => setProfileForm({ ...profileForm, positioning: e.target.value })} /></div>
            <div><label className={labelCls}>Giọng điệu thương hiệu</label>
              <input className={inputCls} placeholder="Ví dụ: thân thiện, nhiều emoji ở tiêu đề"
                value={profileForm.toneOfVoice}
                onChange={(e) => setProfileForm({ ...profileForm, toneOfVoice: e.target.value })} /></div>
            <div className="md:col-span-2"><label className={labelCls}>Thông tin sản phẩm/dịch vụ do bạn cung cấp (AI chỉ dùng phần này)</label>
              <textarea className={inputCls} rows={4} value={profileForm.productInfo}
                onChange={(e) => setProfileForm({ ...profileForm, productInfo: e.target.value })} /></div>
            <div><label className={labelCls}>Từ/cụm từ cấm dùng (mỗi dòng một cụm)</label>
              <textarea className={inputCls} rows={2} value={profileForm.forbiddenExpressions}
                onChange={(e) => setProfileForm({ ...profileForm, forbiddenExpressions: e.target.value })} /></div>
            <div><label className={labelCls}>Từ/cụm từ nên dùng</label>
              <textarea className={inputCls} rows={2} value={profileForm.preferredExpressions}
                onChange={(e) => setProfileForm({ ...profileForm, preferredExpressions: e.target.value })} /></div>
            <div><label className={labelCls}>Hashtag mặc định</label>
              <input className={inputCls} placeholder="#ThuongHieu #SanPham" value={profileForm.defaultHashtags}
                onChange={(e) => setProfileForm({ ...profileForm, defaultHashtags: e.target.value })} /></div>
            <div><label className={labelCls}>CTA mặc định</label>
              <input className={inputCls} placeholder="Nhắn tin cho shop để được tư vấn" value={profileForm.defaultCta}
                onChange={(e) => setProfileForm({ ...profileForm, defaultCta: e.target.value })} /></div>
            <div><label className={labelCls}>Thông tin liên hệ (nguyên văn)</label>
              <input className={inputCls} value={profileForm.contactInfo}
                onChange={(e) => setProfileForm({ ...profileForm, contactInfo: e.target.value })} /></div>
            <div><label className={labelCls}>Website</label>
              <input className={inputCls} value={profileForm.website}
                onChange={(e) => setProfileForm({ ...profileForm, website: e.target.value })} /></div>
          </div>
          <div className="flex gap-2">
            <button className={primaryCls} disabled={savingProfile} onClick={() => void saveProfile()}>
              {editingProfileId ? "Cập nhật hồ sơ" : "Tạo hồ sơ thương hiệu"}
            </button>
            {editingProfileId && (
              <button className={btnCls} onClick={() => { setEditingProfileId(null); setProfileForm({ ...emptyProfile }); }}>
                Huỷ sửa
              </button>
            )}
          </div>
        </div>
      )}

      {tab === "generate" && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className={labelCls}>Fanpage</label>
              <select className={inputCls} value={genPageId} onChange={(e) => setGenPageId(e.target.value)}>
                <option value="">— Không chọn Page —</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
            <div><label className={labelCls}>Hồ sơ thương hiệu (để trống = theo Page/mặc định)</label>
              <select className={inputCls} value={genProfileId} onChange={(e) => setGenProfileId(e.target.value)}>
                <option value="">— Tự chọn theo Page/mặc định —</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>{p.brandName}{p.pageName ? " (" + p.pageName + ")" : ""}</option>
                ))}
              </select></div>
            <div><label className={labelCls}>Nhóm nội dung (12 nhóm)</label>
              <select className={inputCls} value={genCategory} onChange={(e) => setGenCategory(e.target.value)}>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.labelVi}</option>)}
              </select></div>
            <div><label className={labelCls}>Giọng điệu</label>
              <select className={inputCls} value={genTone} onChange={(e) => setGenTone(e.target.value)}>
                <option value="">— Theo hồ sơ thương hiệu —</option>
                {tones.map((t) => <option key={t.key} value={t.key}>{t.labelVi}</option>)}
              </select></div>
            <div className="md:col-span-2"><label className={labelCls}>Chủ đề bài viết *</label>
              <input className={inputCls} placeholder="Ví dụ: Giới thiệu kem dưỡng ẩm dùng buổi tối"
                value={genTopic} onChange={(e) => setGenTopic(e.target.value)} /></div>
            <div className="md:col-span-2"><label className={labelCls}>Thông tin sản phẩm/chủ đề do bạn cung cấp (AI chỉ dùng phần này)</label>
              <textarea className={inputCls} rows={4}
                placeholder="Điền đúng thông tin thật: tên sản phẩm, dung tích, cách dùng… Không điền thì AI không được tự bịa."
                value={genProductInfo} onChange={(e) => setGenProductInfo(e.target.value)} /></div>
            <div><label className={labelCls}>Số biến thể (1–5)</label>
              <input className={inputCls} type="number" min={1} max={5} value={genVariants}
                onChange={(e) => setGenVariants(Number(e.target.value))} /></div>
            <div><label className={labelCls}>CTA mong muốn</label>
              <input className={inputCls} value={genCta} onChange={(e) => setGenCta(e.target.value)} /></div>
            <div className="md:col-span-2"><label className={labelCls}>Hashtag mong muốn</label>
              <input className={inputCls} placeholder="#ThuongHieu #SanPham" value={genHashtags}
                onChange={(e) => setGenHashtags(e.target.value)} /></div>
          </div>
          <button className={primaryCls} disabled={generating || !genTopic.trim()} onClick={() => void generate()}>
            {generating ? "Đang tạo nội dung…" : "Tạo caption bằng AI"}
          </button>
          {aiConfigured === false && (
            <p className="text-sm text-slate-500">
              Chưa cấu hình AI nên nút trên sẽ trả lỗi trung thực "Chưa cấu hình AI" — hệ thống không tạo nội dung giả.
              Bạn vẫn dùng được hồ sơ thương hiệu, kiểm tra claim và gợi ý lịch nội dung.
            </p>
          )}
          {genNote && variants.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">{genNote}</p>}
          <div className="space-y-3">
            {variants.map((v, i) => (
              <article key={i} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h3 className="mb-2 text-sm font-semibold">Biến thể {i + 1}</h3>
                <p className="whitespace-pre-wrap text-sm">{v.caption}</p>
                {v.hashtags.length > 0 && <p className="mt-2 text-sm text-sky-700 dark:text-sky-300">{v.hashtags.join(" ")}</p>}
                {v.cta && <p className="mt-1 text-sm"><span className="font-medium">CTA:</span> {v.cta}</p>}
                {v.claimWarnings.length > 0 && (
                  <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                    <p className="font-semibold">⚠️ Cảnh báo claim — kiểm chứng trước khi đăng:</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5">
                      {v.claimWarnings.map((w, j) => (
                        <li key={j}><span className="font-medium">{w.labelVi}:</span> “{w.excerpt}” — {w.messageVi}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-3 flex gap-2">
                  <button className={btnCls} onClick={() => {
                    void navigator.clipboard.writeText(
                      v.caption + (v.hashtags.length ? "\n\n" + v.hashtags.join(" ") : "") + (v.cta ? "\n" + v.cta : ""),
                    ).then(() => setNotice("Đã sao chép biến thể " + (i + 1) + "."));
                  }}>Sao chép</button>
                  <button className={btnCls} onClick={() => void saveVariantAsDraft(v)}>Lưu thành bài nháp</button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === "claim" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Dán nội dung bất kỳ để kiểm tra các mẫu claim rủi ro (số 1/tốt nhất, cam kết 100%, chữa bệnh,
            giá/khuyến mãi, số lượng feedback, chứng nhận…). Hệ thống chỉ cảnh báo, không tự sửa văn bản.
          </p>
          <textarea className={inputCls} rows={6} value={claimText}
            placeholder="Dán caption cần kiểm tra vào đây…"
            onChange={(e) => setClaimText(e.target.value)} />
          <button className={primaryCls} disabled={!claimText.trim()} onClick={() => void runClaimCheck()}>
            Kiểm tra claim
          </button>
          {claimWarnings !== null && (
            <div className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
              <p>{claimNote}</p>
              {claimWarnings.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {claimWarnings.map((w, i) => (
                    <li key={i}><span className="font-medium">{w.labelVi}:</span> “{w.excerpt}” — {w.messageVi}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "calendar" && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Gợi ý kế hoạch nội dung tuần/tháng (luân phiên 12 nhóm, giờ Asia/Ho_Chi_Minh).
            Đây chỉ là gợi ý — chưa lên lịch, chưa đăng; lịch đăng thật thuộc Phase 5.
          </p>
          <div className="grid gap-3 md:grid-cols-4">
            <div><label className={labelCls}>Kỳ</label>
              <select className={inputCls} value={calPeriod} onChange={(e) => setCalPeriod(e.target.value)}>
                <option value="week">Tuần</option>
                <option value="month">Tháng</option>
              </select></div>
            <div><label className={labelCls}>Ngày bắt đầu</label>
              <input className={inputCls} type="date" value={calStart} onChange={(e) => setCalStart(e.target.value)} /></div>
            <div><label className={labelCls}>Số bài mỗi tuần (1–7)</label>
              <input className={inputCls} type="number" min={1} max={7} value={calPerWeek}
                onChange={(e) => setCalPerWeek(Number(e.target.value))} /></div>
            <div><label className={labelCls}>Fanpage</label>
              <select className={inputCls} value={calPageId} onChange={(e) => setCalPageId(e.target.value)}>
                <option value="">— Không chọn Page —</option>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
          </div>
          <button className={primaryCls} disabled={loadingCal} onClick={() => void loadSuggestions()}>
            {loadingCal ? "Đang tạo gợi ý…" : "Tạo gợi ý lịch nội dung"}
          </button>
          {calNote && <p className="text-sm text-slate-600 dark:text-slate-300">{calNote}</p>}
          {suggestions.length > 0 && (
            <ul className="space-y-2">
              {suggestions.map((s, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
                  <div>
                    <span className="font-semibold">{s.weekdayVi} {s.date} · {s.suggestedTime}</span>
                    <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{s.categoryLabel}</span>
                    <span className="block text-slate-600 dark:text-slate-300">{s.topicPlaceholder}</span>
                  </div>
                  <button className={btnCls} onClick={() => void saveSuggestionAsDraft(s)}>Lưu thành bài nháp</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
