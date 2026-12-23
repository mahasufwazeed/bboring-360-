import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PillButton } from './ui';
import { getPreferences, setPreference } from '../services/preferences';
import { colors, radii } from '../theme';

const CLIP = require('../../assets/video/scan-guide.mp4');
const CLIP_POSTER = require('../../assets/video/scan-guide-poster.jpg');
const CLIP_ASPECT = 960 / 1168;
/** The clip's own background, so its edges do not show. */
const CLIP_BACKGROUND = '#06402C';

const TIPS: Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; title: string; text: string }> = [
  { icon: 'scan-outline', title: 'Find an open spot', text: 'Leave enough room to turn.' },
  // A chair or bag right behind the photographer is cleaned off the floor with them, leaving stray legs.
  { icon: 'cube-outline', title: 'Clear the space around you', text: 'Move chairs and bags a few steps away.' },
  { icon: 'radio-button-on', title: 'Follow the green dot', text: 'Centre it inside the circle.' },
  { icon: 'camera-outline', title: 'Pause at each dot', text: 'The camera takes the shot for you.' },
];

/** One clip holds all three steps; `from` and `to` are its seconds. */
const STEPS: Array<{ title: string; text: string; from: number; to: number; loopFrom?: number }> = [
  { title: 'Stand still', text: 'Stand with your feet slightly apart.\nStay in one spot.', from: 0, to: 2.85 },
  {
    title: 'Hold your phone close',
    text: 'Hold it upright near your chest.\nKeep your elbows tucked in.',
    from: 2.85,
    to: 5.75,
  },
  {
    title: 'Turn your whole body',
    text: 'Turn your feet, hips and shoulders\ntogether. Keep your arms steady.',
    from: 5.75,
    to: 11.43,
    loopFrom: 6.73,
  },
];

interface SimpleScanGuideProps {
  visible: boolean;
  onDismiss: () => void;
  /** The camera opens after the guide. */
  opensCamera?: boolean;
  onClose?: () => void;
}

/** "How to scan": three tips, then the animated steps (before the first scan, and whenever asked for). */
export function SimpleScanGuide({ visible, onDismiss, opensCamera = false, onClose = onDismiss }: SimpleScanGuideProps) {
  const insets = useSafeAreaInsets();
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!visible) setPlaying(false);
  }, [visible]);

  const knowsSteps = getPreferences().scanGuideSeen;
  const showSteps = () => setPlaying(true);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={() => (playing ? setPlaying(false) : onClose())}
    >
      {playing ? (
        <AnimatedSteps
          lastLabel={opensCamera ? 'Open camera' : 'Done'}
          onDone={() => {
            void setPreference('scanGuideSeen', true);
            onDismiss();
          }}
        />
      ) : (
        <View style={[styles.backdrop, { paddingBottom: insets.bottom + 16, paddingTop: insets.top + 24 }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View style={styles.card}>
            <View style={styles.grabber} />
            <Text style={styles.title} accessibilityRole="header">
              How to scan
            </Text>
            {TIPS.map((tip) => (
              <View key={tip.title} style={styles.row}>
                <View style={styles.iconWrap}>
                  <Ionicons name={tip.icon} size={21} color={colors.accent} />
                </View>
                <View style={styles.rowTexts}>
                  <Text style={styles.rowTitle}>{tip.title}</Text>
                  <Text style={styles.rowText}>{tip.text}</Text>
                </View>
              </View>
            ))}
            {opensCamera && knowsSteps ? (
              <>
                <PillButton label="Start" onPress={onDismiss} style={styles.start} />
                <Pressable onPress={showSteps} style={styles.replay} accessibilityRole="button">
                  <Ionicons name="play-circle-outline" size={20} color={colors.accent} />
                  <Text style={styles.replayText}>Watch how to stand and turn</Text>
                </Pressable>
              </>
            ) : (
              <PillButton
                label={opensCamera ? 'Start' : 'Show me'}
                onPress={showSteps}
                style={styles.start}
              />
            )}
          </View>
        </View>
      )}
    </Modal>
  );
}

function AnimatedSteps({ lastLabel, onDone }: { lastLabel: string; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [still, setStill] = useState(false);
  const bar = useRef(new Animated.Value(0)).current;
  const text = useRef(new Animated.Value(1)).current;
  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;

  const player = useVideoPlayer(CLIP, (p) => {
    p.loop = false;
    p.muted = true;
    p.keepScreenOnWhilePlaying = false;
    p.timeUpdateEventInterval = 0.05;
  });

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (active) setStill(reduced);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Each step plays up to its own end and waits there for the button; the last one keeps turning.
  useEffect(() => {
    if (still) {
      player.pause();
      player.currentTime = (step.from + step.to) / 2;
      return;
    }
    if (Math.abs(player.currentTime - step.from) > 0.2) player.currentTime = step.from;
    player.play();
    const sub = player.addListener('timeUpdate', ({ currentTime }) => {
      if (currentTime < step.to) return;
      if (step.loopFrom === undefined) player.pause();
      else player.currentTime = step.loopFrom;
    });
    return () => sub.remove();
  }, [player, step, still]);

  useEffect(() => {
    bar.setValue(0);
    text.setValue(0);
    const run = Animated.parallel([
      Animated.timing(bar, {
        toValue: 1,
        duration: (step.to - step.from) * 1000,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
      Animated.timing(text, { toValue: 1, duration: 260, useNativeDriver: false }),
    ]);
    run.start();
    return () => run.stop();
  }, [bar, step, text]);

  return (
    <View style={[styles.steps, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.stepsHeader}>
        <Text style={styles.title} accessibilityRole="header">
          How to scan
        </Text>
        <Pressable onPress={onDone} hitSlop={14} accessibilityRole="button">
          <Text style={styles.skip}>Skip</Text>
        </Pressable>
      </View>

      <View style={styles.bars}>
        {STEPS.map((s, i) => (
          <View key={s.title} style={styles.bar}>
            <Animated.View
              style={[
                styles.barFill,
                {
                  width:
                    i < index ? '100%' : i > index ? '0%' : bar.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                },
              ]}
            />
          </View>
        ))}
      </View>

      <View style={styles.stage}>
        <View style={styles.clip}>
          <VideoView
            player={player}
            style={[StyleSheet.absoluteFill, styles.fill]}
            contentFit="contain"
            nativeControls={false}
            playsInline
            surfaceType="textureView"
            useExoShutter={false}
            onFirstFrameRender={() => setDrawn(true)}
          />
          {drawn ? null : (
            <Image source={CLIP_POSTER} style={[StyleSheet.absoluteFill, styles.fill]} resizeMode="contain" fadeDuration={0} />
          )}
          <EdgeFade edge="top" />
          <EdgeFade edge="bottom" />
        </View>
      </View>

      <Animated.View style={[styles.stepTexts, { opacity: text }]}>
        <Text style={styles.stepCount}>
          STEP {index + 1} / {STEPS.length}
        </Text>
        <Text style={styles.stepTitle}>{step.title}</Text>
        <Text style={styles.stepText}>{step.text}</Text>
      </Animated.View>

      <PillButton
        label={isLast ? lastLabel : 'Next'}
        trailingArrow
        onPress={() => (isLast ? onDone() : setIndex(index + 1))}
        style={styles.stepButton}
      />
    </View>
  );
}

/** Blends the clip's top and bottom rows into the page. */
function EdgeFade({ edge }: { edge: 'top' | 'bottom' }) {
  const id = `fade-${edge}`;
  const top = edge === 'top';
  return (
    <View style={[styles.edge, top ? { top: 0 } : { bottom: 0 }]} pointerEvents="none">
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={top ? '0' : '1'} x2="0" y2={top ? '1' : '0'}>
            <Stop offset="0" stopColor={CLIP_BACKGROUND} stopOpacity="1" />
            <Stop offset="1" stopColor={CLIP_BACKGROUND} stopOpacity="0" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 28, 18, 0.86)',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
  },
  card: { backgroundColor: colors.panel, borderRadius: radii.xl, padding: 24, paddingTop: 12, gap: 20 },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  title: { color: colors.textPrimary, fontSize: 21, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  iconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTexts: { flex: 1, gap: 1 },
  rowTitle: { color: colors.textPrimary, fontSize: 15.5, fontWeight: '600' },
  rowText: { color: colors.textSecondary, fontSize: 13.5, lineHeight: 19 },
  start: { marginTop: 2 },
  replay: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 40, marginTop: -8 },
  replayText: { color: colors.accent, fontSize: 14, fontWeight: '600' },

  steps: { flex: 1, backgroundColor: CLIP_BACKGROUND },
  stepsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingHorizontal: 24,
  },
  skip: { color: colors.accent, fontSize: 15, fontWeight: '500' },
  bars: { flexDirection: 'row', gap: 6, marginTop: 8, paddingHorizontal: 24 },
  bar: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  clip: { width: '100%', maxHeight: '100%', aspectRatio: CLIP_ASPECT, overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  edge: { position: 'absolute', left: 0, right: 0, height: 28 },
  stepTexts: { alignItems: 'center', gap: 8, paddingHorizontal: 24 },
  stepCount: { color: colors.accent, fontSize: 12.5, fontWeight: '700', letterSpacing: 1.2 },
  stepTitle: { color: colors.textPrimary, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  stepText: { color: colors.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  stepButton: { marginTop: 24, marginHorizontal: 24 },
});
