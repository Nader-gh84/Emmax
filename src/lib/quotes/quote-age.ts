import { formatProjectDate } from "@/types/project";
import type { Quote } from "@/types/quote";

/** Draft / waiting-for-price quotes with no update after this many days. */
export const IDLE_AFTER_DAYS = 7;
/** Sent quotes with no customer reply for at least this many days. */
export const NO_REPLY_AFTER_DAYS = 3;
/** Sent quotes with no customer reply after this many days. */
export const FOLLOW_UP_AFTER_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type QuoteAgeTone = "neutral" | "warning" | "danger" | "muted";

export type QuoteAgeInfo = {
  label: string;
  tone: QuoteAgeTone;
};

function parseTime(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function daysBetween(fromMs: number, nowMs: number): number {
  return Math.floor((nowMs - fromMs) / MS_PER_DAY);
}

function isExpired(quote: Quote, nowMs: number): boolean {
  const sentMs = parseTime(quote.sent_at);
  if (sentMs === null) return false;
  const validityDays = Number(quote.validity_days);
  const days = Number.isFinite(validityDays) ? validityDays : 0;
  return nowMs > sentMs + days * MS_PER_DAY;
}

/**
 * Follow-up / idle chip for a quote list card.
 * Uses stored timestamps only — never hides a quote.
 */
export function getQuoteAgeInfo(quote: Quote): QuoteAgeInfo | null {
  const nowMs = Date.now();

  if (quote.status === "accepted") {
    const accepted = quote.confirmed_at || quote.updated_at;
    return {
      label: `Accepted ${formatProjectDate(accepted)}`,
      tone: "neutral",
    };
  }

  if (quote.status === "sent") {
    if (isExpired(quote, nowMs)) {
      return { label: "Expired", tone: "muted" };
    }

    if (!quote.confirmed_at) {
      const sentMs = parseTime(quote.sent_at) ?? parseTime(quote.updated_at);
      if (sentMs !== null) {
        const days = daysBetween(sentMs, nowMs);
        if (days > FOLLOW_UP_AFTER_DAYS) {
          return { label: `Follow up · ${days} days`, tone: "danger" };
        }
        if (days >= NO_REPLY_AFTER_DAYS) {
          return { label: `No reply · ${days} days`, tone: "warning" };
        }
      }
    }

    return null;
  }

  // Draft covers "waiting for price" — quote.status stays draft until send.
  if (quote.status === "draft") {
    const changedMs =
      parseTime(quote.updated_at) ?? parseTime(quote.created_at);
    if (changedMs === null) return null;
    const days = daysBetween(changedMs, nowMs);
    if (days > IDLE_AFTER_DAYS) {
      return { label: `Idle ${days} days`, tone: "warning" };
    }
  }

  return null;
}
