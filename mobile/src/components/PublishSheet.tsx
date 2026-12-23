import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PillButton } from './ui';
import { PlaceLookupError, placeFromLocation } from '../services/placeFromLocation';
import { usePlaceCheck } from '../services/geocoding';
import { COMMUNITY_CATEGORIES, PLACE_MAX_LENGTH, publishPanorama } from '../services/community';
import { accentAlpha, colors, radii, SCREEN_PADDING } from '../theme';
import type { SavedPanoramaItem } from '../types';

interface PublishSheetProps {
  item: SavedPanoramaItem | null;
  onClose: () => void;
  onPublished: () => void;
  /** A new scan the user chose to post to everyone: its title is filled in and Cancel reads "Not now". */
  newScan?: boolean;
}

/** Publish a saved panorama to the community: title, story, place, category. */
export function PublishSheet({ item, onClose, onPublished, newScan = false }: PublishSheetProps) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const placeTop = useRef(0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [place, setPlace] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { result: placeCheck, busy: checkingPlace } = usePlaceCheck(place, item !== null && !busy);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(newScan ? (item?.title ?? '') : '');
    setDescription('');
    setPlace('');
    setCategory(null);
    setError(null);
  }, [item?.id, item?.title, newScan]);

  const fillPlaceFromLocation = async () => {
    setLocating(true);
    setError(null);
    try {
      const found = await placeFromLocation();
      // Keep what the user already typed, such as a beach or temple name, in front of the city.
      setPlace((typed) => {
        const mine = typed.trim();
        if (!mine || mine.toLowerCase().includes(found.split(',')[0].toLowerCase())) return found;
        return `${mine}, ${found}`.slice(0, PLACE_MAX_LENGTH);
      });
    } catch (err) {
      setError(err instanceof PlaceLookupError ? err.message : "Couldn't find where you are. Type the place instead.");
    } finally {
      setLocating(false);
    }
  };

  const close = () => {
    if (!busy) onClose();
  };

  const publish = async () => {
    if (!item || busy) return;
    if (!title.trim()) {
      setError('Give your 360° a title.');
      return;
    }
    if (!place.trim()) {
      setError('Add the place where you took this 360°.');
      return;
    }
    if (!category) {
      setError('Choose a category.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await publishPanorama(item, { title, description, category, place });
      onPublished();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={item !== null} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.heading}>{newScan ? 'Post your new 360°' : 'Publish to Community'}</Text>
            {item ? <Image source={{ uri: item.thumbnailUri }} style={styles.preview} resizeMode="cover" /> : null}

            <TextInput
              value={title}
              onChangeText={setTitle}
              editable={!busy}
              maxLength={100}
              placeholder="Title"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Title"
              style={styles.input}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              editable={!busy}
              maxLength={600}
              multiline
              textAlignVertical="top"
              placeholder="Story and #hashtags (optional)"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Story and hashtags, optional"
              style={[styles.input, styles.multiline]}
            />
            <View style={styles.placeRow} onLayout={(event) => (placeTop.current = event.nativeEvent.layout.y)}>
              <TextInput
                value={place}
                onChangeText={setPlace}
                // Keep the answer below the box clear of the keyboard.
                onFocus={() => setTimeout(() => scrollRef.current?.scrollTo({ y: placeTop.current - 14 }), 300)}
                editable={!busy}
                maxLength={PLACE_MAX_LENGTH}
                placeholder="Place, for example Marina Beach, Chennai"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Place"
                autoCapitalize="words"
                style={[styles.input, styles.placeInput]}
              />
              <Pressable
                onPress={() => void fillPlaceFromLocation()}
                disabled={busy || locating}
                style={({ pressed }) => [styles.locate, (pressed || locating) && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel="Use my location"
                accessibilityHint="Fills in the place with your city"
              >
                {locating ? (
                  <ActivityIndicator color={colors.accent} />
                ) : (
                  <Ionicons name="locate" size={22} color={colors.accent} />
                )}
              </Pressable>
            </View>
            {placeCheck || checkingPlace ? (
              <View style={styles.placeCheck} accessibilityLiveRegion="polite">
                <Ionicons
                  name={placeCheck?.kind === 'spot' ? 'location' : 'location-outline'}
                  size={18}
                  color={placeCheck?.kind === 'spot' ? colors.accent : colors.textSecondary}
                />
                <View style={styles.placeCheckText}>
                  <Text style={styles.placeCheckLine}>
                    {!placeCheck
                      ? 'Finding it on the map…'
                      : placeCheck.kind === 'spot'
                        ? `On the map at: ${placeCheck.address}`
                        : placeCheck.kind === 'town'
                          ? `On the map in ${placeCheck.town}. For the exact spot, put its name first, for example a beach or temple.`
                          : placeCheck.better
                            ? 'Add the city to show it on the map. Is it this one?'
                            : 'Not found on the map. Add the city, for example Marina Beach, Chennai.'}
                  </Text>
                  {placeCheck?.kind === 'unknown' && placeCheck.better ? (
                    <Pressable
                      onPress={() => setPlace(placeCheck.better!.slice(0, PLACE_MAX_LENGTH))}
                      style={({ pressed }) => [styles.better, pressed && { opacity: 0.6 }]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.betterName}>{placeCheck.better}</Text>
                      <Text style={styles.placeCheckLine}>{placeCheck.address}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}

            <Text style={styles.label} nativeID="publish-category-label">
              Category
            </Text>
            <View style={styles.categories} accessibilityRole="radiogroup" accessibilityLabelledBy="publish-category-label">
              {COMMUNITY_CATEGORIES.map((c) => {
                const selected = c.id === category;
                return (
                  <Pressable
                    key={c.id}
                    onPress={() => setCategory(c.id)}
                    disabled={busy}
                    style={[styles.chip, selected && styles.chipSelected]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && { color: colors.accent }]}>{c.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.note}>
              Anyone can see this 360° and your account name. Publish only places you have permission to show, with
              nothing private, offensive or illegal. We remove posts that break these rules.
            </Text>
            {error ? (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}

            <PillButton label={busy ? 'Publishing…' : 'Agree and publish'} onPress={() => void publish()} disabled={busy} />
            <PillButton label={newScan ? 'Not now' : 'Cancel'} variant="secondary" onPress={close} disabled={busy} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
  },
  content: { padding: SCREEN_PADDING, gap: 14 },
  heading: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
  preview: { width: '100%', aspectRatio: 2, borderRadius: radii.md, backgroundColor: colors.elevated },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    color: colors.textPrimary,
    fontSize: 16,
  },
  multiline: { minHeight: 92 },
  placeRow: { flexDirection: 'row', gap: 8 },
  placeInput: { flex: 1 },
  locate: {
    width: 50,
    height: 50,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeCheck: { flexDirection: 'row', gap: 8, marginTop: -4 },
  placeCheckText: { flex: 1, gap: 6 },
  placeCheckLine: { color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 },
  better: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.md, backgroundColor: colors.elevated },
  betterName: { color: colors.accent, fontSize: 15.5, fontWeight: '600' },
  label: { color: colors.textSecondary, fontSize: 14, fontWeight: '600', marginBottom: -6 },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    justifyContent: 'center',
  },
  chipSelected: { borderColor: colors.accentBorder, backgroundColor: accentAlpha(0.14) },
  chipText: { color: colors.textPrimary, fontSize: 14.5 },
  note: { color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
});
