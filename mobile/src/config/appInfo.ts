import { Alert, Linking } from 'react-native';

/** Shown in Settings > About. Keep in step with `version` in app.json. */
export const APP_VERSION = '1.1.0';

/**
 * The company server (AWS) that holds the community feed, its accounts and the public pages listed
 * on Google Play for com.boring360.app. Scans do not use it: they go to the studio server.
 */
export const COMMUNITY_API_URL = 'https://api.boring360.com';

export const WEBSITE_URL = 'https://boring360.com/';
export const PRIVACY_POLICY_URL = `${COMMUNITY_API_URL}/privacy`;
export const SUPPORT_EMAIL = 'support@boring360.com';

/** Open a new email to support; phones without an email app get the address instead. */
export function openSupportEmail(subject = 'Boring360 support'): void {
  Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`).catch(() =>
    Alert.alert('Contact support', `Write to us at ${SUPPORT_EMAIL}.`)
  );
}

/** The only Firebase project whose sign-ins the community server accepts. */
export const COMMUNITY_FIREBASE_PROJECT = 'boring360';
