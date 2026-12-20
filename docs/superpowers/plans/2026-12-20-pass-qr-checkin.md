# Guest Pass QR + Host Check-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real QR on the guest pass (shown only once the host accepts), scanned with the phone camera into a host check-in screen that checks each booking in once.

**Architecture:** Pure helper `lib/checkin.ts` (QR payload, QR matrix, result copy) tested with Deno; `components/PassQr.tsx` draws the matrix with react-native-svg; Postgres RPC `check_in_guest`; new route `app/checkin/[id].tsx`; edits to the guest pass and host Bookings.

**Tech Stack:** Expo SDK 54 (expo-router), react-native-svg (already installed), `qrcode-generator` (pure JS, new), Supabase Postgres. Tests: `deno test --allow-read --allow-env lib/checkin_test.ts`; type check `npx tsc --noEmit -p .`.

**Spec:** `docs/superpowers/specs/2026-12-20-pass-qr-checkin-design.md`

## Global Constraints

- Keep the ticket design exactly; only the bars block becomes the QR. Code text `YD-XXXXXX` stays under it.
- QR payload: `yendidii://checkin/<order id>`.
- Result codes (exact): `checked_in`, `already_checked_in`, `not_your_event`, `not_confirmed`, `cancelled`, `event_over`, `not_found`, `not_signed_in`.
- Confirmed statuses: `Accepted`, `Cooking`, `Ready`.
- Guest shown as first name + last initial.
- No SDK/native changes; palette/type tokens only; no truncated key text; commits without Co-Authored-By.

## Review Focus

- Host scans a pass for someone else's event → red "not your event", nothing stamped (RPC check order).
- Same pass scanned twice / two hosts' phones at once → second gets "already checked in" with the first time (RPC uses a conditional update).
- Pass for a booking still awaiting the host → no QR on the guest side; a scan of an old screenshot → "not confirmed".
- Host opens the link while signed out → sign-in prompt, no crash.
- Voided pass (cancelled/over) → no scannable QR shown (VOID stamp over a faded code, as today).

---

### Task 1: Check-in helpers + QR drawing

**Files:** Create `lib/checkin.ts`, `lib/checkin_test.ts`, `components/PassQr.tsx`; add dependency `qrcode-generator`.

**Interfaces:**
- Produces: `checkinUrl(orderId: string): string`; `qrMatrix(text: string): boolean[][]` (square, error-correction level M); `checkinCopy(result: CheckinResult): { tone: 'good' | 'warn' | 'bad'; title: string; body: string }` with `type CheckinResult = { status: <result codes>; guest?: string; seats?: number; title?: string; checked_in_at?: string }`; `<PassQr value: string; size: number; faded?: boolean />`.

- [ ] Tests: `checkinUrl('abc')` → `'yendidii://checkin/abc'`; `qrMatrix(checkinUrl(uuid))` is square, size ≥ 21 and `(size - 17) % 4 === 0`, top-left 7×7 finder pattern corners dark; `checkinCopy` → `checked_in` is `good` with title `Checked in` and body containing guest + seats; `already_checked_in` is `warn` and body contains the time; each other code is `bad` with a non-empty body.
- [ ] Run → FAIL. Implement. Run → PASS. `PassQr` renders one SVG `Path` of dark modules with a quiet zone of 2 modules. Commit.

### Task 2: Database — check_in_guest

**Files:** Create `supabase/migrations/20261220170000_guest_checkin.sql`.

- [ ] `orders.checked_in_at timestamptz`; `check_in_guest(p_order_id uuid) returns jsonb` security definer, `search_path = public`: not signed in → `not_signed_in`; missing → `not_found`; `cook_id <> auth.uid()` → `not_your_event`; Cancelled → `cancelled`; New → `not_confirmed`; Completed → `event_over`; then `update … set checked_in_at = now() where id = … and checked_in_at is null returning` → `checked_in`, else `already_checked_in` with the stored time. Payload adds `guest` (first + last initial), `seats` (sum of order_items.quantity), `title` (first listing). Grant execute to authenticated; revoke from anon/public. `notify pgrst`.
- [ ] Verify: SQL parses (user runs it); provide a test query. Commit.

### Task 3: Check-in screen

**Files:** Create `app/checkin/[id].tsx`.

- [ ] On mount: `supabase.rpc('check_in_guest', { p_order_id: id })` (no session → `not_signed_in` locally). Full-screen result from `checkinCopy`, big icon (check / clock / x), "Done" → `/(tabs)/orders`; for `not_signed_in` the button goes to `/login`. Type check passes. Commit.

### Task 4: Guest pass and host Bookings

**Files:** Modify `app/order/[id].tsx`, `app/(tabs)/orders.tsx`.

- [ ] Pass: status `New` → the Passes row reads "Pass on its way" / "Appears once <host> confirms your booking" and opens nothing; the pass modal is never shown for New. Confirmed → bars block replaced by `<PassQr value={checkinUrl(order.id)} …/>` (faded under the VOID stamp when void). `checked_in_at` set → a "CHECKED IN · 3:04 PM" stamp in the same style as VOID. Select `checked_in_at` in the order query.
- [ ] Host Bookings: select `checked_in_at`; show an "Arrived 3:04 PM" pill; hide "Mark no-show" when checked in. Type check passes. Commit.
