import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFirebaseAuthInstance } from '../config/firebase';

export const MIN_PASSWORD_LENGTH = 8;

/**
 * True for an email account whose address is not confirmed yet. It must not enter the app: the
 * community matches people by email, so an unconfirmed address could be someone else's.
 */
export function needsEmailVerification(user: User): boolean {
  return !user.emailVerified && user.providerData.some((p) => p.providerId === 'password');
}

/** The account waiting for its confirmation email, if any. */
export function unverifiedUser(): User | null {
  const user = getFirebaseAuthInstance()?.currentUser;
  return user && needsEmailVerification(user) ? user : null;
}

function requireAuth(): Auth {
  const auth = getFirebaseAuthInstance();
  if (!auth) throw new Error('Sign-in is not set up in this build.');
  return auth;
}

/** Sign in. True when the address still has to be confirmed. */
export async function signInWithEmail(email: string, password: string): Promise<boolean> {
  const { user } = await signInWithEmailAndPassword(requireAuth(), email.trim(), password);
  return needsEmailVerification(user);
}

/** Create the account and send the confirmation email. False when that email could not be sent. */
export async function signUpWithEmail(name: string, email: string, password: string): Promise<boolean> {
  const { user } = await createUserWithEmailAndPassword(requireAuth(), email.trim(), password);
  await updateProfile(user, { displayName: name.trim() }).catch(() => {}); // can be changed in Settings
  return sendEmailVerification(user).then(
    () => true,
    () => false
  );
}

export async function resendVerification(): Promise<void> {
  const user = unverifiedUser();
  if (user) await sendEmailVerification(user);
}

/** Ask Firebase whether the link in the email was opened. */
export async function checkEmailVerified(): Promise<boolean> {
  const user = getFirebaseAuthInstance()?.currentUser;
  if (!user) return false;
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true); // the old token still says "not verified"
  return true;
}

export async function sendPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(requireAuth(), email.trim());
  } catch (err) {
    // Do not tell a stranger which addresses have an account.
    if ((err as { code?: string } | null)?.code !== 'auth/user-not-found') throw err;
  }
}

export function authErrorMessage(err: unknown): string {
  switch (String((err as { code?: unknown } | null)?.code ?? '')) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Wrong email or password. If you joined with Google, use Continue with Google.';
    case 'auth/email-already-in-use':
      return 'This email already has an account. Sign in instead, or use Continue with Google.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password.';
    case 'auth/user-disabled':
      return 'This account has been turned off. Contact support.';
    case 'auth/operation-not-allowed':
      return "Email sign-in isn't available yet. Please use Continue with Google.";
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'auth/network-request-failed':
      return 'No connection. Check your internet and try again.';
    default:
      return err instanceof Error && err.message ? err.message : 'Could not sign you in. Please try again.';
  }
}
