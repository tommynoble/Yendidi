import { shareText } from '@/lib/clipboard';
import { RECEIPT_LOGO } from '@/lib/receiptLogo';

// expo-print and expo-sharing are native modules: an app build made before they were added doesn't contain them.
// They are loaded defensively, so an older build quietly shares the plain-text receipt instead of crashing.
let Print: any = null;
let Sharing: any = null;
try {
    Print = require('expo-print');
} catch {
    Print = null;
}
try {
    Sharing = require('expo-sharing');
} catch {
    Sharing = null;
}

export type ReceiptData = {
    hostName: string;
    gathering?: string | null;
    items: { title: string; seats: number; amount: string }[];
    discount?: { label: string; amount: string } | null;
    total: string;
    method: string;
    paid: boolean;
    statusText: string;
    booked: string;
    reference?: string | null;
    notes?: string | null;
};

// Names, notes and addresses are typed by people, so they are escaped before going into the page.
const esc = (value: string) =>
    String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br/>');

const DASH = '<div class="dash"></div>';

// The paper till-slip design: kente band, logo, dashed dividers, typewriter lines and a torn bottom edge.
export function buildReceiptHtml(d: ReceiptData): string {
    const items = d.items
        .map(
            (i) => `
    <div class="item">${esc(i.title)}</div>
    <div class="row" style="margin-top:4px"><span>${i.seats} ${i.seats === 1 ? 'seat' : 'seats'}</span><span>${esc(i.amount)}</span></div>`
        )
        .join('<div style="height:10px"></div>');

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>YenDidii receipt</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { background: #F8E6DC; font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; color: #2A1A12; padding: 34px 0; }
  .paper {
    width: 320px; margin: 0 auto; position: relative; background: #FFFDF8; padding: 30px 22px 40px;
    font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.5; color: #2A1A12;
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 12px), 95% 100%, 90% calc(100% - 12px), 85% 100%, 80% calc(100% - 12px), 75% 100%, 70% calc(100% - 12px), 65% 100%, 60% calc(100% - 12px), 55% 100%, 50% calc(100% - 12px), 45% 100%, 40% calc(100% - 12px), 35% 100%, 30% calc(100% - 12px), 25% 100%, 20% calc(100% - 12px), 15% 100%, 10% calc(100% - 12px), 5% 100%, 0 calc(100% - 12px));
  }
  .kente { position: absolute; left: 0; right: 0; top: 0; height: 8px; background: repeating-linear-gradient(90deg, #E9A266 0 18px, #BC5A35 18px 36px, #F4EECF 36px 48px, #2A1A12 48px 60px); }
  .brand { text-align: center; font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; }
  .brand img { width: 64px; height: 64px; border-radius: 16px; display: block; margin: 0 auto; }
  .brand .name { font-weight: 800; font-size: 22px; color: #BC5A35; margin-top: 8px; letter-spacing: 0.3px; }
  .brand .tag { font-size: 10px; font-weight: 700; letter-spacing: 2px; color: #7A5A4C; margin-top: 2px; }
  .dash { border-top: 1px dashed #2A1A12; margin: 14px 0; }
  .row { display: flex; justify-content: space-between; gap: 12px; }
  .row span:last-child { text-align: right; }
  .total { font-weight: 800; font-size: 15px; }
  .total span:last-child { color: #BC5A35; }
  .paid { font-weight: 800; color: #13794A; }
  .thanks { text-align: center; font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; font-weight: 700; color: #7A3A22; }
  .ref { word-break: break-all; }
</style>
</head>
<body>
  <div class="paper">
    <div class="kente"></div>

    <div class="brand">
      <img src="${RECEIPT_LOGO}" alt="YenDidii logo"/>
      <div class="name">YenDidii</div>
      <div class="tag">GHANAIAN HOME DINING</div>
    </div>

    ${DASH}

    <div>Host: ${esc(d.hostName)}</div>
    ${d.gathering ? `<div>Gathering: ${esc(d.gathering)}</div>` : ''}

    ${DASH}

    ${items}
    ${d.discount ? `<div class="row" style="margin-top:8px"><span>${esc(d.discount.label)}</span><span>${esc(d.discount.amount)}</span></div>` : ''}

    ${DASH}

    <div class="row total"><span>TOTAL</span><span>${esc(d.total)}</span></div>
    <div class="row" style="margin-top:6px"><span>Method</span><span>${esc(d.method)}</span></div>
    <div class="row" style="margin-top:2px"><span>Payment</span><span${d.paid ? ' class="paid"' : ''}>${esc(d.statusText)}</span></div>

    ${DASH}

    <div>Booked: ${esc(d.booked)}</div>
    ${d.reference ? `<div class="ref">Reference: ${esc(d.reference)}</div>` : ''}
    ${d.notes ? `<div>${esc(d.notes)}</div>` : ''}

    ${DASH}

    <div class="thanks">Thank you for dining with us</div>
  </div>
</body>
</html>`;
}

// Makes the PDF and opens the share sheet (Save to Files, WhatsApp, Mail...). Falls back to the plain-text receipt when this
// build doesn't have the print/share modules yet, or if making the PDF fails.
export async function shareReceipt(data: ReceiptData, fallbackText: string): Promise<'pdf' | 'text'> {
    try {
        if (Print?.printToFileAsync && Sharing?.shareAsync && (await Sharing.isAvailableAsync())) {
            const extra = Math.max(0, data.items.length - 1) * 60 + (data.discount ? 26 : 0) + (data.notes ? 40 : 0) + (data.reference && data.reference.length > 26 ? 20 : 0);
            const { uri } = await Print.printToFileAsync({
                html: buildReceiptHtml(data),
                width: 390,
                height: 664 + extra,
                margins: { left: 0, top: 0, right: 0, bottom: 0 },
            });
            await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'YenDidii receipt' });
            return 'pdf';
        }
    } catch {
        // fall through to the text receipt
    }
    await shareText(fallbackText);
    return 'text';
}
