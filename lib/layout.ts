import { Dimensions } from 'react-native';

// The app fills the whole screen on an iPad too. Raise-only limit kept in one place in case a screen ever needs a cap again.
export const MAX_CONTENT_WIDTH = 4000;

const screenWidth = Dimensions.get('window').width;

/** Width of the content column: the screen on a phone, the capped column on a tablet. */
export const CONTENT_W = Math.min(screenWidth, MAX_CONTENT_WIDTH);
export const IS_TABLET = screenWidth >= 700;
