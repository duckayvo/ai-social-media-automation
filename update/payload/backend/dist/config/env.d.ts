export type AppMode = "demo" | "development" | "production";
export declare const env: {
    nodeEnv: string;
    appMode: AppMode;
    port: number;
    databaseUrl: string;
    redisUrl: string;
    jwtSecret: string;
    jwtExpiresIn: string;
    corsOrigin: string;
    metaGraphApiVersion: string;
    defaultTimezone: string;
};
export declare function isProduction(envVars?: NodeJS.ProcessEnv): boolean;
export declare function assertProductionSecrets(envVars?: NodeJS.ProcessEnv): void;
