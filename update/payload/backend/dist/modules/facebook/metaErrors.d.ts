import type { PageStatusKey } from "./pageStatus.js";
export declare class MetaApiError extends Error {
    readonly code: number | null;
    readonly subcode: number | null;
    readonly httpStatus: number;
    readonly status: PageStatusKey;
    readonly messageVi: string;
    constructor(input: {
        code?: number | null;
        subcode?: number | null;
        httpStatus?: number;
        rawMessage?: string;
    });
}
export declare function mapMetaErrorCode(code: number | null): {
    status: PageStatusKey;
    messageVi: string;
};
/** Returns a MetaApiError when the Graph response body carries an error, else null. */
export declare function metaErrorFromBody(body: unknown, httpStatus: number): MetaApiError | null;
