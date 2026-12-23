import { type MetaConfig } from "./metaConfig.js";
export declare const facebookRouter: import("express-serve-static-core").Router;
declare global {
    namespace Express {
        interface Request {
            metaConfig?: MetaConfig;
        }
    }
}
