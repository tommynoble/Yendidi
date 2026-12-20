# Booking and Message Emails Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Email the host when a guest books, and email the recipient of a chat message (both directions, at most once per chat per hour).

**Architecture:** Two new pure templates in `supabase/functions/_shared/emails.ts` and a pure throttle helper in `_shared/throttle.ts`, called from the existing `orders` INSERT and `messages` INSERT handlers in `supabase/functions/send-push/index.ts`. A migration adds two timestamp columns on `conversations` for the throttle.

**Tech Stack:** Supabase Edge Functions (Deno), Resend, Postgres. Tests: `deno test` (Deno at /opt/homebrew/bin/deno).

**Spec:** `docs/superpowers/specs/2026-12-20-booking-and-message-emails-design.md`

## Global Constraints

- Same look as the reminder emails: build only from the existing blocks in `emails.ts` (`layout`, `heading`, `box`, `detailRow`, `buttons`, `button`, `bullets`, `esc`).
- Guest name in host emails: first name + last initial ("Ama O."), as in `emailHostReminder`.
- No event address in either email. Message emails show `record.body` (already cleaned by the DB trigger), escaped, capped at 500 characters.
- Booking email says the host must accept the booking in the app.
- Throttle window: 1 hour per recipient per conversation.
- An email failure must never stop the push (wrap in try/catch, log).
- No app changes, no new dependencies, no edits to `ios/`, `android/`, `node_modules/`.
- Commits without a Co-Authored-By line.

## Review Focus

- Guest note or message containing `<script>` / HTML: must render escaped (test in Task 1 and Task 2).
- Very long message (2,000 characters): body capped at 500 characters plus "…" in the email; subject unaffected (Task 2).
- Recipient with no email (phone-only account): handler skips the email, push still sent (Task 3, `emailOf` returns null path).
- Free booking (total 0): booking email still sent, no "You'll earn" block (Task 1).
- Two messages 5 minutes apart: second one not emailed; message 61 minutes later is emailed (Task 2 throttle tests).

---

### Task 1: Host "new booking" email template

**Files:**
- Modify: `supabase/functions/_shared/emails.ts`
- Test: `supabase/functions/_shared/emails_test.ts` (create)

**Interfaces:**
- Produces: `export function hostNewBookingEmail(e: { title: string; guestName: string; seats: number; whenLong: string | null; earnings: string | null; earningsNote: string | null; note: string | null }): Email`

- [ ] **Step 1: Write failing tests** in `emails_test.ts`:
  - `hostNewBookingEmail subject` → `subject === 'New booking: Ama O., 2 seats for Chop, Play & Vibe'` (1 seat → "1 seat").
  - `hostNewBookingEmail asks the host to accept` → `html` and `text` include `Accept it in the app`.
  - `hostNewBookingEmail escapes the note` → note `<b>hi</b>` appears as `&lt;b&gt;hi&lt;/b&gt;` in `html`.
  - `hostNewBookingEmail without earnings` → `earnings: null` gives no `YOU'LL EARN` in `html`.
  - `hostNewBookingEmail links to Bookings` → `html` includes `yendidii://orders`.
- [ ] **Step 2: Run** `deno test supabase/functions/_shared/emails_test.ts` → FAIL (not exported).
- [ ] **Step 3: Implement** with eyebrow `NEW BOOKING`, heading = title, sub `<guestName> booked <n seat(s)>`, details box (WHO / SEATS / WHEN when present), earnings block reusing the host-reminder earnings style, button `Open Bookings` → `yendidii://orders`, bullets "What to do now": `Accept it in the app so the guest's seat is confirmed.` / `Have a question for them? Message the guest from Bookings.`; footer "You're getting this because you're hosting on YenDidii." Plain `text` mirrors it.
- [ ] **Step 4: Run tests** → PASS.
- [ ] **Step 5: Commit** `emails.ts`, `emails_test.ts`: "Email template: new booking for the host".

### Task 2: Message email template and throttle

**Files:**
- Modify: `supabase/functions/_shared/emails.ts`
- Create: `supabase/functions/_shared/throttle.ts`
- Test: `supabase/functions/_shared/emails_test.ts`, `supabase/functions/_shared/throttle_test.ts` (create)

**Interfaces:**
- Produces: `export function newMessageEmail(e: { senderName: string; body: string; conversationId: string }): Email`
- Produces: `export const MESSAGE_EMAIL_GAP_MS = 60 * 60 * 1000; export function messageEmailDue(lastEmailedAt: string | null, now: Date): boolean`

- [ ] **Step 1: Write failing tests:**
  - `newMessageEmail subject` → `'New message from Naana’s Bites'`.
  - `newMessageEmail caps long text` → body of 2,000 "a"s: `html` contains 500 "a"s followed by `…` and not 501.
  - `newMessageEmail escapes` → `<script>` appears as `&lt;script&gt;`.
  - `newMessageEmail has reply button` → `html` includes `Reply in YenDidii` and `yendidii://messages/<conversationId>`.
  - `messageEmailDue` → `null` → true; 5 minutes ago → false; 61 minutes ago → true; unparsable string → true.
- [ ] **Step 2: Run** `deno test supabase/functions/_shared/` → FAIL.
- [ ] **Step 3: Implement** both. Message email: eyebrow `NEW MESSAGE`, heading `From <senderName>`, the text in a quote-styled box, button `Reply in YenDidii` → `yendidii://messages/<conversationId>`, footer "You're getting this because someone messaged you on YenDidii. We send at most one email per chat each hour."
- [ ] **Step 4: Run tests** → PASS.
- [ ] **Step 5: Commit**: "Email template: new message, with a one-hour throttle".

### Task 3: Wire both emails into send-push, plus the migration

**Files:**
- Create: `supabase/migrations/20261220150000_message_email_throttle.sql`
- Modify: `supabase/functions/send-push/index.ts`

**Interfaces:**
- Consumes: `hostNewBookingEmail`, `newMessageEmail` (Tasks 1–2), `messageEmailDue` (Task 2), existing `emailOf`, `emailWhen`, `listingContext`, `money`, `PLATFORM_FEE_PERCENT`, `sendEmail`.
- Produces: `async function emailHostNewBooking(order: any): Promise<void>`, `async function emailNewMessage(conv: { id: string; guest_id: string; cook_id: string }, record: any, recipientId: string, senderName: string): Promise<void>`

- [ ] **Step 1: Migration**: `alter table public.conversations add column if not exists guest_emailed_at timestamptz, add column if not exists cook_emailed_at timestamptz; notify pgrst, 'reload schema';`
- [ ] **Step 2: `emailHostNewBooking`**: look up seats/listing via `order_items (quantity, listing_id)`, guest name as "First L.", `listingContext` + `emailWhen` (null when no event time), earnings = `money(gross × (1 − fee/100))` when gross > 0 with note `after the <fee>% platform fee. Paid out after the event.`, `note` = `order.notes`. Call in the `orders` INSERT handler after the push, inside try/catch.
- [ ] **Step 3: `emailNewMessage`**: column = `cook_emailed_at` when recipient is the host, else `guest_emailed_at`; read it, skip unless `messageEmailDue`; stamp `now()` before sending (so two messages arriving together send one email). Call in the `messages` INSERT handler after the push, inside try/catch. Guest sender name = first name only.
- [ ] **Step 4: Verify** `deno check supabase/functions/send-push/index.ts` → no errors; `deno test supabase/functions/_shared/` → PASS.
- [ ] **Step 5: Commit**: "send-push: email hosts about new bookings and people about new messages".
- [ ] **Step 6: Hand-off to user**: run the migration SQL in the dashboard; deploy `npx supabase functions deploy send-push --project-ref cspyaqpjlvwlrtwtlpmm --no-verify-jwt`; test by booking and messaging between two accounts.
