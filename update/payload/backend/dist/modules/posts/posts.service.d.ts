type Db = any;
export declare function postToDto(post: Db): Db;
export declare function createPost(db: Db, args: {
    organizationId: string;
    userId: string;
    input: unknown;
}): Promise<{
    post: any;
    warnings: string[];
}>;
export declare function listPosts(db: Db, args: {
    organizationId: string;
    search?: string;
    status?: string;
    category?: string;
    campaignId?: string;
    page?: number;
    pageSize?: number;
}): Promise<{
    posts: any;
    total: any;
    page: number;
    pageSize: number;
}>;
export declare function getPost(db: Db, organizationId: string, id: string): Promise<any>;
export declare function updatePost(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
    input: unknown;
}): Promise<{
    post: any;
    warnings: string[];
} | null>;
export declare function duplicatePost(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
}): Promise<any>;
export declare function deletePost(db: Db, args: {
    organizationId: string;
    userId: string;
    id: string;
}): Promise<{
    id: string;
    deleted: boolean;
} | null>;
export declare function listCampaigns(db: Db, organizationId: string): Promise<any>;
export declare function createCampaign(db: Db, args: {
    organizationId: string;
    userId: string;
    input: unknown;
}): Promise<any>;
export {};
