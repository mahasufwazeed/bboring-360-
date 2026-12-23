import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { CitySheet } from './CitySheet';
import { COMMUNITY_GLOBE_HTML } from './communityGlobeHtml';
import { PillButton } from './ui';
import { postImageUrl, type CommunityPost } from '../services/community';
import type { GlobeCity } from '../services/globePlaces';
import { colors, displayFont, radii, TAB_BAR_HEIGHT } from '../theme';

/** Sky behind the planet, and the ink that is readable on it. */
export const GLOBE_SKY = '#5FC8F5';
export const GLOBE_INK = '#07422A';

/** The page is built in, so it is ready in a second or two; past this, something is wrong. */
const READY_TIMEOUT_MS = 15000;
const STILL_FADE_MS = 250;
/** Half the width of globe-still.webp in planet radii (REACH in mobile/globe/build.mjs). */
const STILL_REACH = 1.25;

/** Width of the still picture that puts its planet exactly where the page draws its own (main.js). */
function stillSize(width: number, height: number): number {
  const distance = 7.3 * Math.max(1, (0.62 * height) / width);
  const radius = ((height / 2) * (1 / Math.sqrt(distance ** 2 - 1))) / Math.tan((14 * Math.PI) / 180);
  return radius * 2 * STILL_REACH;
}

/** The sky and planet as a picture, at once: the live globe needs a second or two to start. */
function GlobeStill({ hidden }: { hidden: boolean }) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [size, setSize] = useState(0);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!hidden) return;
    const fade = Animated.timing(opacity, { toValue: 0, duration: STILL_FADE_MS, useNativeDriver: true });
    fade.start(({ finished }) => finished && setGone(true));
    return () => fade.stop();
  }, [hidden, opacity]);

  if (gone) return null;
  return (
    <Animated.View
      style={[styles.still, { opacity }]}
      pointerEvents="none"
      onLayout={({ nativeEvent: { layout } }) => setSize(stillSize(layout.width, layout.height))}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg style={styles.stillSky} width="100%" height="100%">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={GLOBE_SKY} />
            <Stop offset="0.62" stopColor="#BDEBFF" />
            <Stop offset="1" stopColor="#E9F9FF" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#sky)" />
      </Svg>
      {size > 0 ? (
        <Image source={require('../../assets/globe-still.webp')} style={{ width: size, height: size }} fadeDuration={0} />
      ) : null}
    </Animated.View>
  );
}

interface CommunityGlobeProps {
  cities: GlobeCity[];
  isSample: boolean;
  loading: boolean;
  /** Why the posts could not be loaded, if they could not. */
  error: string | null;
  onRetry: () => void;
  /** True while something covers the globe: it then stops drawing, to save battery. */
  paused: boolean;
  reduceMotion: boolean;
  onOpenPost: (post: CommunityPost) => void;
  onShowGrid: () => void;
  /** Show the street map, at a city if one is given. */
  onOpenMap: (cityId: string | null) => void;
}

/** The community as a toy planet: spin it, tap a city, see its posts. The page is built in mobile/globe. */
export function CommunityGlobe({
  cities,
  isSample,
  loading,
  error,
  onRetry,
  paused,
  reduceMotion,
  onOpenPost,
  onShowGrid,
  onOpenMap,
}: CommunityGlobeProps) {
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView<object>>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openCityId, setOpenCityId] = useState<string | null>(null);

  const openCity = cities.find((city) => city.id === openCityId) ?? null;

  // Only what the page draws: a like must not make every pin load its picture again.
  const pins = JSON.stringify(
    cities.map(({ id, name, lat, lon, posts: own }) => ({
      id,
      name,
      lat,
      lon,
      count: own.length,
      photo: own[0].thumbnail_url || postImageUrl(own[0]),
    }))
  );

  const run = useCallback((call: string) => webViewRef.current?.injectJavaScript(`window.__globe.${call}; true;`), []);

  useEffect(() => {
    if (ready) run(`setCities(${pins})`);
  }, [ready, pins, run]);
  useEffect(() => {
    if (ready) run(`setReduceMotion(${reduceMotion})`);
  }, [ready, reduceMotion, run]);
  useEffect(() => {
    if (ready) run(`setPaused(${paused})`);
  }, [ready, paused, run]);

  useEffect(() => {
    if (ready || failed) return;
    const timer = setTimeout(() => setFailed(true), READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, failed, attempt]);

  const closeCity = useCallback(() => {
    setOpenCityId(null);
    run('closeCity()');
  }, [run]);

  // Android back closes the city first.
  const cityIsOpen = openCity !== null;
  useEffect(() => {
    if (!cityIsOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeCity();
      return true;
    });
    return () => sub.remove();
  }, [cityIsOpen, closeCity]);

  const handleMessage = (event: WebViewMessageEvent) => {
    let message: { type?: string; id?: string };
    try {
      message = JSON.parse(event.nativeEvent.data) as { type?: string; id?: string };
    } catch {
      return;
    }
    if (message.type === 'ready') setReady(true);
    else if (message.type === 'city' && message.id) setOpenCityId(message.id);
    else if (message.type === 'error') setFailed(true);
  };

  const restart = () => {
    setReady(false);
    setFailed(false);
    setOpenCityId(null);
    setAttempt((n) => n + 1);
  };

  const bottom = TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 16;

  if (failed) {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.title}>The globe could not open</Text>
        <Text style={styles.body}>You can still see every post in the grid.</Text>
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
        source={{ html: COMMUNITY_GLOBE_HTML, baseUrl: 'https://localhost/' }}
        style={styles.web}
        originWhitelist={['*']}
        javaScriptEnabled
        bounces={false}
        scrollEnabled={false}
        overScrollMode="never"
        onMessage={handleMessage}
        onError={() => setFailed(true)}
        onRenderProcessGone={() => setFailed(true)}
        onContentProcessDidTerminate={restart}
      />
      <GlobeStill key={`still-${attempt}`} hidden={ready} />

      {openCity ? (
        <CitySheet
          city={openCity}
          isSample={isSample}
          bottom={bottom}
          moving={!reduceMotion && !paused}
          onClose={closeCity}
          onOpenPost={onOpenPost}
          onOpenMap={() => onOpenMap(openCity.id)}
        />
      ) : (
        <View style={[styles.hint, { bottom }]} pointerEvents="box-none">
          {!ready || loading ? (
            <ActivityIndicator color={GLOBE_INK} />
          ) : error ? (
            <>
              <Text style={styles.hintText}>{error}</Text>
              <PillButton label="Try again" onPress={onRetry} style={styles.cta} />
            </>
          ) : cities.length === 0 ? (
            <>
              <Text style={styles.hintText}>No posts on the globe yet</Text>
              <Text style={styles.hintSub}>Posts appear here when their place names a city.</Text>
            </>
          ) : (
            <>
              <Text style={styles.hintText}>Spin the globe and tap a city</Text>
              {isSample ? <Text style={styles.hintSub}>Sample cities, for testing</Text> : null}
            </>
          )}
          {ready && !loading && !error ? (
            <Pressable
              onPress={() => onOpenMap(null)}
              style={({ pressed }) => [styles.mapButton, pressed && { opacity: 0.75 }]}
              accessibilityRole="button"
            >
              <Ionicons name="map-outline" size={18} color={colors.accent} />
              <Text style={styles.mapButtonText}>Open the map</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: GLOBE_SKY },
  web: { flex: 1, backgroundColor: GLOBE_SKY },
  still: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  stillSky: { position: 'absolute', top: 0, left: 0 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 10 },
  title: { color: GLOBE_INK, fontFamily: displayFont, fontSize: 24, textAlign: 'center' },
  body: { color: GLOBE_INK, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  cta: { marginTop: 8, alignSelf: 'stretch' },
  hint: { position: 'absolute', left: 32, right: 32, alignItems: 'center', gap: 2 },
  hintText: { color: GLOBE_INK, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  hintSub: { color: GLOBE_INK, fontSize: 13, textAlign: 'center' },
  mapButton: {
    minHeight: 48,
    marginTop: 8,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.pill,
    backgroundColor: GLOBE_INK,
  },
  mapButtonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
