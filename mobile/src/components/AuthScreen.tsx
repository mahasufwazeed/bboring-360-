import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { GoogleAuthProvider, signInWithCredential, signOut } from 'firebase/auth';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { EmailForm, VerifyEmail } from './EmailSignIn';
import { SphereLogo } from './SphereLogo';
import { Wordmark } from './ui';
import {
  getFirebaseAuthInstance,
  GOOGLE_WEB_CLIENT_ID,
  isFirebaseConfigured,
  isGoogleAuthConfigured,
} from '../config/firebase';
import { PRIVACY_POLICY_URL } from '../config/appInfo';
import { authErrorMessage, unverifiedUser } from '../services/emailAuth';
import { loadPrivacyAccepted, savePrivacyAccepted } from '../services/firstRun';
import { colors, radii, spacing } from '../theme';

interface AuthScreenProps {
  onContinueGuest: () => void;
  /** An email account was just confirmed and may enter the app. */
  onVerified: () => void;
}

function GoogleMark() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path
        fill="#EA4335"
        d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.19 14.97 0 12 0 7.31 0 3.26 2.69 1.29 6.6l3.66 2.84C5.81 6.86 8.65 5 12 5z"
      />
      <Path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.95 3.71-8.7z"
      />
      <Path
        fill="#FBBC05"
        d="M4.95 14.56A7.19 7.19 0 0 1 4.58 12c0-.89.16-1.75.37-2.56L1.29 6.6A11.97 11.97 0 0 0 0 12c0 1.94.46 3.77 1.29 5.4l3.66-2.84z"
      />
      <Path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.08.72-2.45 1.16-4.22 1.16-3.35 0-6.19-2.26-7.05-5.31l-3.66 2.84C3.26 21.31 7.31 24 12 24z"
      />
    </Svg>
  );
}

/** The box starts empty: agreeing has to be the user's own tap. */
function PrivacyTick({
  ticked,
  missing,
  onChange,
}: {
  ticked: boolean;
  /** The user tried to go on without it. */
  missing: boolean;
  onChange: (ticked: boolean) => void;
}) {
  return (
    <View style={styles.privacyBlock}>
      <View style={styles.privacyRow}>
        <Pressable
          onPress={() => onChange(!ticked)}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 6 }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: ticked }}
          accessibilityLabel="I have read and agree to the Privacy Policy"
          style={[styles.tickBox, ticked && styles.tickBoxOn, missing && styles.tickBoxMissing]}
        >
          {ticked ? <Ionicons name="checkmark" size={17} color={colors.accentInk} /> : null}
        </Pressable>
        <Text style={styles.privacyText}>
          <Text onPress={() => onChange(!ticked)}>I have read and agree to the </Text>
          <Text
            style={styles.privacyLink}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
          >
            Privacy Policy
          </Text>
        </Text>
      </View>
      {missing ? (
        <Text style={styles.privacyMissing} accessibilityLiveRegion="polite">
          Tick this box to continue.
        </Text>
      ) : null}
    </View>
  );
}

/** First screen: email and password, Google, or guest. */
export function AuthScreen({ onContinueGuest, onVerified }: AuthScreenProps) {
  const insets = useSafeAreaInsets();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  // Also set after a restart, when the last sign-up was never confirmed.
  const [verifying, setVerifying] = useState<{ email: string; sent: boolean } | null>(() => {
    const pending = unverifiedUser();
    return pending?.email ? { email: pending.email, sent: true } : null;
  });
  const busy = googleLoading || emailBusy;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /** null until the phone's answer is read; asked only until the first time the user gets in. */
  const [privacyAccepted, setPrivacyAccepted] = useState<boolean | null>(null);
  const [privacyTicked, setPrivacyTicked] = useState(false);
  const [privacyMissing, setPrivacyMissing] = useState(false);

  useEffect(() => {
    let active = true;
    void loadPrivacyAccepted().then((accepted) => {
      if (active) setPrivacyAccepted(accepted);
    });
    return () => {
      active = false;
    };
  }, []);

  const mayContinue = (): boolean => {
    if (privacyAccepted) return true;
    if (!privacyTicked) {
      setPrivacyMissing(true);
      return false;
    }
    void savePrivacyAccepted();
    return true;
  };

  useEffect(() => {
    if (isGoogleAuthConfigured) {
      GoogleSignin.configure({
        webClientId: GOOGLE_WEB_CLIENT_ID,
      });
    }
  }, []);

  const handleGooglePress = async () => {
    if (busy || !mayContinue()) return;
    setErrorMessage(null);

    if (!isFirebaseConfigured || !isGoogleAuthConfigured) {
      setErrorMessage(
        'Set Firebase and Google Client IDs in src/config/firebase.ts, or continue as guest below.'
      );
      return;
    }
    const auth = getFirebaseAuthInstance();
    if (!auth) {
      setErrorMessage('Configure Firebase credentials in src/config/firebase.ts first.');
      return;
    }

    setGoogleLoading(true);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const userInfo = await GoogleSignin.signIn();
      if (userInfo.type === 'cancelled') {
        return;
      }
      const idToken = userInfo.data?.idToken ?? (userInfo as any).idToken;
      if (!idToken) {
        setErrorMessage('Google sign-in did not return an ID token.');
        return;
      }
      const credential = GoogleAuthProvider.credential(idToken);
      await signInWithCredential(auth, credential);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === statusCodes.SIGN_IN_CANCELLED) {
        return;
      }
      if (code === statusCodes.IN_PROGRESS) {
        setErrorMessage('Google Sign-In is already in progress.');
      } else if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        setErrorMessage('Google Play Services is unavailable or outdated on this device.');
      } else {
        setErrorMessage(authErrorMessage(err));
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const cancelVerification = async () => {
    const auth = getFirebaseAuthInstance();
    if (auth) await signOut(auth).catch(() => {});
    setVerifying(null);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 20) + 24,
            paddingBottom: Math.max(insets.bottom, 20) + 16,
          },
        ]}
      >
        <View style={styles.brandBlock}>
          <SphereLogo size={72} />
          <Wordmark height={36} />
        </View>

        {verifying ? (
          <View style={styles.formBlock}>
            <VerifyEmail
              key={verifying.email}
              email={verifying.email}
              sent={verifying.sent}
              onVerified={() => {
                if (mayContinue()) onVerified();
              }}
              onCancel={() => void cancelVerification()}
            />
          </View>
        ) : (
        <View style={styles.formBlock}>
          <EmailForm
            disabled={googleLoading}
            mayContinue={mayContinue}
            onBusy={setEmailBusy}
            onNeedsVerification={(email, sent) => setVerifying({ email, sent })}
          />

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Inline Error */}
          {errorMessage ? (
            <View style={styles.errorRow}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          {/* Google Sign-In */}
          <Pressable
            onPress={() => void handleGooglePress()}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            disabled={busy}
            style={({ pressed }) => [
              styles.googleBtn,
              pressed && styles.googleBtnPressed,
              busy && styles.disabled,
            ]}
          >
            {googleLoading ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <>
                <GoogleMark />
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </>
            )}
          </Pressable>
        </View>
        )}

        <View style={styles.footer}>
          {privacyAccepted === false ? (
            <PrivacyTick
              ticked={privacyTicked}
              missing={privacyMissing}
              onChange={(ticked) => {
                setPrivacyTicked(ticked);
                setPrivacyMissing(false);
              }}
            />
          ) : null}

        {/* Guest Access Footer */}
        <Pressable
          onPress={() => {
            if (mayContinue()) onContinueGuest();
          }}
          disabled={busy}
          style={({ pressed }) => [styles.guestBtn, pressed && styles.pressed]}
          accessibilityLabel="Continue as Guest or Offline Demo"
        >
          <Text style={styles.guestBtnText}>Continue as Guest / Offline Demo</Text>
          <Ionicons name="arrow-forward" size={14} color={colors.textSecondary} />
        </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.xxl,
    justifyContent: 'space-between',
    gap: spacing.xxl,
  },
  brandBlock: {
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  formBlock: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    gap: spacing.lg,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radii.sm,
    backgroundColor: colors.dangerTint,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  errorText: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 12.5,
    lineHeight: 17,
  },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  dividerText: { color: colors.textSecondary, fontSize: 13.5 },
  googleBtn: {
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleBtnPressed: {
    backgroundColor: colors.elevated,
  },
  googleBtnText: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  footer: { gap: spacing.lg },
  privacyBlock: { width: '100%', maxWidth: 380, alignSelf: 'center', gap: spacing.sm },
  privacyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tickBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tickBoxMissing: { borderColor: colors.warn },
  privacyText: { flex: 1, color: colors.textPrimary, fontSize: 13.5, lineHeight: 20 },
  privacyLink: { color: colors.accent, fontWeight: '600', textDecorationLine: 'underline' },
  privacyMissing: { color: colors.warn, fontSize: 13, lineHeight: 18, paddingLeft: 24 + spacing.md },
  guestBtn: {
    minHeight: 44,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
  },
  guestBtnText: {
    color: colors.textSecondary,
    fontSize: 13.5,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.48,
  },
});
