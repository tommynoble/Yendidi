import { tapSelect, tapSuccess } from '@/lib/haptics';
import { SPECIALTIES } from '@/constants/specialties';
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, Alert, ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Animated, Easing, AccessibilityInfo, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { ArrowLeft, Camera, Check, Home, ImagePlus, Navigation, Plus, ShieldCheck, Star, Users, X } from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import * as LocationAPI from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { decode } from 'base64-arraybuffer';
import { shrinkForUpload, PHOTO_MAX_EDGE } from '@/lib/imageUpload';
import { fullAddress, areaOnly } from '@/lib/fullAddress';
import { celebrate } from '@/lib/celebrate';
import { getLocalUser } from '@/lib/currentUser';
import { loadDraft, saveDraft, saveDraftPhotos, clearDraft } from '@/lib/hostApplicationDraft';
import { palette, fonts, type } from '@/constants/theme';
import { Pop, Rise, STEP_CARD as CARD } from '@/components/StepFlow';

// Become a Host: one personal question per card, so applying feels like a chat rather than a long form.
// Saves to cook_applications (with cooking_experience, hosting_experience, hosting_space from the
// 20261215090000 migration) and to the host's profile, including the country from GPS, which decides the currency
// of their events and who takes payment (lib/countries.ts).
// What comes next: a Status screen (reviewing / approved), then the Host Academy before a host's first event goes live.

type Choice<T> = { id: T; label: string; desc: string };

const COOKING_YEARS: Choice<string>[] = [
    { id: 'under_1', label: 'Under a year', desc: 'Just getting started' },
    { id: '1_5', label: '1 – 5 years', desc: 'Confident in the kitchen' },
    { id: '5_10', label: '5 – 10 years', desc: 'A seasoned cook' },
    { id: '10_plus', label: '10+ years', desc: 'A lifetime of cooking' },
];

const HOSTED_BEFORE: Choice<string>[] = [
    { id: 'not_yet', label: 'Not yet', desc: 'This would be my first time' },
    { id: 'friends_family', label: 'Family and friends', desc: 'I often cook for people I know' },
    { id: 'paid_events', label: 'Paid events or catering', desc: "I've cooked for paying guests" },
];

const HOSTING_SPACES: Choice<string>[] = [
    { id: 'own_home', label: 'My own home', desc: 'I have space for guests at my place' },
    { id: 'shared_home', label: 'A shared home', desc: 'I live with others and have their OK' },
    { id: 'other_space', label: 'Another space', desc: "A friend's place or a rented room" },
    { id: 'not_yet', label: 'Not yet', desc: "I'm still looking for a space" },
];

// The size of the host's first gathering (20 at most). Saved as the top of the range.
const FIRST_GATHERING: Choice<number>[] = [
    { id: 4, label: '2 – 4 guests', desc: 'Small and cosy' },
    { id: 8, label: '5 – 8 guests', desc: 'A lively table' },
    { id: 12, label: '9 – 12 guests', desc: 'A full house' },
    { id: 20, label: '13 – 20 guests', desc: 'A big gathering' },
];

const FREQUENCIES: Choice<string>[] = [
    { id: 'occasionally', label: 'Occasionally', desc: 'Once in a while, when it suits me' },
    { id: 'weekly', label: 'Weekly', desc: 'About once a week' },
    { id: 'multiple_times_weekly', label: 'Often', desc: 'A few times a week' },
];

const DISH_SUGGESTIONS = [
    'Jollof Rice', 'Fried Rice', 'Waakye', 'Rice & Stew', 'Rice & Beans',
    'Fufu', 'Banku', 'Kenkey', 'TZ', 'Tuo Zaafi', 'Eba',
    'Light Soup', 'Groundnut Soup', 'Palm Nut Soup', 'Kontomire Stew', 'Tomato Stew',
    'Egusi Soup', 'Abenkwan', 'Fante Fante', 'Okra Soup',
    'Kelewele', 'Fried Plantain', 'Tatale', 'Ampesi', 'Yam & Stew', 'Yam Chips',
    'Red Red', 'Gobɛ', 'Koose', 'Akara', 'Hausa Koko', 'Tom Brown', 'Koko',
    'Grilled Tilapia', 'Grilled Chicken', 'Chichinga', 'Suya', 'Kebab',
    'Fried Fish', 'Grilled Fish', 'Smoked Fish Stew',
    'Meat Pie', 'Sausage Roll', 'Rock Bun', 'Chin Chin', 'Bofrot', 'Puff Puff',
    'Sobolo', 'Asaana', 'Lamugin', 'Kunu',
];

const MAX_KITCHEN_PHOTOS = 6;

const CARDS = [
    { key: 'years', title: 'How long have you been cooking?', subtitle: "There's no wrong answer. Every great host started somewhere." },
    { key: 'cuisines', title: 'What food are you best at?', subtitle: 'Pick everything you cook well. Guests who love these will find you first.' },
    { key: 'dishes', title: 'What are your signature dishes?', subtitle: "The dishes people ask you to make again. You can change these any time." },
    { key: 'hosted', title: 'Have you hosted people before?', subtitle: 'Cooking for a table is a little different from cooking for yourself.' },
    { key: 'space', title: 'Do you have a place to host your guests?', subtitle: 'Somewhere guests can sit and eat together comfortably.' },
    { key: 'about', title: 'Tell us about yourself', subtitle: 'What should guests know about you before they sit at your table?' },
    { key: 'name', title: 'What would you like to call your kitchen?', subtitle: 'This is how guests will know you.' },
    { key: 'where', title: 'Where will you host?', subtitle: "Share your location while you're at the place you'll host. It also sets the currency your events are priced in." },
    { key: 'first', title: 'How many guests would you like at your first gathering?', subtitle: 'Starting small is a great way to begin.' },
    { key: 'often', title: 'How often would you like to host?', subtitle: 'A rough idea is fine. You choose your exact dates later.' },
    { key: 'photo', title: 'Can we see your kitchen?', subtitle: "Add a few clear photos of the kitchen you'll cook in, then pick your main one. They help us approve you, and you can change them later." },
    { key: 'promise', title: 'Will you make the Host Promise?', subtitle: 'What every YenDidii host agrees to, so guests can book with confidence.' },
] as const;

const PROMISES = [
    'I keep my kitchen and table clean and hygienic.',
    "I list every allergen honestly and answer guests' dietary questions.",
    'My location, times and photos are accurate.',
];

// Shared looks for this screen
const INPUT = { backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.35)', paddingHorizontal: 16, paddingVertical: 14, fontFamily: fonts.medium, fontSize: 16, color: palette.ink } as const;
// Typing boxes and the square buttons beside them share this height
const CONTROL_HEIGHT = 56;
const LABEL = { ...type.micro, color: palette.muted, letterSpacing: 0.6, textTransform: 'uppercase' as const, marginBottom: 8 };

// Their last application and kitchen details, when it wasn't approved yet: used to fill the form back in.
// Returns null for anyone who isn't in the "not yet" state.
async function loadPreviousApplication(userId: string): Promise<{ app: any; profile: any } | null> {
    const { data: profile } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (profile?.cook_application_status !== 'rejected') return null;
    const { data: apps } = await supabase
        .from('cook_applications')
        .select('*')
        .eq('user_id', userId)
        .limit(20);
    if (!apps?.length) return null;
    const dated = (a: any) => new Date(a.created_at || a.submitted_at || 0).getTime();
    const app = [...apps].sort((a, b) => dated(b) - dated(a))[0];
    return { app, profile };
}

export default function ApplyToCookScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    // Every card is at least this tall, so moving between short and long questions doesn't make the card jump in size
    const { height: screenHeight } = useWindowDimensions();
    const cardMinHeight = Math.min(520, Math.round(screenHeight * 0.55));
    const scrollRef = useRef<ScrollView>(null);
    const [card, setCard] = useState(0); // index into CARDS
    const [loading, setLoading] = useState(false);
    const [reduceMotion, setReduceMotion] = useState(false);

    // Animations: the card slides in from the side it is coming from, and the progress bar fills smoothly
    const enter = useRef(new Animated.Value(1)).current;
    const direction = useRef(1);
    const progress = useRef(new Animated.Value(1 / CARDS.length)).current;
    // Resuming opens straight on the saved card: a soft fade, no slide, and the progress bar already in place
    const jumping = useRef(false);
    const welcomeOpacity = useRef(new Animated.Value(0)).current;

    // Answers
    const [cookingExperience, setCookingExperience] = useState<string | null>(null);
    const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>([]);
    const [dishTags, setDishTags] = useState<string[]>([]);
    const [dishInput, setDishInput] = useState('');
    const [hostingExperience, setHostingExperience] = useState<string | null>(null);
    const [hostingSpace, setHostingSpace] = useState<string | null>(null);
    const [bio, setBio] = useState('');
    const [kitchenName, setKitchenName] = useState('');
    const [location, setLocation] = useState('');
    const [locationLat, setLocationLat] = useState<number | null>(null);
    const [locationLng, setLocationLng] = useState<number | null>(null);
    // The country ("GH", "US", "GB"), read from the GPS address. It decides the currency the host's events are priced in.
    const [countryCode, setCountryCode] = useState<string | null>(null);
    const [locationDescription, setLocationDescription] = useState('');
    const [locationFetching, setLocationFetching] = useState(false);
    // How the hosting address was given: 'gps' (standing there now) or 'typed' (entered by hand, then confirmed on a map).
    // Saved with the application so reviewers know which ones to look at more closely; a later update will ask 'typed'
    // hosts to check in once at the address before their first event goes live.
    const [locationMethod, setLocationMethod] = useState<'gps' | 'typed' | null>(null);
    // `location` holds the FULL address (read from the map pin). These go with it, and are locked on the application once sent:
    const [locationArea, setLocationArea] = useState(''); // general area only ("Didcot, Oxfordshire"), safe to show before booking
    const [locationTyped, setLocationTyped] = useState<string | null>(null); // what they typed, for typed addresses
    const [locationConfirmedAt, setLocationConfirmedAt] = useState<string | null>(null);
    const [whereMode, setWhereMode] = useState<'gps' | 'typed' | null>(null);
    const [addressInput, setAddressInput] = useState('');
    const [addressLooking, setAddressLooking] = useState(false);
    // A typed address found on the map, waiting for "Yes, that's it"
    const [foundAddress, setFoundAddress] = useState<{ lat: number; lng: number; country: string | null; full: string; area: string } | null>(null);
    const [hasPermission, setHasPermission] = useState(false);
    const [capacity, setCapacity] = useState<number | null>(null);
    const [frequency, setFrequency] = useState<string | null>(null);
    // Kitchen photos (up to 6, the same limit as Kitchen Settings). The one marked as main becomes the kitchen's profile
    // picture; it is saved first, because the app treats the first kitchen photo as the main one.
    const [photos, setPhotos] = useState<{ uri: string; b64: string }[]>([]);
    const [coverIndex, setCoverIndex] = useState(0);

    // Saved progress: answers are kept on the phone as they are filled in, so leaving never means starting again
    const [userId, setUserId] = useState<string | null>(null);
    const [draftReady, setDraftReady] = useState(false); // don't save until any earlier progress has been read back
    const [welcomeBack, setWelcomeBack] = useState(false);
    // What the floating note says: "welcome back" for saved progress, or what to update after a "not yet"
    const [welcomeText, setWelcomeText] = useState("Welcome back! You're picking up where you left off.");

    // Pick up where they left off
    useEffect(() => {
        let alive = true;
        (async () => {
            const user = await getLocalUser();
            if (!alive) return;
            if (!user) {
                setDraftReady(true);
                return;
            }
            setUserId(user.id);
            const { draft, photos: savedPhotos } = await loadDraft(user.id);
            if (!alive) return;
            if (draft) {
                const a = draft.answers as Record<string, any>;
                setCookingExperience(a.cookingExperience ?? null);
                setSelectedSpecialties(a.selectedSpecialties ?? []);
                setDishTags(a.dishTags ?? []);
                setHostingExperience(a.hostingExperience ?? null);
                setHostingSpace(a.hostingSpace ?? null);
                setBio(a.bio ?? '');
                setKitchenName(a.kitchenName ?? '');
                setLocation(a.location ?? '');
                setLocationLat(a.locationLat ?? null);
                setLocationLng(a.locationLng ?? null);
                setCountryCode(a.countryCode ?? null);
                setLocationDescription(a.locationDescription ?? '');
                setLocationMethod(a.locationMethod ?? null);
                setLocationArea(a.locationArea ?? '');
                setLocationTyped(a.locationTyped ?? null);
                setLocationConfirmedAt(a.locationConfirmedAt ?? null);
                setWhereMode(a.whereMode ?? null);
                setAddressInput(a.addressInput ?? '');
                setHasPermission(!!a.hasPermission);
                setCapacity(a.capacity ?? null);
                setFrequency(a.frequency ?? null);
                setPhotos(savedPhotos);
                setCoverIndex(Math.min(a.coverIndex ?? 0, Math.max(0, savedPhotos.length - 1)));
                jumping.current = true;
                setCard(Math.min(Math.max(0, draft.card), CARDS.length - 1));
                setWelcomeBack(true);
            } else {
                // Not approved yet last time: start from their previous answers, so they only change what was asked
                const previous = await loadPreviousApplication(user.id);
                if (!alive) return;
                if (previous) {
                    const { app, profile } = previous;
                    const keptPhotos: { uri: string; b64: string }[] = (
                        Array.isArray(profile.kitchen_photos) && profile.kitchen_photos.length ? profile.kitchen_photos : profile.kitchen_image_url ? [profile.kitchen_image_url] : []
                    )
                        .filter((url: unknown) => typeof url === 'string' && /^https?:\/\//.test(url))
                        .slice(0, MAX_KITCHEN_PHOTOS)
                        .map((url: string) => ({ uri: url, b64: '' })); // already uploaded: sent again as they are
                    setCookingExperience(app.cooking_experience ?? null);
                    setSelectedSpecialties(Array.isArray(app.specialties) ? app.specialties : []);
                    setDishTags(app.example_dishes ? String(app.example_dishes).split(',').map((d: string) => d.trim()).filter(Boolean) : []);
                    setHostingExperience(app.hosting_experience ?? null);
                    setHostingSpace(app.hosting_space ?? null);
                    setBio(app.bio ?? '');
                    setKitchenName(app.kitchen_name ?? '');
                    // newer applications keep the full address and coordinates on the application itself
                    setLocation(app.location_full ?? app.location ?? '');
                    setLocationArea(app.location_full ? app.location ?? '' : '');
                    setLocationTyped(app.location_typed ?? null);
                    setLocationConfirmedAt(app.location_confirmed_at ?? null);
                    setLocationLat(app.location_lat ?? profile.latitude ?? null);
                    setLocationLng(app.location_lng ?? profile.longitude ?? null);
                    setCountryCode(profile.country_code ?? null);
                    setLocationDescription(app.location_description ?? '');
                    setLocationMethod(app.location_method ?? null);
                    setWhereMode(app.location_method ?? null);
                    setAddressInput(app.location_method === 'typed' ? app.location ?? '' : '');
                    // they confirmed they may host there when they first applied
                    setHasPermission(!!app.hosting_space && app.hosting_space !== 'own_home');
                    setCapacity(app.max_session_capacity ?? null);
                    setFrequency(app.cooking_frequency ?? null);
                    setPhotos(keptPhotos);
                    setCoverIndex(0);
                    setWelcomeText(
                        profile.cook_rejection_reason
                            ? `We've kept your answers. To update: ${profile.cook_rejection_reason}`
                            : "We've kept your answers. Update anything you like, then send it again."
                    );
                    setWelcomeBack(true);
                }
            }
            setDraftReady(true);
        })();
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        checkExistingApplication();
        AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    }, []);

    // Each new card starts at the top, slides in, and moves the progress bar
    useEffect(() => {
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        if (reduceMotion) {
            enter.setValue(1);
            progress.setValue((card + 1) / CARDS.length);
            return;
        }
        if (jumping.current) {
            jumping.current = false;
            direction.current = 0; // no sideways slide
            progress.setValue((card + 1) / CARDS.length);
            enter.setValue(0);
            Animated.timing(enter, { toValue: 1, duration: 220, useNativeDriver: true }).start();
            return;
        }
        enter.setValue(0);
        Animated.timing(enter, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        Animated.timing(progress, { toValue: (card + 1) / CARDS.length, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    }, [card, reduceMotion, enter, progress]);

    const checkExistingApplication = async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) return;
            const { data } = await supabase.from('profiles').select('cook_application_status').eq('id', user.id).single();
            if (data?.cook_application_status === 'pending') {
                Alert.alert(
                    'Application pending',
                    "Your host application is already being reviewed. We'll let you know soon!",
                    [{ text: 'OK', onPress: () => router.back() }]
                );
            }
        } catch (e) {
            console.error('Error checking application status:', e);
        }
    };

    // ---- Photos ----
    const addPhotos = async (assets: ImagePicker.ImagePickerAsset[]) => {
        const added: { uri: string; b64: string }[] = [];
        for (const asset of assets) {
            // shrink right away so the uploads later are small
            const b64 = await shrinkForUpload(asset, PHOTO_MAX_EDGE);
            if (b64) added.push({ uri: asset.uri, b64 });
        }
        if (!added.length) return;
        setPhotos(prev => [...prev, ...added].slice(0, MAX_KITCHEN_PHOTOS));
        tapSuccess();
    };

    const photoRoom = MAX_KITCHEN_PHOTOS - photos.length;

    const choosePhotos = async () => {
        if (photoRoom <= 0) {
            Alert.alert('Photo limit', `You can add up to ${MAX_KITCHEN_PHOTOS} kitchen photos.`);
            return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: photoRoom > 1,
            selectionLimit: photoRoom,
            orderedSelection: true,
            quality: 0.8,
            base64: true,
        });
        if (!result.canceled && result.assets.length) await addPhotos(result.assets);
    };

    const takePhoto = async () => {
        if (photoRoom <= 0) {
            Alert.alert('Photo limit', `You can add up to ${MAX_KITCHEN_PHOTOS} kitchen photos.`);
            return;
        }
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
            Alert.alert('Camera access needed', 'Allow camera access in Settings to take a photo, or choose one from your Photos instead.');
            return;
        }
        const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [4, 3], quality: 0.8, base64: true });
        if (!result.canceled && result.assets[0]) await addPhotos([result.assets[0]]);
    };

    const removePhoto = (index: number) => {
        tapSelect();
        setPhotos(prev => prev.filter((_, i) => i !== index));
        // keep the same photo as main when possible
        setCoverIndex(c => (index === c ? 0 : index < c ? c - 1 : c));
    };

    // Uploads every photo, main one first. Returns their web addresses in that order.
    const uploadKitchenPhotos = async (userId: string): Promise<string[]> => {
        const ordered = photos.length ? [photos[coverIndex] ?? photos[0], ...photos.filter((_, i) => i !== coverIndex)] : [];
        const urls: string[] = [];
        for (const [i, photo] of ordered.entries()) {
            if (!photo.b64 && /^https?:\/\//.test(photo.uri)) {
                urls.push(photo.uri); // kept from their last application, already uploaded
                continue;
            }
            const filePath = `${userId}/kitchen_${Date.now()}_${i}.jpg`;
            const { error } = await supabase.storage.from('avatars').upload(filePath, decode(photo.b64), { contentType: 'image/jpeg', upsert: true });
            if (error) {
                console.error('Kitchen photo upload error:', error);
                continue;
            }
            urls.push(supabase.storage.from('avatars').getPublicUrl(filePath).data.publicUrl);
        }
        return urls;
    };

    // ---- Location ----
    const captureLocation = async () => {
        setLocationFetching(true);
        try {
            const { status } = await LocationAPI.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Location needed', 'We use your location to confirm where you host. This protects both you and your guests.');
                return;
            }
            const loc = await LocationAPI.getCurrentPositionAsync({ accuracy: LocationAPI.Accuracy.High });
            setLocationLat(loc.coords.latitude);
            setLocationLng(loc.coords.longitude);
            const [geo] = await LocationAPI.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
            if (geo) {
                setLocation(fullAddress(geo));
                setLocationArea(areaOnly(geo));
                setCountryCode(geo.isoCountryCode ? geo.isoCountryCode.toUpperCase() : null);
            } else {
                setLocation(`${loc.coords.latitude.toFixed(6)}, ${loc.coords.longitude.toFixed(6)}`);
                setLocationArea('');
            }
            setLocationTyped(null);
            setLocationConfirmedAt(new Date().toISOString());
            setLocationMethod('gps');
            tapSuccess();
        } catch {
            Alert.alert('Location not found', 'We could not get your location. Please check that Location Services are on and try again.');
        } finally {
            setLocationFetching(false);
        }
    };

    // A typed address: look it up and show it on a map, so a wrong address is caught before guests go there
    const findAddress = async () => {
        const query = addressInput.trim();
        if (query.length < 5) return;
        setAddressLooking(true);
        try {
            const [hit] = await LocationAPI.geocodeAsync(query);
            if (!hit) {
                Alert.alert('Address not found', "We couldn't find that address. Check the spelling, or add the town and postcode.");
                return;
            }
            // The full address of the pin, so they confirm the whole thing (house number, street, town, postcode, country)
            let country: string | null = null;
            let full = query;
            let area = '';
            try {
                const [geo] = await LocationAPI.reverseGeocodeAsync({ latitude: hit.latitude, longitude: hit.longitude });
                if (geo) {
                    country = geo.isoCountryCode ? geo.isoCountryCode.toUpperCase() : null;
                    full = fullAddress(geo, query) || query;
                    area = areaOnly(geo);
                }
            } catch {
                // the pin was still found; we fall back to the words they typed
            }
            setFoundAddress({ lat: hit.latitude, lng: hit.longitude, country, full, area });
        } catch {
            Alert.alert('Address not found', "We couldn't look that address up right now. Please check your connection and try again.");
        } finally {
            setAddressLooking(false);
        }
    };

    const confirmFoundAddress = () => {
        if (!foundAddress) return;
        setLocationLat(foundAddress.lat);
        setLocationLng(foundAddress.lng);
        setLocation(foundAddress.full);
        setLocationArea(foundAddress.area);
        setLocationTyped(addressInput.trim());
        setLocationConfirmedAt(new Date().toISOString());
        setCountryCode(foundAddress.country);
        setLocationMethod('typed');
        setFoundAddress(null);
        tapSuccess();
    };

    // "Change": start the location card again
    const resetWhere = () => {
        tapSelect();
        setLocationLat(null);
        setLocationLng(null);
        setLocation('');
        setLocationArea('');
        setLocationTyped(null);
        setLocationConfirmedAt(null);
        setCountryCode(null);
        setLocationMethod(null);
        setFoundAddress(null);
        setWhereMode(null);
    };

    // ---- Cuisines and dishes ----
    const toggleSpecialty = (id: string) => {
        tapSelect();
        const option = SPECIALTIES.find(o => o.id === id);
        setSelectedSpecialties(prev => {
            if (prev.includes(id)) return prev.filter(s => s !== id);
            // An "exclusive" choice clears the others, and picking another clears it
            if (option?.exclusive) return [id];
            return [...prev.filter(s => !SPECIALTIES.find(o => o.id === s)?.exclusive), id];
        });
    };

    const dishSuggestions = dishInput.trim().length < 2
        ? []
        : DISH_SUGGESTIONS.filter(d => d.toLowerCase().includes(dishInput.trim().toLowerCase()) && !dishTags.includes(d)).slice(0, 5);

    const addDishTag = (dish?: string) => {
        const trimmed = (dish ?? dishInput).trim();
        if (!trimmed || dishTags.some(t => t.toLowerCase() === trimmed.toLowerCase())) return;
        tapSelect();
        setDishTags(prev => [...prev, trimmed]);
        setDishInput('');
    };

    // ---- Moving between cards ----
    // What each card needs before Next. Only the dishes card can be skipped.
    const ready: Record<(typeof CARDS)[number]['key'], boolean> = {
        years: !!cookingExperience,
        cuisines: selectedSpecialties.length > 0,
        dishes: true,
        hosted: !!hostingExperience,
        space: !!hostingSpace,
        about: bio.trim().length >= 10,
        name: kitchenName.trim().length >= 2,
        // Someone hosting anywhere but their own home must also say they have permission to host there
        where: locationLat !== null && locationLng !== null && (hostingSpace === 'own_home' || hasPermission),
        first: !!capacity,
        often: !!frequency,
        photo: photos.length > 0,
        promise: true,
    };
    const cardKey = CARDS[card].key;
    const cardReady = ready[cardKey];
    const isLast = card === CARDS.length - 1;
    const nextLabel = isLast ? 'Send application' : cardKey === 'dishes' && dishTags.length === 0 ? 'Skip for now' : 'Next';

    const hasAnswers = !!(cookingExperience || selectedSpecialties.length || dishTags.length || hostingExperience || hostingSpace || bio.trim() || kitchenName.trim() || locationLat !== null || photos.length);

    // Save progress a moment after each change (answers), and whenever the photos change
    useEffect(() => {
        if (!draftReady || !userId || !hasAnswers) return;
        const timer = setTimeout(() => {
            saveDraft(userId, {
                card,
                savedAt: Date.now(),
                answers: {
                    cookingExperience, selectedSpecialties, dishTags, hostingExperience, hostingSpace, bio, kitchenName,
                    location, locationLat, locationLng, countryCode, locationDescription, locationMethod, whereMode, addressInput,
                    locationArea, locationTyped, locationConfirmedAt,
                    hasPermission, capacity, frequency, coverIndex,
                },
            });
        }, 400);
        return () => clearTimeout(timer);
    }, [draftReady, userId, hasAnswers, card, cookingExperience, selectedSpecialties, dishTags, hostingExperience, hostingSpace, bio, kitchenName,
        location, locationLat, locationLng, countryCode, locationDescription, locationMethod, whereMode, addressInput, locationArea, locationTyped, locationConfirmedAt, hasPermission, capacity, frequency, coverIndex]);

    useEffect(() => {
        if (!draftReady || !userId) return;
        saveDraftPhotos(userId, photos);
    }, [draftReady, userId, photos]);

    // The "welcome back" note fades away by itself
    useEffect(() => {
        if (!welcomeBack) return;
        welcomeOpacity.setValue(0);
        Animated.timing(welcomeOpacity, { toValue: 1, duration: reduceMotion ? 0 : 250, useNativeDriver: true }).start();
        const timer = setTimeout(() => {
            Animated.timing(welcomeOpacity, { toValue: 0, duration: reduceMotion ? 0 : 300, useNativeDriver: true }).start(() => setWelcomeBack(false));
        }, welcomeText.startsWith("We've kept") ? 10000 : 6000);
        return () => clearTimeout(timer);
    }, [welcomeBack, reduceMotion, welcomeOpacity, welcomeText]);

    const startOver = () => {
        Alert.alert('Start over?', 'This clears your answers so far.', [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Start over',
                style: 'destructive',
                onPress: () => {
                    if (userId) clearDraft(userId);
                    setCookingExperience(null);
                    setSelectedSpecialties([]);
                    setDishTags([]);
                    setDishInput('');
                    setHostingExperience(null);
                    setHostingSpace(null);
                    setBio('');
                    setKitchenName('');
                    setLocation('');
                    setLocationLat(null);
                    setLocationLng(null);
                    setCountryCode(null);
                    setLocationDescription('');
                    setLocationMethod(null);
                    setLocationArea('');
                    setLocationTyped(null);
                    setLocationConfirmedAt(null);
                    setWhereMode(null);
                    setAddressInput('');
                    setFoundAddress(null);
                    setHasPermission(false);
                    setCapacity(null);
                    setFrequency(null);
                    setPhotos([]);
                    setCoverIndex(0);
                    setWelcomeBack(false);
                    direction.current = -1;
                    setCard(0);
                },
            },
        ]);
    };

    // Leaving keeps everything: the Profile button says "Continue your application"
    const handleClose = () => {
        if (!hasAnswers) {
            router.back();
            return;
        }
        Alert.alert('Progress saved', 'You can pick up where you left off from your Profile any time.', [
            { text: 'OK', onPress: () => router.back() },
        ]);
    };

    const goNext = () => {
        if (!cardReady) return;
        tapSelect();
        if (isLast) {
            handleSubmit();
            return;
        }
        direction.current = 1;
        setCard(c => c + 1);
    };

    const goBack = () => {
        tapSelect();
        direction.current = -1;
        setCard(c => Math.max(0, c - 1));
    };

    // ---- Send ----
    const handleSubmit = async () => {
        if (loading) return; // Prevent double-tap
        setLoading(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) throw new Error('Not authenticated');

            // Double-check: prevent duplicate applications at DB level
            const { data: existingApp } = await supabase
                .from('cook_applications')
                .select('id, status')
                .eq('user_id', user.id)
                .eq('status', 'pending')
                .maybeSingle();
            if (existingApp) {
                Alert.alert('Application pending', "Your host application is already being reviewed. We'll let you know soon!", [
                    { text: 'OK', onPress: () => router.replace('/(tabs)/profile') },
                ]);
                return;
            }

            const { error: appError } = await supabase.from('cook_applications').insert({
                user_id: user.id,
                kitchen_name: kitchenName.trim(),
                bio: bio.trim(),
                location: locationArea || location, // general area: listing pages may show it before booking
                location_full: location, // the full address, locked with the coordinates below
                location_typed: locationMethod === 'typed' ? locationTyped : null,
                location_lat: locationLat,
                location_lng: locationLng,
                location_confirmed_at: locationConfirmedAt ?? new Date().toISOString(),
                location_description: locationDescription.trim() || null,
                specialties: selectedSpecialties,
                cooking_frequency: frequency,
                max_session_capacity: capacity,
                example_dishes: dishTags.join(', ') || null,
                location_method: locationMethod,
                cooking_experience: cookingExperience,
                hosting_experience: hostingExperience,
                hosting_space: hostingSpace,
                status: 'pending',
            });
            if (appError) throw appError;

            const photoUrls = await uploadKitchenPhotos(user.id);

            const profileUpdate: any = {
                cook_application_status: 'pending',
                kitchen_name: kitchenName.trim(),
                bio: bio.trim(),
                location: locationArea || location, // public profile: the general area, never the full address
                location_description: locationDescription.trim() || null,
                latitude: locationLat,
                longitude: locationLng,
                specialties: selectedSpecialties,
                example_dishes: dishTags.join(', ') || null,
            };
            if (photoUrls[0]) profileUpdate.kitchen_image_url = photoUrls[0]; // the main photo
            const { error: profileError } = await supabase.from('profiles').update(profileUpdate).eq('id', user.id);
            if (profileError) throw profileError;

            // All kitchen photos (main one first), saved on their own so a hiccup here never blocks the application.
            if (photoUrls.length) {
                const { error: photosError } = await supabase.from('profiles').update({ kitchen_photos: photoUrls }).eq('id', user.id);
                if (photosError) console.warn('Could not save kitchen photos', photosError.message);
            }

            // The country, saved on its own so a hiccup here never blocks the application.
            if (countryCode) {
                const { error: countryError } = await supabase.from('profiles').update({ country_code: countryCode }).eq('id', user.id);
                if (countryError) console.warn('Could not save kitchen country', countryError.message);
            }

            const { error: reasonError } = await supabase.from('profiles').update({ cook_rejection_reason: null }).eq('id', user.id);
            if (reasonError) console.warn('Could not clear the old review note', reasonError.message);

            await clearDraft(user.id); // sent: nothing left to continue
            tapSuccess();
            celebrate();
            Alert.alert(
                'Application sent! 🎉',
                "Thanks for applying to host. We'll review your application and let you know soon.",
                [{ text: 'Back to Profile', onPress: () => router.replace('/(tabs)/profile') }]
            );
        } catch (error: any) {
            console.error('Host application error:', error);
            Alert.alert('Could not send', error.message || 'Your application could not be sent. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    // ---- Card contents ----
    // A list where exactly one is picked
    const renderChoices = <T extends string | number>(options: Choice<T>[], value: T | null, onPick: (v: T) => void, Icon?: typeof Users) => (
        <View style={{ gap: 10 }}>
            {options.map((option, i) => {
                const selected = value === option.id;
                return (
                    <Rise key={String(option.id)} delay={60 * i} still={reduceMotion}>
                        <Pop
                            onPress={() => { tapSelect(); onPick(option.id); }}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, borderWidth: selected ? 2 : 1.5, borderColor: selected ? palette.accent : 'rgba(194, 83, 39, 0.3)', backgroundColor: palette.surface }}
                        >
                            {Icon ? (
                                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.18)' }}>
                                    <Icon size={18} color={palette.accent} />
                                </View>
                            ) : null}
                            <View style={{ flex: 1 }}>
                                <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>{option.label}</Text>
                                <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>{option.desc}</Text>
                            </View>
                            <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: selected ? palette.accent : palette.muted, backgroundColor: selected ? palette.accent : palette.card }}>
                                {selected ? <Check size={15} color="#FFFFFF" strokeWidth={3.5} /> : null}
                            </View>
                        </Pop>
                    </Rise>
                );
            })}
        </View>
    );

    const renderCuisines = () => (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {SPECIALTIES.map(option => {
                const selected = selectedSpecialties.includes(option.id);
                const Icon = option.icon;
                return (
                    <Pop
                        key={option.id}
                        onPress={() => toggleSpecialty(option.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 9999, borderWidth: 1.5, borderColor: selected ? palette.accent : 'rgba(194, 83, 39, 0.3)', backgroundColor: selected ? palette.accent : palette.surface }}
                    >
                        <Icon size={16} color={selected ? '#FFFFFF' : palette.accent} />
                        <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: selected ? '#FFFFFF' : palette.ink }}>{option.label}</Text>
                    </Pop>
                );
            })}
        </View>
    );

    const renderDishes = () => (
        <View>
            {/* The typing box and the + square share one height, so they read as one control */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput
                    value={dishInput}
                    onChangeText={setDishInput}
                    placeholder="Type a dish, e.g. Jollof Rice"
                    placeholderTextColor={palette.muted}
                    maxLength={40}
                    returnKeyType="done"
                    blurOnSubmit={false}
                    onSubmitEditing={() => addDishTag()}
                    style={{ ...INPUT, flex: 1, height: CONTROL_HEIGHT, paddingVertical: 0 }}
                />
                <Pop
                    onPress={() => addDishTag()}
                    disabled={!dishInput.trim()}
                    accessibilityLabel="Add dish"
                    style={{ width: CONTROL_HEIGHT, height: CONTROL_HEIGHT, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: dishInput.trim() ? palette.accent : palette.skeleton }}
                >
                    <Plus size={22} color="#FFFFFF" />
                </Pop>
            </View>

            {dishSuggestions.length > 0 ? (
                <View style={{ marginTop: 8, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.2)', overflow: 'hidden' }}>
                    {dishSuggestions.map((dish, i) => (
                        <TouchableOpacity key={dish} onPress={() => addDishTag(dish)} style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: 'rgba(221, 193, 182, 0.6)' }}>
                            <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: palette.ink }}>{dish}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            ) : null}

            {dishTags.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
                    {dishTags.map(tag => (
                        <Rise key={tag} delay={0} still={reduceMotion}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 8, paddingVertical: 8, borderRadius: 9999, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.accent }}>
                                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: palette.ink }}>{tag}</Text>
                                <TouchableOpacity onPress={() => setDishTags(prev => prev.filter(t => t !== tag))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel={`Remove ${tag}`}>
                                    <X size={14} color={palette.accent} />
                                </TouchableOpacity>
                            </View>
                        </Rise>
                    ))}
                </View>
            ) : null}
        </View>
    );

    const renderAbout = () => (
        <View>
            <TextInput
                value={bio}
                onChangeText={setBio}
                placeholder="I cook the Sunday dinners my grandmother taught me, and I love a long, loud table…"
                placeholderTextColor={palette.muted}
                maxLength={300}
                multiline
                textAlignVertical="top"
                style={{ ...INPUT, minHeight: 140, lineHeight: 22 }}
            />
            <Text style={{ ...type.meta, color: palette.muted, textAlign: 'right', marginTop: 6 }}>{bio.length}/300</Text>
        </View>
    );

    const renderName = () => (
        <TextInput
            value={kitchenName}
            onChangeText={setKitchenName}
            placeholder="e.g. Ama's Kitchen"
            placeholderTextColor={palette.muted}
            maxLength={40}
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={goNext}
            style={INPUT}
        />
    );

    const renderWhere = () => {
        const confirmed = locationLat !== null && locationLng !== null;
        const optionRow = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 14, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: 'rgba(194, 83, 39, 0.3)', backgroundColor: palette.surface };
        const iconCircle = { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.card, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.18)' };
        return (
            <View>
                {confirmed ? (
                    // Locked in
                    <Rise delay={0} still={reduceMotion}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1.5, borderColor: palette.accent, padding: 14 }}>
                            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center' }}>
                                <Check size={20} color="#FFFFFF" strokeWidth={3} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>{locationMethod === 'gps' ? 'Confirmed by GPS' : 'Address locked in'}</Text>
                                <Text style={{ ...type.meta, color: palette.bodyText, marginTop: 2 }}>{location}</Text>
                            </View>
                            <TouchableOpacity onPress={resetWhere} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Change location">
                                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.accent }}>Change</Text>
                            </TouchableOpacity>
                        </View>
                    </Rise>
                ) : foundAddress ? (
                    // A typed address, shown on a map: is this right?
                    <Rise delay={0} still={reduceMotion}>
                        <View style={{ height: 170, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.3)' }}>
                            <MapView
                                provider={PROVIDER_DEFAULT}
                                style={{ flex: 1 }}
                                initialRegion={{ latitude: foundAddress.lat, longitude: foundAddress.lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }}
                                scrollEnabled={false}
                                zoomEnabled={false}
                                rotateEnabled={false}
                                pitchEnabled={false}
                                pointerEvents="none"
                            >
                                <Marker coordinate={{ latitude: foundAddress.lat, longitude: foundAddress.lng }} pinColor={palette.accent} />
                            </MapView>
                        </View>
                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, marginTop: 14 }}>Is this the right place?</Text>
                        <Text style={{ ...type.body, color: palette.ink, marginTop: 4 }}>{foundAddress.full}</Text>
                        {foundAddress.full !== addressInput.trim() ? (
                            <Text style={{ ...type.meta, color: palette.muted, marginTop: 4 }}>You typed: {addressInput.trim()}</Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                            <View style={{ flex: 1 }}>
                                <Pop onPress={() => setFoundAddress(null)} style={{ height: 48, borderRadius: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.35)' }}>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.ink }}>Edit</Text>
                                </Pop>
                            </View>
                            <View style={{ flex: 1.4 }}>
                                <Pop onPress={confirmFoundAddress} style={{ height: 48, borderRadius: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.accent }}>
                                    <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: '#FFFFFF' }}>Yes, that's it</Text>
                                </Pop>
                            </View>
                        </View>
                    </Rise>
                ) : whereMode === 'typed' ? (
                    // Typing an address
                    <Rise delay={0} still={reduceMotion}>
                        <Text style={LABEL}>Hosting address</Text>
                        <TextInput
                            value={addressInput}
                            onChangeText={setAddressInput}
                            placeholder="Street, town and postcode"
                            placeholderTextColor={palette.muted}
                            maxLength={160}
                            autoCapitalize="words"
                            returnKeyType="search"
                            onSubmitEditing={findAddress}
                            style={{ ...INPUT, height: CONTROL_HEIGHT, paddingVertical: 0 }}
                        />
                        <View style={{ marginTop: 10 }}>
                            <Pop
                                onPress={findAddress}
                                disabled={addressLooking || addressInput.trim().length < 5}
                                style={{ height: 48, borderRadius: 9999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: addressInput.trim().length >= 5 ? palette.accent : palette.skeleton }}
                            >
                                {addressLooking ? <ActivityIndicator color="#FFFFFF" /> : <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: '#FFFFFF' }}>Find address</Text>}
                            </Pop>
                        </View>
                        <TouchableOpacity onPress={() => { tapSelect(); setWhereMode(null); }} style={{ alignSelf: 'center', marginTop: 12, padding: 6 }}>
                            <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: palette.muted }}>Use my current location instead</Text>
                        </TouchableOpacity>
                    </Rise>
                ) : (
                    // The two ways to give the address
                    <View style={{ gap: 10 }}>
                        <Rise delay={0} still={reduceMotion}>
                            <Pop onPress={() => { tapSelect(); setWhereMode('gps'); captureLocation(); }} disabled={locationFetching} accessibilityRole="button" style={optionRow}>
                                <View style={iconCircle}>
                                    {locationFetching ? <ActivityIndicator color={palette.accent} /> : <Navigation size={18} color={palette.accent} />}
                                </View>
                                <View style={{ flex: 1 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                        <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>{locationFetching ? 'Finding you…' : 'Use my current location'}</Text>
                                        {/* The stronger proof, so we nudge people towards it */}
                                        <View style={{ backgroundColor: palette.accent, borderRadius: 9999, paddingHorizontal: 8, paddingVertical: 2 }}>
                                            <Text style={{ ...type.micro, fontFamily: fonts.bold, color: '#FFFFFF' }}>Recommended</Text>
                                        </View>
                                    </View>
                                    <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>I'm at the place I'll host now. The quickest way to get approved.</Text>
                                </View>
                            </Pop>
                        </Rise>
                        <Rise delay={60} still={reduceMotion}>
                            <Pop onPress={() => { tapSelect(); setWhereMode('typed'); }} accessibilityRole="button" style={optionRow}>
                                <View style={iconCircle}>
                                    <Home size={18} color={palette.accent} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Enter an address</Text>
                                    <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>I'm hosting somewhere else</Text>
                                </View>
                            </Pop>
                        </Rise>
                    </View>
                )}

                <Text style={{ ...LABEL, marginTop: 22 }}>Nearby landmark (optional)</Text>
                <TextInput
                    value={locationDescription}
                    onChangeText={setLocationDescription}
                    placeholder="e.g. Blue gate opposite the pharmacy"
                    placeholderTextColor={palette.muted}
                    maxLength={120}
                    style={INPUT}
                />

                {/* Not their own home: they must have the right to host there */}
                {hostingSpace && hostingSpace !== 'own_home' ? (
                    <Pop
                        onPress={() => { tapSelect(); setHasPermission(v => !v); }}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: hasPermission }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 }}
                    >
                        <View style={{ width: 24, height: 24, borderRadius: 7, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: hasPermission ? palette.accent : palette.muted, backgroundColor: hasPermission ? palette.accent : palette.card }}>
                            {hasPermission ? <Check size={15} color="#FFFFFF" strokeWidth={3.5} /> : null}
                        </View>
                        <Text style={{ ...type.body, color: palette.ink, flex: 1 }}>I have permission to host guests at this address.</Text>
                    </Pop>
                ) : null}

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 }}>
                    <ShieldCheck size={16} color={palette.accent} />
                    <Text style={{ ...type.meta, color: palette.bodyText, flex: 1 }}>Guests only see your exact address after they book.</Text>
                </View>
            </View>
        );
    };

    const renderPhoto = () => {
        const main = photos[coverIndex] ?? photos[0];
        const pillButton = { height: 48, borderRadius: 9999, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.35)' };
        return (
            <View>
                {/* The main photo, large */}
                <View style={{ height: 220, borderRadius: 20, overflow: 'hidden', backgroundColor: palette.surface, borderWidth: main ? 0 : 1.5, borderStyle: 'dashed', borderColor: 'rgba(194, 83, 39, 0.45)', alignItems: 'center', justifyContent: 'center' }}>
                    {main ? (
                        <>
                            <Image source={{ uri: main.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                            <View style={{ position: 'absolute', top: 10, left: 10, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.accent, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9999 }}>
                                <Star size={12} color="#FFFFFF" fill="#FFFFFF" />
                                <Text style={{ ...type.micro, color: '#FFFFFF' }}>Main photo</Text>
                            </View>
                        </>
                    ) : (
                        <View style={{ alignItems: 'center', paddingHorizontal: 24 }}>
                            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: palette.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.2)' }}>
                                <Camera size={24} color={palette.accent} />
                            </View>
                            <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink, marginTop: 12 }}>No photos yet</Text>
                            <Text style={{ ...type.meta, color: palette.muted, marginTop: 4, textAlign: 'center' }}>Good light and a tidy counter work best</Text>
                        </View>
                    )}
                </View>

                {/* Every photo, small: tap one to make it the main photo */}
                {photos.length > 1 ? (
                    <>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingTop: 12, paddingRight: 8 }}>
                            {photos.map((photo, i) => {
                                const isMain = i === coverIndex;
                                return (
                                    <Rise key={photo.uri} delay={0} still={reduceMotion}>
                                        <Pop
                                            onPress={() => { tapSelect(); setCoverIndex(i); }}
                                            accessibilityLabel={isMain ? 'Main photo' : 'Make this the main photo'}
                                            accessibilityState={{ selected: isMain }}
                                            style={{ width: 68, height: 68, borderRadius: 14, overflow: 'hidden', borderWidth: isMain ? 2.5 : 1, borderColor: isMain ? palette.accent : 'rgba(194, 83, 39, 0.3)' }}
                                        >
                                            <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                                        </Pop>
                                        <TouchableOpacity
                                            onPress={() => removePhoto(i)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            accessibilityLabel="Remove photo"
                                            style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.ink }}
                                        >
                                            <X size={12} color="#FFFFFF" strokeWidth={3} />
                                        </TouchableOpacity>
                                    </Rise>
                                );
                            })}
                        </ScrollView>
                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 8 }}>Tap a photo to make it your kitchen's main picture.</Text>
                    </>
                ) : main ? (
                    <TouchableOpacity onPress={() => removePhoto(0)} style={{ alignSelf: 'flex-start', marginTop: 10, padding: 4 }}>
                        <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: palette.muted }}>Remove photo</Text>
                    </TouchableOpacity>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                    <View style={{ flex: 1 }}>
                        <Pop onPress={takePhoto} style={pillButton}>
                            <Camera size={18} color={palette.accent} />
                            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.ink }}>Take photo</Text>
                        </Pop>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Pop onPress={choosePhotos} style={pillButton}>
                            <ImagePlus size={18} color={palette.accent} />
                            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: palette.ink }}>{photos.length ? 'Add more' : 'From Photos'}</Text>
                        </Pop>
                    </View>
                </View>
                {photos.length ? <Text style={{ ...type.meta, color: palette.muted, marginTop: 8, textAlign: 'center' }}>{photos.length} of {MAX_KITCHEN_PHOTOS} photos</Text> : null}
            </View>
        );
    };

    const renderPromise = () => (
        <View>
            <View style={{ gap: 14 }}>
                {PROMISES.map((line, i) => (
                    <Rise key={line} delay={150 + 180 * i} still={reduceMotion}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: palette.accent, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
                                <Check size={15} color="#FFFFFF" strokeWidth={3.5} />
                            </View>
                            <Text style={{ ...type.body, fontSize: 15, lineHeight: 22, color: palette.bodyText, flex: 1 }}>{line}</Text>
                        </View>
                    </Rise>
                ))}
            </View>
            <Rise delay={150 + 180 * PROMISES.length} still={reduceMotion}>
                <Text style={{ ...type.meta, color: palette.muted, marginTop: 20, lineHeight: 18 }}>
                    By sending your application you agree to the Host Promise and YenDidii's Terms. We'll review it and let you know.
                </Text>
            </Rise>
        </View>
    );

    const renderCard = () => {
        switch (cardKey) {
            case 'years': return renderChoices(COOKING_YEARS, cookingExperience, setCookingExperience);
            case 'cuisines': return renderCuisines();
            case 'dishes': return renderDishes();
            case 'hosted': return renderChoices(HOSTED_BEFORE, hostingExperience, setHostingExperience);
            case 'space': return renderChoices(HOSTING_SPACES, hostingSpace, setHostingSpace);
            case 'about': return renderAbout();
            case 'name': return renderName();
            case 'where': return renderWhere();
            case 'first': return renderChoices(FIRST_GATHERING, capacity, setCapacity, Users);
            case 'often': return renderChoices(FREQUENCIES, frequency, setFrequency);
            case 'photo': return renderPhoto();
            default: return renderPromise();
        }
    };

    const cardOffset = enter.interpolate({ inputRange: [0, 1], outputRange: [28 * direction.current, 0] });
    const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

    return (
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                {/* Top bar: leave, title, and how far along */}
                <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <TouchableOpacity
                            onPress={handleClose}
                            accessibilityLabel="Leave application"
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.inkWash }}
                        >
                            <X size={22} color={palette.ink} />
                        </TouchableOpacity>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: palette.ink }}>Become a Host</Text>
                        <Text style={{ ...type.meta, color: palette.muted, width: 40, textAlign: 'right' }}>{card + 1}/{CARDS.length}</Text>
                    </View>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: palette.skeleton, marginTop: 14, overflow: 'hidden' }} accessibilityLabel={`Step ${card + 1} of ${CARDS.length}`}>
                        <Animated.View style={{ height: '100%', width: barWidth, borderRadius: 3, backgroundColor: palette.accent }} />
                    </View>
                </View>

                <View style={{ flex: 1 }}>
                    <ScrollView
                        ref={scrollRef}
                        style={{ flex: 1 }}
                        // Short cards sit in the middle of the screen; long ones (or with the keyboard up) still scroll from the top
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 24 }}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="interactive"
                        showsVerticalScrollIndicator={false}
                    >
                        {/* Hidden for the split second it takes to read back saved progress, so card 1 never flashes first */}
                        {draftReady ? (
                            <Animated.View style={[CARD, { minHeight: cardMinHeight, opacity: enter, transform: [{ translateX: cardOffset }] }]}>
                                <Text style={{ ...type.hero, color: palette.ink }}>{CARDS[card].title}</Text>
                                <Text style={{ ...type.body, color: palette.bodyText, marginTop: 6, marginBottom: 20 }}>{CARDS[card].subtitle}</Text>
                                {/* key: each card's contents start fresh, so their own little animations play again */}
                                <View key={cardKey}>{renderCard()}</View>
                            </Animated.View>
                        ) : null}
                    </ScrollView>

                    {/* "Welcome back" floats over the bottom of the screen, so the card never moves when it comes and goes */}
                    {welcomeBack ? (
                        <Animated.View
                            style={{ position: 'absolute', left: 20, right: 20, bottom: 8, opacity: welcomeOpacity, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.ink, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, shadowColor: palette.ink, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 10, elevation: 6 }}
                        >
                            <Text style={{ ...type.meta, color: '#FFFFFF', flex: 1 }}>{welcomeText}</Text>
                            <TouchableOpacity onPress={startOver} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: palette.skeleton }}>Start over</Text>
                            </TouchableOpacity>
                        </Animated.View>
                    ) : null}
                </View>

                {/* Bottom bar: Back and Next */}
                <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: palette.canvas }}>
                    {card > 0 ? (
                        <Pop
                            onPress={goBack}
                            accessibilityLabel="Back"
                            style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.35)' }}
                        >
                            <ArrowLeft size={22} color={palette.ink} />
                        </Pop>
                    ) : null}
                    <View style={{ flex: 1 }}>
                        <Pop
                            onPress={goNext}
                            disabled={!cardReady || loading}
                            accessibilityRole="button"
                            accessibilityState={{ disabled: !cardReady || loading }}
                            style={{ height: 56, borderRadius: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: cardReady && !loading ? palette.accent : palette.skeleton }}
                        >
                            {loading ? (
                                <ActivityIndicator color="#FFFFFF" />
                            ) : (
                                <Text style={{ fontFamily: fonts.bold, fontSize: 17, color: '#FFFFFF' }}>{nextLabel}</Text>
                            )}
                        </Pop>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}
