import { useEffect, useState } from "react";
import { apiBlobUrl } from "../lib/api";

export interface MediaDto {
  id: string;
  fileName: string;
  folder: string | null;
  mediaType: "IMAGE" | "VIDEO";
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  brandTag: string | null;
  productTag: string | null;
  tags: string[];
  campaignId: string | null;
  facebookPageId: string | null;
  storageProvider: string;
  downloadPath: string;
  createdAt: string | null;
}

// Preview via authenticated blob fetch — media files are never public URLs.
export default function MediaThumb({ media, className }: { media: MediaDto; className?: string }) {
  const [url, setUrl] = useState<string>("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let objectUrl = "";
    let cancelled = false;
    apiBlobUrl(media.downloadPath)
      .then((u) => { objectUrl = u; if (!cancelled) setUrl(u); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [media.downloadPath]);
  if (failed) {
    return <div className={"flex items-center justify-center bg-slate-100 text-xs text-slate-500 dark:bg-slate-800 " + (className ?? "")}>Không xem trước được</div>;
  }
  if (!url) {
    return <div className={"flex items-center justify-center bg-slate-100 text-xs text-slate-500 dark:bg-slate-800 " + (className ?? "")}>Đang tải…</div>;
  }
  return media.mediaType === "VIDEO"
    ? <video src={url} controls className={className} />
    : <img src={url} alt={media.fileName} className={className} />;
}
