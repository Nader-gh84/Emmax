export const QUOTE_CHANGE_REQUEST_TYPES = [
  "discount",
  "add_items",
  "remove_items",
  "change_quantities",
  "other",
] as const;

export type QuoteChangeRequestType =
  (typeof QUOTE_CHANGE_REQUEST_TYPES)[number];

export const CHANGE_REQUEST_MIN_MESSAGE = 1;
export const CHANGE_REQUEST_MAX_MESSAGE = 1000;
export const CHANGE_REQUEST_UI_MIN_MESSAGE = 3;
export const CHANGE_REQUEST_RATE_WINDOW_MS = 30_000;
export const CHANGE_REQUEST_DAILY_LIMIT = 5;
export const CHANGE_REQUEST_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function isQuoteChangeRequestType(
  value: string
): value is QuoteChangeRequestType {
  return (QUOTE_CHANGE_REQUEST_TYPES as readonly string[]).includes(value);
}

/** Trim, drop control characters (keep newline/tab), cap length. */
export function sanitizeChangeRequestMessage(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, CHANGE_REQUEST_MAX_MESSAGE);
}

export function previewChangeRequestMessage(message: string, max = 80): string {
  const compact = message.replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max).trimEnd()}…`;
}
