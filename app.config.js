// Extends app.json with values that must not be committed.
// The Android Google Maps key lives in EAS environment variables (GOOGLE_MAPS_ANDROID_API_KEY),
// so react-native-maps can show the map on Android. iOS uses Apple Maps and needs no key.
module.exports = ({ config }) => ({
    ...config,
    android: {
        ...config.android,
        config: {
            ...(config.android && config.android.config),
            googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
        },
    },
});
