import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommentsSheet } from './CommentsSheet';
import { CommunityGlobe, GLOBE_INK, GLOBE_SKY } from './CommunityGlobe';
import { CommunityMap } from './CommunityMap';
import { CommunityGridTile } from './CommunityGridTile';
import { CommunityPostCard } from './CommunityPostCard';
import { Avatar, PillButton } from './ui';
import { SUPPORT_EMAIL } from '../config/appInfo';
import {
  COMMUNITY_CATEGORIES,
  type CommunityPost,
  deletePost,
  FEED_PAGE_SIZE,
  fetchFeed,
  type HiddenContent,
  loadHidden,
  type PostComment,
  reportByEmail,
  saveHidden,
  sharePost,
  toggleLike,
} from '../services/community';
import { usePlacePositions } from '../services/geocoding';
import { groupPosts, placePosts, type GlobeCity } from '../services/globePlaces';
import { accentAlpha, colors, displayFont, SCREEN_PADDING, TAB_BAR_HEIGHT } from '../theme';
import type { AppUserSession } from '../types';

interface ExploreScreenProps {
  user: AppUserSession;
  onSignIn: () => void;
  onOpenProfile: () => void;
  onOpenLibrary: () => void;
  onOpenPost: (post: CommunityPost) => void;
  /** True while the 360° viewer is open on top of this screen. */
  covered: boolean;
}

/** Explore tab: the community feed (company server, shared with earlier versions of the app). */
export function ExploreScreen({ user, onSignIn, onOpenProfile, onOpenLibrary, onOpenPost, covered }: ExploreScreenProps) {
  const insets = useSafeAreaInsets();
  const isGuest = user.mode === 'guest';
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'refreshing' | 'more' | 'idle'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [hidden, setHidden] = useState<HiddenContent>({ users: [], posts: [] });
  const [commentsFor, setCommentsFor] = useState<CommunityPost | null>(null);
  // The post opened from the grid, by id, so likes and deletes show at once.
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [view, setView] = useState<'grid' | 'globe' | 'map'>('grid');
  const onGlobe = view !== 'grid'; // the globe and the map share their sky and show all places
  const [mapCity, setMapCity] = useState<GlobeCity | null>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const { width: windowWidth } = useWindowDimensions();
  const tileWidth = Math.floor((windowWidth - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
  const tileHeight = Math.round((tileWidth * 4) / 3);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => active && setReduceMotion(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  // Only the newest request may change the list (fast category taps, leaving the tab).
  const requestRef = useRef(0);
  const reachedEndRef = useRef(false);
  const likesInFlight = useRef(new Set<string>());

  const load = useCallback(
    async (mode: 'loading' | 'refreshing' | 'more', offset = 0) => {
      const request = ++requestRef.current;
      setStatus(mode);
      setError(null);
      if (mode === 'loading') setPosts([]);
      try {
        const page = await fetchFeed({ category, query, offset });
        if (request !== requestRef.current) return;
        reachedEndRef.current = page.posts.length < FEED_PAGE_SIZE;
        setMyUserId(page.myUserId);
        setPosts((prev) => {
          if (mode !== 'more') return page.posts;
          const known = new Set(prev.map((p) => p.id));
          return [...prev, ...page.posts.filter((p) => !known.has(p.id))];
        });
      } catch (err) {
        if (request !== requestRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not load the community.');
      }
      setStatus('idle');
    },
    [category, query]
  );

  useEffect(() => {
    void load('loading');
    return () => {
      requestRef.current += 1;
    };
  }, [load, user.uid]);

  useEffect(() => {
    let active = true;
    void loadHidden().then((value) => active && setHidden(value));
    return () => {
      active = false;
    };
  }, []);

  // The feed comes 20 posts at a time. The globe has no list to scroll, so it asks for more itself.
  // It stops when a page brings nothing new.
  const globeAskedAtRef = useRef(0);
  useEffect(() => {
    if (posts.length === 0) globeAskedAtRef.current = 0; // a fresh feed
    if (!onGlobe || status !== 'idle' || error || reachedEndRef.current) return;
    if (posts.length >= GLOBE_MAX_POSTS || globeAskedAtRef.current === posts.length) return;
    globeAskedAtRef.current = posts.length;
    void load('more', posts.length);
  }, [onGlobe, status, error, posts.length, load]);

  const showGlobe = () => {
    // The globe shows every place, so a search or category left on in the grid must not empty it.
    setSearch('');
    setQuery('');
    setCategory(undefined);
    setView('globe');
  };

  const updateHidden = (next: HiddenContent) => {
    setHidden(next);
    saveHidden(next).catch(() => {});
  };
  const blockUser = (userId: string) => updateHidden({ ...hidden, users: [...new Set([...hidden.users, userId])] });
  const hidePost = (postId: string) => updateHidden({ ...hidden, posts: [...new Set([...hidden.posts, postId])] });

  const updatePost = (id: string, change: (post: CommunityPost) => CommunityPost) =>
    setPosts((prev) => prev.map((p) => (p.id === id ? change(p) : p)));

  const askToSignIn = (reason: string) =>
    Alert.alert('Sign in', reason, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Sign in', onPress: onSignIn },
    ]);

  const handleLike = async (post: CommunityPost) => {
    if (isGuest) return askToSignIn('Sign in to like this 360°.');
    if (likesInFlight.current.has(post.id)) return;
    likesInFlight.current.add(post.id);
    const liked = !post.isLikedByMe;
    updatePost(post.id, (p) => ({ ...p, isLikedByMe: liked, likes_count: Math.max(0, p.likes_count + (liked ? 1 : -1)) }));
    try {
      const result = await toggleLike(post.id);
      updatePost(post.id, (p) => ({ ...p, isLikedByMe: result.liked, likes_count: result.likesCount }));
    } catch (err) {
      updatePost(post.id, (p) => ({ ...p, isLikedByMe: post.isLikedByMe, likes_count: post.likes_count }));
      Alert.alert('Like not saved', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      likesInFlight.current.delete(post.id);
    }
  };

  const report = (subject: string, details: string) => {
    reportByEmail(subject, details).catch(() =>
      Alert.alert('No email app found', `Send your report to ${SUPPORT_EMAIL}.\n\n${details}`)
    );
  };

  const confirmDelete = (post: CommunityPost) =>
    Alert.alert('Delete this post?', 'It is removed for everyone, with its likes and comments.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deletePost(post.id)
            .then(() => setPosts((prev) => prev.filter((p) => p.id !== post.id)))
            .catch((err: Error) => Alert.alert('Post not deleted', err.message));
        },
      },
    ]);

  const handleShare = (post: CommunityPost) => {
    if (post.author_private) {
      Alert.alert('Your profile is private', 'Nobody else can open this post. To share it, make your profile public in Settings, under Manage account.');
      return;
    }
    void sharePost(post).catch(() => {});
  };

  const handleMenu = (post: CommunityPost) => {
    if (myUserId && post.user_id === myUserId) return confirmDelete(post);
    Alert.alert(post.title, `Posted by ${post.user_name}`, [
      {
        text: 'Report',
        onPress: () => {
          hidePost(post.id);
          report('Report a community post', `Post: ${post.id}\nTitle: ${post.title}`);
        },
      },
      { text: `Block ${post.user_name}`, style: 'destructive', onPress: () => blockUser(post.user_id) },
      { text: 'Cancel', style: 'cancel' },
    ], { cancelable: true });
  };

  const handleCommentReport = (comment: PostComment) => {
    const postId = commentsFor?.id ?? '';
    Alert.alert(comment.user_name, comment.content, [
      {
        text: 'Report',
        onPress: () => report('Report a community comment', `Post: ${postId}\nComment: ${comment.id}`),
      },
      { text: `Block ${comment.user_name}`, style: 'destructive', onPress: () => blockUser(comment.user_id) },
      { text: 'Cancel', style: 'cancel' },
    ], { cancelable: true });
  };

  const visiblePosts = useMemo(
    () => posts.filter((p) => !hidden.users.includes(p.user_id) && !hidden.posts.includes(p.id)),
    [posts, hidden]
  );
  const hiddenCount = hidden.users.length + hidden.posts.length;
  const openPost = visiblePosts.find((p) => p.id === openPostId) ?? null;
  const openTile = useCallback((post: CommunityPost) => setOpenPostId(post.id), []);
  const { placed, isSample } = useMemo(
    () => (onGlobe ? placePosts(visiblePosts, status === 'loading') : { placed: [], isSample: false }),
    [onGlobe, visiblePosts, status]
  );
  const placeTexts = useMemo(() => placed.map(({ text }) => text), [placed]);
  const positions = usePlacePositions(placeTexts, onGlobe);
  const { cities, places } = useMemo(() => groupPosts(placed, positions), [placed, positions]);
  const backToGlobe = useCallback(() => setView('globe'), []);
  const sheetCovered = covered || openPost !== null || commentsFor !== null;

  return (
    <View style={[styles.root, onGlobe && { backgroundColor: GLOBE_SKY }]}>
      {onGlobe ? (
        <>
          <StatusBar style="dark" />
          {view === 'globe' ? (
          <CommunityGlobe
            cities={cities}
            isSample={isSample}
            loading={status === 'loading'}
            error={posts.length === 0 ? error : null}
            onRetry={() => void load('loading')}
            paused={sheetCovered}
            reduceMotion={reduceMotion}
            onOpenPost={openTile}
            onShowGrid={() => setView('grid')}
            onOpenMap={(cityId) => {
              setMapCity(cities.find((city) => city.id === cityId) ?? null);
              setView('map');
            }}
          />
          ) : (
          <CommunityMap
            cities={cities}
            isSample={isSample}
            places={places}
            startCity={mapCity}
            top={headerHeight}
            paused={sheetCovered}
            reduceMotion={reduceMotion}
            onOpenPost={openTile}
            onShowGrid={() => setView('grid')}
            onShowGlobe={backToGlobe}
          />
          )}
        </>
      ) : null}
      <View style={[styles.header, { paddingTop: insets.top + 22 }, onGlobe && styles.headerOnGlobe]}
        pointerEvents="box-none"
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
      >
        <View style={styles.headerText} pointerEvents="none">
          <Text style={[styles.kicker, onGlobe && { color: GLOBE_INK }]} accessibilityRole="header">
            COMMUNITY
          </Text>
          <Text style={[styles.headerSub, onGlobe && { color: GLOBE_INK }]}>360° Creators & Stories</Text>
        </View>
        <Pressable
          onPress={view === 'globe' ? () => setView('grid') : view === 'map' ? backToGlobe : showGlobe}
          style={({ pressed }) => [styles.viewButton, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel={view === 'globe' ? 'Show the grid' : 'Show the globe'}
        >
          <Ionicons name={view === 'globe' ? 'grid-outline' : 'earth'} size={24} color={onGlobe ? GLOBE_INK : colors.accent} />
        </Pressable>
        {isGuest ? (
          <Pressable
            onPress={onSignIn}
            style={({ pressed }) => [styles.signInPill, onGlobe && { backgroundColor: GLOBE_INK }, pressed && { opacity: 0.75 }]}
            accessibilityRole="button"
            accessibilityLabel="Sign in"
          >
            <Text style={styles.signInText}>Sign In</Text>
          </Pressable>
        ) : (
          <Pressable onPress={onOpenProfile} accessibilityRole="button" accessibilityLabel="Open profile">
            <Avatar user={user} size={44} />
          </Pressable>
        )}
      </View>

      {onGlobe ? null : (
      <FlatList
        data={visiblePosts}
        keyExtractor={(post) => post.id}
        numColumns={GRID_COLUMNS}
        columnWrapperStyle={styles.row}
        contentContainerStyle={[styles.list, { paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 24 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={5}
        removeClippedSubviews
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (status === 'idle' && !error && !reachedEndRef.current && posts.length > 0) void load('more', posts.length);
        }}
        refreshControl={
          <RefreshControl
            refreshing={status === 'refreshing'}
            onRefresh={() => void load('refreshing')}
            colors={[colors.accentInk]}
            progressBackgroundColor={colors.accent}
            tintColor={colors.accent}
          />
        }
        ListHeaderComponent={
          <View style={styles.filters}>
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={colors.textSecondary} />
              <TextInput
                value={search}
                onChangeText={(text) => {
                  setSearch(text);
                  if (!text) setQuery('');
                }}
                onSubmitEditing={() => setQuery(search.trim())}
                returnKeyType="search"
                autoCorrect={false}
                placeholder="Search places, people or #tags"
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel="Search the community"
                style={styles.searchInput}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[{ id: undefined, label: 'All' }, ...COMMUNITY_CATEGORIES].map((c) => {
                const selected = c.id === category;
                return (
                  <Pressable
                    key={c.label}
                    onPress={() => setCategory(c.id)}
                    style={[styles.chip, selected && styles.chipSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && { color: colors.accent }]}>{c.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          status === 'loading' ? (
            <ActivityIndicator size="large" color={colors.accent} style={styles.spinner} />
          ) : error ? undefined : (
            <View style={styles.message}>
              <Text style={styles.messageTitle}>{query || category ? 'Nothing found' : 'No posts yet'}</Text>
              <Text style={styles.messageBody}>
                {query || category
                  ? 'Try another category or search.'
                  : 'Open a 360° in your Library menu and choose Publish to Community.'}
              </Text>
              <PillButton label="Open Library" variant="secondary" onPress={onOpenLibrary} style={styles.cta} />
            </View>
          )
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {status === 'more' ? <ActivityIndicator color={colors.accent} /> : null}
            {error ? (
              <View style={styles.message}>
                <Text style={styles.messageBody}>{error}</Text>
                <PillButton
                  label="Try again"
                  variant="secondary"
                  onPress={() => void load(posts.length ? 'more' : 'loading', posts.length)}
                  style={styles.cta}
                />
              </View>
            ) : null}
            {hiddenCount > 0 && status === 'idle' ? (
              <Pressable
                onPress={() => updateHidden({ users: [], posts: [] })}
                style={styles.unhide}
                accessibilityRole="button"
              >
                <Text style={styles.unhideText}>Show blocked people and reported posts again</Text>
              </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <CommunityGridTile
            post={item}
            width={tileWidth}
            height={tileHeight}
            moving={!reduceMotion && openPost === null}
            onPress={openTile}
          />
        )}
      />
      )}

      <Modal visible={openPost !== null} animationType="fade" transparent onRequestClose={() => setOpenPostId(null)}>
        <View style={[styles.postBackdrop, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.postBar}>
            <Pressable
              onPress={() => setOpenPostId(null)}
              style={({ pressed }) => [styles.closeButton, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityLabel={`Back to the ${view}`}
            >
              <Ionicons name="close" size={26} color={colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.postScroll} showsVerticalScrollIndicator={false}>
            {openPost ? (
              <CommunityPostCard
                post={openPost}
                onOpen={(post) => {
                  setOpenPostId(null);
                  onOpenPost(post);
                }}
                onLike={(post) => void handleLike(post)}
                onComments={setCommentsFor}
                onShare={handleShare}
                onMenu={handleMenu}
              />
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <CommentsSheet
        post={commentsFor}
        canComment={!isGuest}
        blockedUsers={hidden.users}
        onSignIn={() => {
          setCommentsFor(null);
          onSignIn();
        }}
        onAdded={(id) => updatePost(id, (p) => ({ ...p, comments_count: p.comments_count + 1 }))}
        onReport={handleCommentReport}
        onClose={() => setCommentsFor(null)}
      />
    </View>
  );
}

const GRID_COLUMNS = 3;
const GRID_GAP = 2;
/** Enough to fill the planet without loading the whole feed. */
const GLOBE_MAX_POSTS = 200;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SCREEN_PADDING - 4,
    paddingBottom: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  headerOnGlobe: { borderBottomWidth: 0 },
  headerText: { flex: 1, gap: 4 },
  viewButton: { width: 48, height: 48, marginRight: 4, alignItems: 'center', justifyContent: 'center' },
  kicker: { color: colors.textPrimary, fontSize: 24, fontWeight: '700', letterSpacing: 1.6 },
  headerSub: { color: colors.textSecondary, fontFamily: displayFont, fontSize: 16 },
  signInPill: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: accentAlpha(0.12),
    borderWidth: 1,
    borderColor: accentAlpha(0.4),
    alignItems: 'center',
    justifyContent: 'center',
  },
  signInText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
  list: { flexGrow: 1, gap: GRID_GAP },
  row: { gap: GRID_GAP },
  filters: { paddingTop: 16, paddingBottom: 14 - GRID_GAP, paddingHorizontal: SCREEN_PADDING - 8, gap: 12 },
  postBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.88)', paddingHorizontal: SCREEN_PADDING - 8 },
  postBar: { flexDirection: 'row', justifyContent: 'flex-end' },
  closeButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  postScroll: { flexGrow: 1, justifyContent: 'center', paddingVertical: 12 },
  searchBox: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  searchInput: { flex: 1, height: 48, paddingVertical: 0, color: colors.textPrimary, fontSize: 15.5 },
  chips: { gap: 8 },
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
  spinner: { marginTop: 72 },
  message: { alignItems: 'center', gap: 10, paddingVertical: 32, paddingHorizontal: 20 },
  messageTitle: { color: colors.textPrimary, fontFamily: displayFont, fontSize: 24 },
  messageBody: { color: colors.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  cta: { marginTop: 8, alignSelf: 'stretch' },
  footer: { gap: 8, paddingTop: 12, paddingHorizontal: SCREEN_PADDING - 8 },
  unhide: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  unhideText: { color: colors.textSecondary, fontSize: 14, textDecorationLine: 'underline' },
});
