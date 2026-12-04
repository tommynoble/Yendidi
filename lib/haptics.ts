import * as Haptics from 'expo-haptics';

// Small, safe wrappers: the haptics native module is missing from some dev builds, and a failed buzz must never break a tap.
export const tapSelect = () => { Haptics.selectionAsync().catch(() => {}); };
export const tapLight = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); };
export const tapMedium = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); };
export const tapSuccess = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };
export const tapWarning = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}); };

// A new booking has come in for the host: three firm taps then a success buzz, so it is felt in a pocket or on a table.
export const buzzNewOrder = () => {
    const tap = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    tap();
    setTimeout(tap, 220);
    setTimeout(tap, 440);
    setTimeout(() => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); }, 700);
};
