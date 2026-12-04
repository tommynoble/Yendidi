// A phone photo is 3000-4000 px wide and 2-5 MB. A card on screen is a few hundred px wide, so everything past ~1280 px is
// wasted download time on slow connections. Every upload goes through here first: the long edge is capped and the JPEG
// re-compressed, which brings a typical photo down to roughly 100-250 KB.
//
// expo-image-manipulator is a native module. An app build made before it was added doesn't have it, and importing it there
// crashes the screen, so it is loaded defensively: without it the photo is uploaded exactly as the picker returned it (the old
// behaviour). A newer build shrinks automatically.
let Manipulator: any = null;
try {
  Manipulator = require('expo-image-manipulator');
} catch {
  Manipulator = null;
}

export const PHOTO_MAX_EDGE = 1280; // listings and kitchen photos
export const AVATAR_MAX_EDGE = 512; // profile pictures

type PickedAsset = { uri: string; width?: number; height?: number; base64?: string | null };

// Returns the shrunk image as base64 (what the upload code already expects). Pickers must still ask for base64, so that if
// shrinking isn't possible or fails, the original is used and a resize problem never blocks someone from posting.
export async function shrinkForUpload(asset: PickedAsset, maxEdge: number = PHOTO_MAX_EDGE, quality = 0.7): Promise<string | null> {
  if (!Manipulator) return asset.base64 ?? null;
  try {
    const longEdge = Math.max(asset.width ?? 0, asset.height ?? 0);
    const needsResize = longEdge > maxEdge;
    const wide = (asset.width ?? 0) >= (asset.height ?? 0);
    const result = await Manipulator.manipulateAsync(
      asset.uri,
      needsResize ? [{ resize: wide ? { width: maxEdge } : { height: maxEdge } }] : [],
      { compress: quality, format: Manipulator.SaveFormat.JPEG, base64: true },
    );
    return result.base64 ?? asset.base64 ?? null;
  } catch (e) {
    console.warn('Image shrink failed, uploading original:', e);
    return asset.base64 ?? null;
  }
}
