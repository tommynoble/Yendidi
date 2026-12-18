import { COUNTRIES, DEFAULT_COUNTRY, configForCurrency } from '@/lib/countries';

// How a price is written on screen, in the currency of the dinner or booking it belongs to (step 1 of the Stripe +
// Paystack plan). The symbols come from the country list (lib/countries.ts): ₵ for GHS, $ for USD, £ for GBP. Ghana
// keeps the bare ₵ the app has always shown; a currency no country uses falls back to its code ("CHF 40").
export const DEFAULT_CURRENCY: string = COUNTRIES[DEFAULT_COUNTRY].currency;

export const currencySymbol = (currency?: string | null) => {
    const code = (currency || DEFAULT_CURRENCY).toUpperCase();
    return configForCurrency(code)?.symbol ?? `${code} `;
};

// The bigger dinner cards print the currency in its own small text before the number. Ghana shows "GH₵" there (as the
// cards always have), every other currency its usual symbol ("$", "£").
export const cardCurrencyLabel = (currency?: string | null) => {
    const code = (currency || DEFAULT_CURRENCY).toUpperCase();
    return code === 'GHS' ? 'GH₵' : currencySymbol(code).trim();
};

// A price on an event card or list row: Ghana keeps the "GH₵ 45" the cards have always shown, any other currency is written
// the usual way ("$45", "£45"). So a US host's event never shows a cedi sign.
export const formatCardPrice = (amount: number | string | null | undefined, currency?: string | null, decimals?: number) => {
    const code = (currency || DEFAULT_CURRENCY).toUpperCase();
    if (code !== 'GHS') return formatMoney(amount, code, decimals);
    const n = Number(amount) || 0;
    return `GH₵ ${decimals === undefined ? n : n.toFixed(decimals)}`;
};

// decimals left out = the number exactly as stored (what screens showing "₵45" do today); 0 or 2 = rounded like toFixed.
export const formatMoney = (amount: number | string | null | undefined, currency?: string | null, decimals?: number) => {
    const n = Number(amount) || 0;
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    return `${sign}${currencySymbol(currency)}${decimals === undefined ? abs : abs.toFixed(decimals)}`;
};

// Totals per currency: a host can have cedi dinners and pound dinners, and those must never be added together.
// e.g. sumByCurrency(orders, o => o.total, o => o.currency) → { GHS: 637, GBP: 45 }
export const sumByCurrency = <T,>(rows: T[], amountOf: (row: T) => number, currencyOf: (row: T) => string | null | undefined) => {
    const totals: Record<string, number> = {};
    rows.forEach(row => {
        const code = (currencyOf(row) || DEFAULT_CURRENCY).toUpperCase();
        totals[code] = (totals[code] || 0) + (Number(amountOf(row)) || 0);
    });
    return totals;
};

// Writes per-currency totals side by side: "₵637 + £45". The host's own currency comes first, then the biggest.
// Nothing at all → "₵0" / "£0" in the host's own currency.
// separator: ' + ' by default; ' · ' where the amounts must not read as a sum (e.g. average prices "£40.00 · ₵50.00").
export const formatTotals = (totals: Record<string, number>, ownCurrency?: string | null, decimals?: number, separator = ' + ') => {
    const own = (ownCurrency || DEFAULT_CURRENCY).toUpperCase();
    const parts = Object.entries(totals)
        .filter(([, amount]) => Math.abs(amount) > 0.0001)
        .sort(([a, x], [b, y]) => (a === own ? -1 : b === own ? 1 : y - x));
    if (parts.length === 0) return formatMoney(0, own, decimals);
    return parts.map(([code, amount]) => formatMoney(amount, code, decimals)).join(separator);
};

// For a big balance figure: the host's own currency as the main amount (even when it's 0), and any other currencies with
// money in them as a separate secondary line ("+ ₵319.50"), the way the home Revenue card shows them.
export const splitOwnCurrency = (totals: Record<string, number>, ownCurrency?: string | null, decimals?: number) => {
    const own = (ownCurrency || DEFAULT_CURRENCY).toUpperCase();
    const rest = { ...totals };
    const ownAmount = rest[own] || 0;
    delete rest[own];
    const hasOthers = Object.values(rest).some(amount => Math.abs(amount) > 0.0001);
    return { main: formatMoney(ownAmount, own, decimals), others: hasOthers ? `+ ${formatTotals(rest, own, decimals)}` : '' };
};
