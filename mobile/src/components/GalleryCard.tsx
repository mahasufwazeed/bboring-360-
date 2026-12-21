import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Ellipse } from 'react-native-svg';
import { colors, displayFont, radii } from '../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "18 Dec · 11:37" */
export function formatGalleryDate(timestamp: number): string {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return 'Saved on device';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface GalleryCardProps {
  width: number;
  badge: string;
  createdAt: number;
  /** Without an image the card shows the orbit artwork and `caption`. */
  imageUri?: string;
  caption?: string;
  accessibilityLabel: string;
  onPress: () => void;
  onOpenMenu: () => void;
}

/** One capture in the Library grid: picture, status badge, date and menu. */
export function GalleryCard({
  width,
  badge,
  createdAt,
  imageUri,
  caption,
  accessibilityLabel,
  onPress,
  onOpenMenu,
}: GalleryCardProps) {
  return (
    <View style={[styles.card, { width }]}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.frame, { height: Math.round(width * 0.73) }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.image} resizeMode="cover" resizeMethod="resize" />
        ) : (
          <View style={styles.art}>
            <OrbitMark />
            {caption ? <Text style={styles.caption}>{caption}</Text> : null}
          </View>
        )}
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      </Pressable>
      <View style={styles.footer}>
        <Text style={styles.date} numberOfLines={1}>
          {formatGalleryDate(createdAt)}
        </Text>
        <Pressable
          onPress={onOpenMenu}
          hitSlop={6}
          style={({ pressed }) => [styles.menuBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`More actions for the capture from ${formatGalleryDate(createdAt)}`}
        >
          <Ionicons name="ellipsis-vertical" size={18} color={colors.textPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

function OrbitMark() {
  const line = 'rgba(243, 247, 239, 0.34)';
  return (
    <Svg width={66} height={66} viewBox="0 0 66 66" fill="none">
      <Circle cx="33" cy="33" r="30" stroke={line} strokeWidth={0.8} />
      <Circle cx="33" cy="33" r="21" stroke={line} strokeWidth={0.8} />
      <Circle cx="33" cy="33" r="12" stroke={line} strokeWidth={0.8} />
      <Ellipse cx="33" cy="33" rx="30" ry="10.5" stroke={line} strokeWidth={0.9} transform="rotate(-24 33 33)" />
      <Circle cx="33" cy="33" r="1.9" fill={colors.textPrimary} />
      <Circle cx="53.5" cy="11" r="2.8" fill={colors.accent} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.elevated, borderRadius: radii.md, overflow: 'hidden' },
  pressed: { opacity: 0.8 },
  frame: { width: '100%', backgroundColor: colors.panel },
  image: { width: '100%', height: '100%' },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 18 },
  caption: { color: colors.textSecondary, fontFamily: displayFont, fontSize: 13 },
  badge: {
    position: 'absolute',
    top: 9,
    left: 9,
    backgroundColor: 'rgba(14, 34, 24, 0.74)',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { color: colors.textPrimary, fontSize: 12.5, fontWeight: '500' },
  footer: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, height: 40 },
  date: { flex: 1, color: colors.textPrimary, fontSize: 13.5 },
  menuBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
