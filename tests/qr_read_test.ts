// Run: deno test --allow-read --allow-env tests/
// A pass QR as a phone photo would catch it: small in the frame, off-centre, on a dim warm background, JPEG-compressed.
import { assertEquals } from 'jsr:@std/assert@1';
import { encode as bytesToBase64 } from 'npm:base64-arraybuffer@1';
import * as jpeg from 'npm:jpeg-js@0.4.4';
import { qrMatrix, checkinUrl } from '../lib/checkin.ts';
import { qrTextFromJpeg } from '../lib/qrRead.ts';

const ORDER = '5a21d67a-414c-48b4-9d80-a17a01501896';

function photoOfPass({ width, height, module, left, top, dim }: { width: number; height: number; module: number; left: number; top: number; dim: number }) {
    const m = qrMatrix(checkinUrl(ORDER));
    const n = m.length, quiet = 2;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            // warm, dim room
            let r = 120, g = 80, b = 60;
            const cx = Math.floor((x - left) / module) - quiet, cy = Math.floor((y - top) / module) - quiet;
            const onScreen = x >= left && y >= top && x < left + (n + 2 * quiet) * module && y < top + (n + 2 * quiet) * module;
            if (onScreen) {
                const dark = cx >= 0 && cy >= 0 && cx < n && cy < n && m[cy][cx];
                [r, g, b] = dark ? [30, 25, 25] : [235, 230, 225];
            }
            const noise = ((x * 7 + y * 13) % 11) - 5;
            data[i] = Math.max(0, Math.min(255, r * dim + noise));
            data[i + 1] = Math.max(0, Math.min(255, g * dim + noise));
            data[i + 2] = Math.max(0, Math.min(255, b * dim + noise));
            data[i + 3] = 255;
        }
    }
    return bytesToBase64(jpeg.encode({ data, width, height }, 80).data.buffer as ArrayBuffer);
}

Deno.test('qrTextFromJpeg reads a pass in a dim, off-centre photo', () => {
    const photo = photoOfPass({ width: 900, height: 1200, module: 6, left: 380, top: 520, dim: 0.75 });
    assertEquals(qrTextFromJpeg(photo), checkinUrl(ORDER));
});

Deno.test('qrTextFromJpeg returns null when there is no code', () => {
    const photo = photoOfPass({ width: 400, height: 400, module: 6, left: 5000, top: 5000, dim: 1 });
    assertEquals(qrTextFromJpeg(photo), null);
    assertEquals(qrTextFromJpeg('not a photo'), null);
});
