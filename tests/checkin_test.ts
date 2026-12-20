// Run: deno test --allow-read --allow-env tests/
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { checkinUrl, qrMatrix, checkinCopy, passCodeOf, orderIdFromScan, passCodeMatches, CHECKIN_OPENS_HOURS } from '../lib/checkin.ts';

const ORDER = '5a21d67a-414c-48b4-9d80-a17a01501896';

Deno.test('checkinUrl', () => assertEquals(checkinUrl('abc'), 'yendidii://checkin/abc'));

Deno.test('qrMatrix is a real QR grid', () => {
    const m = qrMatrix(checkinUrl(ORDER));
    const n = m.length;
    assert(n >= 21 && (n - 17) % 4 === 0, `size ${n}`);
    m.forEach((row) => assertEquals(row.length, n));
    // Finder pattern in the top-left: dark 7x7 border with a dark 3x3 centre
    for (let i = 0; i < 7; i++) {
        assert(m[0][i] && m[6][i] && m[i][0] && m[i][6], `finder border at ${i}`);
    }
    assert(!m[1][1] && m[3][3], 'finder ring and centre');
});

Deno.test('checkinCopy: checked in', () => {
    const c = checkinCopy({ status: 'checked_in', guest: 'Ama O.', seats: 2, title: 'Chop, Play & Vibe' });
    assertEquals(c.tone, 'good');
    assertEquals(c.title, 'Checked in');
    assert(c.body.includes('Ama O.') && c.body.includes('2 seats'));
});

Deno.test('checkinCopy: already checked in shows the time', () => {
    const c = checkinCopy({ status: 'already_checked_in', guest: 'Ama O.', seats: 1, checked_in_at: '2026-12-27T20:04:00Z' });
    assertEquals(c.tone, 'warn');
    assert(/\d{1,2}:04/.test(c.body), c.body);
});

Deno.test('checkinCopy: every other result is a clear refusal', () => {
    for (const status of ['not_your_event', 'not_confirmed', 'cancelled', 'event_over', 'not_found', 'not_signed_in'] as const) {
        const c = checkinCopy({ status });
        assertEquals(c.tone, 'bad', status);
        assert(c.title.length > 0 && c.body.length > 0, status);
    }
});

Deno.test('checkinCopy: no connection is not "pass not found"', () => {
    const c = checkinCopy({ status: 'connection_error' });
    assertEquals(c.tone, 'bad');
    assertEquals(c.title, "Couldn't reach YenDidii");
    assert(c.body.includes('connection'));
});

Deno.test('checkinCopy: own pass', () => {
    const c = checkinCopy({ status: 'own_pass' });
    assertEquals(c.title, 'This is your own pass');
    assert(c.body.includes('host'));
});

Deno.test('passCodeOf matches the code printed on the guest pass', () => {
    assertEquals(passCodeOf('5a21d67a-414c-48b4-9d80-a17a01501896'), 'YD-5A21D6');
});

Deno.test('orderIdFromScan reads a YenDidii pass', () => {
    assertEquals(orderIdFromScan(checkinUrl(ORDER)), ORDER);
    assertEquals(orderIdFromScan(`  ${checkinUrl(ORDER)}/ `), ORDER);
    assertEquals(orderIdFromScan(checkinUrl(ORDER).toUpperCase()), ORDER);
});

Deno.test('orderIdFromScan rejects anything else', () => {
    assertEquals(orderIdFromScan('https://example.com'), null);
    assertEquals(orderIdFromScan('yendidii://checkin/abc'), null);
    assertEquals(orderIdFromScan(`https://evil.example/?u=${checkinUrl(ORDER)}`), null);
    assertEquals(orderIdFromScan(`${checkinUrl(ORDER)}?then=delete`), null);
    assertEquals(orderIdFromScan(''), null);
});

Deno.test('passCodeMatches accepts the code however the host types it', () => {
    assert(passCodeMatches('YD-5A21D6', ORDER));
    assert(passCodeMatches('5a21d6', ORDER));
    assert(passCodeMatches(' yd 5A2 1D6 ', ORDER));
});

Deno.test('passCodeMatches rejects a wrong or partial code', () => {
    assert(!passCodeMatches('5A21D7', ORDER));
    assert(!passCodeMatches('5A21D', ORDER));
    assert(!passCodeMatches('', ORDER));
    assert(!passCodeMatches('YD-', ORDER));
});

Deno.test('checkinCopy: too early says when the event is and when check-in opens', () => {
    const at = new Date(2026, 11, 27, 19, 0); // Sun, Dec 27, 7:00 PM local
    const c = checkinCopy({ status: 'too_early', guest: 'Ama O.', seats: 2, event_at: at.toISOString() });
    assertEquals(c.tone, 'warn');
    assertEquals(c.title, 'Too early to check in');
    assert(c.body.includes('Ama O.'), c.body);
    assert(c.body.includes('Sun, Dec 27') && c.body.includes('7:00 PM'), c.body);
    assert(c.body.includes('4:00 PM'), c.body); // opens 3 hours before
});

Deno.test('CHECKIN_OPENS_HOURS matches when doors open', () => assertEquals(CHECKIN_OPENS_HOURS, 3));
