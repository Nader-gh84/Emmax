import { NextResponse } from "next/server";
import { Resend } from "resend";
import { getAppBaseUrl, isUuid } from "@/lib/app-url";
import { buildQuoteChangeRequestedEmailHtml } from "@/lib/email/quote-email";
import {
  CHANGE_REQUEST_DAILY_LIMIT,
  CHANGE_REQUEST_DAILY_WINDOW_MS,
  CHANGE_REQUEST_MAX_MESSAGE,
  CHANGE_REQUEST_MIN_MESSAGE,
  CHANGE_REQUEST_RATE_WINDOW_MS,
  isQuoteChangeRequestType,
  previewChangeRequestMessage,
  sanitizeChangeRequestMessage,
} from "@/lib/quote-change-request";
import {
  createAdminClient,
  isAdminClientConfigured,
} from "@/lib/supabase/admin";
import { logSupabaseError } from "@/lib/supabase/errors";

const GENERIC_ERROR = "Unable to send your request. Please try again.";

function jsonError(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  try {
    if (!isAdminClientConfigured()) {
      return jsonError(500, GENERIC_ERROR);
    }

    const body = (await request.json().catch(() => ({}))) as {
      token?: unknown;
      requestType?: unknown;
      message?: unknown;
    };

    const token = typeof body.token === "string" ? body.token.trim() : "";
    const requestType =
      typeof body.requestType === "string" ? body.requestType.trim() : "";
    const message = sanitizeChangeRequestMessage(body.message);

    if (!token || !isUuid(token)) {
      return jsonError(400, GENERIC_ERROR);
    }

    if (!isQuoteChangeRequestType(requestType)) {
      return jsonError(400, GENERIC_ERROR);
    }

    if (
      message.length < CHANGE_REQUEST_MIN_MESSAGE ||
      message.length > CHANGE_REQUEST_MAX_MESSAGE
    ) {
      return jsonError(400, GENERIC_ERROR);
    }

    const admin = createAdminClient();
    const { data: quote, error: quoteError } = await admin
      .from("quotes")
      .select(
        "id, user_id, status, customer_name, project_name, quote_number"
      )
      .eq("confirmation_token", token)
      .maybeSingle();

    if (quoteError) {
      logSupabaseError("POST /api/quote-change-request.quote", quoteError, {
        token,
      });
      return jsonError(500, GENERIC_ERROR);
    }

    if (!quote) {
      return jsonError(404, GENERIC_ERROR);
    }

    if (quote.status === "accepted") {
      return jsonError(
        400,
        "This quote has already been accepted. Changes cannot be requested."
      );
    }

    if (quote.status === "declined") {
      return jsonError(
        400,
        "This quote has already been declined. Changes cannot be requested."
      );
    }

    if (quote.status !== "sent") {
      return jsonError(400, GENERIC_ERROR);
    }

    const { data: recentRows, error: recentError } = await admin
      .from("quote_change_requests")
      .select("created_at")
      .eq("quote_id", quote.id)
      .order("created_at", { ascending: false })
      .limit(CHANGE_REQUEST_DAILY_LIMIT);

    if (recentError) {
      logSupabaseError("POST /api/quote-change-request.rate", recentError, {
        quoteId: quote.id,
      });
      return jsonError(500, GENERIC_ERROR);
    }

    const now = Date.now();
    const recent = recentRows ?? [];
    const latest = recent[0]?.created_at
      ? new Date(recent[0].created_at).getTime()
      : null;
    if (latest !== null && now - latest < CHANGE_REQUEST_RATE_WINDOW_MS) {
      return jsonError(
        429,
        "Please wait a moment before sending another request."
      );
    }

    if (recent.length >= CHANGE_REQUEST_DAILY_LIMIT) {
      const oldestOfWindow = recent[recent.length - 1]?.created_at
        ? new Date(recent[recent.length - 1].created_at).getTime()
        : null;
      if (
        oldestOfWindow !== null &&
        now - oldestOfWindow < CHANGE_REQUEST_DAILY_WINDOW_MS
      ) {
        return jsonError(
          429,
          "Please wait a moment before sending another request."
        );
      }
    }

    const { error: insertError } = await admin
      .from("quote_change_requests")
      .insert({
        quote_id: quote.id,
        user_id: quote.user_id,
        request_type: requestType,
        message,
        status: "open",
      });

    if (insertError) {
      logSupabaseError("POST /api/quote-change-request.insert", insertError, {
        quoteId: quote.id,
      });
      return jsonError(500, GENERIC_ERROR);
    }

    const customerName = quote.customer_name?.trim() || "A customer";
    const quoteTitle =
      quote.project_name?.trim() ||
      quote.quote_number?.trim() ||
      "your quote";
    const preview = previewChangeRequestMessage(message);
    const notificationMessage = `${customerName} requested changes on ${quoteTitle}: ${preview}`;

    const { error: notificationError } = await admin
      .from("notifications")
      .insert({
        user_id: quote.user_id,
        type: "change_requested",
        quote_id: quote.id,
        message: notificationMessage,
        metadata: {
          request_type: requestType,
          customer_name: customerName,
          project_name: quoteTitle,
        },
      });

    if (notificationError) {
      logSupabaseError(
        "POST /api/quote-change-request.notification",
        notificationError,
        { quoteId: quote.id }
      );
    }

    await notifyOwnerByEmail({
      admin,
      userId: quote.user_id,
      customerName,
      quoteTitle,
      preview,
      quoteId: quote.id,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[POST /api/quote-change-request]", error);
    return jsonError(500, GENERIC_ERROR);
  }
}

async function notifyOwnerByEmail({
  admin,
  userId,
  customerName,
  quoteTitle,
  preview,
  quoteId,
}: {
  admin: ReturnType<typeof createAdminClient>;
  userId: string;
  customerName: string;
  quoteTitle: string;
  preview: string;
  quoteId: string;
}) {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return;

    const { data: profile } = await admin
      .from("business_profiles")
      .select("email")
      .eq("user_id", userId)
      .maybeSingle();

    let contractorEmail = profile?.email?.trim() || "";
    if (!contractorEmail) {
      const { data: authUser } = await admin.auth.admin.getUserById(userId);
      contractorEmail = authUser.user?.email?.trim() || "";
    }
    if (!contractorEmail) return;

    const dashboardUrl = `${getAppBaseUrl()}/dashboard/quotes?selected=${encodeURIComponent(quoteId)}`;
    const html = buildQuoteChangeRequestedEmailHtml({
      customerName,
      quoteTitle,
      preview,
      dashboardUrl,
    });

    const resend = new Resend(apiKey);
    const fromEmail =
      process.env.RESEND_FROM_EMAIL ?? "EmaX <onboarding@resend.dev>";
    await resend.emails.send({
      from: fromEmail,
      to: [contractorEmail],
      subject: `Change requested — ${quoteTitle}`,
      html,
    });
  } catch (error) {
    console.error(
      "[POST /api/quote-change-request] Owner email failed (request still saved):",
      error
    );
  }
}
