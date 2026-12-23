type Db = any;
export interface DesktopTickResult {
    due: number;
    executed: number;
    overdue: number;
    errors: string[];
}
/** Một lượt quét: đăng mọi job đến hạn (kể cả quá hạn do máy tắt). */
export declare function desktopSchedulerTick(db: Db, now?: Date, execute?: (db: Db, jobId: string) => Promise<unknown>): Promise<DesktopTickResult>;
/** Đếm job quá hạn lúc mở app để hiện thông báo đăng bù cho người dùng. */
export declare function countOverdueJobs(db: Db, now?: Date): Promise<number>;
export declare function startDesktopScheduler(getDb: () => Promise<Db>, intervalMs?: number): {
    stop: () => void;
    tickNow: () => Promise<DesktopTickResult>;
};
export {};
