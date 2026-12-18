import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { getLocalUser } from '@/lib/currentUser';

// The host application, saved on the phone as it is filled in, so closing the app (or a crash, or a call) never means
// starting again. One draft per account on this phone. Removed once the application is sent.
// Photos are kept in their own entry because they are much bigger than the answers.

export type HostApplicationDraft = {
    card: number;
    answers: Record<string, unknown>;
    savedAt: number;
};

export type DraftPhoto = { uri: string; b64: string };

const answersKey = (userId: string) => `host-application-draft:${userId}`;
const photosKey = (userId: string) => `host-application-draft-photos:${userId}`;

// The Profile screen listens, so its button switches to "Continue your application" straight away.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());

export async function loadDraft(userId: string): Promise<{ draft: HostApplicationDraft | null; photos: DraftPhoto[] }> {
    try {
        const [rawAnswers, rawPhotos] = await Promise.all([AsyncStorage.getItem(answersKey(userId)), AsyncStorage.getItem(photosKey(userId))]);
        return {
            draft: rawAnswers ? (JSON.parse(rawAnswers) as HostApplicationDraft) : null,
            photos: rawPhotos ? (JSON.parse(rawPhotos) as DraftPhoto[]) : [],
        };
    } catch {
        return { draft: null, photos: [] };
    }
}

export async function saveDraft(userId: string, draft: HostApplicationDraft) {
    try {
        await AsyncStorage.setItem(answersKey(userId), JSON.stringify(draft));
        notify();
    } catch {
        // a full phone just means no saved progress this time
    }
}

export async function saveDraftPhotos(userId: string, photos: DraftPhoto[]) {
    try {
        if (photos.length) await AsyncStorage.setItem(photosKey(userId), JSON.stringify(photos));
        else await AsyncStorage.removeItem(photosKey(userId));
    } catch {
        // same as above
    }
}

export async function clearDraft(userId: string) {
    await AsyncStorage.multiRemove([answersKey(userId), photosKey(userId)]).catch(() => {});
    notify();
}

/** The signed-in person's saved application progress (which card they reached), or null if there is none. */
export function useHostApplicationDraft() {
    const [progress, setProgress] = useState<{ card: number } | null>(null);
    useEffect(() => {
        let alive = true;
        const read = async () => {
            const user = await getLocalUser();
            if (!user) return alive && setProgress(null);
            const raw = await AsyncStorage.getItem(answersKey(user.id)).catch(() => null);
            if (!alive) return;
            try {
                setProgress(raw ? { card: (JSON.parse(raw) as HostApplicationDraft).card } : null);
            } catch {
                setProgress(null);
            }
        };
        read();
        listeners.add(read);
        return () => {
            alive = false;
            listeners.delete(read);
        };
    }, []);
    return progress;
}
