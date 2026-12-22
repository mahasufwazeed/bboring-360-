import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { postImageUrl, type CommunityPost } from '../services/community';
import { colors } from '../theme';

/** Seconds for a tile to turn once all the way round its 360°. About 5 s shows a quarter of the scene. */
const SECONDS_PER_TURN = 20;

interface CommunityGridTileProps {
  post: CommunityPost;
  width: number;
  height: number;
  /** False when the user asked the phone for less motion: the tile then shows a still picture. */
  moving: boolean;
  onPress: (post: CommunityPost) => void;
}

/**
 * One tile of the community grid. The panorama is 2:1, so laid at the tile's height it is twice
 * as wide as tall: two copies side by side slide left and wrap round with no seam, like a slow
 * video of someone turning on the spot. The animation runs on the native side, not in JavaScript.
 */
export const CommunityGridTile = React.memo(function CommunityGridTile({
  post,
  width,
  height,
  moving,
  onPress,
}: CommunityGridTileProps) {
  const turn = height * 2;
  const offset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!moving) {
      offset.setValue(0);
      return;
    }
    // Start each tile at its own point of the turn, so the grid does not move in step.
    const start = hashFraction(post.id);
    offset.setValue(start);
    const first = Animated.timing(offset, {
      toValue: 1,
      duration: (1 - start) * SECONDS_PER_TURN * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(offset, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.timing(offset, {
          toValue: 1,
          duration: SECONDS_PER_TURN * 1000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ])
    );
    const run = Animated.sequence([first, loop]);
    run.start();
    return () => run.stop();
  }, [moving, offset, post.id]);

  const translateX = offset.interpolate({ inputRange: [0, 1], outputRange: [0, -turn] });
  // panorama_url is signed for one hour: a feed left open longer showed blank tiles (21 Dec 2026).
  const uri = post.thumbnail_url || postImageUrl(post);
  // resize: decode the 4096 px JPEG at tile size instead of holding the full bitmap.
  const copy = <Image source={{ uri }} style={{ width: turn, height }} resizeMode="cover" resizeMethod="resize" />;

  return (
    <Pressable
      onPress={() => onPress(post)}
      style={({ pressed }) => [styles.tile, { width, height }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${post.title}, by ${post.user_name}${post.location_name ? `, ${post.location_name}` : ''}, ${post.likes_count} likes`}
      accessibilityHint="Opens the post"
    >
      <Animated.View style={[styles.strip, { width: turn * 2, transform: [{ translateX }] }]}>
        {copy}
        {copy}
      </Animated.View>
      <View style={styles.likes} pointerEvents="none">
        <Ionicons name={post.isLikedByMe ? 'heart' : 'heart-outline'} size={14} color={colors.textPrimary} />
        <Text style={styles.likesText}>{formatCount(post.likes_count)}</Text>
      </View>
    </Pressable>
  );
});

/** A steady number from 0 to 1 for a post id. */
function hashFraction(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 1000) / 1000;
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

const styles = StyleSheet.create({
  tile: { overflow: 'hidden', backgroundColor: colors.elevated },
  strip: { flexDirection: 'row', position: 'absolute', top: 0, left: 0, bottom: 0 },
  likes: {
    zIndex: 1,
    position: 'absolute',
    left: 6,
    bottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: colors.hudGlass,
  },
  likesText: { color: colors.textPrimary, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.8 },
});
