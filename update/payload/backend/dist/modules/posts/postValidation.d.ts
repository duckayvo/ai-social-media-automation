export declare const CONTENT_CATEGORIES: readonly [{
    readonly key: "product_intro";
    readonly labelVi: "Giới thiệu sản phẩm";
}, {
    readonly key: "sales";
    readonly labelVi: "Bài viết bán hàng";
}, {
    readonly key: "customer_education";
    readonly labelVi: "Giáo dục khách hàng";
}, {
    readonly key: "knowledge";
    readonly labelVi: "Chia sẻ kiến thức";
}, {
    readonly key: "recruit_agent";
    readonly labelVi: "Tuyển đại lý";
}, {
    readonly key: "recruit_distributor";
    readonly labelVi: "Tuyển nhà phân phối";
}, {
    readonly key: "promotion";
    readonly labelVi: "Khuyến mãi";
}, {
    readonly key: "branding";
    readonly labelVi: "Xây dựng thương hiệu";
}, {
    readonly key: "customer_care";
    readonly labelVi: "Chăm sóc khách hàng";
}, {
    readonly key: "engagement";
    readonly labelVi: "Nội dung tương tác";
}, {
    readonly key: "customer_feedback";
    readonly labelVi: "Feedback khách hàng";
}, {
    readonly key: "seasonal";
    readonly labelVi: "Nội dung theo mùa và sự kiện";
}];
export type ContentCategory = (typeof CONTENT_CATEGORIES)[number]["key"];
export declare function categoryLabelVi(key: string | null | undefined): string | null;
export declare const POST_STATUS_LABELS: Record<string, string>;
export declare function postStatusLabel(status: string): string;
export interface PostTargetInput {
    facebookPageId: string;
    customBody?: string | null;
    customLinkUrl?: string | null;
    customCtaText?: string | null;
    customMediaIds?: string[] | null;
    plannedScheduledAt?: string | null;
    timezone?: string | null;
}
export interface PostInput {
    title?: string | null;
    body: string;
    linkUrl?: string | null;
    ctaText?: string | null;
    category?: string | null;
    campaignId?: string | null;
    mediaIds?: string[];
    targets?: PostTargetInput[];
}
export declare class ValidationError extends Error {
    status: number;
    constructor(messageVi: string);
}
export interface NormalizedPost extends Required<Omit<PostInput, "targets">> {
    targets: Array<Required<Omit<PostTargetInput, "plannedScheduledAt">> & {
        plannedScheduledAt: Date | null;
    }>;
    status: "DRAFT" | "PLANNED";
}
export declare function validatePostInput(raw: unknown, now?: Date): NormalizedPost;
export declare function resolveTargetContent(post: {
    body: string;
    linkUrl?: string | null;
    ctaText?: string | null;
    mediaIds?: string[] | null;
}, target: {
    customBody?: string | null;
    customLinkUrl?: string | null;
    customCtaText?: string | null;
    customMediaIds?: string[] | null;
}): {
    body: string;
    linkUrl: string | null;
    ctaText: string | null;
    mediaIds: string[];
    customized: boolean;
};
