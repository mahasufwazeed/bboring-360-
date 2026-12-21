import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PillButton } from './ui';
import { addComment, fetchComments, type CommunityPost, type PostComment } from '../services/community';
import { colors, radii, SCREEN_PADDING } from '../theme';

interface CommentsSheetProps {
  post: CommunityPost | null;
  canComment: boolean;
  blockedUsers: string[];
  onSignIn: () => void;
  onAdded: (postId: string) => void;
  onReport: (comment: PostComment) => void;
  onClose: () => void;
}

export function CommentsSheet({ post, canComment, blockedUsers, onSignIn, onAdded, onReport, onClose }: CommentsSheetProps) {
  const insets = useSafeAreaInsets();
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const postId = post?.id ?? null;

  const load = useCallback(() => {
    if (!postId) return undefined;
    let active = true;
    setComments(null);
    setError(null);
    fetchComments(postId)
      .then((items) => active && setComments(items))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [postId]);

  useEffect(() => {
    setDraft('');
    return load();
  }, [load]);

  const send = async () => {
    const content = draft.trim();
    if (!postId || !content || sending) return;
    setSending(true);
    try {
      const added = await addComment(postId, content);
      setComments((prev) => [...(prev ?? []), added]);
      setDraft('');
      onAdded(postId);
    } catch (err) {
      Alert.alert('Comment not posted', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  };

  const visible = comments?.filter((c) => !blockedUsers.includes(c.user_id)) ?? [];

  return (
    <Modal visible={post !== null} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close comments" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Comments</Text>
            <Pressable onPress={onClose} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>

          {error ? (
            <View style={styles.center}>
              <Text style={styles.message}>{error}</Text>
              <PillButton label="Try again" variant="secondary" onPress={load} />
            </View>
          ) : comments === null ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : (
            <FlatList
              data={visible}
              keyExtractor={(c) => c.id}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={styles.message}>No comments yet.</Text>}
              renderItem={({ item }) => (
                <View style={styles.comment}>
                  <View style={styles.commentText}>
                    <Text style={styles.name}>{item.user_name}</Text>
                    <Text style={styles.body}>{item.content}</Text>
                  </View>
                  <Pressable
                    onPress={() => onReport(item)}
                    style={styles.iconButton}
                    accessibilityRole="button"
                    accessibilityLabel={`Report or block ${item.user_name}`}
                  >
                    <Ionicons name="flag-outline" size={17} color={colors.textSecondary} />
                  </Pressable>
                </View>
              )}
            />
          )}

          {canComment ? (
            <View style={styles.composer}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder="Add a comment"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Add a comment"
                maxLength={500}
                multiline
                style={styles.input}
              />
              <Pressable
                onPress={() => void send()}
                disabled={sending || !draft.trim()}
                style={[styles.send, (sending || !draft.trim()) && styles.disabled]}
                accessibilityRole="button"
                accessibilityLabel="Post comment"
              >
                {sending ? (
                  <ActivityIndicator size="small" color={colors.accentInk} />
                ) : (
                  <Ionicons name="arrow-up" size={20} color={colors.accentInk} />
                )}
              </Pressable>
            </View>
          ) : (
            <PillButton label="Sign in to comment" variant="secondary" onPress={onSignIn} />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '80%',
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: SCREEN_PADDING - 4,
    paddingTop: 10,
    gap: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  center: { paddingVertical: 36, gap: 16 },
  message: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  list: { flexGrow: 0 },
  listContent: { gap: 14, paddingVertical: 10 },
  comment: { flexDirection: 'row', alignItems: 'flex-start' },
  commentText: { flex: 1, gap: 3 },
  name: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  body: { color: colors.textSecondary, fontSize: 15, lineHeight: 21 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 120,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 23,
    backgroundColor: colors.elevated,
    color: colors.textPrimary,
    fontSize: 15.5,
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.45 },
});
