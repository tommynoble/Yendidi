// Run: deno test --allow-env supabase/functions/_shared/
import { assertEquals } from 'jsr:@std/assert@1';
import { messageEmailDue, MESSAGE_EMAIL_GAP_MS } from './throttle.ts';

const now = new Date('2026-12-20T18:00:00Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60 * 1000).toISOString();

Deno.test('messageEmailDue: never emailed', () => assertEquals(messageEmailDue(null, now), true));
Deno.test('messageEmailDue: 5 minutes ago', () => assertEquals(messageEmailDue(ago(5), now), false));
Deno.test('messageEmailDue: 61 minutes ago', () => assertEquals(messageEmailDue(ago(61), now), true));
Deno.test('messageEmailDue: unreadable value', () => assertEquals(messageEmailDue('not a date', now), true));
Deno.test('MESSAGE_EMAIL_GAP_MS is one hour', () => assertEquals(MESSAGE_EMAIL_GAP_MS, 60 * 60 * 1000));
