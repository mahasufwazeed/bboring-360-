import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { COMMUNITY_CATEGORIES, type CommunityPost } from '../services/community';
import { accentAlpha, colors, displayFont, radii } from '../theme';

interface CommunityPostCardProps {
  post: CommunityPost;
  onOpen: (post: CommunityPost) => void;
  onLike: (post: CommunityPost) => void;
  onComments: (post: CommunityPost) => void;
  onShare: (post: CommunityPost) => void;
  onMenu: (post: CommunityPost) => void;
}

export function CommunityPostCard({ post, onOpen, onLike, onComments, onShare, onMenu }: CommunityPostCardProps) {
  const category = COMMUNITY_CATEGORIES.find((c) => c.id === post.category)?.label;
  const meta = [post.author_private ? 'Only you can see this' : null, category, post.location_name].filter(Boolean).join(' · ');
  const liked = Boolean(post.isLikedByMe);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        {post.user_avatar ? (
          <Image source={{ uri: post.user_avatar }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarText}>{post.user_name.charAt(0).toUpperCase() || '?'}</Text>
          </View>
        )}
        <View style={styles.headerText}>
          <Text style={styles.name} numberOfLines={1}>
            {post.user_name}
          </Text>
          {meta ? (
            <Text style={styles.meta} numberOfLines={1}>
              {meta}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => onMenu(post)}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`More options for ${post.title}`}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>

      <Pressable
        onPress={() => onOpen(post)}
        style={({ pressed }) => [styles.media, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Open ${post.title} in 360°`}
      >
        {/* resize: decode the 4096 px JPEG at card size instead of holding the full bitmap */}
        <Image
          source={{ uri: post.thumbnail_url || post.panorama_url }}
          style={styles.image}
          resizeMode="cover"
          resizeMethod="resize"
        />
        <View style={styles.badge}>
          <Text style={styles.badgeText}>360°</Text>
        </View>
      </Pressable>

      <View style={styles.actions}>
        <Pressable
          onPress={() => onLike(post)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Like, ${post.likes_count} likes`}
          accessibilityState={{ selected: liked }}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={22} color={liked ? colors.danger : colors.textPrimary} />
          <Text style={styles.actionText}>{post.likes_count}</Text>
        </Pressable>
        <Pressable
          onPress={() => onComments(post)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Comments, ${post.comments_count}`}
        >
          <Ionicons name="chatbubble-outline" size={20} color={colors.textPrimary} />
          <Text style={styles.actionText}>{post.comments_count}</Text>
        </Pressable>
        <Pressable
          onPress={() => onShare(post)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Share ${post.title}`}
        >
          <Ionicons name="share-social-outline" size={20} color={colors.textPrimary} />
        </Pressable>
      </View>

      <View style={styles.content}>
        <Text style={styles.title}>{post.title}</Text>
        {post.description ? (
          <Text style={styles.description} numberOfLines={4}>
            {post.description}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 8, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarFallback: { backgroundColor: accentAlpha(0.16), alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.accent, fontSize: 16, fontWeight: '600' },
  headerText: { flex: 1, gap: 2 },
  name: { color: colors.textPrimary, fontSize: 15.5, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: 13 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  media: { width: '100%', aspectRatio: 2, backgroundColor: colors.elevated },
  image: { width: '100%', height: '100%' },
  badge: {
    position: 'absolute',
    left: 12,
    bottom: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.hudGlass,
  },
  badgeText: { color: colors.textPrimary, fontSize: 12.5, fontWeight: '600' },
  actions: { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 4 },
  action: { minWidth: 48, height: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 7 },
  actionText: { color: colors.textPrimary, fontSize: 14.5, fontVariant: ['tabular-nums'] },
  content: { paddingHorizontal: 16, paddingBottom: 18, gap: 4 },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  description: { color: colors.textSecondary, fontFamily: displayFont, fontSize: 15, lineHeight: 21 },
  pressed: { opacity: 0.75 },
});
