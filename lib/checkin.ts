// Guest check-in at the door. The guest pass shows a QR code holding yendidii://checkin/<booking id>; the host scans it
// with the phone's own camera, the app opens app/checkin/[id].tsx, and the database function check_in_guest()
// (supabase/migrations/20261220170000_guest_checkin.sql) checks the booking in, once.
import qrcode from 'qrcode-generator';

export type CheckinStatus =
    | 'checked_in' | 'already_checked_in' | 'not_your_event' | 'not_confirmed'
    | 'cancelled' | 'event_over' | 'not_found' | 'not_signed_in' | 'connection_error' | 'own_pass';

export type CheckinResult = { status: CheckinStatus; guest?: string; seats?: number; title?: string; checked_in_at?: string };

export const checkinUrl = (orderId: string) => `yendidii://checkin/${orderId}`;

// The booking id inside a scanned QR code, or null if it isn't a YenDidii pass. Only the exact pass link is accepted,
// so a random QR code (a menu, a wifi code, a link with our address buried in it) is never sent to the server.
const PASS_LINK = /^yendidii:\/\/checkin\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
export const orderIdFromScan = (text: string): string | null => {
    const m = PASS_LINK.exec(String(text ?? '').trim());
    return m ? m[1].toLowerCase() : null;
};

// The short code printed on the guest pass (and in the confirmation email): "YD-" and the first 6 characters of the booking id.
export const passCodeOf = (orderId: string) => `YD-${String(orderId).replace(/-/g, '').slice(0, 6).toUpperCase()}`;

// The code a host typed from the guest's pass, checked against this booking. "YD-5A21D6", "5a21d6" and "yd 5a2 1d6" all count.
export const passCodeMatches = (typed: string, orderId: string): boolean => {
    const clean = String(typed ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^YD/, '');
    return clean.length === 6 && `YD-${clean}` === passCodeOf(orderId);
};

// The QR code as a grid of dark (true) and light squares. Level M survives a scratched screen or glare.
export function qrMatrix(text: string): boolean[][] {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

const seatsText = (n?: number) => (n ? `${n} ${n === 1 ? 'seat' : 'seats'}` : '');
const timeText = (iso?: string) => {
    const d = iso ? new Date(iso) : null;
    return d && !isNaN(d.getTime()) ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(d) : '';
};

// What the host sees after scanning: a big tick, a "seen before" warning, or a plain reason it didn't work.
export function checkinCopy(r: CheckinResult): { tone: 'good' | 'warn' | 'bad'; title: string; body: string } {
    const who = [r.guest, seatsText(r.seats)].filter(Boolean).join(' · ');
    switch (r.status) {
        case 'checked_in':
            return { tone: 'good', title: 'Checked in', body: `${who}${r.title ? `\n${r.title}` : ''}` };
        case 'already_checked_in':
            return { tone: 'warn', title: 'Already checked in', body: `${who ? `${who} was` : 'This pass was'} checked in${timeText(r.checked_in_at) ? ` at ${timeText(r.checked_in_at)}` : ''}. A pass works once.` };
        case 'own_pass':
            return { tone: 'warn', title: 'This is your own pass', body: 'Show it to your host at the door. They scan it with their phone to check you in.' };
        case 'not_your_event':
            return { tone: 'bad', title: 'Not for your event', body: 'This pass belongs to a booking with another host. Sign in with your own host account to check in your guests.' };
        case 'not_confirmed':
            return { tone: 'bad', title: 'Booking not confirmed', body: "You haven't accepted this booking yet. Accept it in Bookings first, then scan again." };
        case 'cancelled':
            return { tone: 'bad', title: 'Booking cancelled', body: 'This booking was cancelled, so the pass no longer works.' };
        case 'event_over':
            return { tone: 'bad', title: 'Event is over', body: 'This booking has already finished, so the pass no longer works.' };
        case 'connection_error':
            return { tone: 'bad', title: "Couldn't reach YenDidii", body: 'Check your connection (wifi or mobile data), then tap Try again. The pass itself may be fine.' };
        case 'not_signed_in':
            return { tone: 'bad', title: 'Sign in to check guests in', body: 'Sign in with your host account, then scan the pass again.' };
        default:
            return { tone: 'bad', title: 'Pass not found', body: "We couldn't find this booking. Ask the guest to open their pass in the YenDidii app." };
    }
}
