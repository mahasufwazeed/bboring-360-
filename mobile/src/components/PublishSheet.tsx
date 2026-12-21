import React, { useEffect, useState } from 'react';
import {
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PillButton } from './ui';
import { COMMUNITY_CATEGORIES, publishPanorama } from '../services/community';
import { accentAlpha, colors, radii, SCREEN_PADDING } from '../theme';
import type { SavedPanoramaItem } from '../types';

interface PublishSheetProps {
  item: SavedPanoramaItem | null;
  onClose: () => void;
  onPublished: () => void;
}

/** Publish a saved panorama to the community: title, story, category. */
export function PublishSheet({ item, onClose, onPublished }: PublishSheetProps) {
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('interior');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle('');
    setDescription('');
    setCategory('interior');
    setError(null);
  }, [item?.id]);

  const close = () => {
    if (!busy) onClose();
  };

  const publish = async () => {
    if (!item || busy) return;
    if (!title.trim()) {
      setError('Give your 360° a title.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await publishPanorama(item, { title, description, category });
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
            contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.heading}>Publish to Community</Text>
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

            <View style={styles.categories}>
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
            <PillButton label="Cancel" variant="secondary" onPress={close} disabled={busy} />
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
