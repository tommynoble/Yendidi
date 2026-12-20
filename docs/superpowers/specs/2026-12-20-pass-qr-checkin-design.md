# Guest pass QR + host check-in — design

Date: 2026-12-20. Size: small project. Approach chosen in conversation (QR + the phone's own camera now; in-app Scan
button later with the next App Store build).

## Why
Hosts are busy at the door and can't compare codes by eye. The pass also shows before the host has accepted the booking,
so a guest can hold a "pass" for a booking that may never be confirmed.

## Goals
1. The guest pass only appears once the host accepts the booking. Until then: "Your pass appears once <host> confirms
   your booking."
2. The pass carries a real QR code, in place of the decorative bars, keeping the ticket design exactly as it is
   (the user likes it). The code text (YD-XXXXXX) stays under it.
3. The host scans it with the iPhone's own Camera app → "Open in YenDidii" → a check-in screen with a clear result.
4. Each booking checks in once. A second scan of the same pass says when it was already checked in.
5. The host's Bookings list shows who has arrived; a checked-in guest can't be marked as a no-show.

## Non-goals
- In-app camera scanner (needs a native module and a new App Store build): next build.
- Checking in part of a booking's seats: one scan checks in the whole booking.
- Web check-in.

## Approaches considered
- **A. QR on the pass, scanned with the phone's own Camera app (chosen):** ships as an update; needs one pure-JavaScript
  add-on (`qrcode-generator`) to draw the QR. Android support depends on the phone's camera.
- B. In-app Scan button: works on every phone, but needs `expo-camera` and an App Store build. Later.
- C. Barcode: easy to draw, but phone cameras can't read it without an in-app scanner. Rejected.

## Design
- **QR content:** `yendidii://checkin/<order id>` (the booking's UUID: not guessable, and only the event's host can act on it).
- **Database:** `orders.checked_in_at timestamptz`. RPC `check_in_guest(p_order_id uuid) returns jsonb`, security
  definer, for signed-in users. Results:
  `checked_in` (stamps now) · `already_checked_in` (with the time) · `not_your_event` (caller isn't the event's host) ·
  `not_confirmed` (status New) · `cancelled` · `event_over` (Completed) · `not_found`.
  Success and "already" return the guest's first name + last initial, seats, event title and the check-in time.
- **Check-in screen** (`app/checkin/[id].tsx`): runs the check-in on open. Big green tick for success; amber for
  "already checked in at 3:04 PM"; red with a plain reason for the others; "Done" goes to the host's Bookings.
  Not signed in → asks them to sign in with their host account.
- **Guest pass** (`app/order/[id].tsx`): New → placeholder card instead of the pass; confirmed → the ticket with the
  QR; checked in → the ticket stamped "CHECKED IN" with the time (same style as the existing VOID stamp).
- **Host Bookings** (`app/(tabs)/orders.tsx`): "Arrived" pill with the time; "Mark no-show" hidden once checked in.

## Constraints
No SDK or native changes; the add-on is pure JavaScript (ships by update). Palette/type only, no new raw hex. Don't
truncate key text. Commits without a Co-Authored-By line.

## Rollout
User runs the SQL, then the app update goes out (OTA). Test: guest books → host accepts → pass shows QR → host scans
with Camera → green tick → second scan says already checked in.
