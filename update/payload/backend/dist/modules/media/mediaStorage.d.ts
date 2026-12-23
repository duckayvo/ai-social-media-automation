export type StorageProvider = "local" | "s3";
export interface StorageConfig {
    provider: StorageProvider;
    localDir: string;
    s3: {
        endpoint: string;
        region: string;
        bucket: string;
        accessKey: string;
        secretKey: string;
    } | null;
}
export declare function storageConfigFromEnv(env?: Record<string, string | undefined>): StorageConfig;
export declare function storageReady(config: StorageConfig): {
    ready: boolean;
    messageVi: string;
};
export declare function buildStorageKey(organizationId: string, extension: string, now?: Date): string;
export declare function signS3Request(input: {
    method: string;
    url: URL;
    region: string;
    accessKey: string;
    secretKey: string;
    payloadHash: string;
    now?: Date;
}): Record<string, string>;
export declare function putObject(config: StorageConfig, key: string, body: Buffer, contentType: string): Promise<void>;
export declare function getObject(config: StorageConfig, key: string): Promise<Buffer>;
export declare function deleteObject(config: StorageConfig, key: string): Promise<void>;
