import React, { useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Image,
  type ImageSourcePropType,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PillButton } from './ui';
import { colors, displayFont } from '../theme';

const SLIDES: Array<{ image: ImageSourcePropType; title: string; text: string }> = [
  {
    image: require('../../assets/onboarding/capture.webp'),
    title: 'Capture in 360°',
    text: 'Record your surroundings from every angle.',
  },
  {
    image: require('../../assets/onboarding/stitching.webp'),
    title: 'Auto Stitching',
    text: 'Turn multiple shots into a seamless 360° panorama.',
  },
  {
    image: require('../../assets/onboarding/explore.webp'),
    title: 'Explore Freely',
    text: 'View, zoom and look around in a full 360° space.',
  },
  {
    image: require('../../assets/onboarding/organize.webp'),
    title: 'Organize & Manage',
    text: 'Keep your 360° captures neat, secure and accessible.',
  },
  {
    image: require('../../assets/onboarding/ready.webp'),
    title: 'Ready to Capture?',
    text: 'Start creating your own 360° experiences now.',
  },
];
const LAST = SLIDES.length - 1;

/** Shown once, before the first sign-in on a new install. */
export function WelcomeSlides({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [page, setPage] = useState(0);
  const [height, setHeight] = useState(0);

  const goTo = (next: number) => {
    setPage(next);
    scroller.current?.scrollTo({ x: next * width, animated: true });
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 0) return false;
      goTo(page - 1);
      return true;
    });
    return () => sub.remove();
  });

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom + 24 }]}>
      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={styles.slides}
      >
        {SLIDES.map((slide) => (
          <View key={slide.title} style={[styles.slide, { width, height }]}>
            <View style={styles.art}>
              <Image source={slide.image} style={styles.image} resizeMode="contain" fadeDuration={0} />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              {slide.title}
            </Text>
            <Text style={styles.text}>{slide.text}</Text>
          </View>
        ))}
      </ScrollView>

      <View style={styles.controls}>
        {page === LAST ? (
          <PillButton label="Get started" onPress={onDone} style={styles.start} />
        ) : (
          <>
            <Pressable onPress={onDone} hitSlop={16} style={styles.skip} accessibilityRole="button">
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
            <View style={styles.dashes} accessibilityLabel={`Page ${page + 1} of ${SLIDES.length}`}>
              {SLIDES.slice(0, LAST).map((slide, i) => (
                <View key={slide.title} style={[styles.dash, i === page && styles.dashOn]} />
              ))}
            </View>
            <Pressable
              onPress={() => goTo(page + 1)}
              style={({ pressed }) => [styles.next, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Next"
            >
              <Ionicons name="arrow-forward" size={22} color={colors.accentInk} />
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  slides: { flex: 1 },
  slide: { paddingHorizontal: 28, paddingBottom: 32 },
  art: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 24 },
  image: { width: '100%', height: '100%', maxHeight: 300 },
  title: {
    color: colors.textPrimary,
    fontFamily: displayFont,
    fontWeight: '300',
    fontSize: 34,
    lineHeight: 42,
    letterSpacing: -0.6,
  },
  text: { marginTop: 12, minHeight: 44, maxWidth: 300, color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
  controls: {
    height: 58,
    marginHorizontal: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  start: { flex: 1 },
  skip: { width: 58, minHeight: 44, justifyContent: 'center' },
  skipText: { color: colors.textSecondary, fontSize: 14.5, fontWeight: '500' },
  dashes: { flexDirection: 'row', gap: 6 },
  dash: { width: 10, height: 3, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.24)' },
  dashOn: { width: 22, backgroundColor: colors.accent },
  next: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  pressed: { opacity: 0.85 },
});
