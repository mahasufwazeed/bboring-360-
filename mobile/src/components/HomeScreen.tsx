import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Ellipse } from 'react-native-svg';
import { Avatar, PillButton, Wordmark } from './ui';
import { colors, displayFont, monoFont, radii, SCREEN_PADDING, TAB_BAR_HEIGHT } from '../theme';
import type { AppUserSession, StitchProgress } from '../types';

interface HomeScreenProps {
  user: AppUserSession;
  stitchProgress: StitchProgress | null;
  stitchError: string | null;
  onStartCapture: () => void;
  onOpenTours: () => void;
  onUploadGallery: () => void;
  onOpenGuide: () => void;
  onOpenProfile: () => void;
  onOpenExplore: () => void;
  onResumeStitchView?: () => void;
  onCancelStitch: () => void;
  onDismissError: () => void;
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Orbit / sphere illustration: three rings, a tilted orbit and a lime satellite going round. */
function OrbitArt({ size }: { size: number }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 28000, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  const c = size / 2;
  const r1 = size * 0.5 - 2;
  const dot = Math.max(9, size * 0.045);
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle cx={c} cy={c} r={r1} stroke="rgba(166,234,63,0.20)" strokeWidth={1} fill="none" />
        <Circle cx={c} cy={c} r={size * 0.35} stroke="rgba(166,234,63,0.28)" strokeWidth={1} fill="none" />
        <Circle cx={c} cy={c} r={size * 0.2} stroke="rgba(166,234,63,0.36)" strokeWidth={1} fill="none" />
        <Ellipse
          cx={c}
          cy={c}
          rx={size * 0.46}
          ry={size * 0.16}
          stroke="rgba(166,234,63,0.45)"
          strokeWidth={1}
          fill="none"
          transform={`rotate(-16 ${c} ${c})`}
        />
        <Circle cx={c} cy={c} r={4.5} fill={colors.textPrimary} />
      </Svg>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['14deg', '374deg'] }) },
            ],
          },
        ]}
      >
        <View
          style={{
            position: 'absolute',
            left: c - dot / 2,
            top: c - r1 - dot / 2,
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: colors.accent,
          }}
        />
      </Animated.View>
    </View>
  );
}

/** Home tab: hero, New capture / Explore, and the progress of a running scan. */
export function HomeScreen({
  user,
  stitchProgress,
  stitchError,
  onStartCapture,
  onOpenTours,
  onUploadGallery,
  onOpenGuide,
  onOpenProfile,
  onOpenExplore,
  onResumeStitchView,
  onCancelStitch,
  onDismissError,
}: HomeScreenProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const isStitching = stitchProgress !== null;
  const orbitSize = Math.round(Math.min(width * 0.6, height * 0.3, 300));

  const progressPct = stitchProgress
    ? stitchProgress.phase === 'uploading'
      ? Math.max(6, Math.round(stitchProgress.uploadProgress * 100))
      : Math.max(12, Math.min(100, Math.round(stitchProgress.serverProgress ?? 20)))
    : 0;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + 14, paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Wordmark height={34} />
          <View style={styles.headerRight}>
            <Pressable onPress={onOpenGuide} hitSlop={10} accessibilityRole="button" accessibilityLabel="Capture guide">
              {({ pressed }) => <Text style={[styles.guideLink, pressed && { opacity: 0.6 }]}>Guide</Text>}
            </Pressable>
            <Pressable onPress={onOpenProfile} hitSlop={6} accessibilityRole="button" accessibilityLabel="Open profile">
              <Avatar user={user} size={46} />
            </Pressable>
          </View>
        </View>

        <View style={styles.orbitWrap}>
          <OrbitArt size={orbitSize} />
        </View>

        <Text style={styles.headline} accessibilityRole="header">
          Every angle,{'\n'}one <Text style={styles.headlineAccent}>image.</Text>
        </Text>
        <Text style={styles.subline}>Turn on the spot. We guide each shot and stitch the sphere.</Text>

        <View style={styles.ctaRow}>
          <PillButton
            label="New capture"
            trailingArrow
            onPress={onStartCapture}
            disabled={isStitching}
            style={styles.ctaPrimary}
            accessibilityLabel="Start a new 360 capture"
          />
          <PillButton label="Explore" variant="secondary" onPress={onOpenExplore} style={styles.ctaSecondary} />
        </View>

        <Pressable onPress={onOpenTours} accessibilityRole="button" style={({pressed})=>[styles.tourEntry,pressed&&{opacity:.65}]}>
          <Ionicons name="business-outline" size={26} color={colors.accent}/>
          <View style={{flex:1,gap:4}}><Text style={{color:colors.textPrimary,fontSize:17,fontWeight:'700'}}>Virtual tours</Text><Text style={{color:colors.textSecondary,fontSize:13}}>Connect rooms and floors</Text></View>
          <Ionicons name="chevron-forward" size={20} color={colors.accent}/>
        </Pressable>

        <Pressable
          onPress={onUploadGallery}
          disabled={isStitching}
          hitSlop={8}
          style={({ pressed }) => [styles.importLink, (pressed || isStitching) && { opacity: 0.55 }]}
          accessibilityRole="button"
          accessibilityLabel="Stitch photos from your phone gallery"
        >
          <Ionicons name="images-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.importLinkText}>Or stitch photos from your gallery</Text>
        </Pressable>

        {stitchProgress ? (
          <Pressable
            onPress={onResumeStitchView}
            disabled={!onResumeStitchView}
            style={({ pressed }) => [styles.statusCard, pressed && onResumeStitchView && { opacity: 0.85 }]}
          >
            <View style={styles.statusHeader}>
              <ActivityIndicator size="small" color={colors.accent} />
              <View style={styles.statusTextCol}>
                <Text style={styles.statusTitle} numberOfLines={1}>
                  {stitchProgress.phase === 'uploading'
                    ? `Uploading photos (${Math.round(stitchProgress.uploadProgress * 100)}%)`
                    : 'Stitching your 360°'}
                </Text>
                <Text style={styles.statusSub} numberOfLines={1}>
                  {stitchProgress.phase === 'uploading'
                    ? 'Keep the app open until the upload finishes'
                    : stitchProgress.stageLabel || 'We’ll notify you when it’s ready'}
                </Text>
              </View>
              <Text style={styles.statusTimer}>{formatElapsed(stitchProgress.elapsedSeconds)}</Text>
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  onCancelStitch();
                }}
                hitSlop={8}
                accessibilityLabel="Cancel stitching"
              >
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </Pressable>
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
            </View>
          </Pressable>
        ) : stitchError ? (
          <View style={[styles.statusCard, styles.errorCard]}>
            <View style={styles.statusHeader}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText} numberOfLines={3}>
                {stitchError}
              </Text>
              <Pressable onPress={onDismissError} hitSlop={8} accessibilityLabel="Dismiss error">
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tourEntry:{flexDirection:'row',alignItems:'center',gap:12,borderWidth:1,borderColor:colors.accentBorder,backgroundColor:colors.panel,padding:14,borderRadius:14},
  root: { flex: 1, backgroundColor: colors.canvas },
  scroll: { paddingHorizontal: SCREEN_PADDING },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  guideLink: { color: colors.textPrimary, opacity: 0.9, fontSize: 17, fontFamily: displayFont },
  orbitWrap: { alignItems: 'center', marginTop: 34, marginBottom: 40 },
  headline: {
    color: colors.textPrimary,
    fontFamily: displayFont,
    fontWeight: '300',
    fontSize: 36,
    lineHeight: 44,
    letterSpacing: -1,
  },
  headlineAccent: { color: colors.accent },
  subline: {
    marginTop: 16,
    color: colors.textSecondary,
    fontFamily: displayFont,
    fontSize: 16,
    lineHeight: 23,
  },
  ctaRow: { flexDirection: 'row', gap: 12, marginTop: 26 },
  ctaPrimary: { flex: 1.1 },
  ctaSecondary: { flex: 1 },
  importLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 7,
    marginTop: 16,
    paddingVertical: 4,
  },
  importLinkText: { color: colors.textSecondary, fontSize: 14 },
  statusCard: {
    marginTop: 22,
    borderRadius: radii.md,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.okBorder,
    padding: 14,
    gap: 10,
  },
  errorCard: { borderColor: colors.dangerBorder },
  statusHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusTextCol: { flex: 1, gap: 2 },
  statusTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  statusSub: { color: colors.textSecondary, fontSize: 12 },
  statusTimer: { color: colors.textSecondary, fontFamily: monoFont, fontSize: 12, fontVariant: ['tabular-nums'] },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 13, lineHeight: 18 },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2, backgroundColor: colors.accent },
});
