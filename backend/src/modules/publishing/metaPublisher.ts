// Phase 5 — real publishing calls to the official Meta Graph API.
// Server-side only; the Page token travels in the Authorization header and is
// never logged or returned. A publish counts as success ONLY when Meta returns
// a valid object ID; a missing/unparseable ID or a lost response is ambiguous
// and must never be auto-reposted blindly.
import type { MetaConfig } from "../facebook/metaConfig.js";
import { MetaApiError, metaErrorFromBody } from "../facebook/metaErrors.js";
import type { FetchFn } from "../facebook/metaClient.js";
import { buildCaption, buildFeedParams, parsePublishId } from "./publishLogic.js";

export class AmbiguousPublishError extends Error {
  readonly ambiguous = true;
  constructor(message: string) { super(message); this.name = "AmbiguousPublishError"; }
}

export interface PublishMediaFile {
  fileName: string;
  mimeType: string;
  body: Buffer;
}

export class MetaPublisher {
  constructor(
    private readonly config: MetaConfig,
    private readonly fetchFn: FetchFn = fetch,
    private readonly timeoutMs: number = Number(process.env.META_PUBLISH_TIMEOUT_MS ?? 120000),
  ) {}

  private async postForm(pageId: string, edge: string, pageToken: string, form: FormData): Promise<string> {
    const url = "https://graph.facebook.com/" + this.config.graphApiVersion +
      "/" + encodeURIComponent(pageId) + "/" + edge;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: "POST",
        headers: { Authorization: "Bearer " + pageToken },
        body: form,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // The request may or may not have reached Meta — outcome unknown.
      throw new AmbiguousPublishError("Mất kết nối tới Meta khi đang đăng bài");
    }
    const body: unknown = await res.json().catch(() => null);
    const err = metaErrorFromBody(body, res.status);
    if (err) throw err;
    if (!res.ok) throw new MetaApiError({ httpStatus: res.status, rawMessage: "Meta trả về HTTP " + res.status });
    const id = parsePublishId(body);
    if (!id) throw new AmbiguousPublishError("Meta không trả về ID bài viết hợp lệ");
    return id;
  }

  private form(fields: Record<string, string>): FormData {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    return form;
  }

  /** Text and/or link post: POST /{page-id}/feed */
  async publishFeed(pageId: string, pageToken: string, input: { body: string; linkUrl?: string | null; ctaText?: string | null }): Promise<string> {
    const message = input.linkUrl ? input.body : buildCaption(input.body, input.ctaText);
    return this.postForm(pageId, "feed", pageToken,
      this.form(buildFeedParams({ body: message, linkUrl: input.linkUrl })));
  }

  /** Single image post: POST /{page-id}/photos (published). Returns post_id when Meta provides it. */
  async publishPhoto(pageId: string, pageToken: string, input: {
    body: string; ctaText?: string | null; linkUrl?: string | null; file: PublishMediaFile;
  }): Promise<string> {
    const form = this.form({ caption: buildCaption(input.body, input.ctaText, input.linkUrl), published: "true" });
    form.set("source", new Blob([new Uint8Array(input.file.body)], { type: input.file.mimeType }), input.file.fileName);
    return this.postForm(pageId, "photos", pageToken, form);
  }

  /** Unpublished photo upload for albums: POST /{page-id}/photos?published=false */
  async uploadUnpublishedPhoto(pageId: string, pageToken: string, file: PublishMediaFile): Promise<string> {
    const form = this.form({ published: "false" });
    form.set("source", new Blob([new Uint8Array(file.body)], { type: file.mimeType }), file.fileName);
    return this.postForm(pageId, "photos", pageToken, form);
  }

  /** Multi-image album: unpublished photos, then /feed with attached_media. */
  async publishAlbum(pageId: string, pageToken: string, input: {
    body: string; ctaText?: string | null; linkUrl?: string | null; files: PublishMediaFile[];
  }): Promise<string> {
    const photoIds: string[] = [];
    for (const file of input.files) {
      photoIds.push(await this.uploadUnpublishedPhoto(pageId, pageToken, file));
    }
    const message = buildCaption(input.body, input.ctaText, input.linkUrl);
    return this.postForm(pageId, "feed", pageToken,
      this.form(buildFeedParams({ body: message, attachedMediaIds: photoIds })));
  }

  /** Video post: POST /{page-id}/videos with simple (non-resumable) upload.
   *  Limitation: very large videos should use Meta's resumable upload protocol;
   *  not implemented in Phase 5 — the media library caps video size (default
   *  200 MB) and failures surface honestly instead of being marked published. */
  async publishVideo(pageId: string, pageToken: string, input: {
    body: string; ctaText?: string | null; linkUrl?: string | null; file: PublishMediaFile;
  }): Promise<string> {
    const form = this.form({ description: buildCaption(input.body, input.ctaText, input.linkUrl) });
    form.set("source", new Blob([new Uint8Array(input.file.body)], { type: input.file.mimeType }), input.file.fileName);
    return this.postForm(pageId, "videos", pageToken, form);
  }
}
