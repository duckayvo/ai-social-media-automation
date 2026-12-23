import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, apiUpload } from "../lib/api";
import MediaThumb, { type MediaDto } from "../components/MediaThumb";

// Kho hình ảnh và video (Phase 3). Upload thật qua backend với kiểm tra
// định dạng/dung lượng/chữ ký tệp; không dữ liệu giả.
const inputCls = "rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";
const btnCls = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700";

function formatSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

export default function MediaPage() {
  const [media, setMedia] = useState<MediaDto[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [mediaType, setMediaType] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [folder, setFolder] = useState("");
  const [tags, setTags] = useState("");
  const [brandTag, setBrandTag] = useState("");
  const [productTag, setProductTag] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (mediaType) params.set("mediaType", mediaType);
      if (folderFilter) params.set("folder", folderFilter);
      if (tagFilter) params.set("tag", tagFilter);
      const data = await apiFetch<{ media: MediaDto[]; total: number }>("/api/media?" + params.toString());
      setMedia(data.media); setTotal(data.total); setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được kho media");
    } finally { setLoading(false); }
  }, [search, mediaType, folderFilter, tagFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    apiFetch<{ messageVi: string; maxImageMb: number; maxVideoMb: number }>("/api/media/storage-status")
      .then((s) => setStorageNotice(s.messageVi + " Ảnh tối đa " + s.maxImageMb + " MB, video tối đa " + s.maxVideoMb + " MB."))
      .catch(() => undefined);
  }, []);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true); setError(""); setNotice("");
    const params = new URLSearchParams();
    if (folder) params.set("folder", folder);
    if (tags) params.set("tags", tags);
    if (brandTag) params.set("brandTag", brandTag);
    if (productTag) params.set("productTag", productTag);
    let ok = 0;
    for (const file of Array.from(files)) {
      try {
        await apiUpload("/api/media/upload?" + params.toString(), file);
        ok += 1;
      } catch (err) {
        setError("Tệp \"" + file.name + "\": " + (err instanceof Error ? err.message : "tải lên thất bại"));
      }
    }
    if (ok) setNotice("Đã tải lên " + ok + " tệp vào kho media.");
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    void load();
  }

  async function rename(item: MediaDto) {
    const name = window.prompt("Tên tệp mới:", item.fileName);
    if (!name || name === item.fileName) return;
    try {
      await apiFetch("/api/media/" + item.id, { method: "PUT", body: JSON.stringify({ fileName: name }) });
      void load();
    } catch (err) { setError(err instanceof Error ? err.message : "Đổi tên thất bại"); }
  }
  async function remove(item: MediaDto) {
    if (!window.confirm("Xoá tệp \"" + item.fileName + "\" khỏi kho media?")) return;
    try {
      await apiFetch("/api/media/" + item.id, { method: "DELETE" });
      setNotice("Đã xoá tệp " + item.fileName + ".");
      void load();
    } catch (err) { setError(err instanceof Error ? err.message : "Xoá tệp thất bại"); }
  }

  const folders = [...new Set(media.map((m) => m.folder).filter(Boolean))] as string[];
  const allTags = [...new Set(media.flatMap((m) => m.tags))];

  return (
    <div className="space-y-4">
      {storageNotice && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-100">{storageNotice}</p>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-100">{error}</p>}
      {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-100">{notice}</p>}

      <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="mb-2 font-semibold">Tải tệp lên</h3>
        <p className="mb-3 text-sm text-slate-500">Chỉ nhận ảnh jpg/png/webp/gif và video mp4/mov. Hệ thống kiểm tra cả nội dung thật của tệp, tệp thực thi đổi tên sẽ bị từ chối.</p>
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <input className={inputCls} placeholder="Thư mục (ví dụ: san-pham)" value={folder} onChange={(e) => setFolder(e.target.value)} />
          <input className={inputCls} placeholder="Thẻ, cách nhau bằng dấu phẩy" value={tags} onChange={(e) => setTags(e.target.value)} />
          <input className={inputCls} placeholder="Thương hiệu" value={brandTag} onChange={(e) => setBrandTag(e.target.value)} />
          <input className={inputCls} placeholder="Sản phẩm" value={productTag} onChange={(e) => setProductTag(e.target.value)} />
        </div>
        <input ref={fileRef} type="file" multiple accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.mov"
          disabled={uploading} onChange={(e) => void onFiles(e.target.files)} className="text-sm" />
        {uploading && <p className="mt-2 text-sm text-slate-500">Đang tải lên…</p>}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap gap-2">
          <input className={inputCls} placeholder="Tìm theo tên tệp" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className={inputCls} value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
            <option value="">Tất cả loại tệp</option>
            <option value="IMAGE">Hình ảnh</option>
            <option value="VIDEO">Video</option>
          </select>
          <select className={inputCls} value={folderFilter} onChange={(e) => setFolderFilter(e.target.value)}>
            <option value="">Tất cả thư mục</option>
            {folders.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          <select className={inputCls} value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
            <option value="">Tất cả thẻ</option>
            {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <span className="self-center text-sm text-slate-500">{total} tệp</span>
        </div>
        {loading ? <p className="text-sm text-slate-500">Đang tải kho media…</p>
          : media.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-slate-700">
              Kho media đang trống. Tải ảnh hoặc video đầu tiên ở khung phía trên.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
              {media.map((item) => (
                <article key={item.id} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                  <MediaThumb media={item} className="h-36 w-full object-cover" />
                  <div className="space-y-1 p-3 text-sm">
                    <p className="truncate font-medium" title={item.fileName}>{item.fileName}</p>
                    <p className="text-xs text-slate-500">
                      {item.mediaType === "IMAGE" ? "Hình ảnh" : "Video"} · {formatSize(item.sizeBytes)}
                      {item.width && item.height ? " · " + item.width + "×" + item.height : ""}
                      {item.folder ? " · " + item.folder : ""}
                    </p>
                    {item.tags.length > 0 && <p className="text-xs text-slate-500">Thẻ: {item.tags.join(", ")}</p>}
                    <p className="text-xs text-slate-400">
                      {item.createdAt ? new Date(item.createdAt).toLocaleString("vi-VN") : ""}
                    </p>
                    <div className="flex gap-2 pt-1">
                      <button className={btnCls} onClick={() => void rename(item)}>Đổi tên</button>
                      <button className={btnCls + " text-red-600"} onClick={() => void remove(item)}>Xoá</button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
      </section>
    </div>
  );
}
