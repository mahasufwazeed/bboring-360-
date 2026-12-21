import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AccountDeletionCancelled,
  accountDeletionErrorMessage,
  deleteAccount,
  deletionNeedsPassword,
} from '../services/accountDeletion';
import { colors, radii, SCREEN_PADDING } from '../theme';

interface DeleteAccountModalProps {
  visible: boolean;
  email: string | null;
  onClose: () => void;
  /** Called once the account no longer exists. */
  onDeleted: () => void;
}

/** Final confirmation for deleting the account, with a password field for email accounts. */
export function DeleteAccountModal({ visible, email, onClose, onDeleted }: DeleteAccountModalProps) {
  const insets = useSafeAreaInsets();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPassword = visible && deletionNeedsPassword();

  useEffect(() => {
    if (visible) {
      setPassword('');
      setError(null);
    }
  }, [visible]);

  const close = () => {
    if (!busy) onClose();
  };

  const confirm = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await deleteAccount(password);
      onDeleted();
    } catch (err) {
      if (!(err instanceof AccountDeletionCancelled)) setError(accountDeletionErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || (needsPassword && password.length === 0);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <Text style={styles.title}>Delete your account?</Text>
          <Text style={styles.body}>
            This permanently deletes {email ? `the account ${email}` : 'your account'}, your community posts, likes and
            comments, and the share links made on this phone. It cannot be undone.
          </Text>
          <Text style={styles.body}>
            Panoramas saved on this phone stay here until you delete them or uninstall the app.
          </Text>

          {needsPassword ? (
            <TextInput
              value={password}
              onChangeText={setPassword}
              editable={!busy}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Your password"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Your password"
              style={styles.input}
            />
          ) : (
            <Text style={styles.body}>Google will ask you to confirm your account.</Text>
          )}

          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}

          <Pressable
            onPress={() => void confirm()}
            disabled={disabled}
            style={({ pressed }) => [styles.button, styles.deleteButton, pressed && styles.pressed, disabled && styles.disabled]}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.danger} />
            ) : (
              <Text style={styles.deleteText}>Delete account</Text>
            )}
          </Pressable>
          <Pressable
            onPress={close}
            disabled={busy}
            style={({ pressed }) => [styles.button, pressed && styles.pressed, busy && styles.disabled]}
            accessibilityRole="button"
          >
            <Text style={styles.keepText}>Keep account</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.72)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
    padding: SCREEN_PADDING,
    gap: 14,
  },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  input: {
    height: 50,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.textPrimary,
    fontSize: 16,
  },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  button: { height: 48, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  deleteButton: { backgroundColor: colors.elevated, borderWidth: 1, borderColor: colors.dangerBorder },
  deleteText: { color: colors.danger, fontSize: 16, fontWeight: '600' },
  keepText: { color: colors.textPrimary, fontSize: 16 },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.48 },
});
