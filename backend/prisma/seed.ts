// Seed: role catalogue only (no demo users, no fake Facebook data).
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
const roles = [
  ["SUPER_ADMIN", "Quản trị hệ thống", "Toàn quyền nền tảng"],
  ["ADMIN", "Quản trị tổ chức", "Quản lý kết nối, người dùng và nội dung của tổ chức"],
  ["MARKETING_MANAGER", "Quản lý marketing", "Kết nối Fanpage, lên lịch, phân tích"],
  ["CONTENT_CREATOR", "Người tạo nội dung", "Tạo/sửa nội dung và media"],
  ["VIEWER", "Người xem", "Chỉ xem phân tích"],
] as const;
async function main() {
  for (const [key, displayNameVi, descriptionVi] of roles) {
    await prisma.roleDefinition.upsert({ where: { key }, update: { displayNameVi, descriptionVi }, create: { key, displayNameVi, descriptionVi } });
  }
  console.log("Seed roles xong:", roles.length);
}
main().finally(() => prisma.$disconnect());
