import { type StorageConfig } from "./mediaStorage.js";
type Db = any;
export declare function mediaToDto(asset: Db): Db;
export declare function uploadMedia(db: Db, args: {
    organizationId: string;
    userId: string;
    fileName: string;
    mimeType: string;
    body: Buffer;
    folder?: unknown;
    tags?: unknown;
    brandTag?: unknown;
    productTag?: unknown;
    campaignId?: unknown;
    facebookPageId?: unknown;
    storage?: StorageConfig;
}): Promise<{
    media: any;
    storageNoticeVi: string;
}>;
export declare function listMedia(db: Db, args: {
    organizationId: string;
    search?: string;
    mediaType?: string;
    folder?: string;
    tag?: string;
    brandTag?: string;
    productTag?: string;
    campaignId?: string;
    page?: number;
    pageSize?: number;
}): Promise<{
    media: any;
    total: any;
    page: number;
    pageSize: number;
}>;
export declare function getMediaFile(db: Db, organizationId: string, id: string, storage?: StorageConfig): Promise<{
    body: Buffer<ArrayBufferLike>;
    mimeType: any;
    fileName: any;
} | null>;
export declare function renameMedia(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    input: unknown;
}): Promise<any>;
export declare function deleteMedia(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    storage?: StorageConfig;
}): Promise<{
    id: string;
    deleted: boolean;
} | null>;
export {};
