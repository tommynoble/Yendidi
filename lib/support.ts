import { Alert, Linking } from 'react-native';

// One inbox for everything: support, questions, refunds, reports. Change it here and every "contact us" in the app follows.
export const SUPPORT_EMAIL = 'hello@yendidii.com';

// Opens the phone's mail app with a message to support. If there's no mail app set up, shows the address so it can be copied.
export async function emailSupport(subject = 'YenDidii support') {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
    // openURL straight away: canOpenURL says "no" for mailto on iPhone unless the scheme is declared in the app's settings
    try {
        await Linking.openURL(url);
        return;
    } catch {
        // no mail app: show the address instead
    }
    Alert.alert('Email us', `Write to us at ${SUPPORT_EMAIL} and we'll get back to you.`);
}
