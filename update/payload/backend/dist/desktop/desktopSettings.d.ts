export interface DesktopSettings {
    metaAppId?: string;
    metaAppSecret?: string;
    metaGraphApiVersion?: string;
    includeReadInsights?: boolean;
    aiApiKey?: string;
    aiModel?: string;
    aiBaseUrl?: string;
}
export declare function loadDesktopSettings(settingsFile: string, key: Buffer): DesktopSettings;
export declare function saveDesktopSettings(settingsFile: string, key: Buffer, settings: DesktopSettings): void;
/** Đưa cài đặt vào process.env để các module Meta/AI hiện tại đọc như cũ. */
export declare function applyDesktopSettingsToEnv(settings: DesktopSettings, env?: NodeJS.ProcessEnv): void;
/** DTO an toàn cho màn hình Cài đặt: không chứa secret nguyên văn. */
export declare function maskedDesktopSettings(settings: DesktopSettings): {
    metaAppId: string;
    metaAppSecretConfigured: boolean;
    metaAppSecretMasked: string | null;
    metaGraphApiVersion: string;
    includeReadInsights: boolean;
    aiApiKeyConfigured: boolean;
    aiApiKeyMasked: string | null;
    aiModel: string;
    aiBaseUrl: string;
};
