export declare const IMAGE_EXTENSIONS: Record<string, string>;
export declare const VIDEO_EXTENSIONS: Record<string, string>;
export interface MediaLimits {
    maxImageBytes: number;
    maxVideoBytes: number;
}
export declare function mediaLimitsFromEnv(env?: Record<string, string | undefined>): MediaLimits;
export interface ValidatedMedia {
    mediaType: "IMAGE" | "VIDEO";
    extension: string;
    mimeType: string;
    width: number | null;
    height: number | null;
}
export declare function validateMediaUpload(input: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    head: Buffer;
    limits: MediaLimits;
}): ValidatedMedia;
export declare function sanitizeFileName(fileName: string): string;
