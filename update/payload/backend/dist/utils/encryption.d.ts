export declare function loadEncryptionKey(raw: string | undefined): Buffer;
export declare function encryptToken(plaintext: string, key: Buffer): string;
export declare function decryptToken(payload: string, key: Buffer): string;
