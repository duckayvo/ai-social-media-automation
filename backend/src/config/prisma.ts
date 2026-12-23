// Lazy Prisma client: loaded dynamically so /health and imports work before
// `prisma generate` has run (Docker build runs generate; see DEPLOYMENT.md).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let client: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getPrisma(): Promise<any> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL chưa được cấu hình");
  if (!client) {
    const mod: any = await import("@prisma/client");
    client = new mod.PrismaClient();
  }
  return client;
}
export function databaseConfigured(): boolean { return Boolean(process.env.DATABASE_URL); }
