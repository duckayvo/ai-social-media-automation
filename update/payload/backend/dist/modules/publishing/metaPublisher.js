import { MetaApiError, metaErrorFromBody } from "../facebook/metaErrors.js";
import { buildCaption, buildFeedParams, parsePublishId } from "./publishLogic.js";
export class AmbiguousPublishError extends Error {
    ambiguous = true;
    constructor(message) { super(message); this.name = "AmbiguousPublishError"; }
}
export class MetaPublisher {
    config;
    fetchFn;
    timeoutMs;
    constructor(config, fetchFn = fetch, timeoutMs = Number(process.env.META_PUBLISH_TIMEOUT_MS ?? 120000)) {
        this.config = config;
        this.fetchFn = fetchFn;
        this.timeoutMs = timeoutMs;
    }
    async postForm(pageId, edge, pageToken, form) {
        const url = "https://graph.facebook.com/" + this.config.graphApiVersion +
            "/" + encodeURIComponent(pageId) + "/" + edge;
        let res;
        try {
            res = await this.fetchFn(url, {
                method: "POST",
                headers: { Authorization: "Bearer " + pageToken },
                body: form,
                signal: AbortSignal.timeout(this.timeoutMs),
            });
        }
        catch {
            // The request may or may not have reached Meta — outcome unknown.
            throw new AmbiguousPublishError("Mất kết nối tới Meta khi đang đăng bài");
        }
        const body = await res.json().catch(() => null);
        const err = metaErrorFromBody(body, res.status);
        if (err)
            throw err;
        if (!res.ok)
            throw new MetaApiError({ httpStatus: res.status, rawMessage: "Meta trả về HTTP " + res.status });
        const id = parsePublishId(body);
        if (!id)
            throw new AmbiguousPublishError("Meta không trả về ID bài viết hợp lệ");
        return id;
    }
    form(fields) {
        const form = new FormData();
        for (const [k, v] of Object.entries(fields))
            form.set(k, v);
        return form;
    }
    /** Text and/or link post: POST /{page-id}/feed */
    async publishFeed(pageId, pageToken, input) {
        const message = input.linkUrl ? input.body : buildCaption(input.body, input.ctaText);
        return this.postForm(pageId, "feed", pageToken, this.form(buildFeedParams({ body: message, linkUrl: input.linkUrl })));
    }
    /** Single image post: POST /{page-id}/photos (published). Returns post_id when Meta provides it. */
    async publishPhoto(pageId, pageToken, input) {
        const form = this.form({ caption: buildCaption(input.body, input.ctaText, input.linkUrl), published: "true" });
        form.set("source", new Blob([new Uint8Array(input.file.body)], { type: input.file.mimeType }), input.file.fileName);
        return this.postForm(pageId, "photos", pageToken, form);
    }
    /** Unpublished photo upload for albums: POST /{page-id}/photos?published=false */
    async uploadUnpublishedPhoto(pageId, pageToken, file) {
        const form = this.form({ published: "false" });
        form.set("source", new Blob([new Uint8Array(file.body)], { type: file.mimeType }), file.fileName);
        return this.postForm(pageId, "photos", pageToken, form);
    }
    /** Multi-image album: unpublished photos, then /feed with attached_media. */
    async publishAlbum(pageId, pageToken, input) {
        const photoIds = [];
        for (const file of input.files) {
            photoIds.push(await this.uploadUnpublishedPhoto(pageId, pageToken, file));
        }
        const message = buildCaption(input.body, input.ctaText, input.linkUrl);
        return this.postForm(pageId, "feed", pageToken, this.form(buildFeedParams({ body: message, attachedMediaIds: photoIds })));
    }
    /** Video post: POST /{page-id}/videos with simple (non-resumable) upload.
     *  Limitation: very large videos should use Meta's resumable upload protocol;
     *  not implemented in Phase 5 — the media library caps video size (default
     *  200 MB) and failures surface honestly instead of being marked published. */
    async publishVideo(pageId, pageToken, input) {
        const form = this.form({ description: buildCaption(input.body, input.ctaText, input.linkUrl) });
        form.set("source", new Blob([new Uint8Array(input.file.body)], { type: input.file.mimeType }), input.file.fileName);
        return this.postForm(pageId, "videos", pageToken, form);
    }
}
