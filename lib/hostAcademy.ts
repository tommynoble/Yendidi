import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { CalendarX, DoorOpen, Droplets, ShieldCheck, WheatOff, type LucideIcon } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';

// The Host Academy: five short lessons a new host takes (they can start while their application is reviewed).
// Finishing it is saved on the account (profiles.host_academy_completed_at) and, later, unlocks publishing a first event.
// Which lessons are done is also kept on the phone, so a host can stop halfway and carry on.
// To change a lesson, edit it here: the screen, the progress ring and the count all follow.

export type Lesson = {
    id: string;
    icon: LucideIcon;
    title: string;
    points: string[];
    question: string;
    answers: string[];
    correct: number; // index into answers
    why: string; // shown after a wrong answer
};

export const LESSONS: Lesson[] = [
    {
        id: 'welcome',
        icon: DoorOpen,
        title: 'Welcoming guests into your home',
        points: [
            'Share clear arrival details: where to park, which door, who will greet them.',
            'Tell guests your house rules up front, like shoes off or no smoking.',
            'Have a clean bathroom and enough seats ready, and start on time.',
        ],
        question: 'A guest arrives 10 minutes early. What should you do?',
        answers: ['Ask them to wait outside until it starts', 'Welcome them in and offer a drink while you finish up', 'Start serving straight away'],
        correct: 1,
        why: 'A warm welcome matters most. Guests remember how they were greeted.',
    },
    {
        id: 'hygiene',
        icon: Droplets,
        title: 'Food safety and hygiene',
        points: [
            'Wash your hands before cooking and after touching raw meat, fish or eggs.',
            'Keep raw and cooked food apart, with separate boards and utensils.',
            'Cook on the day, keep cold food in the fridge, and serve hot food hot.',
        ],
        question: 'You just cut raw chicken. What comes next?',
        answers: ['Chop the salad on the same board', 'Wash your hands and use a clean board', 'Wipe the knife on a cloth and carry on'],
        correct: 1,
        why: 'Raw meat can spread germs to food that is not cooked again, like salad.',
    },
    {
        id: 'allergens',
        icon: WheatOff,
        title: 'Allergens and dietary needs',
        points: [
            'List every allergen in your dishes, like nuts, gluten, dairy, eggs, fish and shellfish.',
            'Read the note each guest sends with their booking before you shop.',
            'If you are not sure an ingredient is safe for someone, never guess. Ask them first.',
        ],
        question: 'A guest says they have a nut allergy, and your stew uses groundnut paste. What do you do?',
        answers: ['Serve it anyway, it is only a little', 'Message the guest and offer a safe dish or a full refund', 'Pick the nuts out before serving'],
        correct: 1,
        why: 'Even a little can be dangerous. Be honest, and offer a safe choice.',
    },
    {
        id: 'cancellations',
        icon: CalendarX,
        title: 'Cancellations, refunds and no-shows',
        points: [
            'Reply to every booking quickly, accepting or declining it.',
            'If you cancel an event, every guest who booked gets their money back in full.',
            'Only cancel when you really must, and tell guests as early as you can.',
        ],
        question: 'You are ill on the day of your event. What should you do?',
        answers: ['Cancel in the app as early as possible', 'Say nothing and hope guests do not come', 'Ask a friend to cook without telling guests'],
        correct: 0,
        why: 'Cancelling in the app tells every guest at once and refunds them automatically.',
    },
    {
        id: 'safety',
        icon: ShieldCheck,
        title: 'Getting paid and staying safe',
        points: [
            'You are paid after the event, straight to your account.',
            'Keep chats and payments inside YenDidii. Never take cash or bookings outside the app.',
            'If anything feels wrong, trust your instincts and report it to us.',
        ],
        question: 'A guest offers to pay you cash at the door instead of booking in the app. What do you say?',
        answers: ['Yes, cash is easier', 'Thanks, but please book in the app', 'Only if they pay extra'],
        correct: 1,
        why: 'Bookings in the app protect you and your guests, with refunds, reviews and support.',
    },
];

const progressKey = (userId: string) => `host-academy-progress:${userId}`;

// The Profile card listens, so its ring moves as soon as a lesson is finished.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());

export async function loadAcademyProgress(userId: string): Promise<string[]> {
    try {
        const raw = await AsyncStorage.getItem(progressKey(userId));
        return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
        return [];
    }
}

export async function markLessonDone(userId: string, lessonId: string) {
    const done = await loadAcademyProgress(userId);
    if (!done.includes(lessonId)) done.push(lessonId);
    await AsyncStorage.setItem(progressKey(userId), JSON.stringify(done)).catch(() => {});
    notify();
}

/** Saves that the host finished every lesson. Needs the 20261215100000 migration; until it is run, only the phone remembers. */
export async function markAcademyComplete(userId: string) {
    const { error } = await supabase.from('profiles').update({ host_academy_completed_at: new Date().toISOString() }).eq('id', userId);
    if (error) console.warn('Could not save Host Academy completion', error.message);
    notify();
}

/** How far the signed-in person is through the Academy. */
export function useHostAcademy() {
    // loaded: false until the first check has finished, so screens that gate on it don't flash the wrong thing
    const [state, setState] = useState<{ done: number; total: number; complete: boolean; loaded: boolean }>({ done: 0, total: LESSONS.length, complete: false, loaded: false });
    useEffect(() => {
        let alive = true;
        const read = async () => {
            const user = await getLocalUser();
            if (!user) {
                if (alive) setState(prev => ({ ...prev, loaded: true }));
                return;
            }
            const done = (await loadAcademyProgress(user.id)).filter(id => LESSONS.some(l => l.id === id)).length;
            let complete = done >= LESSONS.length;
            if (!complete) {
                // finished on another phone?
                const { data } = await supabase.from('profiles').select('host_academy_completed_at').eq('id', user.id).maybeSingle();
                complete = !!data?.host_academy_completed_at;
            }
            if (alive) setState({ done: complete ? LESSONS.length : done, total: LESSONS.length, complete, loaded: true });
        };
        read();
        listeners.add(read);
        return () => {
            alive = false;
            listeners.delete(read);
        };
    }, []);
    return state;
}
