import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { CitySheet, PlaceSheet } from './CitySheet';
import { GLOBE_INK, GLOBE_SKY } from './CommunityGlobe';
import { COMMUNITY_MAP_HTML } from './communityMapHtml';
import { PillButton } from './ui';
import type { CommunityPost } from '../services/community';
import { usePlaceSearch, type FoundPlace } from '../services/geocoding';
import { nearestCities, normalize, searchCities, type GlobeCity, type LatLon, type NearbyCity } from '../services/globePlaces';
import { currentPosition } from '../services/placeFromLocation';
import { colors, radii, TAB_BAR_HEIGHT } from '../theme';

const PAGE_URL = 'https://localhost/';
const CITY_ZOOM = 10;
const SPOT_ZOOM = 15;
const MAX_RESULTS = 6;
const READY_TIMEOUT_MS = 15000;
const SEARCH_HEIGHT = 48;
const ZOOM_BUTTON = 56; // bigger than a fingertip

type Message = { type?: string; id?: string; in?: boolean; out?: boolean };

/** One line under the search box. */
interface Result extends LatLon {
  id: string;
  name: string;
  detail: string;
  zoom: number;
  /** Set when it has posts. */
  withPosts?: GlobeCity;
}

interface CommunityMapProps {
  /** The posts by city, for searching. */
  cities: GlobeCity[];
  /** The posts where they were taken, or at their city when that is not known. */
  places: GlobeCity[];
  isSample: boolean;
  /** City to open at the start, when coming from its sheet on the globe. */
  startCity: GlobeCity | null;
  /** Height of the app's title, which lies over the map. */
  top: number;
  /** True while something covers the map: the photos in the sheet then stop moving. */
  paused: boolean;
  reduceMotion: boolean;
  onOpenPost: (post: CommunityPost) => void;
  onShowGrid: () => void;
  onShowGlobe: () => void;
}

/** The community on a real map, from the whole globe down to streets. The page is built in mobile/globe (map.js). */
export function CommunityMap({
  cities,
  places,
  isSample,
  startCity,
  top,
  paused,
  reduceMotion,
  onOpenPost,
  onShowGrid,
  onShowGlobe,
}: CommunityMapProps) {
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openCityId, setOpenCityId] = useState<string | null>(startCity?.id ?? null);
  const [nearby, setNearby] = useState<{ title: string; closest: NearbyCity[] } | null>(null);
  const [locating, setLocating] = useState(false);
  /** Which zoom buttons can do something: neither can go past its end. */
  const [canZoom, setCanZoom] = useState({ in: true, out: false });
  const [notice, setNotice] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [searching, setSearching] = useState(false);

  const openCity = [...places, ...cities].find((city) => city.id === openCityId) ?? null;
  const online = usePlaceSearch(text, searching);
  const found = searching ? mergeResults(text, places, cities, online.result) : [];
  const nothingFound = searching && text.trim().length > 2 && found.length === 0 && !online.busy;

  const run = useCallback((call: string) => webViewRef.current?.injectJavaScript(`window.__map.${call}; true;`), []);
  const goTo = useCallback(
    (place: { lat: number; lon: number }, zoom = CITY_ZOOM) => run(`goTo(${JSON.stringify({ lat: place.lat, lon: place.lon, zoom })})`),
    [run]
  );

  const markers = JSON.stringify(
    places.map(({ id, name, lat, lon, town, posts }) => ({
      id,
      name,
      lat,
      lon,
      exact: Boolean(town),
      count: posts.length,
      people: town ? peopleOf(posts) : [],
    }))
  );
  useEffect(() => {
    if (ready) run(`setCities(${markers})`);
  }, [ready, markers, run]);
  useEffect(() => {
    if (ready) run(`setTop(${top + SEARCH_HEIGHT + 16})`);
  }, [ready, top, run]);

  useEffect(() => {
    if (ready) run(`setStill(${reduceMotion || paused})`);
  }, [ready, reduceMotion, paused, run]);
  const selected = openCity ? JSON.stringify({ lat: openCity.lat, lon: openCity.lon }) : 'null';
  useEffect(() => {
    if (ready) run(`setSelected(${selected})`);
  }, [ready, selected, run]);

  // Coming from a city on the globe: fly there once.
  const startRef = useRef(startCity);
  useEffect(() => {
    if (!ready || !startRef.current) return;
    goTo(startRef.current);
    startRef.current = null;
  }, [ready, goTo]);

  useEffect(() => {
    if (ready || failed) return;
    const timer = setTimeout(() => setFailed(true), READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, failed, attempt]);

  const showCity = (city: GlobeCity) => {
    setNearby(null);
    setOpenCityId(city.id);
    goTo(city, city.town ? SPOT_ZOOM : CITY_ZOOM);
  };

  const showPlace = (place: Result) => {
    Keyboard.dismiss();
    setSearching(false);
    setText(place.name);
    setNotice(null);
    if (place.withPosts) {
      run('setFound(null)');
      showCity(place.withPosts);
      return;
    }
    // Nothing there yet: mark the place and offer the closest 360°s.
    setOpenCityId(null);
    goTo(place, place.zoom);
    run(`setFound(${JSON.stringify({ lat: place.lat, lon: place.lon })})`);
    setNearby({ title: place.name, closest: nearestCities(places, place) });
  };

  // The position is only used here on the phone: to draw the dot and sort the cities.
  const locate = async () => {
    Keyboard.dismiss();
    setSearching(false);
    setText('');
    setNotice(null);
    setOpenCityId(null);
    setNearby(null);
    run('setFound(null)');
    setLocating(true);
    try {
      const me = await currentPosition();
      run(`setMe(${JSON.stringify(me)})`);
      goTo(me, 11);
      setNearby({ title: 'Near you', closest: nearestCities(places, me) });
    } catch {
      setNotice("Couldn't find where you are. Check that location is on, or search for a city.");
    } finally {
      setLocating(false);
    }
  };

  const zoomBy = (way: 1 | -1) => {
    Keyboard.dismiss();
    setSearching(false);
    setNotice(null);
    if (way < 0) closeSheet();
    run(`zoomBy(${way})`);
  };

  const closeSheet = useCallback(() => {
    setOpenCityId(null);
    setNearby(null);
    run('setFound(null)');
  }, [run]);

  // Android back closes the search, then the sheet, then goes back to the globe.
  const sheetOpen = openCity !== null || nearby !== null;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (searching) {
        Keyboard.dismiss();
        setSearching(false);
      } else if (sheetOpen) closeSheet();
      else onShowGlobe();
      return true;
    });
    return () => sub.remove();
  }, [searching, sheetOpen, closeSheet, onShowGlobe]);

  const handleMessage = (event: WebViewMessageEvent) => {
    let message: Message;
    try {
      message = JSON.parse(event.nativeEvent.data) as Message;
    } catch {
      return;
    }
    const city = message.type === 'city' ? places.find((c) => c.id === message.id) : undefined;
    if (message.type === 'post') {
      const post = places.flatMap((place) => place.posts).find((p) => p.id === message.id);
      if (post) onOpenPost(post);
      return;
    }
    if (message.type === 'ready') setReady(true);
    else if (message.type === 'zoom') setCanZoom({ in: message.in === true, out: message.out === true });
    else if (message.type === 'offline') setOffline(true);
    else if (message.type === 'online') setOffline(false);
    else if (message.type === 'error') setFailed(true);
    else if (city) {
      Keyboard.dismiss();
      setSearching(false);
      setNotice(null);
      showCity(city);
    }
  };

  const restart = () => {
    startRef.current = openCity ?? null;
    setReady(false);
    setCanZoom({ in: true, out: false });
    setFailed(false);
    setOffline(false);
    setAttempt((n) => n + 1);
  };

  const bottom = TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 16;

  if (failed) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.message}>The map could not open</Text>
        <PillButton label="Try again" onPress={restart} style={styles.cta} />
        <PillButton label="Show the grid" variant="secondary" onPress={onShowGrid} style={styles.cta} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <WebView<object>
        key={attempt}
        ref={webViewRef}
        source={{ html: COMMUNITY_MAP_HTML, baseUrl: PAGE_URL }}
        style={styles.web}
        originWhitelist={['*']}
        javaScriptEnabled
        setSupportMultipleWindows={false}
        bounces={false}
        scrollEnabled={false}
        overScrollMode="never"
        // The map credits are links: open them in the browser, not over the map.
        onShouldStartLoadWithRequest={({ url }) => {
          if (url.startsWith(PAGE_URL) || url.startsWith('about:')) return true;
          if (url.startsWith('https://')) void Linking.openURL(url);
          return false;
        }}
        onMessage={handleMessage}
        onError={() => setFailed(true)}
        onRenderProcessGone={() => setFailed(true)}
        onContentProcessDidTerminate={restart}
      />

      {/* One solid block: a tap between or beside the signs does not reach the map. */}
      {ready ? (
        <View style={[styles.zoom, { top: top + SEARCH_HEIGHT + 8 }]}>
          <Pressable
            onPress={() => zoomBy(1)}
            disabled={!canZoom.in}
            style={({ pressed }) => [styles.zoomButton, pressed && { backgroundColor: colors.elevated }]}
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
          >
            <Ionicons name="add" size={28} color={colors.accent} style={!canZoom.in && { opacity: 0.35 }} />
          </Pressable>
          <View style={styles.zoomLine} />
          <Pressable
            onPress={() => zoomBy(-1)}
            disabled={!canZoom.out}
            style={({ pressed }) => [styles.zoomButton, pressed && { backgroundColor: colors.elevated }]}
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
          >
            <Ionicons name="remove" size={28} color={colors.accent} style={!canZoom.out && { opacity: 0.35 }} />
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.search, { top }]} pointerEvents="box-none">
        <View style={styles.searchRow}>
          <View style={styles.box}>
            <Ionicons name="search" size={18} color={colors.textSecondary} />
            <TextInput
              value={text}
              onChangeText={(value) => {
                setText(value);
                setSearching(true);
              }}
              onFocus={() => setSearching(true)}
              onSubmitEditing={() => found[0] && showPlace(found[0])}
              placeholder="Search any place"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="Search any place"
            />
            {online.busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : null}
            {text ? (
              <Pressable
                onPress={() => {
                  setText('');
                  setNotice(null);
                  closeSheet();
                }}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Clear the search"
              >
                <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => void locate()}
            disabled={!ready || locating}
            style={({ pressed }) => [styles.locate, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel="360°s near me"
          >
            {locating ? <ActivityIndicator color={colors.accent} /> : <Ionicons name="locate" size={22} color={colors.accent} />}
          </Pressable>
        </View>
        {found.length > 0 || nothingFound ? (
          <View style={styles.results}>
            {found.map((place) => (
              <Pressable
                key={place.id}
                onPress={() => showPlace(place)}
                style={({ pressed }) => [styles.result, pressed && { opacity: 0.7 }]}
                accessibilityRole="button"
              >
                <View style={styles.resultPlace}>
                  <Text style={styles.resultText} numberOfLines={1}>
                    {place.name}
                  </Text>
                  {place.detail ? (
                    <Text style={styles.resultDetail} numberOfLines={1}>
                      {place.detail}
                    </Text>
                  ) : null}
                </View>
                {place.withPosts ? <Text style={styles.resultPosts}>{countLabel(place.withPosts.posts.length)}</Text> : null}
              </Pressable>
            ))}
            {nothingFound ? (
              <Text style={styles.noResult}>
                {online.failed ? 'Place search needs the internet. Try again in a moment.' : 'No place with that name. Check the spelling, or add the city.'}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {openCity ? (
        <CitySheet
          city={openCity}
          isSample={isSample}
          bottom={bottom}
          moving={!reduceMotion && !paused}
          onClose={closeSheet}
          onOpenPost={onOpenPost}
        />
      ) : nearby ? (
        <PlaceSheet
          title={nearby.title}
          subtitle={nearby.closest.length === 0 ? 'No 360°s on the map yet' : isSample ? 'Closest 360°s (samples, for testing)' : 'Closest 360°s'}
          bottom={bottom}
          onClose={closeSheet}
        >
          {nearby.closest.map(({ city, km }) => (
            <Pressable
              key={city.id}
              onPress={() => {
                run('setFound(null)');
                showCity(city);
              }}
              style={({ pressed }) => [styles.near, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <Text style={[styles.resultText, styles.resultPlace]} numberOfLines={1}>
                {city.name}
              </Text>
              <Text style={styles.resultCount}>{`${distanceLabel(km)} · ${countLabel(city.posts.length)}`}</Text>
            </Pressable>
          ))}
        </PlaceSheet>
      ) : !ready || offline || notice || places.length === 0 ? (
        <View style={[styles.hint, { bottom }]} pointerEvents="box-none">
          {!ready ? (
            <ActivityIndicator color={GLOBE_INK} />
          ) : offline ? (
            <>
              <Text style={styles.hintText}>The map needs the internet</Text>
              <PillButton label="Try again" onPress={restart} style={styles.cta} />
            </>
          ) : (
            <Text style={styles.hintText}>{notice ?? 'No posts on the map yet'}</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Who posted at a place, newest first, each with their newest post there. */
function peopleOf(posts: CommunityPost[]) {
  const people = new Map<string, { id: string; name: string; avatar: string | null; postId: string }>();
  for (const post of posts) {
    if (people.has(post.user_id)) continue;
    people.set(post.user_id, { id: post.user_id, name: post.user_name, avatar: post.user_avatar || null, postId: post.id });
  }
  return [...people.values()].slice(0, 3);
}

function countLabel(count: number): string {
  return `${count} ${count === 1 ? 'post' : 'posts'}`;
}

function distanceLabel(km: number): string {
  return km < 1 ? 'Under 1 km' : `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString('en')} km`;
}

/** Places with posts first, then cities the app knows, then what the phone's place lookup found. */
function mergeResults(text: string, places: GlobeCity[], cities: GlobeCity[], online: FoundPlace | null): Result[] {
  const typed = normalize(text);
  if (typed.length < 2) return [];
  const results: Result[] = [];
  for (const place of places) {
    if (place.town && ` ${normalize(`${place.name} ${place.town}`)}`.includes(` ${typed}`)) {
      results.push({ ...place, detail: place.town, zoom: SPOT_ZOOM, withPosts: place });
    }
  }
  for (const city of cities) {
    if (normalize(city.name).startsWith(typed)) results.push({ ...city, detail: '', zoom: CITY_ZOOM, withPosts: city });
  }
  for (const city of searchCities(text)) {
    const withPosts = cities.find((c) => c.id === city.id); // "madras" finds Chennai
    if (!results.some((r) => r.id === city.id)) results.push({ ...city, detail: '', zoom: CITY_ZOOM, withPosts });
  }
  // A name that is already listed is not repeated.
  const isListed = online !== null && results.some((r) => normalize(r.name) === normalize(online.name));
  const listed = results.sort((a, b) => Number(Boolean(b.withPosts)) - Number(Boolean(a.withPosts))).slice(0, MAX_RESULTS - 1);
  if (online && !isListed) listed.push({ ...online, id: 'found', detail: online.address, zoom: SPOT_ZOOM });
  return listed;
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: GLOBE_SKY },
  web: { flex: 1, backgroundColor: GLOBE_SKY },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 10 },
  message: { color: GLOBE_INK, fontSize: 20, fontWeight: '600', textAlign: 'center' },
  cta: { marginTop: 8, alignSelf: 'stretch' },
  search: { position: 'absolute', left: 14, right: 14, gap: 8 },
  searchRow: { flexDirection: 'row', gap: 8 },
  box: {
    flex: 1,
    height: SEARCH_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: SEARCH_HEIGHT / 2,
    backgroundColor: colors.canvas,
  },
  input: { flex: 1, color: colors.textPrimary, fontSize: 16, paddingVertical: 0 },
  locate: {
    width: SEARCH_HEIGHT,
    height: SEARCH_HEIGHT,
    borderRadius: SEARCH_HEIGHT / 2,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoom: { position: 'absolute', right: 14, width: ZOOM_BUTTON, borderRadius: ZOOM_BUTTON / 2, backgroundColor: colors.canvas, overflow: 'hidden' },
  zoomButton: { height: ZOOM_BUTTON, alignItems: 'center', justifyContent: 'center' },
  zoomLine: { height: 1, backgroundColor: colors.borderSubtle },
  results: { borderRadius: radii.lg, backgroundColor: colors.canvas, paddingVertical: 6 },
  result: { minHeight: 52, paddingHorizontal: 18, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 12 },
  resultPlace: { flex: 1 },
  resultDetail: { color: colors.textSecondary, fontSize: 13 },
  resultPosts: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  resultText: { color: colors.textPrimary, fontSize: 16 },
  resultCount: { color: colors.textSecondary, fontSize: 13 },
  noResult: { color: colors.textSecondary, fontSize: 14, paddingHorizontal: 18, paddingVertical: 12 },
  near: { minHeight: 48, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 12 },
  hint: { position: 'absolute', left: 24, right: 24, alignItems: 'center', gap: 2 },
  hintText: {
    color: colors.textPrimary,
    backgroundColor: colors.canvas,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    overflow: 'hidden',
  },
});
