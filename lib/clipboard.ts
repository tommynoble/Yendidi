import { Share } from 'react-native';

// The phone's real clipboard. It comes from expo-clipboard, a native module: a build made before it was added doesn't contain it,
// so everything here falls back quietly instead of crashing (and never claims to have copied when it didn't).
let Clipboard: any = null;
try {
    Clipboard = require('expo-clipboard');
} catch {
    Clipboard = null;
}

export const clipboardAvailable = () => !!Clipboard?.setStringAsync;

// Returns true when the text really is on the clipboard.
export async function copyText(text: string): Promise<boolean> {
    try {
        if (Clipboard?.setStringAsync) {
            await Clipboard.setStringAsync(text);
            return true;
        }
    } catch {
        // fall through
    }
    return false;
}

// Copying isn't possible in this build: open the share sheet, which has a Copy button of its own.
export async function shareText(text: string) {
    try {
        await Share.share({ message: text });
    } catch {
        // dismissed
    }
}

export async function pasteText(): Promise<string> {
    try {
        if (Clipboard?.getStringAsync) return (await Clipboard.getStringAsync()) || '';
    } catch {
        // ignore
    }
    return '';
}
