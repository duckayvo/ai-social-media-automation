// Phase 4 — weekly/monthly content-calendar SUGGESTIONS (pure, unit-tested).
// Deterministic rotation across the 12 content categories. Suggestions only:
// nothing here schedules or publishes anything (Phase 5 owns publishing).
// Dates are Asia/Ho_Chi_Minh calendar dates; suggested times are local times.
import { CONTENT_CATEGORIES } from "../posts/postValidation.js";
import type { NormalizedCalendarInput } from "./aiValidation.js";
import type { BrandProfileFacts } from "./promptBuilder.js";

export interface CalendarSuggestion {
  date: string; // YYYY-MM-DD (Asia/Ho_Chi_Minh)
  weekdayVi: string;
  suggestedTime: string; // HH:mm local
  timezone: "Asia/Ho_Chi_Minh";
  category: string;
  categoryLabel: string;
  topicPlaceholder: string;
  noteVi: string;
}

const WEEKDAY_VI = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const TIME_SLOTS = ["09:00", "12:00", "19:30", "20:30", "08:00", "18:00", "21:00"];
// Weekday patterns (Mon=1..Sun=0) for N posts/week, spread across the week.
const DAY_PATTERNS: Record<number, number[]> = {
  1: [3],
  2: [2, 5],
  3: [1, 3, 5],
  4: [1, 3, 5, 0],
  5: [1, 2, 3, 5, 6],
  6: [1, 2, 3, 4, 5, 6],
  7: [1, 2, 3, 4, 5, 6, 0],
};

export function todayInHoChiMinh(now: Date = new Date()): string {
  // en-CA gives YYYY-MM-DD; timeZone pins the calendar date to Vietnam.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

function parseDate(yyyyMmDd: string): Date {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function topicPlaceholder(
  categoryLabel: string,
  profile: BrandProfileFacts | null,
): string {
  const productLine = profile?.productInfo
    ?.split(/\n+/)
    .map((s) => s.trim())
    .find((s) => s.length > 0);
  if (profile && productLine) {
    return categoryLabel + " — gợi ý chủ đề từ hồ sơ thương hiệu: " + productLine.slice(0, 120) +
      " [kiểm tra lại thông tin trước khi viết bài]";
  }
  if (profile) {
    return categoryLabel + " cho " + profile.brandName + " — [điền chủ đề/sản phẩm cụ thể do bạn cung cấp]";
  }
  return categoryLabel + " — [điền chủ đề/sản phẩm cụ thể do bạn cung cấp]";
}

export function buildCalendarSuggestions(
  input: NormalizedCalendarInput,
  profile: BrandProfileFacts | null,
  now: Date = new Date(),
): { period: "week" | "month"; startDate: string; endDate: string; timezone: "Asia/Ho_Chi_Minh"; suggestions: CalendarSuggestion[]; noteVi: string } {
  const startDate = input.startDate ?? todayInHoChiMinh(now);
  const start = parseDate(startDate);
  const totalDays = input.period === "week"
    ? 7
    : new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate() - start.getUTCDate() + 1;
  const allowedWeekdays = new Set(DAY_PATTERNS[input.postsPerWeek]);
  const suggestions: CalendarSuggestion[] = [];
  let categoryIndex = 0;
  for (let offset = 0; offset < totalDays; offset += 1) {
    const day = new Date(start.getTime() + offset * 86400000);
    if (!allowedWeekdays.has(day.getUTCDay())) continue;
    const category = CONTENT_CATEGORIES[categoryIndex % CONTENT_CATEGORIES.length];
    suggestions.push({
      date: formatDate(day),
      weekdayVi: WEEKDAY_VI[day.getUTCDay()],
      suggestedTime: TIME_SLOTS[suggestions.length % TIME_SLOTS.length],
      timezone: "Asia/Ho_Chi_Minh",
      category: category.key,
      categoryLabel: category.labelVi,
      topicPlaceholder: topicPlaceholder(category.labelVi, profile),
      noteVi: "Gợi ý kế hoạch — chưa lên lịch, chưa đăng. Lưu thành bản nháp rồi chỉnh sửa trước khi dùng.",
    });
    categoryIndex += 1;
  }
  const end = new Date(start.getTime() + (totalDays - 1) * 86400000);
  return {
    period: input.period,
    startDate,
    endDate: formatDate(end),
    timezone: "Asia/Ho_Chi_Minh",
    suggestions,
    noteVi: "Đây là gợi ý lịch nội dung (luân phiên 12 nhóm), không phải lịch đăng tự động. Đăng/lên lịch thật thuộc Phase 5.",
  };
}
