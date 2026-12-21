import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PillButton, sheetStyles } from './ui';
import {
  authErrorMessage,
  checkEmailVerified,
  MIN_PASSWORD_LENGTH,
  resendVerification,
  sendPasswordReset,
  signInWithEmail,
  signUpWithEmail,
} from '../services/emailAuth';
import { MAX_NAME_LENGTH } from '../services/profile';
import { colors, radii } from '../theme';

/** Email and password form: sign in, create an account, forgotten password. */
export function EmailForm({
  disabled,
  mayContinue,
  onBusy,
  onNeedsVerification,
}: {
  disabled: boolean;
  /** Asked before signing in or creating an account; false stops it. */
  mayContinue: () => boolean;
  onBusy: (busy: boolean) => void;
  /** `sent` is false when the confirmation email still has to be sent. */
  onNeedsVerification: (email: string, sent: boolean) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const fail = (text: string) => setMessage({ text, error: true });
  const emailLooksRight = /^\S+@\S+\.\S+$/.test(email.trim());

  const run = async (task: () => Promise<void>) => {
    if (busy || disabled) return;
    setBusy(true);
    onBusy(true);
    setMessage(null);
    try {
      await task();
    } catch (err) {
      fail(authErrorMessage(err));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  const submit = () => {
    if (!mayContinue()) return;
    if (creating && !name.trim()) return fail('Enter your name.');
    if (!emailLooksRight) return fail('Enter a valid email address.');
    if (!password) return fail('Enter your password.');
    if (creating && password.length < MIN_PASSWORD_LENGTH) {
      return fail(`Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`);
    }
    void run(async () => {
      if (creating) {
        onNeedsVerification(email.trim(), await signUpWithEmail(name, email, password));
      } else if (await signInWithEmail(email, password)) {
        onNeedsVerification(email.trim(), true);
      }
    });
  };

  const forgot = () => {
    if (!emailLooksRight) return fail('Enter your email address first, then tap Forgot password.');
    void run(async () => {
      await sendPasswordReset(email);
      setMessage({
        text: `If ${email.trim()} has an account, a link to set a new password is on its way. Check your spam folder too.`,
        error: false,
      });
    });
  };

  return (
    <View style={styles.form}>
      {creating ? (
        <TextInput
          value={name}
          onChangeText={setName}
          editable={!busy}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Your name"
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Your name"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
          style={sheetStyles.input}
        />
      ) : null}
      <TextInput
        ref={emailRef}
        value={email}
        onChangeText={setEmail}
        editable={!busy}
        placeholder="Email address"
        placeholderTextColor={colors.textSecondary}
        accessibilityLabel="Email address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        keyboardType="email-address"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        style={sheetStyles.input}
      />
      <View>
        <TextInput
          ref={passwordRef}
          value={password}
          onChangeText={setPassword}
          editable={!busy}
          placeholder={creating ? `Password (${MIN_PASSWORD_LENGTH} characters or more)` : 'Password'}
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Password"
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={creating ? 'new-password' : 'current-password'}
          textContentType={creating ? 'newPassword' : 'password'}
          returnKeyType="done"
          onSubmitEditing={submit}
          style={[sheetStyles.input, styles.passwordInput]}
        />
        <Pressable
          onPress={() => setShowPassword((shown) => !shown)}
          style={styles.eye}
          accessibilityRole="button"
          accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
        >
          <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={21} color={colors.textSecondary} />
        </Pressable>
      </View>

      {message ? (
        <Text style={message.error ? sheetStyles.error : sheetStyles.body} accessibilityLiveRegion="polite">
          {message.text}
        </Text>
      ) : null}

      <PillButton
        label={busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}
        disabled={busy || disabled}
        onPress={submit}
      />

      <View style={styles.links}>
        <TextLink
          label={creating ? 'I have an account' : 'Create an account'}
          disabled={busy}
          onPress={() => {
            setCreating(!creating);
            setMessage(null);
          }}
        />
        {creating ? null : <TextLink label="Forgot password?" disabled={busy} onPress={forgot} />}
      </View>
    </View>
  );
}

/** Shown until the address is confirmed. Coming back from the email app checks by itself. */
export function VerifyEmail({
  email,
  sent,
  onVerified,
  onCancel,
}: {
  email: string;
  sent: boolean;
  onVerified: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(
    sent ? null : { text: 'The email could not be sent. Tap Send it again.', error: true }
  );

  const check = useCallback(
    async (quiet: boolean) => {
      if (!quiet) setBusy(true);
      try {
        if (await checkEmailVerified()) onVerified();
        else if (!quiet) setMessage({ text: 'Not confirmed yet. Open the link in the email first.', error: true });
      } catch (err) {
        if (!quiet) setMessage({ text: authErrorMessage(err), error: true });
      } finally {
        if (!quiet) setBusy(false);
      }
    },
    [onVerified]
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check(true);
    });
    return () => sub.remove();
  }, [check]);

  const resend = async () => {
    setBusy(true);
    try {
      await resendVerification();
      setMessage({ text: 'Sent again. It can take a few minutes.', error: false });
    } catch (err) {
      setMessage({ text: authErrorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <Ionicons name="mail-unread-outline" size={40} color={colors.accent} style={styles.center} />
      <Text style={styles.heading} accessibilityRole="header">
        Confirm your email
      </Text>
      <Text style={[sheetStyles.body, styles.centerText]}>
        Open the link we sent to <Text style={sheetStyles.strong}>{email}</Text>, then come back here. If you can't find
        it, look in your spam folder.
      </Text>
      {message ? (
        <Text style={[message.error ? sheetStyles.error : sheetStyles.body, styles.centerText]} accessibilityLiveRegion="polite">
          {message.text}
        </Text>
      ) : null}
      <PillButton label={busy ? 'Please wait…' : "I've confirmed it"} disabled={busy} onPress={() => void check(false)} />
      <View style={styles.links}>
        <TextLink label="Send it again" disabled={busy} onPress={() => void resend()} />
        <TextLink label="Use another account" disabled={busy} onPress={onCancel} />
      </View>
    </View>
  );
}

function TextLink({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.link, (pressed || disabled) && styles.dim]}
      accessibilityRole="button"
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  passwordInput: { paddingRight: 52 },
  eye: {
    position: 'absolute',
    right: 2,
    top: 0,
    bottom: 0,
    width: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  linkText: { color: colors.accent, fontSize: 14.5 },
  dim: { opacity: 0.55 },
  center: { alignSelf: 'center' },
  centerText: { textAlign: 'center' },
  heading: { color: colors.textPrimary, fontSize: 22, textAlign: 'center' },
});
