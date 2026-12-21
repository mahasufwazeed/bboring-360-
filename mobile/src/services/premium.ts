import { Alert, Platform } from 'react-native';

/**
 * The 8K lock. Off while we are testing: everyone can view, download and share in 8K.
 * Turning it on keeps 8K free to look at, but downloading or sharing it needs premium (4K stays free).
 * Before turning it on: connect Google Play Billing in hasPremium(), and have the server check the
 * purchase before it hands out the 8K file or an 8K link, or the lock only exists inside the app.
 */
export const PREMIUM_8K_LOCKED: boolean = false;

function hasPremium(): boolean {
  return false; // no paid plan exists yet
}

/** May this user download or share the 8K file? */
export function canExport8k(): boolean {
  return !PREMIUM_8K_LOCKED || hasPremium();
}

/** Say that 8K needs premium, and offer the free 4K copy instead. */
export function offer4kInstead(action: string, onUse4k: () => void): void {
  const message = `You can view this 360° in 8K for free. To ${action} it in 8K you need premium. 4K is free.`;
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${message}\n\nUse 4K?`)) onUse4k();
    return;
  }
  Alert.alert('8K is a premium feature', message, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Use 4K', onPress: onUse4k },
  ]);
}
