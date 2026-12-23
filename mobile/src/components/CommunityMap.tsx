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
import { nearestCities, searchCities, type GlobeCity, type NamedPlace, type NearbyCity } from '../services/globePlaces';
import { currentPosition } from '../services/placeFromLocation';
import { colors, radii, TAB_BAR_HEIGHT } from '../theme';

const PAGE_URL = 'https://localhost/';
const CITY_ZOOM = 10;
const READY_TIMEOUT_MS = 15000;
const SEARCH_HEIGHT = 48;

type Message = { type?: string; id?: string };

interface CommunityMapProps {
  cities: GlobeCity[];
  isSample: boolean;
  /** City to open at the start, when coming from its sheet on the globe. */
  startCityId: string | null;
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
  isSample,
  startCityId,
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
  const [openCityId, setOpenCityId] = useState<string | null>(startCityId);
  const [nearby, setNearby] = useState<NearbyCity[] | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [searching, setSearching] = useState(false);

  const openCity = cities.find((city) => city.id === openCityId) ?? null;
  const found = searching ? searchCities(text) : [];
  const nothingFound = searching && text.trim().length > 2 && found.length === 0;

  const run = useCallback((call: string) => webViewRef.current?.injectJavaScript(`window.__map.${call}; true;`), []);
  const goTo = useCallback(
    (place: { lat: number; lon: number }, zoom = CITY_ZOOM) => run(`goTo(${JSON.stringify({ lat: place.lat, lon: place.lon, zoom })})`),
    [run]
  );

  const markers = JSON.stringify(cities.map(({ id, lat, lon, posts }) => ({ id, lat, lon, count: posts.length })));
  useEffect(() => {
    if (ready) run(`setCities(${markers})`);
  }, [ready, markers, run]);
  useEffect(() => {
    if (ready) run(`setTop(${top + SEARCH_HEIGHT + 16})`);
  }, [ready, top, run]);

  // Coming from a city on the globe: fly there once.
  const startRef = useRef(cities.find((city) => city.id === startCityId) ?? null);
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
    goTo(city);
  };

  const showPlace = (place: NamedPlace) => {
    Keyboard.dismiss();
    setSearching(false);
    setText(place.name);
    setNotice(null);
    const withPosts = cities.find((city) => city.id === place.id);
    if (withPosts) {
      showCity(withPosts);
      return;
    }
    setNearby(null);
    setOpenCityId(null);
    goTo(place);
    setNotice(`No 360°s in ${place.name} yet`);
  };

  // The position is only used here on the phone: to draw the dot and sort the cities.
  const locate = async () => {
    Keyboard.dismiss();
    setSearching(false);
    setText('');
    setNotice(null);
    setOpenCityId(null);
    setNearby(null);
    setLocating(true);
    try {
      const me = await currentPosition();
      run(`setMe(${JSON.stringify(me)})`);
      goTo(me, 9);
      setNearby(nearestCities(cities, me));
    } catch {
      setNotice("Couldn't find where you are. Check that location is on, or search for a city.");
    } finally {
      setLocating(false);
    }
  };

  const closeSheet = useCallback(() => {
    setOpenCityId(null);
    setNearby(null);
  }, []);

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
    const city = message.type === 'city' ? cities.find((c) => c.id === message.id) : undefined;
    if (message.type === 'ready') setReady(true);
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
    startRef.current = openCity;
    setReady(false);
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
              placeholder="Search for a city"
              placeholderTextColor={colors.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="Search for a city"
            />
            {text ? (
              <Pressable
                onPress={() => {
                  setText('');
                  setNotice(null);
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
                <Text style={styles.resultText}>{place.name}</Text>
                <Text style={styles.resultCount}>{countLabel(cities.find((city) => city.id === place.id)?.posts.length ?? 0)}</Text>
              </Pressable>
            ))}
            {nothingFound ? <Text style={styles.noResult}>No city with that name. Try a bigger city nearby.</Text> : null}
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
          title="Near you"
          subtitle={nearby.length === 0 ? 'No 360°s on the map yet' : isSample ? 'Sample cities, for testing' : 'Closest cities with 360°s'}
          bottom={bottom}
          onClose={closeSheet}
        >
          {nearby.map(({ city, km }) => (
            <Pressable
              key={city.id}
              onPress={() => showCity(city)}
              style={({ pressed }) => [styles.near, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <Text style={styles.resultText}>{city.name}</Text>
              <Text style={styles.resultCount}>{`${km < 5 ? 'Here' : `About ${km} km`} · ${countLabel(city.posts.length)}`}</Text>
            </Pressable>
          ))}
        </PlaceSheet>
      ) : !ready || offline || notice || cities.length === 0 ? (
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

function countLabel(count: number): string {
  return count === 0 ? 'No posts' : `${count} ${count === 1 ? 'post' : 'posts'}`;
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
  results: { borderRadius: radii.lg, backgroundColor: colors.canvas, paddingVertical: 6 },
  result: { minHeight: 48, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultText: { color: colors.textPrimary, fontSize: 16 },
  resultCount: { color: colors.textSecondary, fontSize: 13 },
  noResult: { color: colors.textSecondary, fontSize: 14, paddingHorizontal: 18, paddingVertical: 12 },
  near: { minHeight: 48, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
