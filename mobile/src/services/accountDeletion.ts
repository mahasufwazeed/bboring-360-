import { GoogleSignin } from '@react-native-google-signin/google-signin';
import {
  deleteUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  type User,
} from 'firebase/auth';
import { COMMUNITY_FIREBASE_PROJECT } from '../config/appInfo';
import { FIREBASE_CONFIG, getFirebaseAuthInstance, GOOGLE_WEB_CLIENT_ID } from '../config/firebase';
import { deleteCommunityAccount } from './community';
import { stopSharingAll } from './shareLinks';

/** Thrown when the user backs out of the Google account picker: nothing was deleted. */
export class AccountDeletionCancelled extends Error {}

function currentUser(): User {
  const user = getFirebaseAuthInstance()?.currentUser;
  if (!user) throw new Error('You are not signed in. Sign in again, then delete your account.');
  return user;
}

function usesGoogle(user: User): boolean {
  return user.providerData.some((p) => p.providerId === 'google.com');
}

/** True when the signed-in account has only an email and password, so the password is needed. */
export function deletionNeedsPassword(): boolean {
  const user = getFirebaseAuthInstance()?.currentUser;
  return Boolean(user && !usesGoogle(user));
}

async function confirmIdentity(user: User, password: string): Promise<void> {
  if (!usesGoogle(user)) {
    if (!user.email) throw new Error('This account has no email address. Contact support to delete it.');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    return;
  }
  // AuthScreen configures Google Sign-In too, but it never mounts when a session is restored.
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID });
  const response = await GoogleSignin.signIn();
  if (response.type === 'cancelled') throw new AccountDeletionCancelled();
  const idToken = response.data.idToken;
  if (!idToken) throw new Error('Google did not confirm your account. Please try again.');
  await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken));
}

/**
 * Permanently delete the signed-in account. Firebase only allows this soon after a sign-in, so the
 * user confirms who they are first. Share links and the community account (posts, likes, comments,
 * uploads, including those from earlier versions of the app) go before the sign-in itself: if one
 * fails, the sign-in still exists and the user can simply try again.
 */
export async function deleteAccount(password: string): Promise<void> {
  const user = currentUser();
  await confirmIdentity(user, password);
  await stopSharingAll();
  // Lab and development builds sign in to another Firebase project, which has no community account.
  if (FIREBASE_CONFIG.projectId === COMMUNITY_FIREBASE_PROJECT) await deleteCommunityAccount();
  const google = usesGoogle(user);
  await deleteUser(user);
  if (google) await GoogleSignin.revokeAccess().catch(() => {});
}

export function accountDeletionErrorMessage(err: unknown): string {
  const code = String((err as { code?: unknown } | null)?.code ?? '');
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'That password is not correct.';
    case 'auth/user-mismatch':
      return 'Choose the same Google account you are signed in with.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Try again shortly.';
    case 'auth/network-request-failed':
      return 'No connection. Your account was not deleted; please try again.';
    default:
      return err instanceof Error && err.message ? err.message : 'Could not delete your account. Please try again.';
  }
}
