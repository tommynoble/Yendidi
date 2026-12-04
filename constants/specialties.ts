import { GUEST_QUESTIONS, type Option } from '@/constants/guestQuestions';

// One food list for guests and hosts. Guests pick what they crave (sign-up question "foods"); hosts pick what they cook from the SAME
// options, so a guest's answer matches a host's specialty directly, with no translating in between. Stored values are the option ids.
export const SPECIALTIES: Option[] = GUEST_QUESTIONS.find((s) => s.id === 'foods')!.options;

const IDS = new Set(SPECIALTIES.map((o) => o.id));

// Hosts who saved specialties before this list was shared have the old five labels (e.g. "Rice Dishes 🍚"). Read them as the matching new ids.
const LEGACY: [RegExp, string][] = [
    [/rice|waakye|jollof/i, 'rice'],
    [/swallow|soup|stew/i, 'swallows'],
    [/grill|kebab/i, 'grills'],
    [/sea ?food|fish/i, 'seafood'],
    [/veg/i, 'veg'],
    [/snack|drink|street/i, 'street'],
    [/pastr|sweet|cake/i, 'sweet'],
];

export function normalizeSpecialties(values?: string[] | null): string[] {
    const out: string[] = [];
    for (const raw of values || []) {
        const v = String(raw).trim();
        const id = IDS.has(v) ? v : LEGACY.find(([re]) => re.test(v))?.[1];
        if (id && !out.includes(id)) out.push(id);
    }
    return out;
}
