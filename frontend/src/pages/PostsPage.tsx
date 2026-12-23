import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import MediaThumb, { type MediaDto } from "../components/MediaThumb";

// Quản lý bài viết + trình soạn bài đa Fanpage (Phase 3) + đăng ngay/lên lịch
// thật (Phase 5). Bài chỉ hiện "Đã đăng thành công" kèm ID khi Meta trả về
// ID thật; lỗi hiển thị nguyên văn tiếng Việt từ máy chủ.
const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";
const btnCls = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700";

interface PageDto { id: string; name: string; pictureUrl: string | null; statusLabel: string; publishCapable: boolean }
interface TargetDto {
  id: string; facebookPageId: string; pageName: string | null; pagePictureUrl: string | null;
  publishCapable: boolean; customBody: string | null; customLinkUrl: string | null;
  customCtaText: string | null; customMediaIds: string[] | null;
  plannedScheduledAt: string | null; timezone: string; statusLabel: string;
  facebookPostId: string | null; facebookPostUrl: string | null;
  publishedAt: string | null; lastError: string | null; status: string;
  effective: { body: string; linkUrl: string | null; ctaText: string | null; mediaIds: string[]; customized: boolean };
}
interface PostDto {
  id: string; title: string | null; body: string; linkUrl: string | null; ctaText: string | null;
  category: string | null; categoryLabel: string | null; campaignId: string | null; campaignName: string | null;
  status: string; statusLabel: string; mediaIds: string[]; targets: TargetDto[];
  createdAt: string | null; updatedAt: string | null;
}
interface TargetDraft {
  customized: boolean; customBody: string; customLinkUrl: string; customCtaText: string;
  plannedAt: string; // datetime-local value
}
const emptyTarget = (): TargetDraft => ({ customized: false, customBody: "", customLinkUrl: "", customCtaText: "", plannedAt: "" });

const STATUS_BADGE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  PLANNED: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-100",
  PENDING_PUBLISH: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-100",
  PUBLISHED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-100",
  FAILED: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-100",
};

export default function PostsPage() {
  const [posts, setPosts] = useState<PostDto[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState<PageDto[]>([]);
  const [media, setMedia] = useState<MediaDto[]>([]);
  const [categories, setCategories] = useState<Array<{ key: string; labelVi: string }>>([]);
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [campaignFilter, setCampaignFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [newCampaign, setNewCampaign] = useState("");
  const [scheduleFor, setScheduleFor] = useState<PostDto | null>(null);
  const [scheduleTime, setScheduleTime] = useState("");
  const [recurrence, setRecurrence] = useState("none");
  const [recurrenceCount, setRecurrenceCount] = useState(4);
  const [publishing, setPublishing] = useState(false);

  // Composer state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [ctaText, setCtaText] = useState("");
  const [category, setCategory] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [selectedMedia, setSelectedMedia] = useState<string[]>([]);
  const [selectedPages, setSelectedPages] = useState<string[]>([]);
  const [targetDrafts, setTargetDrafts] = useState<Record<string, TargetDraft>>({});

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter) params.set("status", statusFilter);
      if (categoryFilter) params.set("category", categoryFilter);
      if (campaignFilter) params.set("campaignId", campaignFilter);
      const data = await apiFetch<{ posts: PostDto[]; total: number }>("/api/posts?" + params.toString());
      setPosts(data.posts); setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách bài viết");
    } finally { setLoading(false); }
  }, [search, statusFilter, categoryFilter, campaignFilter]);

  useEffect(() => { void loadPosts(); }, [loadPosts]);
  useEffect(() => {
    apiFetch<{ pages: PageDto[] }>("/api/facebook/pages").then((d) => setPages(d.pages)).catch(() => setPages([]));
    apiFetch<{ media: MediaDto[] }>("/api/media?pageSize=100").then((d) => setMedia(d.media)).catch(() => setMedia([]));
    apiFetch<{ categories: Array<{ key: string; labelVi: string }> }>("/api/posts/categories")
      .then((d) => setCategories(d.categories)).catch(() => undefined);
    apiFetch<{ campaigns: Array<{ id: string; name: string }> }>("/api/posts/campaigns")
      .then((d) => setCampaigns(d.campaigns)).catch(() => undefined);
  }, []);

  function resetComposer() {
    setEditingId(null); setTitle(""); setBody(""); setLinkUrl(""); setCtaText("");
    setCategory(""); setCampaignId(""); setSelectedMedia([]); setSelectedPages([]);
    setTargetDrafts({}); setWarnings([]);
  }
  function editPost(post: PostDto) {
    setEditingId(post.id); setTitle(post.title ?? ""); setBody(post.body);
    setLinkUrl(post.linkUrl ?? ""); setCtaText(post.ctaText ?? "");
    setCategory(post.category ?? ""); setCampaignId(post.campaignId ?? "");
    setSelectedMedia(post.mediaIds);
    setSelectedPages(post.targets.map((t) => t.facebookPageId));
    const drafts: Record<string, TargetDraft> = {};
    for (const t of post.targets) {
      drafts[t.facebookPageId] = {
        customized: t.effective.customized,
        customBody: t.customBody ?? "", customLinkUrl: t.customLinkUrl ?? "",
        customCtaText: t.customCtaText ?? "",
        plannedAt: t.plannedScheduledAt ? t.plannedScheduledAt.slice(0, 16) : "",
      };
    }
    setTargetDrafts(drafts);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function togglePage(id: string) {
    setSelectedPages((prev) => prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]);
    setTargetDrafts((prev) => ({ ...prev, [id]: prev[id] ?? emptyTarget() }));
  }
  function toggleMedia(id: string) {
    setSelectedMedia((prev) => prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]);
  }

  async function save(): Promise<PostDto | null> {
    setSaving(true); setError(""); setNotice(""); setWarnings([]);
    const payload = {
      title: title || null, body, linkUrl: linkUrl || null, ctaText: ctaText || null,
      category: category || null, campaignId: campaignId || null, mediaIds: selectedMedia,
      targets: selectedPages.map((pageId) => {
        const d = targetDrafts[pageId] ?? emptyTarget();
        return {
          facebookPageId: pageId,
          customBody: d.customized && d.customBody ? d.customBody : null,
          customLinkUrl: d.customized && d.customLinkUrl ? d.customLinkUrl : null,
          customCtaText: d.customized && d.customCtaText ? d.customCtaText : null,
          plannedScheduledAt: d.plannedAt ? new Date(d.plannedAt).toISOString() : null,
          timezone: "Asia/Ho_Chi_Minh",
        };
      }),
    };
    try {
      const result = editingId
        ? await apiFetch<{ post: PostDto; warnings: string[] }>("/api/posts/" + editingId, { method: "PUT", body: JSON.stringify(payload) })
        : await apiFetch<{ post: PostDto; warnings: string[] }>("/api/posts", { method: "POST", body: JSON.stringify(payload) });
      setWarnings(result.warnings);
      setNotice("Đã lưu bài viết ở trạng thái: " + result.post.statusLabel + ". Bài chưa được đăng lên Facebook.");
      const saved = result.post;
      resetComposer();
      void loadPosts();
      return saved;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu bài viết thất bại");
      return null;
    } finally { setSaving(false); }
  }
  async function publishNow(post: PostDto) {
    const pageNames = post.targets.map((t) => t.pageName ?? "Fanpage").join(", ");
    if (!window.confirm("Đăng ngay bài này lên: " + pageNames + "? Bài sẽ hiện công khai trên Fanpage nếu Meta chấp nhận.")) return;
    setPublishing(true); setError(""); setNotice("");
    try {
      const data = await apiFetch<{ results: Array<{ pageName: string; statusLabel: string; facebookPostId: string | null; error: string | null }> }>(
        "/api/posts/" + post.id + "/publish-now", { method: "POST", body: JSON.stringify({}) });
      const lines = data.results.map((r) => r.facebookPostId
        ? r.pageName + ": " + r.statusLabel + " (ID: " + r.facebookPostId + ")"
        : r.pageName + ": " + r.statusLabel + (r.error ? " — " + r.error : ""));
      setNotice(lines.join(" · "));
      void loadPosts();
    } catch (err) { setError(err instanceof Error ? err.message : "Đăng bài thất bại"); }
    finally { setPublishing(false); }
  }
  async function publishFromComposer() {
    if (selectedPages.length === 0) { setError("Hãy chọn ít nhất một Fanpage đích trước khi đăng."); return; }
    const pageNames = selectedPages.map((id) => pages.find((p) => p.id === id)?.name ?? "Fanpage").join(", ");
    if (!window.confirm("Lưu và đăng ngay lên: " + pageNames + "?")) return;
    const saved = await save();
    if (saved) await publishNow(saved);
  }
  async function submitSchedule() {
    if (!scheduleFor || !scheduleTime) return;
    setPublishing(true); setError(""); setNotice("");
    try {
      const data = await apiFetch<{ schedules: unknown[]; warnings: string[] }>(
        "/api/posts/" + scheduleFor.id + "/schedule", {
          method: "POST",
          body: JSON.stringify({
            scheduledAt: scheduleTime, timezone: "Asia/Ho_Chi_Minh",
            recurrence: recurrence === "none" ? null
              : { frequency: recurrence, interval: 1, count: recurrenceCount },
          }),
        });
      setWarnings(data.warnings);
      setNotice("Đã lên lịch đăng " + data.schedules.length + " lượt. Worker phía máy chủ sẽ đăng tự động đúng giờ; xem ở mục Lịch đăng bài.");
      setScheduleFor(null);
      void loadPosts();
    } catch (err) { setError(err instanceof Error ? err.message : "Lên lịch đăng thất bại"); }
    finally { setPublishing(false); }
  }
  async function scheduleFromComposer() {
    if (selectedPages.length === 0) { setError("Hãy chọn ít nhất một Fanpage đích trước khi lên lịch."); return; }
    const saved = await save();
    if (saved) setScheduleFor(saved);
  }
  async function duplicate(post: PostDto) {
    try {
      await apiFetch("/api/posts/" + post.id + "/duplicate", { method: "POST" });
      setNotice("Đã nhân bản thành bản nháp mới (giờ dự kiến đăng đã được xoá ở bản sao).");
      void loadPosts();
    } catch (err) { setError(err instanceof Error ? err.message : "Nhân bản thất bại"); }
  }
  async function remove(post: PostDto) {
    if (!window.confirm("Xoá bài viết \"" + (post.title ?? post.body.slice(0, 40)) + "\"?")) return;
    try {
      await apiFetch("/api/posts/" + post.id, { method: "DELETE" });
      setNotice("Đã xoá bài viết.");
      void loadPosts();
    } catch (err) { setError(err instanceof Error ? err.message : "Xoá bài viết thất bại"); }
  }
  async function addCampaign() {
    if (!newCampaign.trim()) return;
    try {
      const data = await apiFetch<{ campaign: { id: string; name: string } }>("/api/posts/campaigns", {
        method: "POST", body: JSON.stringify({ name: newCampaign.trim() }),
      });
      setCampaigns((prev) => [data.campaign, ...prev]);
      setCampaignId(data.campaign.id); setNewCampaign("");
    } catch (err) { setError(err instanceof Error ? err.message : "Tạo chiến dịch thất bại"); }
  }

  const mediaById = new Map(media.map((m) => [m.id, m]));

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-100">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-100">{notice}</p>}
      {warnings.map((w) => (
        <p key={w} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-100">⚠ {w}</p>
      ))}

      <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="mb-3 font-semibold">{editingId ? "Sửa bài viết" : "Soạn bài viết mới"}</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            <input className={inputCls} placeholder="Tên nội bộ (không hiện trên Facebook)" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea className={inputCls} rows={6} placeholder="Nội dung bài viết…" value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="grid gap-2 sm:grid-cols-2">
              <input className={inputCls} placeholder="Link đính kèm (https://…)" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
              <input className={inputCls} placeholder="Chữ nút kêu gọi (CTA)" value={ctaText} onChange={(e) => setCtaText(e.target.value)} />
              <select className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">— Nhóm nội dung —</option>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.labelVi}</option>)}
              </select>
              <select className={inputCls} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                <option value="">— Không thuộc chiến dịch —</option>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <input className={inputCls} placeholder="Tên chiến dịch mới" value={newCampaign} onChange={(e) => setNewCampaign(e.target.value)} />
              <button className={btnCls + " whitespace-nowrap"} onClick={() => void addCampaign()}>Tạo chiến dịch</button>
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">Fanpage đích (chọn một hoặc nhiều)</p>
              {pages.length === 0 ? (
                <p className="text-sm text-slate-500">Chưa kết nối Fanpage nào. Vào mục Quản lý Fanpage để kết nối trước; bài vẫn lưu nháp được khi chưa chọn Page.</p>
              ) : pages.map((page) => {
                const draft = targetDrafts[page.id] ?? emptyTarget();
                const selected = selectedPages.includes(page.id);
                return (
                  <div key={page.id} className="mb-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={selected} onChange={() => togglePage(page.id)} />
                      {page.pictureUrl && <img src={page.pictureUrl} alt="" className="h-6 w-6 rounded-full" />}
                      <span className="font-medium">{page.name}</span>
                      <span className="text-xs text-slate-500">{page.statusLabel}</span>
                      {!page.publishCapable && <span className="text-xs font-medium text-amber-600">Chưa đủ quyền đăng bài</span>}
                    </label>
                    {selected && (
                      <div className="mt-2 space-y-2 pl-6">
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={draft.customized}
                            onChange={(e) => setTargetDrafts((prev) => ({ ...prev, [page.id]: { ...draft, customized: e.target.checked } }))} />
                          Tuỳ biến nội dung riêng cho Fanpage này
                        </label>
                        {draft.customized && (
                          <>
                            <textarea className={inputCls} rows={3} placeholder="Nội dung riêng (để trống = dùng nội dung chung)"
                              value={draft.customBody}
                              onChange={(e) => setTargetDrafts((prev) => ({ ...prev, [page.id]: { ...draft, customBody: e.target.value } }))} />
                            <div className="grid gap-2 sm:grid-cols-2">
                              <input className={inputCls} placeholder="Link riêng" value={draft.customLinkUrl}
                                onChange={(e) => setTargetDrafts((prev) => ({ ...prev, [page.id]: { ...draft, customLinkUrl: e.target.value } }))} />
                              <input className={inputCls} placeholder="CTA riêng" value={draft.customCtaText}
                                onChange={(e) => setTargetDrafts((prev) => ({ ...prev, [page.id]: { ...draft, customCtaText: e.target.value } }))} />
                            </div>
                          </>
                        )}
                        <label className="block text-sm">
                          Giờ dự kiến đăng (ghi chú kế hoạch; lịch đăng thật tạo bằng nút Lên lịch đăng)
                          <input type="datetime-local" className={inputCls + " mt-1"} value={draft.plannedAt}
                            onChange={(e) => setTargetDrafts((prev) => ({ ...prev, [page.id]: { ...draft, plannedAt: e.target.value } }))} />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div>
              <p className="mb-2 text-sm font-medium">Hình ảnh / video từ kho media (chọn nhiều ảnh = album, theo thứ tự chọn)</p>
              {media.length === 0 ? (
                <p className="text-sm text-slate-500">Kho media đang trống. Vào mục Kho hình ảnh và video để tải tệp lên trước.</p>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {media.map((item) => {
                    const order = selectedMedia.indexOf(item.id);
                    return (
                      <button key={item.id} type="button" onClick={() => toggleMedia(item.id)}
                        className={"relative overflow-hidden rounded-lg border-2 " + (order >= 0 ? "border-brand-500" : "border-transparent")}>
                        <MediaThumb media={item} className="h-20 w-full object-cover" />
                        {order >= 0 && (
                          <span className="absolute right-1 top-1 rounded-full bg-brand-500 px-1.5 text-xs font-bold text-white">{order + 1}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button disabled={saving} onClick={() => void save()}
                className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {saving ? "Đang lưu…" : editingId ? "Lưu thay đổi" : "Lưu bản nháp / kế hoạch"}
              </button>
              {editingId && <button className={btnCls} onClick={resetComposer}>Huỷ sửa, soạn bài mới</button>}
              <button disabled={saving || publishing} onClick={() => void publishFromComposer()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                Lưu và đăng ngay
              </button>
              <button disabled={saving || publishing} onClick={() => void scheduleFromComposer()}
                className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                Lưu và lên lịch đăng
              </button>
            </div>
            <p className="text-xs text-slate-500">Đăng ngay/lên lịch cần Fanpage đã kết nối đủ quyền và Meta App đã cấu hình; nếu chưa, hệ thống báo lỗi rõ ràng và không giả vờ đã đăng.</p>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium">Xem trước theo từng Fanpage</p>
            {selectedPages.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
                Chọn Fanpage đích để xem trước bài viết sẽ hiện như thế nào.
              </p>
            ) : selectedPages.map((pageId) => {
              const page = pages.find((p) => p.id === pageId);
              const draft = targetDrafts[pageId] ?? emptyTarget();
              const previewBody = draft.customized && draft.customBody ? draft.customBody : body;
              const previewLink = draft.customized && draft.customLinkUrl ? draft.customLinkUrl : linkUrl;
              const previewCta = draft.customized && draft.customCtaText ? draft.customCtaText : ctaText;
              return (
                <article key={pageId} className="mb-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                  <header className="mb-2 flex items-center gap-2">
                    {page?.pictureUrl
                      ? <img src={page.pictureUrl} alt="" className="h-10 w-10 rounded-full" />
                      : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200 font-bold dark:bg-slate-700">{(page?.name ?? "F").slice(0, 1)}</span>}
                    <div>
                      <p className="text-sm font-semibold">{page?.name ?? "Fanpage"}</p>
                      <p className="text-xs text-slate-500">
                        {draft.plannedAt ? "Dự kiến: " + new Date(draft.plannedAt).toLocaleString("vi-VN") : "Bản nháp — chưa đăng"}
                      </p>
                    </div>
                  </header>
                  <p className="whitespace-pre-wrap text-sm">{previewBody || <span className="text-slate-400">(Chưa có nội dung)</span>}</p>
                  {selectedMedia.length > 0 && (
                    <div className={"mt-2 grid gap-1 " + (selectedMedia.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                      {selectedMedia.map((id) => {
                        const item = mediaById.get(id);
                        return item ? <MediaThumb key={id} media={item} className="h-40 w-full rounded-lg object-cover" /> : null;
                      })}
                    </div>
                  )}
                  {previewLink && <p className="mt-2 break-all text-sm text-sky-600">{previewLink}</p>}
                  {previewCta && (
                    <span className="mt-2 inline-block rounded-lg bg-slate-100 px-3 py-1.5 text-sm font-medium dark:bg-slate-800">{previewCta}</span>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {scheduleFor && (
        <section className="rounded-xl border border-sky-500 p-4">
          <h3 className="mb-2 font-semibold">Lên lịch đăng — {scheduleFor.title ?? scheduleFor.body.slice(0, 60)}</h3>
          <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">
            Fanpage đích: {scheduleFor.targets.map((t) => t.pageName ?? "Fanpage").join(", ")} · múi giờ Asia/Ho_Chi_Minh
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">Giờ đăng
              <input type="datetime-local" className={inputCls + " mt-1"} value={scheduleTime}
                onChange={(e) => setScheduleTime(e.target.value)} />
            </label>
            <label className="text-sm">Lặp lại
              <select className={inputCls + " mt-1"} value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
                <option value="none">Không lặp</option>
                <option value="daily">Hằng ngày</option>
                <option value="weekly">Hằng tuần</option>
              </select>
            </label>
            {recurrence !== "none" && (
              <label className="text-sm">Số lần
                <input type="number" min={2} max={52} className={inputCls + " mt-1 w-24"} value={recurrenceCount}
                  onChange={(e) => setRecurrenceCount(Number(e.target.value))} />
              </label>
            )}
            <button disabled={publishing || !scheduleTime} onClick={() => void submitSchedule()}
              className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Xác nhận lên lịch
            </button>
            <button className={btnCls} onClick={() => setScheduleFor(null)}>Huỷ</button>
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap gap-2">
          <input className={inputCls + " max-w-xs"} placeholder="Tìm bài viết" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className={inputCls + " max-w-56"} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Tất cả trạng thái</option>
            <option value="DRAFT">Bản nháp</option>
            <option value="PLANNED">Đã lên kế hoạch — chưa đăng</option>
            <option value="PENDING_PUBLISH">Đang chờ đăng</option>
            <option value="PUBLISHED">Đã đăng thành công</option>
            <option value="FAILED">Đăng thất bại</option>
            <option value="NEEDS_REAUTH">Cần xác thực lại</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>
          <select className={inputCls + " max-w-56"} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">Tất cả nhóm nội dung</option>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.labelVi}</option>)}
          </select>
          <select className={inputCls + " max-w-56"} value={campaignFilter} onChange={(e) => setCampaignFilter(e.target.value)}>
            <option value="">Tất cả chiến dịch</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <span className="self-center text-sm text-slate-500">{total} bài viết</span>
        </div>
        {loading ? <p className="text-sm text-slate-500">Đang tải bài viết…</p>
          : posts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700">
              Chưa có bài viết nào. Soạn bài đầu tiên ở khung phía trên.
            </p>
          ) : posts.map((post) => (
            <article key={post.id} className="mb-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (STATUS_BADGE[post.status] ?? STATUS_BADGE.DRAFT)}>
                  {post.statusLabel}
                </span>
                {post.categoryLabel && <span className="text-xs text-slate-500">{post.categoryLabel}</span>}
                {post.campaignName && <span className="text-xs text-slate-500">Chiến dịch: {post.campaignName}</span>}
                <span className="text-xs text-slate-400">
                  {post.updatedAt ? "Cập nhật " + new Date(post.updatedAt).toLocaleString("vi-VN") : ""}
                </span>
              </div>
              {post.title && <p className="font-semibold">{post.title}</p>}
              <p className="line-clamp-3 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">{post.body}</p>
              {post.targets.length > 0 && (
                <p className="mt-1 text-xs text-slate-500">
                  Fanpage đích: {post.targets.map((t) =>
                    (t.pageName ?? "Fanpage") +
                    (t.plannedScheduledAt ? " (dự kiến " + new Date(t.plannedScheduledAt).toLocaleString("vi-VN") + ")" : ""),
                  ).join(" · ")}
                </p>
              )}
              {post.targets.map((t) => (
                <p key={t.id} className="mt-1 text-xs text-slate-500">
                  {t.pageName ?? "Fanpage"}: {t.statusLabel}
                  {t.facebookPostUrl && (
                    <> · <a className="text-sky-600 underline" href={t.facebookPostUrl} target="_blank" rel="noreferrer">
                      Xem bài (ID: {t.facebookPostId})</a></>
                  )}
                  {t.lastError && <span className="text-red-600"> · {t.lastError}</span>}
                </p>
              ))}
              <div className="mt-2 flex flex-wrap gap-2">
                <button className={btnCls} onClick={() => editPost(post)}>Sửa</button>
                <button className={btnCls} onClick={() => void duplicate(post)}>Nhân bản</button>
                <button disabled={publishing || post.targets.length === 0} className={btnCls}
                  onClick={() => void publishNow(post)}>Đăng ngay</button>
                <button disabled={publishing || post.targets.length === 0} className={btnCls}
                  onClick={() => setScheduleFor(post)}>Lên lịch đăng</button>
                <button className={btnCls + " text-red-600"} onClick={() => void remove(post)}>Xoá</button>
              </div>
            </article>
          ))}
      </section>
    </div>
  );
}
