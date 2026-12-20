// Read a guest's pass QR from a photo the host takes. This works on app builds without a live camera scanner: it only uses
// the photo camera (expo-image-picker) and photo shrinking (expo-image-manipulator) that the app already has, and reads the
// QR code in plain JavaScript (jpeg-js turns the photo into pixels, jsQR finds the code).
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { qrTextFromJpeg } from '@/lib/qrRead';

export type PhotoScan =
    | { kind: 'text'; text: string }
    | { kind: 'none' } // a photo was taken but no QR code could be read in it
    | { kind: 'cancelled' }
    | { kind: 'denied'; canAskAgain: boolean };

async function readAt(uri: string, actions: Parameters<typeof manipulateAsync>[1]): Promise<string | null> {
    const shot = await manipulateAsync(uri, actions, { compress: 0.95, format: SaveFormat.JPEG, base64: true });
    return shot.base64 ? qrTextFromJpeg(shot.base64) : null;
}

export async function scanQrWithPhoto(): Promise<PhotoScan> {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return { kind: 'denied', canAskAgain: perm.canAskAgain };

    const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 1 });
    if (shot.canceled || !shot.assets?.[0]?.uri) return { kind: 'cancelled' };
    const { uri, width = 0, height = 0 } = shot.assets[0];

    // A full photo is too big to read quickly in JavaScript, so it is shrunk first. If the QR is small in the photo, a
    // second try zooms into the middle, where the host was aiming.
    const wide = width >= height;
    const attempts: Parameters<typeof manipulateAsync>[1][] = [[{ resize: wide ? { width: 1200 } : { height: 1200 } }]];
    if (width > 0 && height > 0) {
        const w = Math.round(width * 0.5), h = Math.round(height * 0.5);
        attempts.push([
            { crop: { originX: Math.round((width - w) / 2), originY: Math.round((height - h) / 2), width: w, height: h } },
            { resize: w >= h ? { width: 1200 } : { height: 1200 } },
        ]);
    }
    for (const actions of attempts) {
        try {
            const text = await readAt(uri, actions);
            if (text) return { kind: 'text', text };
        } catch {
            // try the next way of reading it
        }
    }
    return { kind: 'none' };
}
