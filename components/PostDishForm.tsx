import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, KeyboardAvoidingView, Platform, Alert, ActivityIndicator, Switch, Animated } from 'react-native';
import { Image } from '@/components/AppImage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GraduationCap, UtensilsCrossed, Camera, Plus, X, ChevronLeft, ChevronRight, History, ChevronDown, ChevronUp, ArrowLeft, MapPin, Navigation, Lock, Clock, Users, Wheat, Soup, Flame, Apple, Fish, Cake, Leaf, Sprout } from 'lucide-react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { decode } from 'base64-arraybuffer';
import { addDays, format, parseISO } from 'date-fns';
import SchedulePicker from '@/components/SchedulePicker';
import { supabase } from '@/lib/supabase';
import { getLocalUser } from '@/lib/currentUser';
import { countryConfig, isSupportedCountry } from '@/lib/countries';
import { currencySymbol } from '@/lib/money';
import ProcessLoader from '@/components/ProcessLoader';
import { celebrate } from '@/lib/celebrate';
import { useHostAcademy } from '@/lib/hostAcademy';
import { SERVING_STYLES, type ServingStyleId } from '@/constants/servingStyles';
import EventLocationPicker from '@/components/EventLocationPicker';
import { fuzzPoint, loadEventSpot, loadHostHome, type EventPlace } from '@/lib/eventLocation';
import { openConversationWithGuest } from '@/lib/messaging';

// Editing a booked event: date, time, place and price lock once anyone books; the menu can still change but booked
// guests are told; everything locks EDIT_CUTOFF_HOURS before the start (only cancelling is left).
const EDIT_CUTOFF_HOURS = 48;
const ACTIVE_BOOKING_STATUSES = ['New', 'Accepted', 'Cooking', 'Ready'];
import { palette, type, fonts } from '@/constants/theme';
import { shrinkForUpload, PHOTO_MAX_EDGE } from '@/lib/imageUpload';
import { DAYS, TIME_PRESETS, MIN_GAP_DAYS, MAX_SESSIONS, SESSION_SERVING_CAP, nextDateForWeekday, isTooCloseToExistingSessions } from '@/lib/schedule';

const CATEGORY_ICONS: { [key: string]: React.ComponentType<any> } = {
  'Rice Dishes': Wheat,
  'Soups & Stews': Soup,
  'Grills & Kebabs': Flame,
  'Traditional Snacks': Apple,
  'Seafood': Fish,
  'Pastries': Cake,
  'Vegan': Leaf,
  'Vegetarian': Sprout,
};

const CATEGORIES = [
  'Rice Dishes', 'Soups & Stews', 'Grills & Kebabs', 'Traditional Snacks', 'Seafood', 'Pastries', 'Vegan', 'Vegetarian',
];

// Quick-pick tags for the event page. Hosts only pick from these, so guests always see the same wording.
// Games, music and extras. A host can also add up to MAX_OWN_EXTRAS of their own (e.g. "Henna artist"); those are kept
// in atmosphere_tags too, so guests see them in Gathering Notes with the rest.
const ATMOSPHERE_TAGS = ['Oware', 'Ludo', 'Card Games', 'Music', 'Highlife Music', 'DJ', 'Live Band', 'Karaoke', 'Football on TV', 'Cooking Demo', 'Take-home Plate', 'BYOB', 'Outdoor Seating'];
const MAX_OWN_EXTRAS = 3;
const OWN_EXTRA_MAX_LENGTH = 30;
const DIETARY_TAGS = ['Halal', 'Nut-Free', 'Veggie Option', 'Mild Pepper'];

// How many photos a host can add to one event. The first is the main photo shown on cards.
const MAX_PHOTOS = 10;

// An unfinished new event is kept on the phone, so a host who leaves (or whose app closes) carries on where they
// stopped instead of starting again. Cleared when the event is published or the host taps "Start over".
const DRAFT_KEY = 'yendidii-post-event-draft';
type DraftPhoto = { url?: string; b64?: string };
type EventDraft = {
  userId: string;
  mealName: string; description: string; price: string; selectedCategories: string[];
  locationText: string; locationLat: number | null; locationLng: number | null;
  locationFull?: string; locationMethod?: 'home' | 'other' | null;
  mainDish: string; starter: string; sidesDessert: string; drinks: string;
  atmosphereTags: string[]; dietaryTags: string[]; isAvailable: boolean;
  servingStyle?: ServingStyleId | null;
  photos: DraftPhoto[];
};

// One string for the parts of the menu guests booked for, so a change is easy to spot
const menuKey = (title?: string | null, main?: string | null, starter?: string | null, sides?: string | null, drinks?: string | null, dietary?: string[] | null) =>
  JSON.stringify([title, main, starter, sides, drinks, dietary].map((v) => (Array.isArray(v) ? [...v].sort().join('|') : String(v ?? '').trim())));

const label = { ...type.micro, color: palette.accent, letterSpacing: 0.8, textTransform: 'uppercase' as const, marginBottom: 6 };
// No lineHeight on purpose: on iOS (new architecture) a fixed lineHeight clips the top and bottom of text inside a TextInput.
// A minHeight gives the text room instead.
// The soft peach used on the category chips, a step lighter than the page, with a faint accent outline: readable but still warm.
const input = { fontFamily: fonts.regular, fontSize: 14, color: palette.ink, backgroundColor: palette.surface, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.25)', paddingHorizontal: 14, paddingVertical: 12, minHeight: 48 };

// Host day: pick one of the cook's upcoming sessions, or set one up right here.
// An event can't go live without one, and each host day holds a single event.
function HostDayPicker({ sessions, selectedId, onSelect, editId, onSessionCreated, onSessionUpdated }: {
  sessions: any[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  editId?: string;
  /** gets the new host day row straight away, so it can be shown and selected without waiting for a reload */
  onSessionCreated: (session: any) => void;
  /** gets a host day whose date or time was just changed */
  onSessionUpdated: (session: any) => void;
}) {
  // The add form shows when the host asked for it, or when there are no host days at all. Working it out each render (instead of once at
  // the start) means the list appears as soon as the saved host days finish loading.
  const [wantsAdd, setWantsAdd] = useState(false);
  const showAdd = wantsAdd || sessions.length === 0;
  const setShowAdd = setWantsAdd;
  const [pickedDate, setPickedDate] = useState<Date | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const canAddMore = sessions.length < MAX_SESSIONS;
  // Changing an open host day (one with no event yet): its id, and the new date and time while choosing
  const [changingId, setChangingId] = useState<string | null>(null);
  const [changeDate, setChangeDate] = useState<Date | null>(null);
  const [changeTime, setChangeTime] = useState<string | null>(null);
  const [savingChange, setSavingChange] = useState(false);

  const startChange = (s: any) => {
    setChangingId(s.id);
    setChangeDate(parseISO(s.session_date));
    setChangeTime(String(s.start_time).slice(0, 5));
  };

  const saveChange = async () => {
    if (!changingId || !changeDate || !changeTime) return;
    const others = sessions.filter((x: any) => x.id !== changingId);
    if (isTooCloseToExistingSessions(changeDate, others)) {
      Alert.alert('Too Close', `Cooking sessions need at least ${MIN_GAP_DAYS} full days between them.`);
      return;
    }
    setSavingChange(true);
    try {
      const { data, error } = await supabase
        .from('cook_sessions')
        .update({ session_date: format(changeDate, 'yyyy-MM-dd'), start_time: `${changeTime}:00` })
        .eq('id', changingId)
        .select()
        .single();
      if (error) throw error;
      setChangingId(null);
      onSessionUpdated(data);
    } catch (err: any) {
      Alert.alert('Could not change the host day', err.message);
    } finally {
      setSavingChange(false);
    }
  };

  const handleCreate = async () => {
    if (!pickedDate || !time) {
      Alert.alert('Incomplete', 'Pick a day and time for your host day.');
      return;
    }
    const candidateDate = pickedDate;
    if (isTooCloseToExistingSessions(candidateDate, sessions)) {
      Alert.alert('Too Close', `Cooking sessions need at least ${MIN_GAP_DAYS} full days between them.`);
      return;
    }
    setCreating(true);
    try {
      const user = await getLocalUser();
      if (!user) throw new Error('Not logged in');
      const { data, error } = await supabase
        .from('cook_sessions')
        .insert({ cook_id: user.id, session_date: format(candidateDate, 'yyyy-MM-dd'), start_time: `${time}:00` })
        .select()
        .single();
      if (error) throw error;
      setShowAdd(false);
      setPickedDate(null);
      setTime(null);
      onSessionCreated(data);
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setCreating(false);
    }
  };

  const chip = (selected: boolean, disabled = false) => ({
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: selected ? palette.accent : palette.canvas,
    opacity: disabled ? 0.45 : 1,
  });

  return (
    <View>
      {!showAdd && (
        <View style={{ gap: 8 }}>
          {sessions.map((s: any) => {
            const hasOtherDish = (s.listings || []).some((l: any) => l.id !== editId);
            const isSelected = selectedId === s.id;
            const isDisabled = hasOtherDish && !isSelected;
            if (changingId === s.id) {
              return (
                <View key={s.id} style={{ padding: 12, borderRadius: 14, borderWidth: 1, borderColor: palette.accent, backgroundColor: palette.surface }}>
                  <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.ink, marginBottom: 10 }}>Change this host day</Text>
                  <SchedulePicker
                    date={changeDate}
                    time={changeTime}
                    onChangeDate={setChangeDate}
                    onChangeTime={setChangeTime}
                    maximumDate={addDays(new Date(), 13)}
                    existingSessions={sessions.filter((x: any) => x.id !== s.id)}
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={saveChange}
                      disabled={savingChange}
                      style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: palette.accent, opacity: savingChange ? 0.6 : 1 }}
                    >
                      {savingChange ? <ActivityIndicator color="white" size="small" /> : <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Save change</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setChangingId(null)}
                      style={{ paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent, alignItems: 'center' }}
                    >
                      <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }
            return (
              <View key={s.id}>
              <TouchableOpacity
                onPress={() => !isDisabled && onSelect(s.id)}
                disabled={isDisabled}
                accessibilityState={{ selected: isSelected, disabled: isDisabled }}
                style={{ ...chip(isSelected, isDisabled), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <Text style={{ ...type.body, fontFamily: fonts.semibold, color: isSelected ? 'white' : palette.ink }}>
                  {format(parseISO(s.session_date), 'EEE, MMM d')} · {format(new Date(`2000-01-01T${s.start_time}`), 'h:mm a')}
                </Text>
                <Text style={{ ...type.meta, fontFamily: isSelected ? fonts.bold : undefined, color: isSelected ? 'white' : palette.muted }}>{isSelected ? 'Selected ✓' : hasOtherDish ? 'Has an event' : 'Open'}</Text>
              </TouchableOpacity>
              {/* No event on it yet, so its day and time can still change */}
              {!hasOtherDish && (
                <TouchableOpacity onPress={() => startChange(s)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }} accessibilityRole="button" style={{ alignSelf: 'flex-end', marginTop: 6 }}>
                  <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.accent, textDecorationLine: 'underline' }}>Change day or time</Text>
                </TouchableOpacity>
              )}
              </View>
            );
          })}
          {canAddMore && (
            <TouchableOpacity
              onPress={() => setShowAdd(true)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: palette.accent }}
            >
              <Plus size={14} color={palette.accent} />
              <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>New host day</Text>
            </TouchableOpacity>
          )}
          {/* At the limit with every host day taken: say why there is no "New host day" button, and what to do. */}
          {!canAddMore && sessions.every((s: any) => (s.listings || []).some((l: any) => l.id !== editId)) && (
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
              <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.ink }}>
                You have {MAX_SESSIONS} upcoming host days, the most at once.
              </Text>
              <Text style={{ ...type.meta, color: palette.bodyText, marginTop: 4 }}>
                {sessions[0]?.session_date
                  ? `You can add a new one after ${format(parseISO(sessions[0].session_date), 'EEE, MMM d')}. `
                  : ''}
                To post sooner, edit or delete one of these events in Kitchen.
              </Text>
            </View>
          )}
        </View>
      )}

      {showAdd && (
        <View>
          {sessions.length === 0 && (
            <Text style={{ ...type.body, color: palette.muted, marginBottom: 10 }}>No host days set up yet. Add one right here.</Text>
          )}
          <SchedulePicker date={pickedDate} time={time} onChangeDate={setPickedDate} onChangeTime={setTime} maximumDate={addDays(new Date(), 13)} existingSessions={sessions} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              onPress={handleCreate}
              disabled={creating}
              style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: palette.accent, opacity: creating ? 0.6 : 1 }}
            >
              {creating ? <ActivityIndicator color="white" size="small" /> : <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Create host day</Text>}
            </TouchableOpacity>
            {sessions.length > 0 && (
              <TouchableOpacity
                onPress={() => { setShowAdd(false); setPickedDate(null); setTime(null); }}
                style={{ paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent, alignItems: 'center' }}
              >
                <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>Cancel</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

// Edit mode: move an existing host day to another date/time. Updates the session row in place, so the event keeps
// its listing, and refreshes the listing's order deadline. Locked once guests have booked, since they booked that date.
function RescheduleHostDay({ session, otherSessions, listingId, bookedCount, onDone }: {
  session: any;
  otherSessions: any[];
  listingId: string;
  bookedCount: number;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<string>(session.session_date);
  const [time, setTime] = useState<string>(String(session.start_time).slice(0, 5));
  const [saving, setSaving] = useState(false);

  const options = Array.from({ length: 14 }, (_, i) => addDays(new Date(), i)).filter(
    (d) => !isTooCloseToExistingSessions(d, otherSessions)
  );

  const handleSave = async () => {
    // The calendar lets any day be tapped, so the two-day gap between host days is checked here.
    if (isTooCloseToExistingSessions(parseISO(date), otherSessions)) {
      Alert.alert('Too Close', `Cooking sessions need at least ${MIN_GAP_DAYS} full days between them.`);
      return;
    }
    setSaving(true);
    try {
      const { error: sessionError } = await supabase
        .from('cook_sessions')
        .update({ session_date: date, start_time: `${time}:00` })
        .eq('id', session.id);
      if (sessionError) throw sessionError;
      const { error: listingError } = await supabase
        .from('listings')
        .update({ order_deadline: new Date(`${date}T${time}:00`).toISOString() })
        .eq('id', listingId);
      if (listingError) throw listingError;
      setOpen(false);
      onDone();
      Alert.alert('Date updated', `Your event is now on ${format(parseISO(date), 'EEE, MMM d')} at ${format(new Date(`2000-01-01T${time}:00`), 'h:mm a')}.`);
    } catch (err: any) {
      Alert.alert('Could not change the date', err.message);
    } finally {
      setSaving(false);
    }
  };

  const chip = (selected: boolean) => ({
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: selected ? palette.accent : palette.canvas,
  });

  return (
    <View>
      <View style={{ ...chip(true), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ ...type.body, fontFamily: fonts.semibold, color: 'white' }}>
          {format(parseISO(session.session_date), 'EEE, MMM d')} · {format(new Date(`2000-01-01T${session.start_time}`), 'h:mm a')}
        </Text>
        <Text style={{ ...type.meta, color: 'white' }}>Current</Text>
      </View>

      {bookedCount > 0 ? (
        <Text style={{ ...type.meta, color: palette.muted, marginTop: 10 }}>
          {bookedCount} {bookedCount === 1 ? 'guest has' : 'guests have'} already booked this date, so it can't be moved. Message them from your inbox if plans change.
        </Text>
      ) : !open ? (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          style={{ marginTop: 10, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent, alignItems: 'center' }}
        >
          <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>Change date or time</Text>
        </TouchableOpacity>
      ) : (
        <View style={{ marginTop: 14 }}>
          <SchedulePicker
            date={parseISO(date)}
            time={time}
            onChangeDate={(d) => setDate(format(d, 'yyyy-MM-dd'))}
            onChangeTime={setTime}
            maximumDate={addDays(new Date(), 13)}
            fallbackDates={options}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: palette.accent, opacity: saving ? 0.6 : 1 }}
            >
              {saving ? <ActivityIndicator color="white" size="small" /> : <Text style={{ ...type.body, fontFamily: fonts.bold, color: 'white' }}>Save new date</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { setOpen(false); setDate(session.session_date); setTime(String(session.start_time).slice(0, 5)); }}
              style={{ paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: palette.accent, alignItems: 'center' }}
            >
              <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

export default function PostDishForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { edit_id: editParam, new: newParam, copy_from: copyParam } = useLocalSearchParams();
  const edit_id = Array.isArray(editParam) ? editParam[0] : editParam;
  const copyFrom = Array.isArray(copyParam) ? copyParam[0] : copyParam;
  // Changes every time "Create an Event" is tapped, so the form knows to start blank.
  const newToken = Array.isArray(newParam) ? newParam[0] : newParam;

  const [step, setStep] = useState<1 | 2>(1);
  const [mealName, setMealName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  // When editing, the dinner keeps the currency it was posted in (guests may already have paid in it).
  const [editCurrency, setEditCurrency] = useState<string | null>(null);
  // "Taking bookings" (listings.is_active). Off = paused: no new bookings, booked guests keep their seats.
  const [isAvailable, setIsAvailable] = useState(true);
  // An older event a host hid with the old switch (listings.available off while seats were left); turning bookings on unhides it.
  const [legacyHidden, setLegacyHidden] = useState(false);
  const [pickupAvailable, setPickupAvailable] = useState(true);
  const [deliveryAvailable, setDeliveryAvailable] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [images, setImages] = useState<string[]>([]);
  const [imagesBase64, setImagesBase64] = useState<string[]>([]);
  const [locationText, setLocationText] = useState('');
  const [locationLat, setLocationLat] = useState<number | null>(null);
  const [locationLng, setLocationLng] = useState<number | null>(null);
  // The event's place (EventLocationPicker): locationText is the area guests see before booking, locationLat/Lng the
  // exact spot, locationFull the full address, locationMethod home or somewhere else. Exact spot + full address are
  // saved privately (listing_locations), never on the public listing.
  const [locationFull, setLocationFull] = useState('');
  const [locationMethod, setLocationMethod] = useState<'home' | 'other' | null>(null);
  const [locationFetching, setLocationFetching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [portionsLeft, setPortionsLeft] = useState<number | null>(null);
  // An older event that has its own date but no host day yet: shown as-is and turned into a host day on save.
  const [legacyDeadline, setLegacyDeadline] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [mainDish, setMainDish] = useState('');
  const [starter, setStarter] = useState('');
  const [sidesDessert, setSidesDessert] = useState('');
  const [drinks, setDrinks] = useState('');
  const [showMenuExtras, setShowMenuExtras] = useState(false);
  const [atmosphereTags, setAtmosphereTags] = useState<string[]>([]);
  const [servingStyle, setServingStyle] = useState<ServingStyleId | null>(null);
  // The serving style the event had when opened for editing, so clearing it is saved too
  const loadedServingStyle = useRef<ServingStyleId | null>(null);
  // The menu as it was when the event was opened for editing (booked guests are told if it changes)
  const loadedMenu = useRef<string | null>(null);
  // "+ Add your own" extra: the box is open while typing one
  const [addingOwnExtra, setAddingOwnExtra] = useState(false);
  const [ownExtraText, setOwnExtraText] = useState('');
  const [dietaryTags, setDietaryTags] = useState<string[]>([]);

  // Back to a blank form: used by every "Create an Event" entry and after saving.
  const resetForm = () => {
    setStep(1);
    setMealName('');
    setDescription('');
    setPrice('');
    setEditCurrency(null);
    setIsAvailable(true);
    setLegacyHidden(false);
    setPickupAvailable(true);
    setDeliveryAvailable(false);
    setSelectedSessionId(null);
    setSelectedCategories([]);
    setImages([]);
    setImagesBase64([]);
    setLocationText('');
    setLocationLat(null);
    setLocationLng(null);
    setLocationFull('');
    setLocationMethod(null);
    setPortionsLeft(null);
    setLegacyDeadline(null);
    setShowPast(false);
    setMainDish('');
    setStarter('');
    setSidesDessert('');
    setDrinks('');
    setShowMenuExtras(false);
    setAtmosphereTags([]);
    setDietaryTags([]);
    setServingStyle(null);
    loadedServingStyle.current = null;
    setAddingOwnExtra(false);
    setOwnExtraText('');
  };

  // Unfinished-event draft: restored on opening, saved while typing (see DRAFT_KEY).
  const [draftReady, setDraftReady] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);

  const applyDraft = (d: EventDraft) => {
    setMealName(d.mealName || '');
    setDescription(d.description || '');
    setPrice(d.price || '');
    setSelectedCategories(d.selectedCategories || []);
    // Drafts from before the home / somewhere-else choice have no method: they start again at the host's home
    if (d.locationMethod) {
      setLocationText(d.locationText || '');
      setLocationLat(d.locationLat ?? null);
      setLocationLng(d.locationLng ?? null);
      setLocationFull(d.locationFull || '');
      setLocationMethod(d.locationMethod);
    }
    setMainDish(d.mainDish || '');
    setStarter(d.starter || '');
    setSidesDessert(d.sidesDessert || '');
    setDrinks(d.drinks || '');
    setShowMenuExtras(!!(d.starter || d.sidesDessert || d.drinks));
    setAtmosphereTags(d.atmosphereTags || []);
    setDietaryTags(d.dietaryTags || []);
    setServingStyle(d.servingStyle ?? null);
    setIsAvailable(d.isAvailable !== false);
    // Photos not yet uploaded come back from their saved copy, so they still show even if the phone cleared its cache.
    const photos = (d.photos || []).filter(ph => ph.url || ph.b64);
    setImages(photos.map(ph => ph.url || `data:image/jpeg;base64,${ph.b64}`));
    setImagesBase64(photos.map(ph => (ph.url ? '' : ph.b64 || '')));
  };

  // Not editing (a fresh "Create an Event", or an edit just finished): never show the previous event's values, but do
  // bring back the host's own unfinished event if there is one.
  useEffect(() => {
    if (edit_id) return;
    resetForm();
    setDraftRestored(false);
    setDraftReady(false);
    let cancelled = false;
    (async () => {
      try {
        if (copyFrom) return; // "Host again" fills the form from a past event instead
        const [user, raw] = await Promise.all([getLocalUser(), AsyncStorage.getItem(DRAFT_KEY)]);
        if (cancelled || !user || !raw) return;
        const draft = JSON.parse(raw) as EventDraft;
        if (draft.userId !== user.id) return; // someone else's draft on a shared phone
        applyDraft(draft);
        setDraftRestored(true);
      } catch {
        // A broken draft is just ignored: the host gets a blank form.
      } finally {
        if (!cancelled) setDraftReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [edit_id, newToken]);

  // Writes the unfinished event to the phone. Nothing typed yet = no draft.
  const persistDraft = async () => {
      try {
        const empty = !mealName.trim() && !description.trim() && !price.trim() && !mainDish.trim() && images.length === 0;
        if (empty) {
          await AsyncStorage.removeItem(DRAFT_KEY);
          return;
        }
        const user = await getLocalUser();
        if (!user) return;
        const draft: EventDraft = {
          userId: user.id,
          mealName, description, price, selectedCategories,
          locationText, locationLat, locationLng, locationFull, locationMethod,
          mainDish, starter, sidesDessert, drinks,
          atmosphereTags, dietaryTags, isAvailable, servingStyle,
          photos: images.map((uri, i) => (uri.startsWith('http') ? { url: uri } : { b64: imagesBase64[i] || undefined })),
        };
        try {
          await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        } catch {
          // Too big to keep with the photos (storage is tight on some phones): keep the words at least.
          await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, photos: draft.photos.filter(ph => ph.url) }));
        }
      } catch {
        // Saving a draft must never get in the host's way.
      }
  };

  // Save the unfinished event shortly after each change.
  useEffect(() => {
    if (edit_id || !draftReady) return;
    const timer = setTimeout(persistDraft, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftReady, edit_id, mealName, description, price, selectedCategories, images, imagesBase64, locationText, locationLat, locationLng, locationFull, locationMethod, mainDish, starter, sidesDessert, drinks, atmosphereTags, dietaryTags, isAvailable, servingStyle]);

  // Once anyone has booked an event, its address is locked (like its date): guests booked to go there.
  const seatsBooked = edit_id && portionsLeft !== null ? Math.max(0, SESSION_SERVING_CAP - portionsLeft) : 0;
  const locationLocked = seatsBooked > 0;
  const priceLocked = seatsBooked > 0;

  // Turn a typed address into a map position (the phone's own geocoder: no key, no cost). The host's country is added to
  // the search so "Red Lodge" or "East Legon" finds the right place; the bare text is tried too. Null when nothing matches.
  const findOnMap = async (text: string): Promise<{ latitude: number; longitude: number } | null> => {
    const country = countryConfig(hostCountry).name;
    const attempts = text.toLowerCase().includes(country.toLowerCase()) ? [text] : [`${text}, ${country}`, text];
    for (const query of attempts) {
      try {
        const [hit] = await Location.geocodeAsync(query);
        if (hit) return { latitude: hit.latitude, longitude: hit.longitude };
      } catch {
        // try the next wording
      }
    }
    return null;
  };

  // Call the whole event off: every booked guest is cancelled and refunded, and the host day is freed (server: cancel_event).
  // Pausing ("Taking bookings" off) is the gentle option that only stops new bookings.
  const [cancelling, setCancelling] = useState(false);
  const cancelEvent = () => {
    if (!edit_id) return;
    const booked = portionsLeft === null ? 0 : Math.max(0, SESSION_SERVING_CAP - portionsLeft);
    const message = booked === 1
      ? "1 seat is booked. That booking will be cancelled, the guest will be told straight away, and if they paid they'll get a full refund. Your host day will be freed. This can't be undone."
      : booked > 1
        // Several seats can be one guest or several, so this wording fits both
        ? `${booked} seats are booked. Every booking will be cancelled, everyone who booked will be told straight away, and anyone who paid will get a full refund. Your host day will be freed. This can't be undone.`
        : "Nobody has booked yet. The event will be removed and your host day will be freed. This can't be undone.";
    Alert.alert('Cancel this event?', message, [
      { text: 'Keep event', style: 'cancel' },
      {
        text: 'Cancel event',
        style: 'destructive',
        onPress: async () => {
          setCancelling(true);
          try {
            const { data, error } = await supabase.rpc('cancel_event', { p_listing_id: edit_id });
            if (error) throw error;
            const result = data as { ok: boolean; error?: string; cancelled_bookings?: number };
            if (!result?.ok) {
              const why = result?.error === 'already_happened' ? 'This event has already happened.'
                : result?.error === 'already_cancelled' ? 'This event was already cancelled.'
                : 'Only the host of this event can cancel it.';
              Alert.alert("Couldn't cancel", why);
              return;
            }
            const n = result.cancelled_bookings ?? 0;
            Alert.alert('Event cancelled', n > 0 ? `${n} ${n === 1 ? 'booking was' : 'bookings were'} cancelled and the guests have been told.` : 'Your event has been removed.');
            resetForm();
            ['cook-past-events', 'my-menu', 'cook-upcoming-sessions', 'kitchen-schedule', 'explore-feed', 'listing'].forEach((key) =>
              queryClient.invalidateQueries({ queryKey: [key] })
            );
            router.setParams({ edit_id: undefined as any });
            router.back();
          } catch (err: any) {
            Alert.alert("Couldn't cancel", err?.message || 'Please check your connection and try again.');
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);
  };

  const startOver = () => {
    Alert.alert('Start over?', 'This clears the event you were working on.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Start over',
        style: 'destructive',
        onPress: () => {
          AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
          resetForm();
          setDraftRestored(false);
        },
      },
    ]);
  };

  // Load the event when editing
  useEffect(() => {
    if (!edit_id) return;
    (async () => {
      const { data, error } = await supabase.from('listings').select('*').eq('id', edit_id).single();
      if (data && !error) {
        setMealName(data.title || '');
        setDescription(data.description || '');
        setPrice(data.price?.toString() || '');
        setEditCurrency(data.currency || null);
        const hiddenTheOldWay = data.available === false && (data.portions_available ?? 1) > 0;
        setLegacyHidden(hiddenTheOldWay);
        setIsAvailable(data.is_active !== false && !hiddenTheOldWay);
        setPickupAvailable(data.pickup_available !== false);
        setDeliveryAvailable(data.delivery_available === true);
        setSelectedSessionId(data.session_id || null);
        setLegacyDeadline(!data.session_id && data.order_deadline ? data.order_deadline : null);
        setPortionsLeft(data.portions_available ?? null);
        setMainDish(data.main_dish || '');
        setStarter(data.starter || '');
        setSidesDessert(data.sides_dessert || '');
        setDrinks(data.drinks || '');
        setShowMenuExtras(!!(data.starter || data.sides_dessert || data.drinks));
        setAtmosphereTags(data.atmosphere_tags || []);
        setDietaryTags(data.dietary_tags || []);
        setServingStyle(data.serving_style ?? null);
        loadedServingStyle.current = data.serving_style ?? null;
        loadedMenu.current = menuKey(data.title, data.main_dish, data.starter, data.sides_dessert, data.drinks, data.dietary_tags);
        setSelectedCategories(data.category ? data.category.split(',').map((s: string) => s.trim()).filter(Boolean) : []);
        const imgList = data.image ? data.image.split(',').map((s: string) => s.trim()).filter(Boolean) : [];
        setImages(imgList);
        setImagesBase64(new Array(imgList.length).fill(''));
        setLocationText(data.location_text || '');
        // The exact spot is private (listing_locations); older events only have the point on the listing itself
        const spot = await loadEventSpot(String(edit_id));
        if (spot) {
          setLocationLat(spot.latitude);
          setLocationLng(spot.longitude);
          setLocationFull(spot.full);
          setLocationMethod(spot.method);
        } else {
          setLocationLat(data.latitude ?? null);
          setLocationLng(data.longitude ?? null);
          setLocationFull(data.location_text || '');
          setLocationMethod(data.latitude != null ? (data.location_method || 'other') : null);
        }
      }
    })();
  }, [edit_id]);

  const useCurrentLocation = async () => {
    setLocationFetching(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission denied', 'Allow location access to use this feature.');
        setLocationFetching(false);
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setLocationLat(loc.coords.latitude);
      setLocationLng(loc.coords.longitude);
      const [geo] = await Location.reverseGeocodeAsync({ latitude: loc.coords.latitude, longitude: loc.coords.longitude });
      if (geo) {
        const parts = [geo.district || geo.subregion, geo.city || geo.region].filter(Boolean);
        setLocationText(parts.join(', '));
      }
    } catch (e) {
      Alert.alert('Error', 'Could not get location. Please type it manually.');
    }
    setLocationFetching(false);
  };

  const pickImage = async () => {
    const room = MAX_PHOTOS - images.length;
    if (room <= 0) {
      Alert.alert('Limit Reached', `You can add up to ${MAX_PHOTOS} photos.`);
      return;
    }
    // Several at once (up to the room left). Cropping isn't offered when picking several; cards fill their frame anyway.
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true, quality: 0.8, base64: true });
    if (!result.canceled) {
      const picked = result.assets.slice(0, room);
      // shrink right away so the upload later is small
      const small: string[] = [];
      for (const asset of picked) small.push((await shrinkForUpload(asset, PHOTO_MAX_EDGE)) || '');
      setImages(prev => [...prev, ...picked.map(a => a.uri)]);
      setImagesBase64(prev => [...prev, ...small]);
    }
  };

  const removeImage = (index: number) => {
    setImages(images.filter((_, i) => i !== index));
    setImagesBase64(imagesBase64.filter((_, i) => i !== index));
  };

  // Swap a photo with its neighbour. The first photo is the main one shown on cards.
  const moveImage = (from: number, to: number) => {
    if (to < 0 || to >= images.length) return;
    const swap = <T,>(list: T[]) => {
      const next = [...list];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    };
    setImages(swap(images));
    setImagesBase64(swap(imagesBase64));
  };

  // Put a favourite photo first, as the main one; the rest keep their order behind it.
  const makeMainImage = (index: number) => {
    if (index <= 0) return;
    const toFront = <T,>(list: T[]) => [list[index], ...list.filter((_, i) => i !== index)];
    setImages(toFront(images));
    setImagesBase64(toFront(imagesBase64));
  };

  const uploadImages = async (userId: string) => {
    const uploadedUrls: string[] = [];
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      if (img.startsWith('http://') || img.startsWith('https://')) {
        uploadedUrls.push(img);
      } else {
        const b64 = imagesBase64[i];
        if (b64) {
          const filePath = `${userId}/${Date.now()}_${i}.jpg`;
          const { error: uploadError } = await supabase.storage.from('listing-images').upload(filePath, decode(b64), { contentType: 'image/jpeg' });
          if (uploadError) {
            console.error('Image upload error:', uploadError);
          } else {
            const { data: { publicUrl } } = supabase.storage.from('listing-images').getPublicUrl(filePath);
            uploadedUrls.push(publicUrl);
          }
        }
      }
    }
    return uploadedUrls.join(',');
  };

  // Is this person an approved host?
  const { data: cookProfile, isLoading: isCookProfileLoading } = useQuery({
    queryKey: ['cook-approval-check'],
    queryFn: async () => {
      const user = await getLocalUser();
      if (!user) return null;
      const { data } = await supabase.from('profiles').select('role, cook_application_status').eq('id', user.id).single();
      return data;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const isApprovedCook = cookProfile?.role === 'COOK' && cookProfile?.cook_application_status === 'approved';

  // The host's home, locked on their approved application: the default place for a new event
  const { data: hostHome } = useQuery({
    queryKey: ['host-home'],
    queryFn: async () => {
      const user = await getLocalUser();
      return user ? loadHostHome(user.id) : null;
    },
    enabled: isApprovedCook,
    staleTime: 10 * 60 * 1000,
  });
  const eventPlace: EventPlace | null = locationMethod && locationLat != null && locationLng != null
    ? { method: locationMethod, full: locationFull || locationText, area: locationText || locationFull, latitude: locationLat, longitude: locationLng }
    : null;
  const setEventPlace = (place: EventPlace | null) => {
    setLocationMethod(place?.method ?? null);
    setLocationFull(place?.full ?? '');
    setLocationText(place?.area ?? '');
    setLocationLat(place?.latitude ?? null);
    setLocationLng(place?.longitude ?? null);
  };

  // The host's kitchen country decides the currency of a new dinner (lib/countries.ts: GH → ₵, US → $, GB → £). It is
  // fetched on its own so the approval check above never depends on it.
  const { data: hostCountry, isError: hostCountryFailed } = useQuery({
    queryKey: ['host-country'],
    queryFn: async () => {
      const user = await getLocalUser();
      if (!user) return null;
      const { data, error } = await supabase.from('profiles').select('country_code').eq('id', user.id).single();
      if (error) throw error;
      return (data?.country_code as string | null) ?? null;
    },
    staleTime: 5 * 60 * 1000,
  });
  const countryOpen = isSupportedCountry(hostCountry);
  // Editing shows the dinner's own currency; a new dinner shows the host's.
  const priceCurrency = edit_id ? (editCurrency || countryConfig(hostCountry).currency) : countryConfig(hostCountry).currency;
  const priceSymbol = currencySymbol(priceCurrency).trim();

  // A new dinner can only be posted from a country YenDidii is open in. Returns false (after telling the host) if not.
  const checkHostCountry = () => {
    if (edit_id) return true;
    if (hostCountry === undefined || hostCountryFailed) {
      Alert.alert('One moment', "We couldn't check your kitchen's country. Please check your connection and try again.");
      return false;
    }
    if (!countryOpen) {
      Alert.alert('Not open in your country yet', "YenDidii isn't open for hosts in your country yet. We'll let you know as soon as it is.");
      return false;
    }
    return true;
  };

  const { data: upcomingSessions = [] } = useQuery({
    queryKey: ['cook-upcoming-sessions'],
    queryFn: async () => {
      const user = await getLocalUser();
      if (!user) return [];
      const { data, error } = await supabase
        .from('cook_sessions')
        .select('*, listings(id, portions_available)')
        .eq('cook_id', user.id)
        .gte('session_date', new Date().toISOString().split('T')[0])
        .order('session_date', { ascending: true });
      if (error) {
        console.error('Error fetching upcoming sessions:', error);
        return [];
      }
      return data || [];
    },
    enabled: isApprovedCook,
  });

  // When the event being edited starts, and whether it's inside the last EDIT_CUTOFF_HOURS (no more edits)
  const editEventAt = (() => {
    if (!edit_id) return null;
    const session = upcomingSessions.find((x: any) => x.id === selectedSessionId);
    const iso = session ? `${session.session_date}T${String(session.start_time).slice(0, 8)}` : legacyDeadline;
    const d = iso ? new Date(iso) : null;
    return d && !isNaN(d.getTime()) ? d : null;
  })();
  const editClosed = !!editEventAt && editEventAt.getTime() - Date.now() < EDIT_CUTOFF_HOURS * 60 * 60 * 1000;

  // The cook's earlier events, offered as starting points for a new one.
  const { data: pastEvents = [] } = useQuery({
    queryKey: ['cook-past-events'],
    queryFn: async () => {
      const user = await getLocalUser();
      if (!user) return [];
      const { data } = await supabase
        .from('listings')
        .select('id, title, description, price, category, location_text, latitude, longitude, main_dish, starter, sides_dessert, drinks, atmosphere_tags, dietary_tags, serving_style, image')
        .eq('cook_id', user.id)
        .order('created_at', { ascending: false })
        .limit(12);
      const seen = new Set<string>();
      return (data || []).filter((l: any) => {
        const key = (l.title || '').trim().toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 6);
    },
    enabled: isApprovedCook && !edit_id,
  });

  // Before a host's first event they finish the quick training (app/host-academy.tsx). Hosts who have posted before
  // aren't asked again.
  const academy = useHostAcademy();
  const { data: hasPostedBefore, isLoading: isPostedCheckLoading } = useQuery({
    queryKey: ['cook-has-posted-before'],
    queryFn: async () => {
      const user = await getLocalUser();
      if (!user) return false;
      const { count, error } = await supabase.from('listings').select('id', { count: 'exact', head: true }).eq('cook_id', user.id);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
    enabled: isApprovedCook && !edit_id,
  });
  const needsTrainingFirst = isApprovedCook && !edit_id && academy.loaded && !academy.complete && hasPostedBefore === false;

  const toggleTag = (tag: string, list: string[], setList: (v: string[]) => void) =>
    setList(list.includes(tag) ? list.filter(t => t !== tag) : [...list, tag]);

  // Extras the host typed themselves (anything in atmosphere_tags that isn't one of the listed options)
  const ownExtras = atmosphereTags.filter(t => !ATMOSPHERE_TAGS.includes(t));
  const addOwnExtra = () => {
    const text = ownExtraText.trim().replace(/\s+/g, ' ');
    if (!text) { setAddingOwnExtra(false); return; }
    const already = atmosphereTags.some(t => t.toLowerCase() === text.toLowerCase());
    if (!already && ownExtras.length < MAX_OWN_EXTRAS) setAtmosphereTags([...atmosphereTags, text]);
    setOwnExtraText('');
    setAddingOwnExtra(false);
  };

  const tagChip = (tag: string, selected: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={tag}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{ backgroundColor: selected ? palette.accent : '#FFF1EC', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9999, borderWidth: 1, borderColor: selected ? palette.accent : '#DDC1B6' }}
    >
      <Text style={{ fontFamily: selected ? 'PlusJakartaSans_600SemiBold' : 'PlusJakartaSans_500Medium', fontSize: 13, color: selected ? 'white' : '#56423B' }}>{tag}</Text>
    </TouchableOpacity>
  );

  const useAsStartingPoint = (e: any) => {
    setMealName(e.title || '');
    setDescription(e.description || '');
    setPrice(e.price != null ? String(e.price) : '');
    setSelectedCategories(e.category ? e.category.split(',').map((c: string) => c.trim()).filter((c: string) => CATEGORIES.includes(c)) : []);
    // The place isn't copied: the public point of a past event is moved on purpose, so the host picks home or a venue again
    setMainDish(e.main_dish || '');
    setStarter(e.starter || '');
    setSidesDessert(e.sides_dessert || '');
    setDrinks(e.drinks || '');
    setShowMenuExtras(!!(e.starter || e.sides_dessert || e.drinks));
    setAtmosphereTags(e.atmosphere_tags || []);
    setDietaryTags(e.dietary_tags || []);
    setServingStyle(e.serving_style ?? null);
    // Same photos as before; already-uploaded URLs are kept as they are on save, so nothing is uploaded again.
    const imgList = e.image ? String(e.image).split(',').map((s: string) => s.trim()).filter(Boolean) : [];
    setImages(imgList);
    setImagesBase64(new Array(imgList.length).fill(''));
    setShowPast(false);
  };

  // "Host again" from a past event: start a NEW event filled in from that one. The host only picks a host day.
  // The past event itself is never changed, so its bookings and reviews stay with it.
  useEffect(() => {
    if (!copyFrom || edit_id) return;
    (async () => {
      const { data } = await supabase
        .from('listings')
        .select('id, title, description, price, category, location_text, latitude, longitude, main_dish, starter, sides_dessert, drinks, atmosphere_tags, dietary_tags, serving_style, image')
        .eq('id', copyFrom)
        .single();
      if (data) useAsStartingPoint(data);
      router.setParams({ copy_from: undefined as any });
    })();
  }, [copyFrom, newToken]);

  // A new event defaults onto the soonest host day that has no dish yet.
  useEffect(() => {
    if (!edit_id && selectedSessionId === null) {
      const openSession = upcomingSessions.find((s: any) => !(s.listings || []).length);
      if (openSession) setSelectedSessionId(openSession.id);
    }
  }, [edit_id, upcomingSessions, selectedSessionId, newToken]);

  const selectedSession = upcomingSessions.find((x: any) => x.id === selectedSessionId);

  // A host day was just created: put it in the list and select it at once (no waiting for a reload, which used to leave the
  // picker open and the host unsure it saved), confirm with a toast, and keep them on the form to finish and publish.
  const handleSessionCreated = (session: any, message = 'Host day added') => {
    queryClient.setQueryData(['cook-upcoming-sessions'], (old: any[] | undefined) =>
      [...(old || []).filter((x: any) => x.id !== session.id), { ...session, listings: [] }].sort((a: any, b: any) =>
        `${a.session_date}${a.start_time}`.localeCompare(`${b.session_date}${b.start_time}`)
      )
    );
    setSelectedSessionId(session.id);
    showToast(message);
    queryClient.invalidateQueries({ queryKey: ['cook-upcoming-sessions'] });
  };

  // A small confirmation that fades in and out at the bottom of the form.
  const [toast, setToast] = useState<string | null>(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const showToast = (message: string) => {
    setToast(message);
    toastOpacity.setValue(0);
    Animated.sequence([
      Animated.timing(toastOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.delay(1800),
      Animated.timing(toastOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => setToast(null));
  };

  const goToStep2 = () => {
    const numPrice = parseFloat(price);
    if (!mealName.trim() || !price || isNaN(numPrice) || numPrice <= 0) {
      Alert.alert('Incomplete Form', 'Please give your event a name and set a valid price.');
      return;
    }
    if (!mainDish.trim()) {
      Alert.alert('Main Dish Required', 'Tell guests what the main dish is. It is the star of your event.');
      return;
    }
    if (!checkHostCountry()) return;
    setStep(2);
  };

  // Sends each booked guest a chat message from the host with the new menu (the chat push tells them right away).
  // Returns how many guests were messaged. A failure for one guest never stops the others.
  const tellGuestsMenuChanged = async (listingId: string, hostId: string): Promise<number> => {
    try {
      const { data: rows } = await supabase
        .from('orders')
        .select('user_id, order_items!inner(listing_id)')
        .eq('cook_id', hostId)
        .eq('order_items.listing_id', listingId)
        .in('status', ACTIVE_BOOKING_STATUSES)
        .limit(50);
      const guestIds = [...new Set((rows || []).map((r: any) => r.user_id as string).filter((id) => id && id !== hostId))];
      const courses = [
        mainDish.trim() && `Main: ${mainDish.trim()}`,
        starter.trim() && `Starter: ${starter.trim()}`,
        sidesDessert.trim() && `Sides & dessert: ${sidesDessert.trim()}`,
        drinks.trim() && `Drinks: ${drinks.trim()}`,
        dietaryTags.length ? `Dietary: ${dietaryTags.join(', ')}` : '',
      ].filter(Boolean).join('\n');
      const when = editEventAt ? ` on ${format(editEventAt, 'EEE d MMM')}` : '';
      const body = `Hi! I've updated the menu for ${mealName.trim()}${when}.\n\n${courses}\n\nMessage me here if you have any questions.`;
      let sent = 0;
      for (const guestId of guestIds) {
        try {
          const conversationId = await openConversationWithGuest(guestId);
          const { error } = await supabase.from('messages').insert({ conversation_id: conversationId, sender_id: hostId, body: body.slice(0, 2000) });
          if (!error) sent++;
        } catch (e: any) {
          console.warn('Could not message a guest about the menu change', e?.message);
        }
      }
      return sent;
    } catch {
      return 0;
    }
  };

  const handlePublish = async () => {
    if (edit_id && editClosed) {
      Alert.alert('Your event starts soon', `Events can't be edited in the last ${EDIT_CUTOFF_HOURS} hours. Message your guests, or cancel the event if you must.`);
      return;
    }
    // A booked event whose menu changed: the host confirms, and the guests are told after saving
    const menuChanged = !!edit_id && seatsBooked > 0 && loadedMenu.current !== null
      && loadedMenu.current !== menuKey(mealName, mainDish, starter, sidesDessert, drinks, dietaryTags);
    if (menuChanged) {
      const go = await new Promise<boolean>((resolve) => Alert.alert(
        'Change the menu?',
        `${seatsBooked} ${seatsBooked === 1 ? 'seat is' : 'seats are'} booked. Your guests will get a message telling them the menu changed.`,
        [{ text: 'Keep it as it was', style: 'cancel', onPress: () => resolve(false) }, { text: 'Change and tell guests', onPress: () => resolve(true) }],
      ));
      if (!go) return;
    }
    if (!mealName || !price) {
      Alert.alert('Incomplete Form', 'Please give your event a name and set a price.');
      setStep(1);
      return;
    }
    if (!mainDish.trim()) {
      Alert.alert('Main Dish Required', 'Tell guests what the main dish is. It is the star of your event.');
      setStep(1);
      return;
    }
    // Where the event is: the host's verified home, or a venue they searched and confirmed on the map
    if (!eventPlace) {
      Alert.alert('Where is this event?', 'Choose "At my home", or search the venue\'s full address and tap "Yes, that\'s it".');
      return;
    }
    const place = eventPlace;
    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice <= 0) {
      Alert.alert('Invalid Price', 'Please enter a valid price.');
      setStep(1);
      return;
    }
    if (!checkHostCountry()) return;
    if (!selectedSessionId && !(edit_id && legacyDeadline)) {
      Alert.alert('Host Day Required', 'Every event needs a host day attached before it can go live. Pick or create one.');
      return;
    }
    const selectedSession = upcomingSessions.find((s: any) => s.id === selectedSessionId);
    if (selectedSession) {
      const otherDishes = (selectedSession.listings || []).filter((l: any) => l.id !== edit_id);
      if (otherDishes.length > 0) {
        Alert.alert('Host Day Already Has an Event', 'Each host day is one event only. Pick a different host day or edit the event already assigned to this one.');
        return;
      }
    }
    const orderDeadlineISO = selectedSession
      ? new Date(`${selectedSession.session_date}T${selectedSession.start_time}`).toISOString()
      : (edit_id && legacyDeadline ? legacyDeadline : null);

    setLoading(true);
    try {
      const user = await getLocalUser();
      if (!user) throw new Error('Not logged in');

      const imageUrls = await uploadImages(user.id);

      // Older event with a date but no host day: reuse or create the host day for that exact date and time, so nothing has to be re-picked.
      let sessionIdToUse = selectedSessionId;
      if (!sessionIdToUse && edit_id && legacyDeadline) {
        const when = new Date(legacyDeadline);
        const dateStr = format(when, 'yyyy-MM-dd');
        const timeStr = format(when, 'HH:mm:ss');
        const { data: sameDay } = await supabase
          .from('cook_sessions')
          .select('id, listings(id)')
          .eq('cook_id', user.id)
          .eq('session_date', dateStr)
          .limit(1);
        const existing: any = sameDay && sameDay[0];
        if (existing) {
          const taken = (Array.isArray(existing.listings) ? existing.listings : existing.listings ? [existing.listings] : []).some((l: any) => l.id !== edit_id);
          sessionIdToUse = taken ? null : existing.id;
        } else {
          const { data: created } = await supabase
            .from('cook_sessions')
            .insert({ cook_id: user.id, session_date: dateStr, start_time: timeStr })
            .select('id')
            .single();
          sessionIdToUse = created?.id ?? null;
        }
      }

      const listingData: any = {
        cook_id: user.id,
        title: mealName,
        description: description,
        price: numPrice,
        portions_available: SESSION_SERVING_CAP,
        is_active: isAvailable,
        pickup_available: pickupAvailable,
        delivery_available: deliveryAvailable,
        session_id: sessionIdToUse,
        order_deadline: orderDeadlineISO,
        category: selectedCategories.length > 0 ? selectedCategories.join(', ') : 'Custom',
        // Public: the area and a point moved 150-350 m. The exact spot and full address are saved privately below.
        location_text: place.area || null,
        ...(() => { const p = fuzzPoint(place.latitude, place.longitude, user.id); return { latitude: p.latitude, longitude: p.longitude }; })(),
        location_method: place.method,
        image: imageUrls || null,
        main_dish: mainDish.trim() || null,
        starter: starter.trim() || null,
        sides_dessert: sidesDessert.trim() || null,
        drinks: drinks.trim() || null,
        atmosphere_tags: atmosphereTags,
        dietary_tags: dietaryTags,
        // Only sent when there is one to save (or one to clear), so posting still works before the column exists
        ...(servingStyle || loadedServingStyle.current ? { serving_style: servingStyle } : {}),
      };

      // Editing must never refill the pool: portions_available already reflects what guests have booked.
      if (edit_id) delete listingData.portions_available;
      // A new event is open to guests; an older one hidden with the old switch is shown again once bookings are turned on.
      if (!edit_id || (legacyHidden && isAvailable)) listingData.available = true;
      // A new dinner is priced in the host's country's currency. An edit never changes it (guests may have paid in it).
      if (!edit_id) listingData.currency = countryConfig(hostCountry).currency;

      const { data: savedListing, error: listingError } = edit_id
        ? await supabase.from('listings').update(listingData).eq('id', edit_id).select().single()
        : await supabase.from('listings').insert(listingData).select().single();
      if (listingError) throw listingError;

      // The exact spot, readable only by the host, booked guests and admins
      if (savedListing?.id) {
        const { error: spotError } = await supabase.from('listing_locations').upsert({
          listing_id: savedListing.id,
          host_id: user.id,
          location_full: place.full,
          latitude: place.latitude,
          longitude: place.longitude,
          method: place.method,
          confirmed_at: new Date().toISOString(),
        });
        if (spotError) console.warn('Could not save the event location', spotError.message);
        // A home locked in just now is offered on the next event
        else if (place.method === 'home') queryClient.invalidateQueries({ queryKey: ['host-home'] });
      }

      // A brand-new event going live gets a quick confetti burst (edits don't)
      if (!edit_id) celebrate();
      let toldGuests = 0;
      if (menuChanged && edit_id) {
        toldGuests = await tellGuestsMenuChanged(String(edit_id), user.id);
        loadedMenu.current = menuKey(mealName, mainDish, starter, sidesDessert, drinks, dietaryTags);
      }
      Alert.alert('Success!', edit_id
        ? (menuChanged ? `Your event has been updated.${toldGuests ? ` We messaged ${toldGuests} ${toldGuests === 1 ? 'guest' : 'guests'} about the new menu.` : ''}` : 'Your event has been updated.')
        : 'Your event is now live on the marketplace.');

      if (!edit_id) {
        AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
        setDraftRestored(false);
      }
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['cook-past-events'] });
      queryClient.invalidateQueries({ queryKey: ['my-menu'] });
      queryClient.invalidateQueries({ queryKey: ['cook-upcoming-sessions'] });
      queryClient.invalidateQueries({ queryKey: ['kitchen-schedule'] });
      queryClient.invalidateQueries({ queryKey: ['explore-feed'] });
      queryClient.invalidateQueries({ queryKey: ['listing', edit_id] });
      queryClient.invalidateQueries({ queryKey: ['cook-meals', user.id] });

      if (edit_id) {
        router.setParams({ edit_id: undefined as any });
        router.back();
      } else router.push('/(tabs)');
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  if (isCookProfileLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={palette.accent} />
        </View>
      </SafeAreaView>
    );
  }

  // Not an approved host yet
  if (!isApprovedCook) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}>
            <Lock size={36} color={palette.muted} />
          </View>
          <Text style={{ ...type.hero, color: palette.ink, textAlign: 'center', marginBottom: 12 }}>Kitchen Locked</Text>
          <Text style={{ ...type.card, fontFamily: fonts.regular, color: palette.muted, textAlign: 'center', marginBottom: 32 }}>
            You need to apply and get approved as a host before you can post meals. Complete the application to unlock your kitchen.
          </Text>
          {cookProfile?.cook_application_status === 'pending' ? (
            <View style={{ backgroundColor: palette.surface, borderRadius: 16, paddingHorizontal: 24, paddingVertical: 16, width: '100%', alignItems: 'center' }}>
              <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.accent }}>Application under review</Text>
              <Text style={{ ...type.body, color: palette.muted, marginTop: 4, textAlign: 'center' }}>We'll notify you once approved</Text>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => router.push('/onboarding/apply-to-cook')}
              style={{ backgroundColor: palette.accent, borderRadius: 16, paddingHorizontal: 32, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%' }}
            >
              <UtensilsCrossed size={20} color="white" />
              <Text style={{ ...type.card, fontFamily: fonts.bold, color: 'white' }}>Apply to Host</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    );
  }

  // Approved, but the quick training isn't done yet and this would be their first event
  if (!edit_id && (!academy.loaded || isPostedCheckLoading)) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="large" color={palette.accent} />
        </View>
      </SafeAreaView>
    );
  }
  if (needsTrainingFirst) {
    const started = academy.done > 0;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ width: 80, height: 80, borderRadius: 40, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 24, borderWidth: 1, borderColor: 'rgba(194, 83, 39, 0.3)' }}>
            <GraduationCap size={36} color={palette.accent} />
          </View>
          <Text style={{ ...type.hero, color: palette.ink, textAlign: 'center', marginBottom: 12 }}>One quick step before your first event</Text>
          <Text style={{ ...type.card, fontFamily: fonts.regular, color: palette.muted, textAlign: 'center', marginBottom: 32 }}>
            {started
              ? `You've done ${academy.done} of ${academy.total} tips. Finish the rest and you can post your first event straight away.`
              : `Take our quick training first: ${academy.total} friendly tips, about 5 minutes. Then you can post your first event straight away.`}
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/host-academy')}
            accessibilityRole="button"
            style={{ backgroundColor: palette.accent, borderRadius: 16, paddingHorizontal: 32, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, width: '100%' }}
          >
            <GraduationCap size={20} color="white" />
            <Text style={{ ...type.card, fontFamily: fonts.bold, color: 'white', textAlign: 'center' }}>{started ? 'Carry on with the training' : 'Start the quick training'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const stepTab = (n: 1 | 2, text: string) => {
    const active = step === n;
    return (
      <TouchableOpacity
        onPress={() => (n === 1 ? setStep(1) : goToStep2())}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        style={{ flexDirection: 'row', alignItems: 'center', opacity: active ? 1 : 0.55 }}
      >
        <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: 6, backgroundColor: active ? palette.accent : palette.skeleton }}>
          <Text style={{ ...type.micro, color: active ? 'white' : palette.ink }}>{n}</Text>
        </View>
        <Text style={{ ...type.meta, fontFamily: active ? fonts.bold : fonts.semibold, color: active ? palette.ink : palette.muted }}>{text}</Text>
      </TouchableOpacity>
    );
  };

  const card = { backgroundColor: palette.surface, borderRadius: 20, padding: 16, marginBottom: 14 };
  const cover = images[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }} edges={['top']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        {/* Top bar */}
        <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexShrink: 1, marginRight: 12 }}>
              <Text style={{ ...type.micro, color: palette.muted, letterSpacing: 0.8, textTransform: 'uppercase' }}>Kitchen</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ ...type.section, color: palette.ink }}>{edit_id ? 'Edit Event' : 'Create an Event'}</Text>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: palette.accent, marginTop: 4 }} />
              </View>
            </View>
            {/* Step 2: back to step 1. Step 1: close. A new event goes back to the home page (its draft is kept, so
                the host can pick it up later); an edit goes back to wherever it was opened from. */}
            {(
              <TouchableOpacity
                onPress={() => (step === 2 ? setStep(1) : edit_id ? router.back() : router.navigate('/(tabs)'))}
                accessibilityLabel={step === 2 ? 'Back to event details' : edit_id ? 'Close' : 'Cancel creating this event'}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: palette.inkWash, alignItems: 'center', justifyContent: 'center' }}
              >
                {step === 2 ? <ArrowLeft size={16} color={palette.inkSoft} /> : <X size={16} color={palette.inkSoft} />}
              </TouchableOpacity>
            )}
          </View>

          {/* Stepper */}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
            {stepTab(1, 'Event Details')}
            <View style={{ flex: 1, height: 1, backgroundColor: palette.skeleton, marginHorizontal: 10 }} />
            {stepTab(2, 'Host Day')}
          </View>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 200 }}>
          {/* Editing a booked or soon-starting event: what can and can't change */}
          {!!edit_id && (editClosed || seatsBooked > 0) && (
            <View style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 16, marginBottom: 14, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
              <Lock size={18} color={palette.accent} style={{ marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.ink }}>
                  {editClosed ? 'Your event starts soon' : `${seatsBooked} ${seatsBooked === 1 ? 'seat is' : 'seats are'} booked`}
                </Text>
                <Text style={{ ...type.meta, color: palette.bodyText, marginTop: 3 }}>
                  {editClosed
                    ? `Events can't be edited in the last ${EDIT_CUTOFF_HOURS} hours. Message your guests if something changes, or cancel the event if you must.`
                    : "Date, time, place and price are locked. If you change the menu, your guests will get a message about it."}
                </Text>
              </View>
            </View>
          )}

          {step === 1 ? (
            <>
              {/* Brought back an unfinished event */}
              {!edit_id && draftRestored && (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: '#FFF1EC', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}>
                  <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.ink, flex: 1 }}>Picking up where you left off</Text>
                  <TouchableOpacity onPress={startOver} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
                    <Text style={{ ...type.meta, fontFamily: fonts.bold, color: palette.accent }}>Start over</Text>
                  </TouchableOpacity>
                </View>
              )}
              {/* Reuse a past event (new events only): one slim pill, opens a single row of titles */}
              {!edit_id && pastEvents.length > 0 && (
                <View style={{ marginBottom: 12 }}>
                  <TouchableOpacity
                    onPress={() => setShowPast(v => !v)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showPast }}
                    style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: palette.surface, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}
                  >
                    <History size={13} color={palette.accent} />
                    <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.accent }}>Reuse a past event</Text>
                    {showPast ? <ChevronUp size={13} color={palette.accent} /> : <ChevronDown size={13} color={palette.accent} />}
                  </TouchableOpacity>
                  {showPast && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingTop: 8 }}>
                      {pastEvents.map((e: any) => (
                        <TouchableOpacity
                          key={e.id}
                          onPress={() => useAsStartingPoint(e)}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel={`Start from ${e.title}`}
                          style={{ maxWidth: 200, height: 32, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16, backgroundColor: palette.accent }}
                        >
                          <Text numberOfLines={1} style={{ ...type.meta, fontFamily: fonts.semibold, color: 'white' }}>{e.title}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  )}
                </View>
              )}

              {/* Photos */}
              {images.length === 0 ? (
                <TouchableOpacity
                  onPress={pickImage}
                  activeOpacity={0.8}
                  style={{ height: 160, borderRadius: 20, borderWidth: 2, borderColor: palette.accent, borderStyle: 'dashed', backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center', padding: 16, marginBottom: 14 }}
                >
                  <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    <Camera size={24} color={palette.accent} />
                  </View>
                  <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Upload event photos</Text>
                  <Text style={{ ...type.meta, color: palette.muted, textAlign: 'center', marginTop: 2 }}>Choose up to {MAX_PHOTOS} photos of your event. You can pick several at once.</Text>
                </TouchableOpacity>
              ) : (
                <View style={{ height: 160, marginBottom: 14 }}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                    {images.map((img, idx) => (
                      <View key={idx} style={{ width: 190, height: '100%', borderRadius: 20, overflow: 'hidden', backgroundColor: palette.skeleton }}>
                        <Image source={{ uri: img }} style={{ width: '100%', height: '100%' }} />
                        <TouchableOpacity
                          onPress={() => removeImage(idx)}
                          accessibilityLabel="Remove photo"
                          style={{ position: 'absolute', top: 10, right: 10, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(61,37,30,0.7)', alignItems: 'center', justifyContent: 'center' }}
                        >
                          <X size={15} color="white" />
                        </TouchableOpacity>
                        {idx === 0 ? (
                          <View style={{ position: 'absolute', top: 10, left: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, backgroundColor: palette.accent }}>
                            <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'white' }}>Main photo</Text>
                          </View>
                        ) : (
                          <TouchableOpacity
                            onPress={() => makeMainImage(idx)}
                            accessibilityLabel="Make this the main photo"
                            style={{ position: 'absolute', top: 10, left: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, backgroundColor: 'rgba(61,37,30,0.7)' }}
                          >
                            <Text style={{ fontFamily: fonts.bold, fontSize: 11, color: 'white' }}>Make main</Text>
                          </TouchableOpacity>
                        )}
                        {idx > 0 && (
                          <TouchableOpacity
                            onPress={() => moveImage(idx, idx - 1)}
                            accessibilityLabel="Move photo left"
                            style={{ position: 'absolute', bottom: 10, left: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(61,37,30,0.7)', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <ChevronLeft size={18} color="white" />
                          </TouchableOpacity>
                        )}
                        {idx < images.length - 1 && (
                          <TouchableOpacity
                            onPress={() => moveImage(idx, idx + 1)}
                            accessibilityLabel="Move photo right"
                            style={{ position: 'absolute', bottom: 10, right: 10, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(61,37,30,0.7)', alignItems: 'center', justifyContent: 'center' }}
                          >
                            <ChevronRight size={18} color="white" />
                          </TouchableOpacity>
                        )}
                      </View>
                    ))}
                    {images.length < MAX_PHOTOS && (
                      <TouchableOpacity
                        onPress={pickImage}
                        activeOpacity={0.8}
                        style={{ width: 190, height: '100%', borderRadius: 20, borderWidth: 2, borderColor: palette.accent, borderStyle: 'dashed', backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Plus size={24} color={palette.accent} />
                        <Text style={{ ...type.meta, color: palette.muted, marginTop: 4 }}>Add photos ({images.length}/{MAX_PHOTOS})</Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                </View>
              )}

              {/* Dish details */}
              <View style={card}>
                <Text style={label}>Event title</Text>
                <TextInput
                  placeholder="e.g. Grandma's Jollof & Grilled Chicken"
                  placeholderTextColor={palette.muted}
                  style={input}
                  value={mealName}
                  onChangeText={setMealName}
                />

                <Text style={{ ...label, marginTop: 14 }}>Description</Text>
                <TextInput
                  placeholder="Tell guests why your version is special..."
                  placeholderTextColor={palette.muted}
                  multiline
                  textAlignVertical="top"
                  style={{ ...input, minHeight: 96, paddingTop: 14 }}
                  value={description}
                  onChangeText={setDescription}
                />

                <Text style={{ ...label, marginTop: 14 }}>Price per portion ({priceSymbol})</Text>
                <View style={{ ...input, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 0 }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.accent }}>{priceSymbol}</Text>
                  <TextInput
                    placeholder="45.00"
                    placeholderTextColor={palette.muted}
                    keyboardType="numeric"
                    style={{ fontFamily: fonts.bold, fontSize: 16, color: palette.ink, flex: 1, paddingVertical: 12, minHeight: 48 }}
                    value={price}
                    onChangeText={setPrice}
                    editable={!priceLocked}
                  />
                  {priceLocked ? <Lock size={16} color={palette.muted} /> : null}
                </View>
                {priceLocked ? (
                  <Text style={{ ...type.meta, color: palette.muted, marginTop: 6 }}>Guests have booked at this price, so it can't change.</Text>
                ) : null}
              </View>

              {/* Food category (unchanged) */}
              <View style={card}>
                <View className="mb-4">
                  <Text style={{ fontFamily: 'PlusJakartaSans_700Bold', fontSize: 14, color: '#231915', marginBottom: 8 }}>
                    Food Category (Select up to 2)
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
                    {CATEGORIES.map((cat) => {
                      const IconComponent = CATEGORY_ICONS[cat];
                      const isSelected = selectedCategories.includes(cat);
                      return (
                        <TouchableOpacity
                          key={cat}
                          onPress={() => {
                            if (isSelected) {
                              setSelectedCategories(selectedCategories.filter(c => c !== cat));
                            } else if (selectedCategories.length < 2) {
                              setSelectedCategories([...selectedCategories, cat]);
                            } else {
                              Alert.alert('Category Limit', 'You can select up to 2 categories for your event.');
                            }
                          }}
                          style={{
                            backgroundColor: isSelected ? palette.accent : '#FFF1EC',
                            paddingHorizontal: 16,
                            paddingVertical: 10,
                            borderRadius: 9999,
                            borderWidth: 1,
                            borderColor: isSelected ? palette.accent : '#DDC1B6',
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 6,
                          }}
                          activeOpacity={0.8}
                        >
                          {IconComponent && <IconComponent size={14} color={isSelected ? 'white' : palette.accent} />}
                          <Text style={{ fontFamily: isSelected ? 'PlusJakartaSans_600SemiBold' : 'PlusJakartaSans_500Medium', fontSize: 13, color: isSelected ? 'white' : '#56423B' }}>{cat}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              </View>

              {/* On the table: the main dish, plus optional starters, sides and drinks behind one button */}
              <View style={card}>
                <Text style={{ ...label, marginBottom: 2 }}>Main dish *</Text>
                <Text style={{ ...type.meta, color: palette.inkSoft, marginBottom: 8 }}>Include protein type and key ingredients.</Text>
                <TextInput
                  placeholder="e.g. Grilled beef chichinga skewers with onions and suya spice"
                  placeholderTextColor={palette.muted}
                  style={input}
                  value={mainDish}
                  onChangeText={setMainDish}
                  maxLength={160}
                />

                <TouchableOpacity
                  onPress={() => setShowMenuExtras(v => !v)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showMenuExtras }}
                  style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12, backgroundColor: '#FFE9E0', borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.3)' }}
                >
                  {showMenuExtras ? <ChevronUp size={16} color={palette.accent} /> : <Plus size={16} color={palette.accent} />}
                  <Text style={{ ...type.body, fontFamily: fonts.semibold, color: palette.accent }}>
                    {showMenuExtras ? 'Hide starters, sides & drinks' : 'Add starters, sides & drinks'}
                  </Text>
                </TouchableOpacity>

                {showMenuExtras && (
                  <View style={{ marginTop: 14 }}>
                    <Text style={label}>Welcome snack / starter</Text>
                    <TextInput
                      placeholder="e.g. Spicy peanut dip & plantain chips"
                      placeholderTextColor={palette.muted}
                      style={input}
                      value={starter}
                      onChangeText={setStarter}
                      maxLength={200}
                    />
                    <Text style={{ ...label, marginTop: 14 }}>Sides & dessert</Text>
                    <TextInput
                      placeholder="e.g. Fried yam or kelewele"
                      placeholderTextColor={palette.muted}
                      style={input}
                      value={sidesDessert}
                      onChangeText={setSidesDessert}
                      maxLength={200}
                    />
                    <Text style={{ ...label, marginTop: 14 }}>Included drinks</Text>
                    <TextInput
                      placeholder="e.g. 1 chilled sobolo or club beer"
                      placeholderTextColor={palette.muted}
                      style={input}
                      value={drinks}
                      onChangeText={setDrinks}
                      maxLength={200}
                    />
                  </View>
                )}
              </View>

              {/* Serving style: how the food reaches the table (optional, one choice; tap again to clear) */}
              <View style={card}>
                <Text style={label}>Serving style</Text>
                <Text style={{ ...type.meta, color: palette.muted, marginBottom: 10 }}>Optional. How will guests get their food?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SERVING_STYLES.map(style => {
                    const selected = servingStyle === style.id;
                    const Icon = style.icon;
                    return (
                      <TouchableOpacity
                        key={style.id}
                        onPress={() => setServingStyle(selected ? null : style.id)}
                        activeOpacity={0.8}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${style.label}. ${style.hint}`}
                        style={{ flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: selected ? palette.accent : '#FFF1EC', borderWidth: 1, borderColor: selected ? palette.accent : '#DDC1B6' }}
                      >
                        <Icon size={18} color={selected ? 'white' : palette.accent} />
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: selected ? 'white' : palette.ink }}>{style.label}</Text>
                          <Text style={{ ...type.micro, fontFamily: fonts.medium, color: selected ? 'rgba(255,255,255,0.85)' : palette.muted, marginTop: 2 }}>{style.hint}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* Games, music and extras, then dietary tags */}
              <View style={card}>
                <Text style={label}>Games, music & extras</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                  {ATMOSPHERE_TAGS.map(tag => tagChip(tag, atmosphereTags.includes(tag), () => toggleTag(tag, atmosphereTags, setAtmosphereTags)))}
                  {/* The host's own extras: shown selected; tapping one removes it */}
                  {ownExtras.map(tag => tagChip(`${tag}  ✕`, true, () => setAtmosphereTags(atmosphereTags.filter(t => t !== tag))))}
                  {!addingOwnExtra && ownExtras.length < MAX_OWN_EXTRAS && (
                    <TouchableOpacity
                      onPress={() => setAddingOwnExtra(true)}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Add your own extra"
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9999, borderWidth: 1, borderStyle: 'dashed', borderColor: palette.accent }}
                    >
                      <Plus size={14} color={palette.accent} />
                      <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: palette.accent }}>Add your own</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {addingOwnExtra && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -6, marginBottom: 16 }}>
                    <TextInput
                      autoFocus
                      placeholder="e.g. Henna artist"
                      placeholderTextColor={palette.muted}
                      style={{ ...input, flex: 1, marginBottom: 0 }}
                      value={ownExtraText}
                      onChangeText={setOwnExtraText}
                      maxLength={OWN_EXTRA_MAX_LENGTH}
                      returnKeyType="done"
                      onSubmitEditing={addOwnExtra}
                    />
                    <TouchableOpacity onPress={addOwnExtra} activeOpacity={0.85} accessibilityRole="button" style={{ backgroundColor: palette.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: 'white' }}>Add</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => { setAddingOwnExtra(false); setOwnExtraText(''); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Cancel">
                      <X size={20} color={palette.muted} />
                    </TouchableOpacity>
                  </View>
                )}
                <Text style={label}>Dietary tags</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {DIETARY_TAGS.map(tag => tagChip(tag, dietaryTags.includes(tag), () => toggleTag(tag, dietaryTags, setDietaryTags)))}
                </View>
                <Text style={{ ...type.meta, color: palette.muted, marginTop: 10 }}>
                  Stated by you. Guests are told to confirm allergies with you before booking.
                </Text>
              </View>

              <TouchableOpacity onPress={goToStep2} activeOpacity={0.85} style={{ backgroundColor: palette.accent, paddingVertical: 16, borderRadius: 16, alignItems: 'center', marginTop: 4 }}>
                <Text style={{ ...type.card, fontFamily: fonts.bold, color: 'white' }}>Next: Host Day</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {/* Summary */}
              <View style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {cover ? (
                  <Image source={{ uri: cover }} style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: palette.skeleton }} />
                ) : (
                  <View style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: palette.inkWash, alignItems: 'center', justifyContent: 'center' }}>
                    <UtensilsCrossed size={22} color={palette.accent} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={2} style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>{mealName}</Text>
                  <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent, marginTop: 2 }}>{priceSymbol}{price} / portion</Text>
                </View>
                <TouchableOpacity onPress={() => setStep(1)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Text style={{ ...type.meta, fontFamily: fonts.semibold, color: palette.muted }}>Edit</Text>
                </TouchableOpacity>
              </View>

              {/* Where the event happens: the host's verified home, or a venue searched and confirmed on the map */}
              <View style={card}>
                <EventLocationPicker
                  value={eventPlace}
                  onChange={setEventPlace}
                  home={isApprovedCook ? hostHome : null}
                  locked={locationLocked}
                  exampleArea={countryConfig(hostCountry).exampleArea}
                />
              </View>

              {/* Host day */}
              <View style={card}>
                <Text style={label}>Select host day</Text>
                <Text style={{ ...type.meta, color: palette.muted, marginBottom: 12 }}>Which day is your event? Each host day is one event.</Text>
                {edit_id && selectedSession ? (
                  <RescheduleHostDay
                    key={`${selectedSession.id}-${selectedSession.session_date}-${selectedSession.start_time}`}
                    session={selectedSession}
                    otherSessions={upcomingSessions.filter((x: any) => x.id !== selectedSession.id)}
                    listingId={edit_id}
                    bookedCount={portionsLeft === null ? 0 : Math.max(0, SESSION_SERVING_CAP - portionsLeft)}
                    onDone={() => {
                      queryClient.invalidateQueries({ queryKey: ['cook-upcoming-sessions'] });
                      queryClient.invalidateQueries({ queryKey: ['kitchen-schedule'] });
                      queryClient.invalidateQueries({ queryKey: ['my-menu'] });
                      queryClient.invalidateQueries({ queryKey: ['explore-feed'] });
                      queryClient.invalidateQueries({ queryKey: ['listing', edit_id] });
                    }}
                  />
                ) : edit_id && !selectedSessionId && legacyDeadline ? (
                  <View>
                    <View style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: palette.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ ...type.body, fontFamily: fonts.semibold, color: 'white' }}>
                        {format(new Date(legacyDeadline), 'EEE, MMM d')} · {format(new Date(legacyDeadline), 'h:mm a')}
                      </Text>
                      <Text style={{ ...type.meta, color: 'white' }}>Current</Text>
                    </View>
                    <Text style={{ ...type.meta, color: palette.inkSoft, marginTop: 10 }}>
                      This is your event's date. It becomes your host day when you save, so there is nothing to pick.
                    </Text>
                  </View>
                ) : (
                  <HostDayPicker
                    sessions={upcomingSessions}
                    selectedId={selectedSessionId}
                    onSelect={setSelectedSessionId}
                    onSessionCreated={handleSessionCreated}
                    onSessionUpdated={(session: any) => handleSessionCreated(session, 'Host day changed')}
                    editId={edit_id}
                  />
                )}

                {/* Fixed portions */}
                <View style={{ backgroundColor: palette.canvas, borderRadius: 14, padding: 14, marginTop: 16 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Lock size={16} color={palette.ink} />
                      <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.ink }}>Serving pool</Text>
                    </View>
                    <View style={{ backgroundColor: palette.ink, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Users size={11} color="white" />
                      <Text style={{ ...type.micro, color: 'white' }}>FIXED AT {SESSION_SERVING_CAP}</Text>
                    </View>
                  </View>
                  <Text style={{ ...type.meta, color: palette.muted, marginTop: 6 }}>
                    Every host day has a pool of {SESSION_SERVING_CAP} portions to keep food fresh and avoid waste.
                  </Text>
                </View>
              </View>

              {/* Availability */}
              <View style={{ ...card, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={{ ...type.card, color: palette.ink }}>Taking bookings</Text>
                  <Text style={{ ...type.meta, color: palette.muted, marginTop: 2 }}>
                    {isAvailable ? 'Guests can book this event' : 'Paused: no new bookings. Guests already booked keep their seats.'}
                  </Text>
                </View>
                <Switch
                  value={isAvailable}
                  onValueChange={setIsAvailable}
                  trackColor={{ false: palette.skeleton, true: palette.accent }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel="Taking bookings"
                />
              </View>

              <TouchableOpacity
                onPress={handlePublish}
                disabled={loading}
                activeOpacity={0.85}
                style={{ backgroundColor: edit_id && editClosed ? palette.muted : palette.accent, paddingVertical: 16, borderRadius: 16, alignItems: 'center', marginTop: 4, opacity: loading ? 0.7 : 1 }}
              >
                {loading ? <ActivityIndicator color="white" size="small" /> : (
                  <Text style={{ ...type.card, fontFamily: fonts.bold, color: 'white' }}>{edit_id ? 'Update Event' : 'Publish Event'}</Text>
                )}
              </TouchableOpacity>

              {/* Back to step 1, and (new events) keep it as a draft for later */}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                <TouchableOpacity
                  onPress={() => setStep(1)}
                  disabled={loading}
                  accessibilityRole="button"
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}
                >
                  <ArrowLeft size={16} color={palette.accent} />
                  <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>Event details</Text>
                </TouchableOpacity>
                {!edit_id && (
                  <TouchableOpacity
                    onPress={async () => {
                      await persistDraft();
                      Alert.alert('Draft saved', 'Your event is saved on this phone. Open Post any time to carry on where you left off.');
                      router.navigate('/(tabs)');
                    }}
                    disabled={loading}
                    accessibilityRole="button"
                    style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)' }}
                  >
                    <Text style={{ ...type.body, fontFamily: fonts.bold, color: palette.accent }}>Save draft</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Editing only: call the event off (cancels and refunds booked guests, frees the host day) */}
              {!!edit_id && (
                <TouchableOpacity
                  onPress={cancelEvent}
                  disabled={loading || cancelling}
                  accessibilityRole="button"
                  style={{ paddingVertical: 14, borderRadius: 16, alignItems: 'center', marginTop: 10, borderWidth: 1, borderColor: 'rgba(194, 83, 39,0.35)', opacity: cancelling ? 0.6 : 1 }}
                >
                  {cancelling ? <ActivityIndicator color={palette.accent} size="small" /> : (
                    <Text style={{ ...type.card, fontFamily: fonts.bold, color: palette.accent }}>Cancel event</Text>
                  )}
                </TouchableOpacity>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {!!toast && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 20, right: 20, bottom: 110, alignItems: 'center', opacity: toastOpacity }}>
          <View style={{ backgroundColor: palette.ink, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 9999 }}>
            <Text style={{ ...type.body, fontFamily: fonts.semibold, color: 'white' }}>{toast}</Text>
          </View>
        </Animated.View>
      )}

      <ProcessLoader visible={loading} message={edit_id ? 'Saving Changes...' : 'Creating Event...'} />
    </SafeAreaView>
  );
}
