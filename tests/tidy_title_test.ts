// Run: deno test --allow-read --allow-env tests/
import { assertEquals } from 'jsr:@std/assert@1';
import { tidyTitle } from '../lib/tidyTitle.ts';

Deno.test('a comma with no space after it gets one', () => {
    assertEquals(tidyTitle('Chop,Play & Vibe'), 'Chop, Play & Vibe');
});

Deno.test('already-spaced commas and extra spaces are tidied', () => {
    assertEquals(tidyTitle('Chop, Play & Vibe'), 'Chop, Play & Vibe');
    assertEquals(tidyTitle('Chop ,  Play'), 'Chop, Play');
    assertEquals(tidyTitle('  Jollof   Night  '), 'Jollof Night');
});

Deno.test('numbers keep their commas', () => {
    assertEquals(tidyTitle('Feast for 1,000'), 'Feast for 1,000');
});

Deno.test('empty stays empty', () => {
    assertEquals(tidyTitle(null), '');
    assertEquals(tidyTitle(undefined), '');
});
