# EmaX project status

Read-only audit of the codebase as of **1 January 2027 (America/Vancouver)**.  
No secrets are included. Environment **variable names** only.

This is a Next.js trade-business app: voice quotes, supplier pricing, customer accept, then a job (project) with money, crew, and Today schedule. The quote pipeline is the most complete path. Customer invoices (“Final Invoice”) and some money tables exist in the database but are not a finished product yet.

---

## 1. Routes and pages

Status: **Working** = wired to real data and actions. **Partial** = real data but missing pieces. **Placeholder** = marketing/UI with little or no live product data. **Unused** = still in the repo but redirected or not the main path.

### Public / marketing pages

| Page | What it is | Status |
|------|------------|--------|
| `/` | Landing / marketing home | Working (marketing) |
| `/about` | About page (design port) | Placeholder |
| `/features` | Features page (design port) | Placeholder |
| `/pricing` | Pricing page (design port) | Placeholder |
| `/login` | Sign in | Working |
| `/signup` | Sign up | Working |
| `/onboarding` | Business profile after signup | Working |
| `/quote/confirm/[token]` | Customer: accept, decline, or request changes | Working |
| `/supplier-ack/[token]` | Supplier: “we received your materials list” | Working |
| `/order-confirm/[token]` | Supplier: confirm a materials order | Working |

### Signed-in app pages

| Page | What it is | Status |
|------|------------|--------|
| `/dashboard` | Home: live counts, next-up, week snapshot | Working |
| `/dashboard/inbox` | Notifications (bell + list) | Working |
| `/dashboard/customers` | Customer list | Working |
| `/dashboard/customers/[id]` | Customer detail + money rollup | Partial |
| `/dashboard/customers/[id]/projects/[projectId]` | Job detail (overview, money, crew, expenses) | Partial |
| `/dashboard/customers/[id]/projects/[projectId]/order-materials` | Order materials for a job | Working |
| `/dashboard/suppliers` | Supplier list | Working |
| `/dashboard/suppliers/[id]` | Supplier detail + invoices/payments | Partial |
| `/dashboard/employees` | Employee list + labour invoices/payments | Partial |
| `/dashboard/employees/[id]` | Employee detail | Partial |
| `/dashboard/projects` | **Create Quote** (voice capture + 10-step panel) | Working |
| `/dashboard/quotes` | **My Quotes** (cards + 10-step panel) | Working |
| `/dashboard/voice-quote-builder` | Standalone voice quote editor (same builder, not the main nav) | Working / Unused as nav |
| `/dashboard/today` | Day schedule, alerts, voice commands | Working |
| `/dashboard/settings` | Business, markup, labour quoting, employees | Working |
| `/dashboard/calendar` | Redirects to Today | Unused |

Sidebar also shows **Invoices — Coming soon** (not a real page).

### API routes

| Route | Purpose | Status |
|-------|---------|--------|
| `POST /api/transcribe` | Whisper + optional GPT extract | Working (no login) |
| `POST /api/extract-quote` | GPT extract from text | Working (no login) |
| `POST /api/tts` | Speak Ema’s voice | Working (no login) |
| `POST /api/ema-turn` | Materials-review conversation | Working (login) |
| `POST /api/landing-voice` | Landing-page Ema chatter | Working (no login) |
| `POST /api/today-voice-command` | Today page voice commands | Working (no login) |
| `POST /api/em-call/session` | Start in-app Ema call | Working (login) |
| `POST /api/em-call/turn` | Ema call turn (tools) | Working (login) |
| `POST /api/em-call/end` | End Ema call | Working (login) |
| `POST /api/generate-pdf` | Build quote PDF | Working (no login) |
| `POST /api/send-quote` | Email quote + PDF to customer | Working (**no login required**) |
| `GET/POST /api/quotes/confirm` | Load / accept public quote | Working (public token) |
| `POST /api/quotes/decline` | Decline public quote | Working (public token) |
| `POST /api/quote-change-request` | Customer change request | Working (public token) |
| `POST /api/send-supplier` | Email materials list to supplier | Working (login) |
| `GET/POST /api/supplier-ack` | Supplier ack link | Working (public token) |
| `POST /api/extract-supplier-pricing` | AI extract supplier prices | Working (login) |
| `GET/POST /api/material-orders/confirm` | Supplier order confirm | Working (public token) |
| `POST /api/material-orders/send` | Send order to supplier | Working (login) |
| `POST /api/material-orders/[id]/mark-received` | Mark materials received | Working (login) |
| `POST /api/notifications` | Create inbox row | Working (login) |
| `POST /api/onboarding/save-profile` | Save onboarding | Working (login) |
| `POST /api/projects/[id]/start` | Start job | Working (login) |
| `PATCH /api/projects/[id]/start-date` | Set start date | Working (login) |
| `PATCH /api/projects/[id]/overview` | Edit job overview | Working (login) |
| `POST /api/projects/[id]/employees` | Assign crew | Working (login) |
| `POST /api/projects/[id]/notify-employees` | Email crew at start | Working (login) |

---

## 2. Database

Migrations live in `supabase/migrations/` (001–046). Almost every app table has **RLS enabled** in those files, with “users can only see their own rows” policies. **Exception:** `quote_change_requests` is used in code but **has no migration in this repo**, so RLS for it is **unknown here**. Writes go through the **service-role** server client.

### Tables (all found in migrations or code)

| Table | Purpose | Who uses it | RLS in repo | Status |
|-------|---------|-------------|-------------|--------|
| `business_profiles` | Company name, email, onboarding, branding | Onboarding, settings, PDFs, emails | Yes | In use |
| `suppliers` | Supplier contacts | Suppliers pages, send-to-supplier | Yes | In use |
| `customers` | Customer contacts | Customers, quotes | Yes | In use |
| `quotes` | Quote documents + materials JSON + status | Create Quote, My Quotes, public confirm | Yes | In use |
| `notifications` | Inbox / bell | Inbox, confirm/decline/ack, change request | Yes | In use |
| `projects` | Job created from a quote | Jobs, start project, dashboard | Yes | In use |
| `material_orders` | Order sent to supplier after accept | Order materials, public order confirm | Yes | In use |
| `employees` | Crew | Employees, settings, start emails | Yes | In use |
| `project_employees` | Who is on a job | Job detail, start flow | Yes | In use |
| `tasks` | Job tasks | Job detail, Today | Yes | In use |
| `project_expenses` | Extra buys / other costs | Job money, customer rollup | Yes | In use |
| `project_payments` | Customer/supplier payments on a job | Job money card | Yes | In use |
| `time_entries` | Hours (quote estimate + actual) | Labour, job time, payments | Yes | In use |
| `project_activity` | Job activity log | Job/customer pages | Yes | In use |
| `change_orders` | Extra work on a job | Job/customer financials | Yes | Partial (schema + UI; not a full change-order product) |
| `supplier_invoice_sequences` | Numbering for supplier invoices | Supplier accounting | Yes | In use |
| `supplier_invoices` | What you owe suppliers | Supplier pages, Today | Yes | In use |
| `supplier_payments` | Payments to suppliers | Supplier pages | Yes | In use |
| `supplier_payment_allocations` | Which payment covers which invoice | Supplier accounting | Yes | In use |
| `labour_invoice_sequences` | Numbering for labour invoices | Labour accounting | Yes | In use |
| `labour_invoices` | What you owe crew | Employees pages | Yes | In use |
| `labour_invoice_time_entries` | Hours on a labour invoice | Labour payment actions | Yes | In use |
| `labour_payments` | Payments to crew | Employees pages | Yes | In use |
| `labour_payment_allocations` | Payment ↔ invoice | Labour payment actions | Yes | In use |
| `customer_documents` | Files on a customer | Customer detail | Yes | In use |
| `customer_notes` | Notes on a customer | Customer detail | Yes | In use |
| `schedule_items` | Today calendar items | Today, Dashboard | Yes | In use |
| `final_invoice_sequences` | Numbering for customer invoices | **No app queries found** | Yes | Unused (schema only) |
| `final_invoices` | Customer final invoice | **No app queries found** | Yes | Unused (schema only) |
| `final_invoice_lines` | Lines on a final invoice | **No app queries found** | Yes | Unused (schema only) |
| `quote_change_requests` | Customer “please change this quote” | Public API insert + rate-limit reads | **Not in repo migrations** | Partial (write + notify; **no dashboard “handle it” UI**) |

Storage buckets (from migrations): `quote-pdfs`, expense receipts, customer avatars, supplier logos.

### Check constraints / allowed values (from SQL + code)

| Thing | Allowed values (SQL) | What the app uses |
|-------|----------------------|-------------------|
| Quote `status` | `draft`, `sent`, `accepted`, `declined` | Same. Pipeline “Waiting for Price” is **not** a quote status — it is inferred in the UI. |
| Notification `type` (`notifications_type_check` in last migration 020) | `draft_quote`, `quote_accepted`, `quote_declined`, `supplier_price`, `materials_confirmed`, `employee_clock` | Code **also** inserts `change_requested`. If production SQL was not updated, that insert can fail (the change request itself can still save). |
| Project `status` | `active`, `in_progress`, `completed`, `on_hold` | Same |
| Material order `status` | `sent`, `confirmed` | Same |
| Quote display | `detailed` / `merged` | Merge/Unmerge on Create Quote |
| Quote PDF template | `classic_blue`, `bold_green`, `modern_teal` | Settings + PDF |
| Customer type | `residential`, `commercial` | Customer forms |
| Employee pay | `hourly` / `salary`; period `weekly` / `biweekly` / `monthly` | Employee forms |
| Change order `status` | `pending`, `approved`, `rejected` | Job financials |
| Labour/supplier invoice `status` | `pending_confirmation`, `confirmed`, `voided` | Confirm-payment UIs |
| Final invoice `status` | `draft`, `issued`, `voided` | Unused in app |
| Schedule item status / priority | `todo`…`cancelled`; `high`/`medium`/`low` | Today |

---

## 3. Quote pipeline (10 steps)

The ladder is **inferred** from quote/project/order timestamps. There is no `workflow_steps` column. Shared UI: `ProjectsProcessColumn`. Names come from `PRE_INVOICE_WORKFLOW_STEPS`.

| # | Name on screen | Implemented? | Where state lives | What moves it forward |
|---|----------------|--------------|-------------------|------------------------|
| 1 | List Materials | Yes | Quote has materials (JSON) after voice/save | Record + Confirm Materials (saves draft quote) |
| 2 | Get Prices | Yes | `quotes.supplier_ack_token` | Send list to supplier |
| 3 | Upload Prices | Yes | `quotes.supplier_pricing_uploaded_at` | Upload / enter supplier prices |
| 4 | Build Quote | Yes | `quotes.quote_prepared_at` (or already sent/accepted) | Create Quote / labour modal / prepare PDF |
| 5 | Send Quote | Yes | `quotes.status = sent`, `sent_at` | Send Quote email |
| 6 | Customer Accepts | Yes | `status = accepted`, `confirmed_at` | Customer taps Accept on public page |
| 7 | Order Materials | Yes | A `material_orders` row exists | Order Materials |
| 8 | Materials Ready | Yes | `material_orders.materials_received_at` | Supplier confirm + Mark Received |
| 9 | Schedule Quote | Yes | `projects.start_date_confirmed` | Set Start Date |
| 10 | Start Quote | Yes | `projects.status = in_progress` | Start Project (kicks the job; quote then **leaves** My Quotes) |

**Files:** `src/lib/pre-invoices.ts`, `src/components/quotes/projects-process-column.tsx`, `src/components/quotes/pre-invoices-dashboard.tsx`, `src/components/quotes/voice-quote-builder.tsx`, `src/lib/pre-invoice-actions.ts`, `src/lib/quote-actions.ts`, confirm/decline APIs, material-order APIs, `src/app/api/projects/[id]/start-date` and `start`.

**Not in this ladder:** customer **change requests** (separate table, does not change quote status — by design). Dashboard does **not** yet show “Changes requested” on cards.

---

## 4. Voice / Ema

### What exists

| Piece | Where | Notes |
|-------|-------|--------|
| Mic recording | Create Quote / voice builder | Browser mic |
| Transcription | `POST /api/transcribe` | Whisper `whisper-1`, English, `verbose_json` |
| Silence guard | `src/lib/whisper-guard.ts` | Drops empty, CJK, “thanks for watching”, high no-speech |
| Extract materials/title | Same route + `POST /api/extract-quote` | GPT-4o JSON; **does not invent prices** |
| Materials conversation | `POST /api/ema-turn` + `use-materials-review-conversation` | Add/update/remove items, questions, “done” |
| Idle close | `IDLE_CLOSE_MS = 60_000` | Mic closes after 60s of idle listen; resume after TTS `300ms` |
| TTS | `POST /api/tts` | `gpt-4o-mini-tts`, voice `nova`, speed `0.92` |
| Today voice | `POST /api/today-voice-command` | Schedule commands |
| Em Call | `/api/em-call/*` | Signed-in assistant with read tools (projects, money, customers) |
| Landing Ema | `POST /api/landing-voice` | Marketing-only chatter |

**Whisper guard constants:** reject if `no_speech_prob >= 0.6` or `avg_logprob <= -1.0`. Em Call: `MAX_CONSECUTIVE_NO_SPEECH = 2`, `MIN_SPEECH_DURATION_MS = 500`.

### Not built yet (or only partly)

- After Confirm Materials, Ema does **not** systematically ask for **project name** and **supplier** as a required voice step (title is extracted if the user said it; supplier is a later typed/search action).
- No full **voice read-back of the quote then send** as a single spoken flow.
- Public customer page has **no voice**.
- Change-request handling is **not** voice.
- Final Invoice is **not** voice (and not in the UI at all).

---

## 5. Email and public pages

### Emails (Resend)

| Email | Trigger | Template file |
|-------|---------|----------------|
| Customer quote | Send Quote | `src/lib/email/quote-email.ts` (`buildQuoteEmailHtml`) + PDF attachment |
| Contractor: quote accepted | Customer Accept | `buildQuoteAcceptedEmailHtml` |
| Contractor: change requested | Change request API | `buildQuoteChangeRequestedEmailHtml` (failure does **not** fail the save) |
| Supplier: materials list | Send to supplier | send-supplier route |
| Supplier order / confirmed | Order send / public confirm | `src/lib/email/material-order-email.ts` |
| Crew: job starting | Start project | start + notify-employees routes |

**Sender:** most routes use `RESEND_FROM_EMAIL` if set, otherwise **`EmaX <onboarding@resend.dev>`** (Resend’s sandbox). Two material-order routes **hard-code** `onboarding@resend.dev` and ignore `RESEND_FROM_EMAIL`. Site links use `NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_APP_URL`.

Quote email includes Accept button plus a muted line to `{confirmUrl}#changes`.

### Public quote page

Accept, Decline (with optional reason), and Request changes (`#changes`) all work **without** changing quote status on a change request. The page shows **materials and stored grand total only** — **labour lines are not listed** there.

### PDF

`POST /api/generate-pdf` + templates in `src/lib/pdf/`. Branding from business profile.

### Totals — not one single brain

| Surface | How money is calculated |
|---------|-------------------------|
| Create Quote live UI | `calculateVoiceQuoteTotals` (materials + labour, GST, PST, discount) |
| Saved quote / My Quotes cards | **Stored** `subtotal`, `tax`, `grand_total` (or “Pricing pending”) |
| Email HTML | Recalculates with `calculateVoiceQuoteTotals` |
| PDF | Recalculates via shared PDF helpers (same family as voice totals) |
| Public confirm page | **Stored** `grand_total`; line prices = qty × unit price (no labour block) |
| Old helper `calculateQuoteTotals` | Materials + one tax rate only — still in types, not the main voice path |

Rounding: display uses Canadian currency formatting; GST/PST are simple percentages on taxable amount. **PST is applied to the whole taxable amount (materials + labour)** in `calculateVoiceQuoteTotals` — there is no “PST exempt labour” split.

---

## 6. Security review (brief)

**Service-role client** (`SUPABASE_SERVICE_ROLE_KEY`, never sent to the browser) is used in: public quote lookup/confirm fallback, notification insert fallback, send-supplier, **quote-change-request**. That key bypasses RLS — those routes must stay server-only (they are).

**Public (no login) APIs:** transcribe, extract-quote, TTS, landing-voice, today-voice-command, generate-pdf, **send-quote**, quote confirm/decline/change-request, supplier-ack, material-order confirm. Middleware only protects `/dashboard`, `/login`, `/signup`, `/onboarding` — **not** `/api`.

**Rate limiting:** only change requests (1 per 30 seconds, 5 per 24 hours per quote). Voice/PDF/email OpenAI/Resend routes have **no** rate limit in code.

**Likely RLS gap:** `quote_change_requests` (no SQL in repo). Other listed tables have RLS in migrations.

**Secrets in git:** `.env` and `.env*.local` are gitignored. `.env.local.example` has placeholder names only. No live API keys found in source. `openai-api.txt` is gitignored.

**Public input:** change-request messages are trimmed, control characters stripped, max 1,000 characters, stored as plain text. Tokens must look like UUIDs. Quote emails **do not trust** a client-supplied accept URL (server rebuilds it). **Send-quote does not require a logged-in user** — anyone who can hit the API with a valid confirmation token and a payload can trigger an email.

---

## 7. Health

- **Next.js:** 14.2.18 (React 18.3). `npm audit` reports **18** issues: **2 critical, 8 high, 8 moderate, 0 low**. Critical: `next` (documented SSRF/cache issues in this line) and `cross-spawn` (Windows command injection in a dependency). High includes PostCSS, glob, js-yaml, nanoid, eslint-next tooling. **Not fixed in this audit.**
- **TODO/FIXME** in `src`/`sql`: none found.
- **Automated tests:** no `*.test.ts` files. Smoke scripts under `scripts/smoke-*.ts` (run by hand). Title, entity resolve, and Em Call reads have npm script aliases.
- **Dead / leftover:** `/dashboard/calendar` only redirects; standalone voice-quote-builder is extra; **Final Invoice tables unused**; **Invoices** nav is “Coming soon”.
- **Build:** not re-run in this audit. Recent PRs on `main` passed Vercel checks.

---

## 8. Git

**`main` latest:** merge of PR #155 (customer change requests), after quote cards, process panel restore, My Quotes split, materials conversation, idle-close.

**Open GitHub PRs:** none at audit time.

**Unmerged / leftover remote branches:** a large set of `origin/cursor/*-85e8` branches (each was a past feature PR). Most look **already merged**. Safe cleanup later: delete merged remotes. Local leftovers: `cursor/quote-change-request-85e8` and a few older local branches tracking merged work.

**Half-finished on `main`:** Final Invoice schema with no UI; change requests with no contractor “handle / send updated quote” screen; Invoices coming soon; notification type `change_requested` may not match older SQL check constraint; some emails still sandbox sender.

---

## 9. Known bugs or gaps

1. **Quote titles** — Voice extraction tries to turn speech into “Kitchen — Sarah” but can still leave framing like **“The PO is the …”**. There is a cleaner (`normalizeProjectTitle`) and a smoke script; live GPT output is still imperfect.
2. **Tax rounding** — Email/PDF **recompute**; cards/public page use **stored** totals. Small mismatches possible after edits if a save is skipped.
3. **PST on labour** — PST is charged on materials **and** labour together. If your province treats labour differently, the app does not model that.
4. **Public confirm page** — Labour is missing from the customer-facing list; they only see materials + one grand total.
5. **Duplicated lines** — Merge/Unmerge is a **display** mode on Create Quote (`price_display_mode`). It does not permanently merge rows in the database, so customer/job views can still show every line.
6. **Sandbox email sender** — Default `onboarding@resend.dev` only delivers to allowed Resend test inboxes until a real domain is verified. Two order-email paths ignore `RESEND_FROM_EMAIL`.
7. **Change requests** — Saved, owner notified, **no in-app queue** to edit the quote and send v2. Quote status stays `sent`.
8. **`change_requested` notification type** vs old `notifications_type_check` — bell insert can fail if production SQL was not widened.
9. **`send-quote` and AI routes without login** — cost and spam risk if URLs leak.
10. **Final Invoice** — tables exist; contractors cannot issue a customer invoice in the app.
11. **Started jobs** — correctly hidden from My Quotes; the job then lives under Customers. Easy to lose if you only look at Quotes.
12. **No automated test suite** in CI beyond Vercel build.

---

## 10. Recommended next steps (before ~10 real users)

| Priority | What | Why | Size |
|----------|------|-----|------|
| 1 | Verify Resend **domain** and set `RESEND_FROM_EMAIL` on all senders | Quotes will not reach real customers from the sandbox address | Small |
| 2 | Require **login** on `/api/send-quote`, transcribe, TTS, extract, generate-pdf, today-voice | Stops strangers burning OpenAI/Resend on your bill | Small |
| 3 | Confirm production SQL: `quote_change_requests` RLS + `notifications` allows `change_requested` | Change-request notify/bell can silently fail | Small |
| 4 | **Handle change requests** on My Quotes (open list → edit → resend) | Customers can ask; you cannot close the loop in-app | Medium |
| 5 | Show **labour** on the public quote page; use the **same totals helper** as email/PDF | Customers should see the same numbers you emailed | Medium |
| 6 | Tighten **quote title** extraction (or a required “name this quote” prompt before send) | “The PO is the …” titles look unprofessional | Medium |
| 7 | Decide **PST vs labour** with an accountant; code if labour should be exempt | Wrong tax on the first 10 jobs is painful | Medium |
| 8 | Contractor **“Changes requested”** badge from open `quote_change_requests` | You asked to keep status values; the badge still needs to exist | Small |
| 9 | Hide or ship **Invoices**; do not leave Final Invoice as a silent empty schema | Users will look for invoices after accept | Large if shipping; small if hiding |
| 10 | Basic **rate limits** on public AI/email routes | One leaked URL can run up a bill | Small |
| 11 | Smoke **one real job** end-to-end (voice → supplier → send → accept → order → start → Today) | Catch gaps that unit tests will not | Medium |
| 12 | Upgrade/patch **Next.js** after a staging check (`npm audit` critical) | Known issues on 14.2.18 | Medium |

---

*Audit only. No application code, config, database, or dependencies were changed for this report.*
