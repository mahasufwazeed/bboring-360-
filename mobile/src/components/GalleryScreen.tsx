import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatGalleryDate, GalleryCard } from './GalleryCard';
import { PublishSheet } from './PublishSheet';
import { draftBytes, SHOTS_PER_SPHERE } from '../services/captureDrafts';
import { canPublish } from '../services/community';
import { confirmDeletePanorama, saveLibraryItemToPhone } from '../services/galleryActions';
import type { SharePanoramaInput } from '../services/shareLinks';
import { formatMegabytes } from '../services/storageStats';
import { ShareSheetModal } from './ShareSheetModal';
import { colors, displayFont, radii, TAB_BAR_HEIGHT } from '../theme';
import type { CaptureDraft, SavedPanoramaItem } from '../types';

const H_PADDING = 10;
const GAP = 8;
const MAX_CONTENT_WIDTH = 900;

type Status = 'ready' | 'needs-stitch' | 'incomplete';

type Entry = { id: string; createdAt: number; status: Status; searchText: string } & (
  | { kind: 'panorama'; item: SavedPanoramaItem }
  | { kind: 'draft'; draft: CaptureDraft }
);

const FILTERS: { key: Status | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'ready', label: 'Ready' },
  { key: 'needs-stitch', label: 'Needs stitch' },
  { key: 'incomplete', label: 'Incomplete' },
];

/** Every way someone may type the day: "18 Dec · 11:37", "18 December 2026", "Friday", "today". */
function dateSearchText(timestamp: number): string {
  const d = new Date(timestamp);
  const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const daysAgo = Math.round((dayStart(Date.now()) - dayStart(timestamp)) / 86400000);
  const month = d.toLocaleDateString('en-GB', { month: 'long' });
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const relative = daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : '';
  return `${formatGalleryDate(timestamp)} ${d.getDate()} ${month} ${d.getDate()} ${d.getFullYear()} ${weekday} ${relative}`;
}

function buildEntries(items: SavedPanoramaItem[], drafts: CaptureDraft[]): Entry[] {
  const panoramas = items.map((item): Entry => ({
    kind: 'panorama',
    item,
    id: item.id,
    createdAt: item.createdAt,
    status: 'ready',
    searchText: `${item.title} ${item.qualityLabel} ready ${dateSearchText(item.createdAt)}`.toLowerCase(),
  }));
  const unfinished = drafts.map((draft): Entry => ({
    kind: 'draft',
    draft,
    id: draft.id,
    createdAt: draft.createdAt,
    status: draft.isComplete ? 'needs-stitch' : 'incomplete',
    searchText: `${draft.isComplete ? 'needs stitch' : 'incomplete'} ${dateSearchText(draft.createdAt)}`.toLowerCase(),
  }));
  return [...panoramas, ...unfinished].sort((a, b) => b.createdAt - a.createdAt);
}

const countCaptures = (n: number) => `${n} ${n === 1 ? 'capture' : 'captures'}`;

interface GalleryScreenProps {
  items: SavedPanoramaItem[];
  /** Captures that are not stitched yet. */
  drafts: CaptureDraft[];
  stitchingDraftId: string | null;
  onStitchDraft: (draft: CaptureDraft) => void;
  onDeleteDrafts: (ids: string[]) => void;
  captureDisabled?: boolean;
  onOpen: (item: SavedPanoramaItem) => void;
  onDelete: (id: string) => void;
  onStartCapture: () => void;
  onOpenTours: () => void;
  isGuest: boolean;
  onSignIn: () => void;
  onOpenCommunity: () => void;
}

/** Library tab: every finished 360° and unfinished capture, with search and status filters. */
export function GalleryScreen({
  items,
  drafts,
  stitchingDraftId,
  onStitchDraft,
  onDeleteDrafts,
  captureDisabled,
  onOpen,
  onDelete,
  onStartCapture,
  onOpenTours,
  isGuest,
  onSignIn,
  onOpenCommunity,
}: GalleryScreenProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [menuItem, setMenuItem] = useState<SavedPanoramaItem | null>(null);
  const [menuDraft, setMenuDraft] = useState<CaptureDraft | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [shareItem, setShareItem] = useState<SharePanoramaInput | null>(null);
  const [publishItem, setPublishItem] = useState<SavedPanoramaItem | null>(null);

  const startPublish = (item: SavedPanoramaItem) => {
    if (isGuest) {
      Alert.alert('Sign in to publish', 'Posts in the community are published under your account name.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: onSignIn },
      ]);
    } else if (!canPublish(item)) {
      Alert.alert('Full 360° needed', 'Only full 360° panoramas can be published. This one is partial.');
    } else {
      setPublishItem(item);
    }
  };

  const contentWidth = Math.min(windowWidth, MAX_CONTENT_WIDTH) - H_PADDING * 2;
  const cardWidth = Math.floor((contentWidth - GAP) / 2);

  const runMenuAction = (action: 'save' | 'share' | 'publish' | 'delete') => {
    const item = menuItem;
    setMenuItem(null);
    if (!item) return;
    if (action === 'save') saveLibraryItemToPhone(item);
    else if (action === 'publish') startPublish(item);
    else if (action === 'share') {
      setShareItem({
        jobId: item.jobId,
        title: item.title,
        haov: item.haov,
        vaov: item.vaov,
        has8k: Boolean(item.fileUri4k),
        quality: '8k',
        getLocalFileUri: async (size) => (size === '4k' && item.fileUri4k) || item.fileUri,
      });
    }
    else confirmDeletePanorama(() => onDelete(item.id));
  };

  const entries = useMemo(() => buildEntries(items, drafts), [items, drafts]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = entries.filter(
    (e) => (filter === 'all' || e.status === filter) && words.every((w) => e.searchText.includes(w))
  );

  const confirmDeleteDrafts = (targets: CaptureDraft[], title: string) => {
    Alert.alert(title, `This frees ${formatMegabytes(draftBytes(targets))} and can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => onDeleteDrafts(targets.map((d) => d.id)) },
    ]);
  };

  // Only unfinished captures are cleaned up here; finished 360°s are deleted one by one.
  const cleanUp = () => {
    const removable = drafts.filter((d) => d.id !== stitchingDraftId);
    const incomplete = removable.filter((d) => !d.isComplete);
    if (removable.length === 0) {
      Alert.alert('Nothing to clean up', 'There are no unfinished captures. Your finished 360°s are never removed here.');
    } else if (incomplete.length === 0 || incomplete.length === removable.length) {
      confirmDeleteDrafts(removable, `Delete ${countCaptures(removable.length)} not stitched yet?`);
    } else {
      Alert.alert('Clean up', 'Your finished 360°s stay. Which unfinished captures do you want to delete?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `All unfinished (${removable.length})`,
          onPress: () => confirmDeleteDrafts(removable, `Delete ${countCaptures(removable.length)} not stitched yet?`),
        },
        {
          text: `Incomplete only (${incomplete.length})`,
          onPress: () => confirmDeleteDrafts(incomplete, `Delete ${incomplete.length} incomplete ${incomplete.length === 1 ? 'capture' : 'captures'}?`),
        },
      ]);
    }
  };

  const renderEntry = ({ item: entry }: { item: Entry }) => {
    const date = formatGalleryDate(entry.createdAt);
    if (entry.kind === 'panorama') {
      const { item } = entry;
      return (
        <GalleryCard
          width={cardWidth}
          badge={item.isPartial ? 'Wide' : '360°'}
          createdAt={item.createdAt}
          imageUri={item.thumbnailUri}
          accessibilityLabel={`Open ${item.title} from ${date}`}
          onPress={() => onOpen(item)}
          onOpenMenu={() => setMenuItem(item)}
        />
      );
    }
    const { draft } = entry;
    const isStitching = draft.id === stitchingDraftId;
    const badge = isStitching ? 'Stitching' : draft.isComplete ? 'Needs stitch' : 'Incomplete';
    const cover = draft.frames.find((f) => f.targetId?.startsWith('h-')) ?? draft.frames[0];
    const openMenu = () => {
      if (isStitching) Alert.alert('Stitching now', 'This capture is being stitched. Follow its progress on Home.');
      else setMenuDraft(draft);
    };
    return (
      <GalleryCard
        width={cardWidth}
        badge={badge}
        createdAt={draft.createdAt}
        imageUri={draft.isComplete ? cover.uri : undefined}
        caption={`${draft.frames.length} / ${SHOTS_PER_SPHERE} shots`}
        accessibilityLabel={`${badge} capture from ${date}, ${draft.frames.length} shots`}
        onPress={openMenu}
        onOpenMenu={openMenu}
      />
    );
  };

  const bottomPad = TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 24;
  const header = (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <Text style={styles.kicker} accessibilityLabel={`Gallery, ${countCaptures(entries.length)}`}>
          GALLERY · {String(entries.length).padStart(2, '0')}
        </Text>
        {entries.length > 0 ? (
          <Pressable onPress={cleanUp} hitSlop={12} accessibilityRole="button">
            {({ pressed }) => <Text style={[styles.cleanUp, pressed && styles.pressed]}>Clean up</Text>}
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.title} accessibilityRole="header">
        Your <Text style={styles.titleAccent}>captures.</Text>
      </Text>
      <Pressable onPress={onOpenTours} accessibilityRole="button" style={{flexDirection:'row',alignItems:'center',gap:10,padding:12,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.accentBorder,borderRadius:12}}>
        <Ionicons name="business-outline" color={colors.accent} size={21}/><Text style={{color:colors.textPrimary,fontWeight:'700',flex:1}}>Virtual tours</Text><Ionicons name="chevron-forward" color={colors.accent} size={18}/>
      </Pressable>
    </View>
  );

  const controls = (
    <View style={styles.controls}>
      <View style={styles.search}>
        <Ionicons name="search-outline" size={20} color={colors.textPrimary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search by label or date..."
          placeholderTextColor={colors.textSecondary}
          style={styles.searchInput}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Search captures by label or date"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.chipScroll}
        contentContainerStyle={styles.chips}
      >
        {FILTERS.map((f) => {
          const selected = f.key === filter;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              hitSlop={{ top: 6, bottom: 6 }}
              style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextOn]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top + 14 }]}>
      {entries.length === 0 ? (
        <View style={[styles.emptyWrap, { paddingBottom: bottomPad }]}>
          {header}
        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Ionicons name="planet-outline" size={34} color={colors.accent} />
          </View>
          <Text style={styles.emptyTitle}>No 360° rooms yet</Text>
          <Text style={styles.emptyBody}>
            Every panorama you stitch is saved here automatically, ready to explore offline.
          </Text>
          <Pressable
            onPress={onStartCapture}
            disabled={captureDisabled}
            style={({ pressed }) => [styles.ctaBtn, pressed && styles.pressed, captureDisabled && styles.disabled]}
          >
            <Ionicons name="aperture-outline" size={18} color={colors.accentInk} />
            <Text style={styles.ctaText}>Capture your first 360°</Text>
          </Pressable>
        </View>
        </View>
      ) : (
        <FlatList
          data={visible}
          key="grid-2"
          numColumns={2}
          keyExtractor={(item) => item.id}
          columnWrapperStyle={styles.column}
          ListHeaderComponent={
            <>
              {header}
              {controls}
            </>
          }
          ListEmptyComponent={
            <View style={styles.noMatch}>
              <Text style={styles.emptyTitle}>Nothing here</Text>
              <Text style={styles.emptyBody}>
                {words.length > 0 ? 'No capture matches your search.' : 'No captures have this status.'}
              </Text>
              <Pressable
                onPress={() => {
                  setQuery('');
                  setFilter('all');
                }}
                hitSlop={12}
                accessibilityRole="button"
              >
                <Text style={styles.cleanUp}>Show all captures</Text>
              </Pressable>
            </View>
          }
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.list,
            { paddingBottom: bottomPad, width: contentWidth + H_PADDING * 2 },
          ]}
          style={styles.listOuter}
          renderItem={renderEntry}
        />
      )}

      <Modal visible={menuItem !== null} transparent animationType="fade" onRequestClose={() => setMenuItem(null)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setMenuItem(null)}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              {menuItem?.title} · {menuItem?.qualityLabel}
            </Text>
            <SheetRow icon="download-outline" label="Save to Phone Gallery" onPress={() => runMenuAction('save')} />
            <SheetRow icon="share-social-outline" label="Share…" onPress={() => runMenuAction('share')} />
            <SheetRow icon="earth-outline" label="Publish to Community" onPress={() => runMenuAction('publish')} />
            <SheetRow icon="trash-outline" label="Delete" danger onPress={() => runMenuAction('delete')} />
          </View>
        </Pressable>
      </Modal>

      <Modal visible={menuDraft !== null} transparent animationType="fade" onRequestClose={() => setMenuDraft(null)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setMenuDraft(null)}>
          {menuDraft ? (
            <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
              <Text style={styles.sheetTitle}>
                {formatGalleryDate(menuDraft.createdAt)} · {draftSummary(menuDraft)}
              </Text>
              {menuDraft.frames.length >= 3 ? (
                <SheetRow
                  icon="aperture-outline"
                  label={menuDraft.isComplete ? 'Create 360°' : `Create from ${menuDraft.frames.length} shots`}
                  disabled={captureDisabled}
                  onPress={() => {
                    setMenuDraft(null);
                    onStitchDraft(menuDraft);
                  }}
                />
              ) : null}
              {!menuDraft.isComplete ? (
                <SheetRow
                  icon="camera-outline"
                  label="Start a new capture"
                  disabled={captureDisabled}
                  onPress={() => {
                    setMenuDraft(null);
                    onStartCapture();
                  }}
                />
              ) : null}
              <SheetRow
                icon="trash-outline"
                label="Delete"
                danger
                onPress={() => {
                  setMenuDraft(null);
                  confirmDeleteDrafts([menuDraft], 'Delete this capture?');
                }}
              />
            </View>
          ) : null}
        </Pressable>
      </Modal>

      <ShareSheetModal visible={shareItem !== null} input={shareItem} onClose={() => setShareItem(null)} />
      <PublishSheet
        item={publishItem}
        onClose={() => setPublishItem(null)}
        onPublished={() => {
          setPublishItem(null);
          onOpenCommunity();
        }}
      />
    </View>
  );
}

function draftSummary(draft: CaptureDraft): string {
  if (draft.isComplete) return `${draft.frames.length} shots, ready to stitch`;
  return `${draft.frames.length} of ${SHOTS_PER_SPHERE} shots, areas without a shot will be missing`;
}

function SheetRow({
  icon,
  label,
  danger,
  disabled,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.sheetRow, pressed && styles.sheetRowPressed, disabled && styles.disabled]}
    >
      <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.textPrimary} />
      <Text style={[styles.sheetRowText, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: { paddingHorizontal: 10, paddingBottom: 14, gap: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
  kicker: { color: colors.accent, fontSize: 13, letterSpacing: 2.6 },
  cleanUp: { color: colors.accent, fontSize: 15 },
  title: {
    color: colors.textPrimary,
    fontFamily: displayFont,
    fontWeight: '300',
    fontSize: 34,
    lineHeight: 42,
    letterSpacing: -0.6,
  },
  titleAccent: { color: colors.accent },
  controls: { gap: 12, paddingBottom: 8 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 46,
    marginHorizontal: 4,
    paddingHorizontal: 16,
    borderRadius: radii.pill,
    backgroundColor: colors.elevated,
  },
  searchInput: { flex: 1, height: '100%', padding: 0, color: colors.textPrimary, fontSize: 15 },
  /** Chips scroll to the screen edges on narrow phones. */
  chipScroll: { marginHorizontal: -H_PADDING },
  chips: { gap: 8, paddingHorizontal: H_PADDING + 4 },
  chip: {
    height: 34,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: radii.pill,
    backgroundColor: colors.elevated,
  },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.textPrimary, fontSize: 14 },
  chipTextOn: { color: colors.accentInk, fontWeight: '600' },
  noMatch: { alignItems: 'center', paddingVertical: 56, paddingHorizontal: 24, gap: 12 },
  listOuter: { flex: 1, alignSelf: 'center' },
  list: { paddingHorizontal: H_PADDING, gap: GAP },
  column: { gap: GAP },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
  emptyWrap: { flex: 1, paddingHorizontal: H_PADDING },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.accentTint,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { color: colors.textPrimary, fontFamily: displayFont, fontWeight: '300', fontSize: 24 },
  emptyBody: {
    color: colors.textSecondary,
    fontFamily: displayFont,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    maxWidth: 320,
  },
  ctaBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
  ctaText: { color: colors.accentInk, fontWeight: '600', fontSize: 16 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: 14,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
  },
  sheetTitle: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', paddingHorizontal: 12, paddingBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 14, borderRadius: radii.sm },
  sheetRowPressed: { backgroundColor: colors.interactive },
  sheetRowText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
});
