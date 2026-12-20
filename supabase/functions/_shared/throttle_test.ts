// Run: deno test --allow-env supabase/functions/_shared/
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { claimMessageEmail, MESSAGE_EMAIL_GAP_MS } from './throttle.ts';

const now = new Date('2026-12-20T18:00:00Z');

// A stand-in for the Supabase client: records the query and answers with the given reply.
function fakeDb(reply: { data: unknown; error: unknown }) {
    const calls: { table?: string; update?: Record<string, unknown>; eq?: [string, unknown]; or?: string; select?: string } = {};
    const db = {
        from(table: string) {
            calls.table = table;
            return {
                update(v: Record<string, unknown>) {
                    calls.update = v;
                    return {
                        eq(c: string, val: unknown) {
                            calls.eq = [c, val];
                            return {
                                or(f: string) {
                                    calls.or = f;
                                    return { select(s: string) { calls.select = s; return Promise.resolve(reply); } };
                                },
                            };
                        },
                    };
                },
            };
        },
    };
    return { db, calls };
}

Deno.test('claimMessageEmail: slot free -> true, stamps the right column with one conditional update', async () => {
    const { db, calls } = fakeDb({ data: [{ id: 'c1' }], error: null });
    assertEquals(await claimMessageEmail(db, 'c1', 'cook_emailed_at', now), true);
    assertEquals(calls.table, 'conversations');
    assertEquals(calls.update, { cook_emailed_at: now.toISOString() });
    assertEquals(calls.eq, ['id', 'c1']);
    const cutoff = new Date(now.getTime() - MESSAGE_EMAIL_GAP_MS).toISOString();
    assertEquals(calls.or, `cook_emailed_at.is.null,cook_emailed_at.lt."${cutoff}"`);
});

Deno.test('claimMessageEmail: emailed within the hour (no row updated) -> false', async () => {
    const { db } = fakeDb({ data: [], error: null });
    assertEquals(await claimMessageEmail(db, 'c1', 'guest_emailed_at', now), false);
});

Deno.test('claimMessageEmail: database error, e.g. columns not added yet -> false (never email every message)', async () => {
    const { db } = fakeDb({ data: null, error: { message: 'column conversations.cook_emailed_at does not exist' } });
    assertEquals(await claimMessageEmail(db, 'c1', 'cook_emailed_at', now), false);
});

Deno.test('MESSAGE_EMAIL_GAP_MS is one hour', () => assert(MESSAGE_EMAIL_GAP_MS === 60 * 60 * 1000));
