import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CommunityGridTile } from './CommunityGridTile';
import type { CommunityPost } from '../services/community';
import type { GlobeCity } from '../services/globePlaces';
import { colors, displayFont, radii } from '../theme';

const TILE_WIDTH = 108;
const TILE_HEIGHT = 144;

/** Dark panel over the lower part of the globe or map: a title, a close button and what is inside. */
export function PlaceSheet({
  title,
  subtitle,
  bottom,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  bottom: number;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  return (
    <View style={[styles.sheet, { bottom }]}>
      <View style={styles.head}>
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <Pressable
          onPress={onClose}
          style={({ pressed }) => [styles.close, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
        >
          <Ionicons name="close" size={24} color={colors.textPrimary} />
        </Pressable>
      </View>
      {children}
    </View>
  );
}

/** The posts of one city. */
export function CitySheet({
  city,
  isSample,
  bottom,
  moving,
  onClose,
  onOpenPost,
  onOpenMap,
}: {
  city: GlobeCity;
  isSample: boolean;
  bottom: number;
  moving: boolean;
  onClose: () => void;
  onOpenPost: (post: CommunityPost) => void;
  /** Left out on the map itself. */
  onOpenMap?: () => void;
}) {
  return (
    <PlaceSheet
      title={city.name}
      subtitle={
        isSample
          ? 'Sample: newest posts, not from this city'
          : [
              `${city.posts.length} ${city.posts.length === 1 ? 'post' : 'posts'}`,
              // On the map, say whether this is the spot itself or only its city.
              city.town === null ? 'exact spot not known' : city.town !== city.name ? city.town : null,
            ]
              .filter(Boolean)
              .join(' · ')
      }
      bottom={bottom}
      onClose={onClose}
    >
      <FlatList
        key={city.id}
        horizontal
        data={city.posts}
        keyExtractor={(post) => post.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tiles}
        initialNumToRender={4}
        renderItem={({ item }) => (
          <View style={styles.tile}>
            <CommunityGridTile post={item} width={TILE_WIDTH} height={TILE_HEIGHT} moving={moving} onPress={onOpenPost} />
          </View>
        )}
      />
      {onOpenMap ? (
        <Pressable
          onPress={onOpenMap}
          style={({ pressed }) => [styles.mapLink, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Ionicons name="map-outline" size={18} color={colors.accent} />
          <Text style={styles.mapLinkText}>Open on the map</Text>
        </Pressable>
      ) : null}
    </PlaceSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: radii.xl,
    backgroundColor: colors.canvas,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 18, paddingRight: 6, paddingTop: 8, paddingBottom: 6 },
  titles: { flex: 1 },
  title: { color: colors.textPrimary, fontFamily: displayFont, fontSize: 22 },
  subtitle: { color: colors.textSecondary, fontSize: 13 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  tiles: { paddingHorizontal: 14, gap: 8 },
  tile: { borderRadius: radii.md, overflow: 'hidden' },
  mapLink: { minHeight: 48, marginBottom: -8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  mapLinkText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
