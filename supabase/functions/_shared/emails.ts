// Emails sent through Resend (https://resend.com): the 24-hour reminders for guests and hosts, and the guest's
// "booking confirmed" email. The look matches docs/emails/reminder-emails-preview.html: tables and inline styles, the way
// email apps need them, in the app's colours.
// Settings (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   required; without it no email is sent (push notifications still go out)
//   EMAIL_FROM       optional, default "YenDidii <reminders@yendidii.com>" (must be on a domain verified in Resend)
//   EMAIL_REPLY_TO   optional, default "hello@yendidii.com", so replies reach a real inbox

const FROM = Deno.env.get('EMAIL_FROM') || 'YenDidii <reminders@yendidii.com>';
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') || 'hello@yendidii.com';
const LOGO = 'https://yendidii.com/assets/logo.png';
const FONT = "'Plus Jakarta Sans',Helvetica,Arial,sans-serif";
// Same colours as constants/theme.ts in the app
const C = { canvas: '#F8E4DD', surface: '#FBF5F2', card: '#FDFAF8', ink: '#3D251E', accent: '#C25327', muted: '#7A5C53', body: '#5A4038', line: 'rgba(194,83,39,0.15)' };

export type Email = { subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] };

export async function sendEmail(to: string, email: Email): Promise<void> {
    const key = Deno.env.get('RESEND_API_KEY');
    if (!key) { console.log(`email "${email.subject}": RESEND_API_KEY isn't set, skipped`); return; }
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: email.subject, html: email.html, text: email.text, attachments: email.attachments }),
    });
    if (res.ok) console.log(`email "${email.subject}": sent`);
    else console.error(`email "${email.subject}": Resend refused (HTTP ${res.status}) ${(await res.text()).slice(0, 300)}`);
}

// Anything a person typed (names, notes, titles) is escaped, so it can't break or inject into the email.
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------- building blocks ----------

function layout(preheader: string, inner: string, footer: string): string {
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.canvas};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
<tr><td align="center" style="padding:4px 0 16px;"><img src="${LOGO}" width="52" height="52" alt="YenDidii" style="display:block;border-radius:14px;"></td></tr>
<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.card};border-radius:20px;overflow:hidden;font-family:${FONT};">${inner}</table></td></tr>
<tr><td align="center" style="padding:20px 16px 8px;font-family:${FONT};"><p style="margin:0;font-size:12px;line-height:18px;color:${C.muted};">${footer}<br><a href="mailto:hello@yendidii.com" style="color:${C.muted};">hello@yendidii.com</a></p></td></tr>
</table></td></tr></table></body></html>`;
}

const photo = (url: string | null) => url ? `<tr><td><img src="${esc(url)}" width="600" alt="" style="display:block;width:100%;height:230px;object-fit:cover;"></td></tr>` : '';

const heading = (eyebrow: string, title: string, sub: string) => `<tr><td style="padding:24px 24px 6px;">
<p style="margin:0;font-size:12px;font-weight:800;letter-spacing:1.4px;color:${C.accent};">${esc(eyebrow)}</p>
<h1 style="margin:6px 0 4px;font-size:26px;line-height:32px;font-weight:800;color:${C.ink};">${esc(title)}</h1>
<p style="margin:0;font-size:15px;color:${C.body};">${sub}</p></td></tr>`;

const detailRow = (label: string, value: string, extra = '', last = false) => `<tr><td style="padding:14px 16px;${last ? '' : `border-bottom:1px solid ${C.line};`}">
<p style="margin:0;font-size:11px;font-weight:800;letter-spacing:1px;color:${C.muted};">${esc(label)}</p>
<p style="margin:2px 0 0;font-size:15px;font-weight:700;color:${C.ink};">${value}</p>${extra ? `<p style="margin:1px 0 0;font-size:13px;color:${C.body};">${extra}</p>` : ''}</td></tr>`;

const box = (rows: string) => `<tr><td style="padding:16px 24px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surface};border-radius:16px;">${rows}</table></td></tr>`;

const button = (href: string, label: string, outline = false) => `<a href="${esc(href)}" style="display:block;margin-top:10px;text-align:center;text-decoration:none;font-weight:700;font-size:15px;border-radius:9999px;${outline
    ? `background:${C.card};color:${C.accent};border:2px solid ${C.accent};padding:13px 20px;`
    : `background:${C.accent};color:#FFFFFF;padding:15px 20px;`}">${esc(label)}</a>`;

const buttons = (html: string) => `<tr><td style="padding:12px 24px 4px;">${html}</td></tr>`;

const bullets = (title: string, items: string[]) => `<tr><td style="padding:20px 24px 26px;">
<p style="margin:0 0 8px;font-size:15px;font-weight:800;color:${C.ink};">${esc(title)}</p>
${items.map((t) => `<p style="margin:0 0 6px;font-size:14px;line-height:21px;color:${C.body};">• ${t}</p>`).join('')}</td></tr>`;

// ---------- the emails ----------

export type GuestEventEmail = {
    orderId: string; title: string; host: string; image: string | null;
    whenLong: string;      // "Sunday 27 December, 3:00 PM"
    time: string;          // "3:00 PM"
    address: string | null; area: string | null;
    directionsUrl: string | null;
    seats: number; passCode: string;
    eventStart: Date | null; // the real moment, for the calendar file
};

const bookingLink = (orderId: string) => `yendidii://order/${orderId}?steps=open`;

function guestDetails(e: GuestEventEmail): string {
    const where = e.address || e.area || 'In your booking';
    return box(
        detailRow('WHEN', esc(e.whenLong)) +
        detailRow('WHERE', esc(where), e.address && e.area && !e.address.includes(e.area) ? esc(e.area) : '') +
        `<tr><td style="padding:14px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><p style="margin:0;font-size:11px;font-weight:800;letter-spacing:1px;color:${C.muted};">SEATS</p><p style="margin:2px 0 0;font-size:15px;font-weight:700;color:${C.ink};">${e.seats} ${e.seats === 1 ? 'seat' : 'seats'}</p></td>
<td align="right"><p style="margin:0;font-size:11px;font-weight:800;letter-spacing:1px;color:${C.muted};">YOUR PASS</p><p style="margin:2px 0 0;font-size:15px;font-weight:800;letter-spacing:1px;color:${C.accent};">${esc(e.passCode)}</p></td>
</tr></table></td></tr>`
    );
}

function guestButtons(e: GuestEventEmail): string {
    return buttons(button(bookingLink(e.orderId), 'View my booking') + (e.directionsUrl ? button(e.directionsUrl, 'Get directions', true) : ''));
}

export function guestReminderEmail(e: GuestEventEmail): Email {
    const subject = `Tomorrow at ${e.time}: ${e.title}`;
    const html = layout(
        `Your seats with ${e.host} are confirmed. Here's everything you need.`,
        photo(e.image) + heading(`TOMORROW · ${e.time.toUpperCase()}`, e.title, `Hosted by <strong>${esc(e.host)}</strong>`) + guestDetails(e) + guestButtons(e) +
        bullets('Good to know', [
            'Show your pass at the door. It\'s also in the app under Seats.',
            `Running late or have a food allergy? Message ${esc(e.host)} in the app.`,
            'Plans changed? Cancel in the app so someone else can take your seat.',
        ]),
        "You're getting this because you booked a seat on YenDidii.",
    );
    const text = `${e.title}, tomorrow at ${e.time}, hosted by ${e.host}.\nWhen: ${e.whenLong}\nWhere: ${e.address || e.area || 'see your booking in the app'}\nSeats: ${e.seats}\nYour pass: ${e.passCode}\n${e.directionsUrl ? `Directions: ${e.directionsUrl}\n` : ''}\nQuestions? hello@yendidii.com`;
    return { subject, html, text };
}

export function bookingConfirmedEmail(e: GuestEventEmail): Email {
    const subject = `You're in: ${e.title}, ${e.whenLong}`;
    const html = layout(
        `${e.host} confirmed your seats. Your pass and the details are inside.`,
        photo(e.image) + heading("YOU'RE IN", e.title, `${esc(e.host)} confirmed your ${e.seats === 1 ? 'seat' : 'seats'}.`) + guestDetails(e) + guestButtons(e) +
        bullets('What happens next', [
            'We\'ll remind you the day before, and again 3 hours before doors open.',
            'The calendar file attached to this email adds it to your calendar in one tap.',
            `Have a food allergy? Message ${esc(e.host)} in the app so they can plan for it.`,
        ]),
        "You're getting this because you booked a seat on YenDidii.",
    );
    const text = `${e.host} confirmed your booking for ${e.title}.\nWhen: ${e.whenLong}\nWhere: ${e.address || e.area || 'see your booking in the app'}\nSeats: ${e.seats}\nYour pass: ${e.passCode}\n\nQuestions? hello@yendidii.com`;
    const ics = e.eventStart ? calendarFile(e) : null;
    return { subject, html, text, attachments: ics ? [{ filename: 'yendidii-event.ics', content: ics }] : undefined };
}

// The orange "You'll earn" card in host emails. Nothing when there's no amount (a free booking).
const earningsBlock = (earnings: string | null, note: string | null) => earnings ? `<tr><td style="padding:16px 24px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.accent};border-radius:16px;"><tr><td style="padding:16px 18px;">
<p style="margin:0;font-size:11px;font-weight:800;letter-spacing:1px;color:${C.canvas};">YOU'LL EARN</p>
<p style="margin:2px 0 0;font-size:24px;font-weight:800;color:#FFFFFF;">${esc(earnings)}</p>
<p style="margin:2px 0 0;font-size:12px;color:${C.canvas};">${esc(note || '')}</p></td></tr></table></td></tr>` : '';

export type HostGuest = { name: string; seats: number; needs: string[]; note: string | null };

export function hostReminderEmail(e: { title: string; whenLong: string; time: string; dateShort: string; guests: HostGuest[]; earnings: string | null; earningsNote: string | null }): Email {
    const seats = e.guests.reduce((n, g) => n + g.seats, 0);
    const people = `${seats} ${seats === 1 ? 'guest' : 'guests'}`;
    const subject = `Tomorrow at ${e.time}: ${people} for ${e.title}`;
    const earnings = earningsBlock(e.earnings, e.earningsNote);
    const list = e.guests.map((g, i) => `<tr><td style="padding:13px 16px;${i < e.guests.length - 1 ? `border-bottom:1px solid ${C.line};` : ''}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:15px;font-weight:700;color:${C.ink};">${esc(g.name)}</td>
<td align="right" style="font-size:13px;font-weight:700;color:${C.body};">${g.seats} ${g.seats === 1 ? 'seat' : 'seats'}</td></tr></table>
${g.needs.length ? `<p style="margin:6px 0 0;"><span style="display:inline-block;background:#FDECE6;color:#B3261E;font-size:12px;font-weight:700;padding:4px 10px;border-radius:9999px;">Dietary: ${esc(g.needs.join(', '))}</span></p>` : ''}
${g.note ? `<p style="margin:6px 0 0;font-size:13px;color:${C.body};">"${esc(g.note)}"</p>` : ''}</td></tr>`).join('');
    const html = layout(
        'Your guest list, their notes and what to prepare.',
        heading(`TOMORROW · ${e.time.toUpperCase()}`, `${people} ${seats === 1 ? 'is' : 'are'} coming`, `${esc(e.title)} · ${esc(e.dateShort)}`) + earnings +
        `<tr><td style="padding:20px 24px 4px;"><p style="margin:0 0 8px;font-size:15px;font-weight:800;color:${C.ink};">Guest list</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surface};border-radius:16px;">${list}</table></td></tr>` +
        buttons(button('yendidii://orders', 'Open Bookings')) +
        bullets('Before tomorrow', [
            'Shop and prep tonight, so the day is just cooking and welcoming.',
            'Something changed? Message your guests from Bookings.',
            'Each guest has a pass code. Check it at the door.',
        ]),
        "You're getting this because you're hosting on YenDidii.",
    );
    const text = `${people} for ${e.title}, tomorrow at ${e.time} (${e.whenLong}).\n\n${e.guests.map((g) => `${g.name}: ${g.seats} ${g.seats === 1 ? 'seat' : 'seats'}${g.needs.length ? ` · Dietary: ${g.needs.join(', ')}` : ''}${g.note ? ` · "${g.note}"` : ''}`).join('\n')}\n${e.earnings ? `\nYou'll earn ${e.earnings}.\n` : ''}\nQuestions? hello@yendidii.com`;
    return { subject, html, text };
}

// To the host the moment a guest books. A booking starts as "New" and only holds the seat once the host accepts it,
// so the email leads with that.
export function hostNewBookingEmail(e: { title: string; guestName: string; seats: number; whenLong: string | null; earnings: string | null; earningsNote: string | null; note: string | null }): Email {
    const seatsText = `${e.seats} ${e.seats === 1 ? 'seat' : 'seats'}`;
    const subject = `New booking: ${e.guestName}, ${seatsText} for ${e.title}`;
    const accept = 'Accept it in the app so the guest\'s seat is confirmed.';
    const html = layout(
        `${e.guestName} booked ${seatsText}. Accept it in the app to confirm their seat.`,
        heading('NEW BOOKING', e.title, `<strong>${esc(e.guestName)}</strong> booked ${seatsText}.`) +
        box(
            detailRow('GUEST', esc(e.guestName)) +
            detailRow('SEATS', seatsText, '', !e.whenLong && !e.note) +
            (e.whenLong ? detailRow('WHEN', esc(e.whenLong), '', !e.note) : '') +
            (e.note ? detailRow('THEIR NOTE', `"${esc(e.note)}"`, '', true) : '')
        ) +
        earningsBlock(e.earnings, e.earningsNote) +
        buttons(button('yendidii://orders', 'Open Bookings')) +
        bullets('What to do now', [
            esc(accept),
            'Have a question for them? Message the guest from Bookings.',
        ]),
        "You're getting this because you're hosting on YenDidii.",
    );
    const text = `New booking for ${e.title}.\n${e.guestName} booked ${seatsText}${e.whenLong ? ` for ${e.whenLong}` : ''}.\n${e.note ? `Their note: "${e.note}"\n` : ''}${e.earnings ? `You'll earn ${e.earnings} (${e.earningsNote || ''}).\n` : ''}\n${accept}\n\nQuestions? hello@yendidii.com`;
    return { subject, html, text };
}

// To whoever received a chat message (host or guest). The text is the message as stored, which the database already
// stripped of phone numbers, emails and links. Long messages are shortened; the full text is in the app.
const MESSAGE_PREVIEW_CHARS = 500;

export function newMessageEmail(e: { senderName: string; body: string; conversationId: string }): Email {
    const raw = String(e.body || '').trim();
    const preview = raw.length > MESSAGE_PREVIEW_CHARS ? `${raw.slice(0, MESSAGE_PREVIEW_CHARS)}…` : raw;
    const subject = `New message from ${e.senderName}`;
    const html = layout(
        `${e.senderName} sent you a message on YenDidii.`,
        heading('NEW MESSAGE', `From ${e.senderName}`, 'Reply in the app to keep the conversation going.') +
        `<tr><td style="padding:16px 24px 4px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.surface};border-radius:16px;border-left:4px solid ${C.accent};"><tr><td style="padding:14px 16px;">
<p style="margin:0;font-size:15px;line-height:22px;color:${C.ink};white-space:pre-line;">${esc(preview)}</p></td></tr></table></td></tr>` +
        buttons(button(`yendidii://messages/${e.conversationId}`, 'Reply in YenDidii')) +
        `<tr><td style="padding:8px 24px 22px;"></td></tr>`,
        "You're getting this because someone messaged you on YenDidii. We send at most one email per chat each hour.",
    );
    const text = `New message from ${e.senderName}:\n\n${preview}\n\nReply in the YenDidii app.\n\nQuestions? hello@yendidii.com`;
    return { subject, html, text };
}

// A calendar invite (.ics), base64 for Resend. Uses the real start time in UTC, so every calendar shows it in its own zone.
function calendarFile(e: GuestEventEmail): string {
    const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const start = e.eventStart!;
    const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
    const clean = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
    const ics = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//YenDidii//Bookings//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
        `UID:${e.orderId}@yendidii.com`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
        `SUMMARY:${clean(`${e.title} with ${e.host}`)}`,
        `LOCATION:${clean(e.address || e.area || '')}`,
        `DESCRIPTION:${clean(`Your YenDidii pass: ${e.passCode}. ${e.seats} ${e.seats === 1 ? 'seat' : 'seats'}.`)}`,
        'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const bytes = new TextEncoder().encode(ics);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
}
