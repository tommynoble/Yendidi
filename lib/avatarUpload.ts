import * as ImagePicker from 'expo-image-picker';
import { decode } from 'base64-arraybuffer';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { shrinkForUpload, AVATAR_MAX_EDGE } from '@/lib/imageUpload';
import { patchCachedProfile } from '@/lib/profileScreenData';

// Pick a new profile photo from the library, upload it and save it on the profile.
// Returns the new photo's URL, or null if the person cancelled. Throws with a readable message if the upload fails.
// `onUploading` fires once a photo has been picked, so the screen can show a spinner while it uploads.
export async function pickAndUploadAvatar(onUploading?: () => void): Promise<string | null> {
    const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
    });
    if (result.canceled || !result.assets[0]) return null;
    onUploading?.();

    const user = await getLocalUser();
    if (!user) throw new Error('Not logged in');
    // an avatar is shown at most ~110 px wide, so 512 px is plenty
    const avatarB64 = await shrinkForUpload(result.assets[0], AVATAR_MAX_EDGE, 0.75);
    if (!avatarB64) throw new Error('Could not read that photo');

    const filePath = `${user.id}/avatar_${Date.now()}.jpg`;
    const { error: uploadError } = await supabase.storage.from('avatars').upload(filePath, decode(avatarB64), { contentType: 'image/jpeg', upsert: true });
    if (uploadError) throw uploadError;

    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(filePath);
    const { error: updateError } = await supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', user.id);
    if (updateError) throw updateError;

    // The Profile tab reads this cache when it comes back into view
    patchCachedProfile({ avatar_url: publicUrl });
    return publicUrl;
}
