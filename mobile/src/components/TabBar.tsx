import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accentAlpha, colors, DOCK_GAP, DOCK_HEIGHT } from '../theme';

export type TabKey = 'home' | 'explore' | 'library' | 'settings';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Left to right. The camera is not a tab: it starts a new capture. */
const ITEMS: { key: TabKey | 'capture'; label: string; icon: IconName }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline' },
  { key: 'explore', label: 'Explore', icon: 'compass-outline' },
  { key: 'capture', label: 'New capture', icon: 'camera' },
  { key: 'library', label: 'Library', icon: 'images-outline' },
  { key: 'settings', label: 'Settings', icon: 'settings-outline' },
];

const DOCK_PADDING = 9;
const CAMERA_SIZE = 44;
const FADE_MS = 160;

// Android can blur what is behind a view only from version 12 (API 31). Older phones get a nearly
// solid dock instead, so icons never sit on top of readable content.
const CAN_BLUR = Platform.OS !== 'android' || Number(Platform.Version) >= 31;

/** A tab's icon. The lighter pill behind it fades in and out; nothing changes size or place. */
function TabItem({ tab, selected, reduceMotion }: { tab: (typeof ITEMS)[number]; selected: boolean; reduceMotion: boolean }) {
  const [highlight] = useState(() => new Animated.Value(selected ? 1 : 0));

  useEffect(() => {
    const fade = Animated.timing(highlight, {
      toValue: selected ? 1 : 0,
      duration: reduceMotion ? 0 : FADE_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [highlight, reduceMotion, selected]);

  // The plain icon fades out as the selected one fades in, so the two never stack. Filled white
  // icons on the light pill turned the compass into a white dot and the gear into a blob
  // (user's phone, 21 Dec 2026): the selected tab keeps the outline shape, in lime.
  const plain = highlight.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <View style={styles.tab}>
      <Animated.View style={[styles.face, { opacity: plain }]}>
        <Ionicons name={tab.icon} size={25} color={colors.textPrimary} />
      </Animated.View>
      <Animated.View style={[styles.face, styles.highlight, { opacity: highlight }]}>
        <Ionicons name={tab.icon} size={25} color={colors.accent} />
      </Animated.View>
    </View>
  );
}

/**
 * Floating dark glass pill: four icon tabs with a lime-ringed camera button in the middle. Every
 * button keeps its place; only the lighter pill fades from the old tab to the new one. Screen
 * readers still hear each tab's name.
 */
export function TabBar({
  active,
  onSelect,
  onCapture,
  captureDisabled,
  blurTarget,
}: {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
  onCapture: () => void;
  captureDisabled: boolean;
  blurTarget: React.RefObject<React.ComponentRef<typeof View> | null>;
}) {
  const insets = useSafeAreaInsets();
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => {});
  }, []);

  return (
    <View style={[styles.wrap, { bottom: Math.max(insets.bottom, 8) + DOCK_GAP }]} pointerEvents="box-none">
      <View style={styles.dock} accessibilityRole="tablist">
        <BlurView
          style={StyleSheet.absoluteFill}
          blurTarget={blurTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={55}
          tint="dark"
        />
        <View style={[StyleSheet.absoluteFill, CAN_BLUR ? styles.glass : styles.solid]} />
        <View style={styles.rim} pointerEvents="none" />
        <View style={styles.row}>
          {ITEMS.map((tab) => {
            const isCamera = tab.key === 'capture';
            const selected = tab.key === active;
            return (
              <Pressable
                key={tab.key}
                onPress={() => (tab.key === 'capture' ? onCapture() : onSelect(tab.key))}
                disabled={isCamera && captureDisabled}
                style={({ pressed }) => [styles.item, (pressed || (isCamera && captureDisabled)) && styles.pressed]}
                accessibilityRole={isCamera ? 'button' : 'tab'}
                accessibilityState={isCamera ? { disabled: captureDisabled } : { selected }}
                accessibilityLabel={tab.label}
              >
                {isCamera ? (
                  <View style={styles.camera}>
                    <Ionicons name="camera" size={23} color={colors.textPrimary} />
                  </View>
                ) : (
                  <TabItem tab={tab} selected={selected} reduceMotion={reduceMotion} />
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const RADIUS = DOCK_HEIGHT / 2;

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 18, right: 18, alignItems: 'center' },
  dock: {
    width: '100%',
    maxWidth: 420,
    height: DOCK_HEIGHT,
    borderRadius: RADIUS,
    overflow: 'hidden',
    // Drawn outside the shape only, so it does not darken the glass like `elevation` would.
    boxShadow: '0 12px 28px rgba(2, 18, 11, 0.45)',
  },
  /** Dark enough that the icons stay readable over a white photo. */
  glass: { backgroundColor: 'rgba(22, 23, 26, 0.78)' },
  solid: { backgroundColor: 'rgba(24, 25, 28, 0.97)' },
  /** Faint light edge of the glass, with a soft glare on its top left corner. */
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    boxShadow: 'inset 9px 7px 14px rgba(255, 255, 255, 0.06)',
  },
  row: { flex: 1, flexDirection: 'row', paddingHorizontal: DOCK_PADDING },
  camera: {
    width: CAMERA_SIZE,
    height: CAMERA_SIZE,
    borderRadius: CAMERA_SIZE / 2,
    borderWidth: 3.5,
    borderColor: colors.accent,
    backgroundColor: 'rgba(16, 17, 20, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 0 12px ${accentAlpha(0.35)}`,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tab: { width: '100%', maxWidth: 66, height: 46 },
  face: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  highlight: { borderRadius: 23, backgroundColor: accentAlpha(0.16) },
  pressed: { opacity: 0.6 },
});
