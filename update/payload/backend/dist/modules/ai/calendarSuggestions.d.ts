import type { NormalizedCalendarInput } from "./aiValidation.js";
import type { BrandProfileFacts } from "./promptBuilder.js";
export interface CalendarSuggestion {
    date: string;
    weekdayVi: string;
    suggestedTime: string;
    timezone: "Asia/Ho_Chi_Minh";
    category: string;
    categoryLabel: string;
    topicPlaceholder: string;
    noteVi: string;
}
export declare function todayInHoChiMinh(now?: Date): string;
export declare function buildCalendarSuggestions(input: NormalizedCalendarInput, profile: BrandProfileFacts | null, now?: Date): {
    period: "week" | "month";
    startDate: string;
    endDate: string;
    timezone: "Asia/Ho_Chi_Minh";
    suggestions: CalendarSuggestion[];
    noteVi: string;
};
