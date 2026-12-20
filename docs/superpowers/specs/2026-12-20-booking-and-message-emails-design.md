# Booking and message emails — design

Date: 2026-12-20. Size: small change. Approved in conversation.

## Why
Many hosts and guests switch off phone notifications. A host said they never heard about a new booking, and a booking is
only confirmed once the host accepts it, so a missed booking costs a guest their seat and the host their money. Email is the
channel that reliably reaches people.

## Goals
1. **New booking → email to the host**, the moment the paid booking is created (orders INSERT, status `New`), alongside
   the existing "New booking" push.
2. **New message → email to whoever received it**, both directions (guest→host and host→guest).
3. Same look as the existing reminder emails (`supabase/functions/_shared/emails.ts`, Resend, from yendidii.com).

## Non-goals
- No new phone notifications here (the booking push already exists; its delivery is a separate investigation).
- No email preference settings in the app (these are transactional emails about the person's own bookings and chats).
- No app update: everything is server-side.

## Anti-goals
- Inbox floods that get YenDidii marked as spam.
- Leaking contact details or the event address in an email.

## Approaches considered (message emails)
- A. One email per message: simple; a 10-message chat sends 10 emails. Rejected (spam).
- **B. First message emails right away, then that recipient gets no more emails for that chat for 1 hour. Chosen**:
  always reaches them fast, no flood, fits inside the sender that already runs on every message.
- C. Email only if still unread after 10 minutes: fewest emails, but needs a new timed job and adds delay. Rejected for now.

## Design
**Booking email (to the host).** Subject: `New booking: <guest first name>, <n> seat(s) for <event>`.
Body: eyebrow "NEW BOOKING", event title, guest first name + initial, seats, when (host's own clock, same `emailWhen`
as reminders), "You'll earn <net>" after the booking's platform fee, the guest's note if any, and a clear line that the
host needs to accept it in the app. Button: "Open Bookings" (`yendidii://orders`, same as the host reminder).
Skipped for free bookings' earnings line (amount 0) but still sent.

**Message email (to the recipient).** Subject: `New message from <sender>` (kitchen name for hosts, first name for
guests). Body: who it's from, the event title if the conversation is tied to one, the message text (already stripped of
phone numbers, emails and links by the database trigger; escaped; capped at ~500 characters), and a button
"Reply in YenDidii". Throttle: a new column per side on `conversations` (`guest_emailed_at`, `cook_emailed_at`); send
only when the recipient's column is null or older than 1 hour, then stamp it.

**Where it runs.** `send-push` edge function, in the existing `orders` INSERT and `messages` INSERT handlers, after the
push. Email failures are logged and never stop the push.

## Privacy rules
Guest first name + last initial only; no address; no allergy details in message emails; message text is the
already-cleaned body.

## Rollout
1. SQL (user runs in the dashboard): add the two `conversations` columns.
2. Redeploy `send-push` (user runs the deploy command).
3. Test: book a seat / send a message between two test accounts and check both inboxes.

## Left to the builder
Exact copy wording within the above; layout reuses the existing building blocks in `emails.ts`.
