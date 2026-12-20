// The text of the QR code in a JPEG photo (base64), or null if there isn't a readable one. Plain JavaScript, so it runs on
// every app build; tested in tests/qr_read_test.ts. Used by lib/qrFromPhoto.ts.
import { decode as base64ToBytes } from 'base64-arraybuffer';
import * as jpeg from 'jpeg-js';
import jsQRModule from 'jsqr';

// jsqr is an old-style package whose export is the function itself; bundlers and Deno disagree on how to import that.
const jsQR = ((jsQRModule as any).default ?? jsQRModule) as typeof import('jsqr').default;

export function qrTextFromJpeg(base64: string): string | null {
    try {
        const img = jpeg.decode(new Uint8Array(base64ToBytes(base64)), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
        const data = new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength);
        return jsQR(data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data || null;
    } catch {
        return null;
    }
}
