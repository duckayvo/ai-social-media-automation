import type { MetaConfig } from "../facebook/metaConfig.js";
import type { FetchFn } from "../facebook/metaClient.js";
export declare class AmbiguousPublishError extends Error {
    readonly ambiguous = true;
    constructor(message: string);
}
export interface PublishMediaFile {
    fileName: string;
    mimeType: string;
    body: Buffer;
}
export declare class MetaPublisher {
    private readonly config;
    private readonly fetchFn;
    private readonly timeoutMs;
    constructor(config: MetaConfig, fetchFn?: FetchFn, timeoutMs?: number);
    private postForm;
    private form;
    /** Text and/or link post: POST /{page-id}/feed */
    publishFeed(pageId: string, pageToken: string, input: {
        body: string;
        linkUrl?: string | null;
        ctaText?: string | null;
    }): Promise<string>;
    /** Single image post: POST /{page-id}/photos (published). Returns post_id when Meta provides it. */
    publishPhoto(pageId: string, pageToken: string, input: {
        body: string;
        ctaText?: string | null;
        linkUrl?: string | null;
        file: PublishMediaFile;
    }): Promise<string>;
    /** Unpublished photo upload for albums: POST /{page-id}/photos?published=false */
    uploadUnpublishedPhoto(pageId: string, pageToken: string, file: PublishMediaFile): Promise<string>;
    /** Multi-image album: unpublished photos, then /feed with attached_media. */
    publishAlbum(pageId: string, pageToken: string, input: {
        body: string;
        ctaText?: string | null;
        linkUrl?: string | null;
        files: PublishMediaFile[];
    }): Promise<string>;
    /** Video post: POST /{page-id}/videos with simple (non-resumable) upload.
     *  Limitation: very large videos should use Meta's resumable upload protocol;
     *  not implemented in Phase 5 — the media library caps video size (default
     *  200 MB) and failures surface honestly instead of being marked published. */
    publishVideo(pageId: string, pageToken: string, input: {
        body: string;
        ctaText?: string | null;
        linkUrl?: string | null;
        file: PublishMediaFile;
    }): Promise<string>;
}
