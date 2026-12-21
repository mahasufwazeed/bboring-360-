import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  type LayoutChangeEvent,
  View,
} from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Wordmark } from './ui';
import { SCREEN_PADDING } from '../theme';

const INTRO = require('../../assets/video/intro.mp4');
/** The video's first frame, shown until the video itself draws. */
const INTRO_POSTER = require('../../assets/video/intro-poster.jpg');
/** The video's last frame without the logo. */
const INTRO_BACKGROUND = require('../../assets/video/intro-background.jpg');

/** Where the logo ends in the video, in video pixels. */
const VIDEO = { width: 1080, height: 2430, logoLeft: 188, logoWidth: 702, discCenterY: 1214.5 };
const VIDEO_MS = 4200;
/** A phone that cannot show the video by then gets the still logo instead. */
const FIRST_FRAME_TIMEOUT_MS = 2500;
const POSTER_TIMEOUT_MS = 600;
const STILL_LOGO_MS = 900;

/** Home's header: the logo is centred on a row as tall as the avatar. */
const HOME_LOGO_HEIGHT = 34;
const HOME_LOGO_TOP = 14 + (46 - HOME_LOGO_HEIGHT) / 2;

interface SplashOverlayProps {
  readyToDismiss: boolean;
  /** The logo glides into Home's header; otherwise the opening just fades. */
  landOnHome: boolean;
  /** The opening is on screen: the system splash can go. */
  onShown: () => void;
  /** The screen below must be there from now on. */
  onLeaving: () => void;
  onDismissed: () => void;
}

/** The opening animation. A tap skips it. */
export function SplashOverlay({ readyToDismiss, landOnHome, onShown, onLeaving, onDismissed }: SplashOverlayProps) {
  const insets = useSafeAreaInsets();
  const cover = useRef(new Animated.Value(1)).current;
  const logoOpacity = useRef(new Animated.Value(1)).current;
  const flight = useRef(new Animated.Value(0)).current;

  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const [logoWidth, setLogoWidth] = useState(0);
  /** 'still': the logo stands in the middle without the video. */
  const [stage, setStage] = useState<'loading' | 'video' | 'still'>('loading');
  const [shown, setShown] = useState(false);
  const [finished, setFinished] = useState<'no' | 'end' | 'skipped'>('no');
  const [leaving, setLeaving] = useState(false);

  const player = useVideoPlayer(INTRO, (p) => {
    p.loop = false;
    p.muted = true;
    p.keepScreenOnWhilePlaying = false;
  });

  const finish = useCallback((how: 'end' | 'skipped') => {
    setFinished((was) => (was === 'no' ? how : was));
  }, []);

  useEffect(() => {
    const ended = player.addListener('playToEnd', () => finish('end'));
    const failed = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') setStage('still');
    });
    return () => {
      ended.remove();
      failed.remove();
    };
  }, [finish, player]);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (alive && reduced) setStage('still');
      })
      .catch(() => {});
    const timer = setTimeout(() => setShown(true), POSTER_TIMEOUT_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  // Android draws nothing of the app while the system splash is up, so the video can only deliver its
  // first frame after the splash is gone. Never make the splash wait for the video.
  useEffect(() => {
    if (!shown) return;
    onShown();
    const timer = setTimeout(() => setStage((s) => (s === 'loading' ? 'still' : s)), FIRST_FRAME_TIMEOUT_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  useEffect(() => {
    if (stage === 'loading') return;
    setShown(true);
    if (stage === 'video') player.play();
    else player.pause();
    const timer = setTimeout(() => finish('end'), stage === 'video' ? VIDEO_MS + 1200 : STILL_LOGO_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  useEffect(() => {
    if (finished === 'no' || !readyToDismiss || leaving) return;
    if (finished === 'skipped') player.pause();
    setLeaving(true);
    onLeaving();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, readyToDismiss]);

  const flies = leaving && finished === 'end' && landOnHome;

  useEffect(() => {
    if (!leaving) return;
    const steps = flies
      ? [
          Animated.timing(flight, {
            toValue: 1,
            duration: 620,
            easing: Easing.bezier(0.5, 0, 0.15, 1),
            useNativeDriver: true,
          }),
          // Home shows once the logo is nearly in its place.
          Animated.timing(cover, {
            toValue: 0,
            delay: 400,
            duration: 360,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
        ]
      : [cover, logoOpacity].map((value) =>
          Animated.timing(value, {
            toValue: 0,
            duration: 360,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          })
        );
    const animation = Animated.parallel(steps);
    // Two frames for the screen below to draw first.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        animation.start(({ finished: done }) => {
          if (done) onDismissed();
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      animation.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);

  // The logo is laid out where Home has it, then moved and scaled to where the video leaves it.
  const homeTop = insets.top + HOME_LOGO_TOP;
  let logoTransform = null;
  if (area && logoWidth > 0) {
    const k = Math.max(area.width / VIDEO.width, area.height / VIDEO.height);
    const centerX = area.width / 2 + (VIDEO.logoLeft + VIDEO.logoWidth / 2 - VIDEO.width / 2) * k;
    const centerY = area.height / 2 + (VIDEO.discCenterY - VIDEO.height / 2) * k;
    const from = {
      x: centerX - (SCREEN_PADDING + logoWidth / 2),
      y: centerY - (homeTop + HOME_LOGO_HEIGHT / 2),
      scale: (VIDEO.logoWidth * k) / logoWidth,
    };
    const between = (start: number, end: number) =>
      flight.interpolate({ inputRange: [0, 1], outputRange: [start, end] });
    logoTransform = [
      { translateX: between(from.x, 0) },
      { translateY: between(from.y, 0) },
      { scale: between(from.scale, 1) },
    ];
  }
  // The video's last frame is the background with this logo, so the two can change places unseen.
  const showLogo = logoTransform !== null && (stage === 'still' || (leaving && finished === 'end'));

  return (
    <View
      style={styles.overlay}
      pointerEvents={leaving ? 'none' : 'auto'}
      onLayout={(e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        setArea({ width, height });
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: cover }]}>
        <Image source={INTRO_BACKGROUND} style={styles.fill} resizeMode="cover" fadeDuration={0} />
        {/* Gone before the fade: on Android a fading video view lets black through, not the screen below. */}
        {stage !== 'still' && !leaving ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Image
              source={INTRO_POSTER}
              style={[StyleSheet.absoluteFill, styles.fill]}
              resizeMode="cover"
              fadeDuration={0}
              onLoadEnd={() => setShown(true)}
            />
            <VideoView
              player={player}
              style={[StyleSheet.absoluteFill, styles.fill]}
              contentFit="cover"
              nativeControls={false}
              playsInline
              surfaceType="textureView"
              useExoShutter={false}
              onFirstFrameRender={() => setStage((s) => (s === 'loading' ? 'video' : s))}
            />
          </View>
        ) : null}
      </Animated.View>

      <Animated.View
        style={[
          styles.logo,
          { top: homeTop, opacity: showLogo ? logoOpacity : 0 },
          logoTransform ? { transform: logoTransform } : null,
        ]}
        onLayout={(e: LayoutChangeEvent) => setLogoWidth(e.nativeEvent.layout.width)}
        pointerEvents="none"
      >
        <Wordmark height={HOME_LOGO_HEIGHT} />
      </Animated.View>

      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => finish('skipped')}
        accessibilityRole="button"
        accessibilityLabel="Skip the opening animation"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 100 },
  fill: { width: '100%', height: '100%' },
  logo: { position: 'absolute', left: SCREEN_PADDING },
});
