// Run: deno test supabase/functions/_shared/
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { hostNewBookingEmail, newMessageEmail } from './emails.ts';

const booking = {
    title: 'Chop, Play & Vibe',
    guestName: 'Ama O.',
    seats: 2,
    whenLong: 'Sunday 27 December, 3:00 PM',
    earnings: '$72',
    earningsNote: '2 seats, after the 20% platform fee. Paid out after the event.',
    note: null as string | null,
};

Deno.test('hostNewBookingEmail subject', () => {
    assertEquals(hostNewBookingEmail(booking).subject, 'New booking: Ama O., 2 seats for Chop, Play & Vibe');
    assertEquals(hostNewBookingEmail({ ...booking, seats: 1 }).subject, 'New booking: Ama O., 1 seat for Chop, Play & Vibe');
});

Deno.test('hostNewBookingEmail asks the host to accept', () => {
    const e = hostNewBookingEmail(booking);
    assert(e.html.includes('Accept it in the app'));
    assert(e.text.includes('Accept it in the app'));
});

Deno.test('hostNewBookingEmail escapes the note', () => {
    const e = hostNewBookingEmail({ ...booking, note: '<b>hi</b>' });
    assert(e.html.includes('&lt;b&gt;hi&lt;/b&gt;'));
    assert(!e.html.includes('<b>hi</b>'));
});

Deno.test('hostNewBookingEmail without earnings', () => {
    const e = hostNewBookingEmail({ ...booking, earnings: null, earningsNote: null });
    assert(!e.html.includes("YOU'LL EARN"));
    assert(hostNewBookingEmail(booking).html.includes("YOU'LL EARN"));
});

Deno.test('hostNewBookingEmail links to Bookings', () => {
    assert(hostNewBookingEmail(booking).html.includes('yendidii://orders'));
});

const message = { senderName: 'Naana’s Bites', body: 'Hi! Any allergies before Sunday?', conversationId: 'c0ffee00-0000-4000-8000-000000000001' };

Deno.test('newMessageEmail subject', () => {
    assertEquals(newMessageEmail(message).subject, 'New message from Naana’s Bites');
});

Deno.test('newMessageEmail caps long text', () => {
    const e = newMessageEmail({ ...message, body: 'a'.repeat(2000) });
    assert(e.html.includes('a'.repeat(500) + '…'));
    assert(!e.html.includes('a'.repeat(501)));
    assert(e.text.includes('a'.repeat(500) + '…'));
});

Deno.test('newMessageEmail escapes', () => {
    const e = newMessageEmail({ ...message, body: '<script>alert(1)</script>' });
    assert(e.html.includes('&lt;script&gt;'));
    assert(!e.html.includes('<script>'));
});

Deno.test('newMessageEmail has reply button', () => {
    const e = newMessageEmail(message);
    assert(e.html.includes('Reply in YenDidii'));
    assert(e.html.includes(`yendidii://messages/${message.conversationId}`));
});
