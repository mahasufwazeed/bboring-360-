import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useCameraPermissions } from 'expo-camera';
import { DeviceMotion } from 'expo-sensors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SphereLogo } from './SphereLogo';
import { Avatar, GroupHeading, GroupRow, SettingsGroup, SettingsPage, Toggle } from './ui';
import { APP_VERSION, openSupportEmail, PRIVACY_POLICY_URL } from '../config/appInfo';
import { SHOW_DEV_SETTINGS } from '../config/variant';
import {
  type AppPreferences,
  getPreferences,
  setPreference,
  subscribePreferences,
} from '../services/preferences';
import { enableDailyTips, syncDailyTips } from '../services/dailyTips';
import {
  clearPreviewCache,
  formatMegabytes,
  previewCacheBytes,
  savedPanoramaBytes,
} from '../services/storageStats';
import { accentAlpha, colors, monoFont, radii, SCREEN_PADDING } from '../theme';
import type { AiQualityPreset, AppUserSession, SavedPanoramaItem } from '../types';

interface ProfileScreenProps {
  user: AppUserSession;
  aiQuality: AiQualityPreset;
  serverUrl: string;
  savedPanoramas: SavedPanoramaItem[];
  hasUnfinished: boolean;
  onSignIn: () => void;
  onOpenAccount: () => void;
  onOpenSubscription: () => void;
  onSignOut: () => void;
  onChangeAiQuality: (quality: AiQualityPreset) => void;
  onOpenGuide: () => void;
  onOpenServerSettings: () => void;
}

/** Settings tab: account, capture, storage, help. */
export function ProfileScreen({
  user,
  aiQuality,
  serverUrl,
  savedPanoramas,
  hasUnfinished,
  onSignIn,
  onOpenAccount,
  onOpenSubscription,
  onSignOut,
  onChangeAiQuality,
  onOpenGuide,
  onOpenServerSettings,
}: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const isGuest = user.mode === 'guest';
  const [prefs, setPrefs] = useState<AppPreferences>(getPreferences());
  const [qualityOpen, setQualityOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [motionAvailable, setMotionAvailable] = useState<boolean | null>(null);
  const [savedBytes, setSavedBytes] = useState(0);
  const [cacheBytes, setCacheBytes] = useState(0);

  useEffect(() => subscribePreferences(setPrefs), []);

  useEffect(() => {
    let active = true;
    DeviceMotion.isAvailableAsync()
      .then((ok) => active && setMotionAvailable(ok))
      .catch(() => active && setMotionAvailable(false));
    return () => {
      active = false;
    };
  }, []);

  const refreshStorage = useCallback(() => {
    setSavedBytes(savedPanoramaBytes());
    setCacheBytes(previewCacheBytes());
  }, []);

  // Sizes change when scans are saved or deleted, and when the app comes back to the front.
  useEffect(() => {
    refreshStorage();
  }, [refreshStorage, savedPanoramas]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshStorage();
    });
    return () => sub.remove();
  }, [refreshStorage]);

  const cameraGranted = cameraPermission?.granted ?? false;
  const cameraStatus =
    cameraPermission === null || motionAvailable === null
      ? 'Checking…'
      : !cameraGranted
        ? 'Allow'
        : motionAvailable
          ? 'Ready'
          : 'No sensor';
  const cameraSub =
    cameraPermission && !cameraGranted
      ? 'Tap to allow camera access for guided capture'
      : motionAvailable === false
        ? 'This phone has no motion sensor; guided capture needs one'
        : undefined;

  const handleCameraRow = () => {
    if (cameraPermission && !cameraGranted) void requestCameraPermission();
  };

  const handleClearCache = () => {
    clearPreviewCache();
    refreshStorage();
  };

  const confirmSignOut = () => {
    Alert.alert(isGuest ? 'Leave guest mode?' : 'Sign out?', 'Your saved panoramas stay on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: isGuest ? 'Leave' : 'Sign out', style: 'destructive', onPress: onSignOut },
    ]);
  };

  return (
    <View style={styles.root}>
      <SettingsPage title="Settings">
        <View style={styles.firstGroup}>
          <SettingsGroup>
            <Pressable
              onPress={isGuest ? onSignIn : onOpenAccount}
              style={({ pressed }) => [styles.accountRow, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel={isGuest ? 'Guest. Sign in with Google' : 'Manage account'}
            >
              <Avatar user={user} size={42} />
              <View style={styles.accountText}>
                <Text style={styles.accountName} numberOfLines={1}>
                  {isGuest ? 'Guest' : user.displayName || 'Boring360 account'}
                </Text>
                <Text style={styles.accountSub}>{isGuest ? 'Sign in with Google' : 'Manage account'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textPrimary} />
            </Pressable>
            <GroupRow icon="card-outline" title="Manage subscription" chevron onPress={onOpenSubscription} />
          </SettingsGroup>
        </View>

        <GroupHeading title="Capture" />
        <SettingsGroup>
          <GroupRow
            icon={<MaterialCommunityIcons name="vibrate" size={26} color={colors.textPrimary} />}
            title="Shutter vibration"
            subtitle="Vibrate after each shot"
            right={
              <Toggle
                value={prefs.hapticCues}
                onValueChange={(v) => void setPreference('hapticCues', v)}
                accessibilityLabel="Shutter vibration"
              />
            }
          />
          <GroupRow
            icon="scan-outline"
            title="Capture hints"
            subtitle="Show pivot and tilt prompts"
            right={
              <Toggle
                value={prefs.captureHints}
                onValueChange={(v) => void setPreference('captureHints', v)}
                accessibilityLabel="Capture hints"
              />
            }
          />
          <GroupRow
            icon="sparkles-outline"
            title="Output clarity"
            value={aiQuality === '4k' ? '4K' : '8K'}
            chevron
            onPress={() => setQualityOpen(true)}
          />
          <GroupRow
            icon="camera-outline"
            title="Camera & motion"
            subtitle={cameraSub}
            value={cameraStatus}
            valueOk={cameraStatus === 'Ready'}
            onPress={cameraPermission && !cameraGranted ? handleCameraRow : undefined}
          />
        </SettingsGroup>

        <GroupHeading title="Notifications" />
        <SettingsGroup>
          <GroupRow
            icon="bulb-outline"
            title="Daily tips"
            subtitle="One 360° fact or scanning tip each evening"
            right={
              <Toggle
                value={prefs.dailyTips}
                onValueChange={(on) => {
                  if (!on) {
                    void setPreference('dailyTips', false).then(() => syncDailyTips(false));
                    return;
                  }
                  void enableDailyTips().then((allowed) => {
                    void setPreference('dailyTips', allowed);
                    if (!allowed) {
                      Alert.alert(
                        'Notifications are off',
                        'To get daily tips, allow notifications for Boring360 in your phone settings.',
                        [
                          { text: 'Not now', style: 'cancel' },
                          { text: 'Open settings', onPress: () => void Linking.openSettings() },
                        ]
                      );
                    }
                  });
                }}
                accessibilityLabel="Daily tips"
              />
            }
          />
        </SettingsGroup>

        <GroupHeading title="Storage" />
        <SettingsGroup>
          <GroupRow
            icon="images-outline"
            title="Saved panoramas"
            subtitle={hasUnfinished ? 'Includes unfinished captures' : undefined}
            value={formatMegabytes(savedBytes)}
          />
          <GroupRow
            icon={<MaterialCommunityIcons name="broom" size={25} color={colors.textPrimary} />}
            title="Clear preview cache"
            subtitle="Keeps saved panoramas"
            value={formatMegabytes(cacheBytes)}
            onPress={handleClearCache}
            disabled={cacheBytes <= 0}
          />
        </SettingsGroup>

        <GroupHeading title="Help & legal" />
        <SettingsGroup>
          <GroupRow icon="book-outline" title="Capture guide" chevron onPress={onOpenGuide} />
          {SHOW_DEV_SETTINGS ? (
            <GroupRow
              icon="server-outline"
              title="Studio server URL"
              subtitle={serverUrl.replace(/^https?:\/\//i, '')}
              chevron
              onPress={onOpenServerSettings}
            />
          ) : null}
          <GroupRow icon="mail-outline" title="Contact support" chevron onPress={() => openSupportEmail()} />
          <GroupRow
            icon="shield-checkmark-outline"
            title="Privacy policy"
            chevron
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
          />
          <GroupRow icon="information-circle-outline" title="About Boring360" chevron onPress={() => setAboutOpen(true)} />
        </SettingsGroup>

        <Pressable
          onPress={confirmSignOut}
          style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
        >
          <Text style={styles.signOutText}>{isGuest ? 'Leave guest mode' : 'Sign out'}</Text>
        </Pressable>
      </SettingsPage>

      <Modal visible={qualityOpen} animationType="slide" transparent onRequestClose={() => setQualityOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setQualityOpen(false)}>
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.sheetTitle}>Output clarity</Text>
            <Text style={styles.sheetHint}>Resolution of your finished 360° panorama.</Text>
            {(
              [
                ['8k', '8K Ultra · Default', '8192 × 4096 · most detail, and you get a 4K copy too'],
                ['4k', '4K only', '4096 × 2048 · smaller files for slow internet or a full phone'],
              ] as const
            ).map(([preset, title, sub]) => {
              const selected = aiQuality === preset;
              return (
                <Pressable
                  key={preset}
                  onPress={() => {
                    onChangeAiQuality(preset);
                    setQualityOpen(false);
                  }}
                  style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && { opacity: 0.85 }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <View style={styles.optionText}>
                    <Text style={styles.optionTitle}>{title}</Text>
                    <Text style={styles.optionSub}>{sub}</Text>
                  </View>
                  <Ionicons
                    name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={selected ? colors.accent : colors.textMuted}
                  />
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={aboutOpen} animationType="slide" transparent onRequestClose={() => setAboutOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setAboutOpen(false)}>
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.aboutHero}>
              <SphereLogo size={48} cutoutColor={colors.panel} />
              <View style={{ gap: 2 }}>
                <Text style={styles.sheetTitle}>Boring360</Text>
                <Text style={styles.aboutVersion}>Version {APP_VERSION}</Text>
              </View>
            </View>
            <View style={styles.aboutBox}>
              <Text style={styles.aboutBoxTitle}>360° studio in your pocket</Text>
              <Text style={styles.aboutBoxBody}>
                Turn on the spot while the app guides each shot; the cloud studio stitches them into one
                full sphere you can explore, save and share.
              </Text>
            </View>
            <View style={styles.aboutBox}>
              <Text style={styles.aboutBoxTitle}>Privacy first</Text>
              <Text style={styles.aboutBoxBody}>
                Photos you upload are used to build your panorama. Finished panoramas are saved on this
                phone. The privacy policy explains what we keep and for how long.
              </Text>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  firstGroup: { marginTop: 14 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10 },
  accountText: { flex: 1, gap: 1 },
  accountName: { color: colors.textPrimary, fontSize: 16, fontWeight: '500' },
  accountSub: { color: colors.textPrimary, opacity: 0.82, fontSize: 13.5 },
  signOut: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 10, paddingHorizontal: 2 },
  signOutText: { color: '#F0705F', fontSize: 15.5, fontWeight: '500' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.panel,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
    padding: SCREEN_PADDING,
    gap: 14,
  },
  sheetTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
  sheetHint: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  optionSelected: { backgroundColor: accentAlpha(0.12), borderColor: colors.accentBorder },
  optionText: { flex: 1, gap: 3 },
  optionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  optionSub: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  aboutHero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  aboutVersion: { color: colors.accent, fontFamily: monoFont, fontSize: 12 },
  aboutBox: {
    padding: 15,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    gap: 5,
  },
  aboutBoxTitle: { color: colors.textPrimary, fontSize: 14.5, fontWeight: '600' },
  aboutBoxBody: { color: colors.textSecondary, fontSize: 13.5, lineHeight: 20 },
});
