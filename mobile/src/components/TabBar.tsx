import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accentAlpha, colors, DOCK_GAP, DOCK_HEIGHT } from '../theme';

export type TabKey = 'home' | 'explore' | 'library' | 'settings';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Left to right. The camera is not a tab: it starts a new capture. */
const ITEMS: { key: TabKey | 'capture'; label: string; icon: IconName; activeIcon: IconName }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { key: 'explore', label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  { key: 'capture', label: 'New capture', icon: 'camera', activeIcon: 'camera' },
  { key: 'library', label: 'Library', icon: 'images-outline', activeIcon: 'images' },
  { key: 'settings', label: 'Settings', icon: 'settings-outline', activeIcon: 'settings' },
];

const DOCK_PADDING = 9;
const PILL_WIDTH = 112;
const CAMERA_SIZE = 44;
const POSITIONS = ITEMS.map((_, i) => i);

// Android can blur what is behind a view only from version 12 (API 31). Older phones get a nearly
// solid dock instead, so icons never sit on top of readable content.
const CAN_BLUR = Platform.OS !== 'android' || Number(Platform.Version) >= 31;

/**
 * Floating glass dock. The active tab is a wide lime pill with its name; the others are icons,
 * with a ringed camera button in the middle.
 * The pill slides to a newly chosen tab while the icons it passes make room.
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
  const [width, setWidth] = useState(0);
  const slot = Math.max(0, (width - DOCK_PADDING * 2 - PILL_WIDTH) / (ITEMS.length - 1));
  const index = ITEMS.findIndex((t) => t.key === active);
  const position = useRef(new Animated.Value(index)).current;

  const reduceMotion = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        reduceMotion.current = on;
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    Animated.timing(position, {
      toValue: index,
      duration: reduceMotion.current ? 0 : 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [index, position]);

  const current = ITEMS[index];

  return (
    <View style={[styles.wrap, { bottom: Math.max(insets.bottom, 8) + DOCK_GAP }]} pointerEvents="box-none">
      <View style={styles.dock} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
        <BlurView
          style={StyleSheet.absoluteFill}
          blurTarget={blurTarget}
          blurMethod="dimezisBlurViewSdk31Plus"
          intensity={55}
          tint="dark"
        />
        <View style={[StyleSheet.absoluteFill, CAN_BLUR ? styles.glass : styles.solid]} />
        <View style={styles.rim} pointerEvents="none" />
        {width > 0
          ? ITEMS.map((tab, i) => {
              const isActive = i === index;
              const isCamera = tab.key === 'capture';
              return (
                <Animated.View
                  key={tab.key}
                  style={[
                    styles.slot,
                    isCamera && styles.cameraSlot,
                    {
                      width: isActive ? PILL_WIDTH : slot,
                      transform: [
                        {
                          translateX: position.interpolate({
                            inputRange: POSITIONS,
                            // Tabs after the active one start behind its wide pill.
                            outputRange: POSITIONS.map((p) => (p < i ? PILL_WIDTH + (i - 1) * slot : i * slot)),
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    onPress={() => (tab.key === 'capture' ? onCapture() : onSelect(tab.key))}
                    disabled={isCamera && captureDisabled}
                    style={({ pressed }) => [styles.item, (pressed || (isCamera && captureDisabled)) && styles.pressed]}
                    accessibilityRole={isCamera ? 'button' : 'tab'}
                    accessibilityState={isCamera ? { disabled: captureDisabled } : { selected: isActive }}
                    accessibilityLabel={tab.label}
                  >
                    {isCamera ? (
                      <View style={styles.camera}>
                        <Ionicons name="camera" size={23} color={colors.textPrimary} />
                      </View>
                    ) : isActive ? null : (
                      <Ionicons name={tab.icon} size={23} color={colors.textPrimary} />
                    )}
                  </Pressable>
                </Animated.View>
              );
            })
          : null}
        {width > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                transform: [
                  {
                    translateX: position.interpolate({
                      inputRange: [0, ITEMS.length - 1],
                      outputRange: [0, slot * (ITEMS.length - 1)],
                    }),
                  },
                ],
              },
            ]}
          >
            <Ionicons name={current.activeIcon} size={21} color={colors.accentInk} />
            <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.15}>
              {current.label}
            </Text>
          </Animated.View>
        ) : null}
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
  glass: { backgroundColor: 'rgba(14, 66, 43, 0.62)' },
  solid: { backgroundColor: 'rgba(20, 84, 57, 0.97)' },
  /** Light edge of the glass, with the glare on its top left corner. */
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: 'rgba(225, 245, 215, 0.42)',
    boxShadow: 'inset 9px 7px 14px rgba(255, 255, 255, 0.16), inset -6px -5px 12px rgba(0, 0, 0, 0.14)',
  },
  slot: { position: 'absolute', left: DOCK_PADDING, top: 0, bottom: 0 },
  /** Above the pill, which slides underneath the camera on its way across. */
  cameraSlot: { zIndex: 1 },
  camera: {
    width: CAMERA_SIZE,
    height: CAMERA_SIZE,
    borderRadius: CAMERA_SIZE / 2,
    borderWidth: 3.5,
    borderColor: colors.accent,
    backgroundColor: 'rgba(7, 66, 42, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: `0 0 12px ${accentAlpha(0.35)}`,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: {
    position: 'absolute',
    left: DOCK_PADDING,
    top: (DOCK_HEIGHT - 38) / 2,
    width: PILL_WIDTH,
    height: 38,
    borderRadius: 19,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    boxShadow: `0 2px 16px ${accentAlpha(0.4)}, inset 0 1px 2px rgba(255, 255, 255, 0.5)`,
  },
  label: { color: colors.accentInk, fontSize: 14.5, fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
