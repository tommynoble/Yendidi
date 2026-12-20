// Event titles exactly as the host typed them can have a comma with no space after it ("Chop,Play & Vibe").
// We never change what the host saved; this only tidies how the title is shown: one space after a comma, none before,
// single spaces between words. Commas inside numbers ("1,000") are left alone.
export function tidyTitle(title?: string | null): string {
    return String(title ?? '')
        .replace(/\s+/g, ' ')
        .replace(/\s*,\s*/g, ',')
        .replace(/,(?!\d)/g, ', ')
        .replace(/(\D),(\d)/g, '$1, $2')
        .trim();
}
