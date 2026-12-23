import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, BottomSheet, ChoiceList, GroupHeading, GroupRow, PillButton, SettingsGroup, SettingsPage, sheetStyles } from './ui';
import { SUPPORT_EMAIL } from '../config/appInfo';
import { setAutoPublish } from '../services/autoPublish';
import { fetchProfileVisibility, type ProfileVisibility, saveProfileVisibility } from '../services/community';
import { getPreferences } from '../services/preferences';
import {
  chooseProfilePhoto,
  exportMyData,
  MAX_NAME_LENGTH,
  removeProfilePhoto,
  signedInSince,
  updateDisplayName,
  useProfilePhoto,
} from '../services/profile';
import { colors } from '../theme';
import type { AppUserSession, CaptureDraft, SavedPanoramaItem } from '../types';

type Sheet = 'name' | 'email' | 'methods' | 'devices' | 'visibility' | 'panoramas' | 'data';

/** "m••••••@gmail.com" */
function maskEmail(email: string): string {
  const at = email.indexOf('@');
  return at < 1 ? email : `${email[0]}••••••${email.slice(at)}`;
}

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

interface ManageAccountScreenProps {
  user: AppUserSession;
  savedPanoramas: SavedPanoramaItem[];
  drafts: CaptureDraft[];
  onBack: () => void;
  onUserChanged: () => void;
  onDeleteAccount: () => void;
}

/** Settings > Manage account (signed-in users only). */
export function ManageAccountScreen({
  user,
  savedPanoramas,
  drafts,
  onBack,
  onUserChanged,
  onDeleteAccount,
}: ManageAccountScreenProps) {
  const photo = useProfilePhoto(user.uid);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Null until the server has answered.
  const [visibility, setVisibility] = useState<ProfileVisibility | null>(null);
  const [newVisibility, setNewVisibility] = useState<ProfileVisibility>('public');
  const [everyone, setEveryone] = useState(getPreferences().autoPublishUid === user.uid);
  const [newEveryone, setNewEveryone] = useState(everyone);
  const isGoogle = user.providerLabel === 'Google';

  useEffect(() => {
    let active = true;
    fetchProfileVisibility()
      .then((value) => active && setVisibility(value))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.uid]);

  const openVisibility = () => {
    setNewVisibility(visibility ?? 'public');
    open('visibility');
  };
  const displayName = user.displayName || 'Boring360 account';
  const since = signedInSince();

  const open = (next: Sheet) => {
    setError(null);
    setSheet(next);
  };
  const close = () => {
    if (!busy) setSheet(null);
  };

  const run = async (task: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
      setSheet(null);
    } catch (err) {
      setError(messageOf(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = () => {
    chooseProfilePhoto(user.uid).catch((err) =>
      Alert.alert('Photo not changed', messageOf(err, 'Could not use that photo. Please try another one.'))
    );
  };
  const editPhoto = () => {
    Alert.alert('Profile photo', 'Your photo is shown only on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      ...(photo
        ? [{ text: 'Remove photo', style: 'destructive' as const, onPress: () => removeProfilePhoto(user.uid) }]
        : []),
      { text: 'Choose photo', onPress: pickPhoto },
    ]);
  };

  const errorText = error ? (
    <Text style={sheetStyles.error} accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  return (
    <SettingsPage title="Manage account" onBack={onBack}>
      <View style={styles.hero}>
        <Pressable onPress={editPhoto} accessibilityRole="button" accessibilityLabel="Change profile photo">
          <Avatar user={user} size={88} />
          <View style={styles.cameraBadge}>
            <Ionicons name="camera-outline" size={17} color={colors.textPrimary} />
          </View>
        </Pressable>
        <Text style={styles.name} numberOfLines={2}>
          {displayName}
        </Text>
        <Pressable
          onPress={() => {
            setName(user.displayName ?? '');
            open('name');
          }}
          style={({ pressed }) => [styles.editBtn, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="pencil-outline" size={17} color={colors.textPrimary} />
          <Text style={styles.editText}>Edit profile</Text>
        </Pressable>
      </View>

      <GroupHeading title="Sign-in & security" />
      <SettingsGroup>
        <GroupRow
          icon="mail-outline"
          title="Email address"
          subtitle={user.email ? maskEmail(user.email) : 'Not available'}
          chevron
          onPress={() => open('email')}
        />
        <GroupRow icon="key-outline" title="Sign-in methods" chevron onPress={() => open('methods')} />
        <GroupRow icon="phone-portrait-outline" title="Signed-in devices" chevron onPress={() => open('devices')} />
      </SettingsGroup>

      <GroupHeading title="Privacy & data" />
      <SettingsGroup>
        <GroupRow
          icon="person-outline"
          title="Profile visibility"
          value={visibility === null ? undefined : visibility === 'private' ? 'Private' : 'Public'}
          chevron
          onPress={openVisibility}
        />
        <GroupRow
          icon="eye-outline"
          title="New panoramas"
          subtitle="Who can see new captures"
          value={everyone ? 'Everyone' : 'Only me'}
          chevron
          onPress={() => {
            setNewEveryone(everyone);
            open('panoramas');
          }}
        />
        <GroupRow icon="download-outline" title="Download my data" chevron onPress={() => open('data')} />
      </SettingsGroup>

      <View style={styles.deleteGap} />
      <SettingsGroup>
        <GroupRow
          icon="trash-outline"
          title="Delete account"
          subtitle="Review what will be deleted"
          danger
          chevron
          onPress={onDeleteAccount}
        />
      </SettingsGroup>

      <BottomSheet visible={sheet === 'name'} title="Edit profile" onClose={close}>
        <TextInput
          value={name}
          onChangeText={setName}
          editable={!busy}
          maxLength={MAX_NAME_LENGTH}
          placeholder="Your name"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Your name"
          style={sheetStyles.input}
        />
        <Text style={sheetStyles.body}>Your new posts and comments in the community will use this name.</Text>
        {errorText}
        <PillButton
          label={busy ? 'Saving…' : 'Save'}
          disabled={busy || !name.trim() || name.trim() === user.displayName}
          onPress={() =>
            void run(async () => {
              await updateDisplayName(name);
              onUserChanged();
            }, 'Could not save your name. Check your connection and try again.')
          }
        />
      </BottomSheet>

      <BottomSheet visible={sheet === 'email'} title="Email address" onClose={close}>
        <Text style={sheetStyles.strong} selectable>
          {user.email ?? 'Not available'}
        </Text>
        <Text style={sheetStyles.body}>
          {isGoogle
            ? "This comes from your Google account and can't be changed here."
            : "You sign in with this address. It can't be changed here."}
        </Text>
      </BottomSheet>

      <BottomSheet visible={sheet === 'methods'} title="Sign-in methods" onClose={close}>
        <View style={styles.sheetLine}>
          <Ionicons
            name={isGoogle ? 'logo-google' : 'mail-outline'}
            size={20}
            color={colors.textPrimary}
          />
          <Text style={[sheetStyles.strong, styles.flex]}>{user.providerLabel}</Text>
          <Ionicons name="checkmark" size={18} color={colors.accent} />
          <Text style={sheetStyles.body}>Connected</Text>
        </View>
        <Text style={sheetStyles.body}>
          {isGoogle
            ? 'You sign in with your Google account, so Boring360 has no password for you.'
            : 'You sign in with your email and password. To change the password, sign out and choose Forgot password.'}
        </Text>
      </BottomSheet>

      <BottomSheet visible={sheet === 'devices'} title="Signed-in devices" onClose={close}>
        <View style={styles.sheetLine}>
          <Ionicons name="phone-portrait-outline" size={20} color={colors.textPrimary} />
          <View style={styles.flex}>
            <Text style={sheetStyles.strong}>This phone</Text>
            {since ? (
              <Text style={sheetStyles.body}>
                Signed in {since.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
              </Text>
            ) : null}
          </View>
        </View>
        <Text style={sheetStyles.body}>
          Other phones can't be listed here yet. To sign out on another phone, open Boring360 there and choose Sign out
          in Settings.
        </Text>
        {isGoogle ? (
          <PillButton
            label="Check my Google account"
            variant="secondary"
            onPress={() => void Linking.openURL('https://myaccount.google.com/device-activity').catch(() => {})}
          />
        ) : null}
      </BottomSheet>

      <BottomSheet visible={sheet === 'visibility'} title="Profile visibility" onClose={close}>
        <ChoiceList
          value={newVisibility}
          onChange={setNewVisibility}
          disabled={busy}
          options={[
            { value: 'public', title: 'Public', body: 'Everyone can see your community posts.' },
            { value: 'private', title: 'Private', body: 'Only you can see your community posts. Links you shared to them stop working.' },
          ]}
        />
        <Text style={sheetStyles.body}>Comments you write on other people's posts always show your name.</Text>
        {errorText}
        <PillButton
          label={busy ? 'Saving…' : 'Save'}
          disabled={busy || newVisibility === visibility}
          onPress={() =>
            void run(async () => {
              await saveProfileVisibility(newVisibility);
              setVisibility(newVisibility);
            }, 'Could not save. Check your connection and try again.')
          }
        />
      </BottomSheet>

      <BottomSheet visible={sheet === 'panoramas'} title="New panoramas" onClose={close}>
        <ChoiceList
          value={newEveryone}
          onChange={setNewEveryone}
          disabled={busy}
          options={[
            { value: false, title: 'Only me', body: 'New captures stay in your Library. You choose what to publish.' },
            { value: true, title: 'Everyone', body: 'When a 360° finishes, add its place and category, and it is posted to the community under your name.' },
          ]}
        />
        {newEveryone ? (
          <Text style={sheetStyles.body}>
            {visibility === 'private'
              ? 'Your profile is private, so for now only you will see these posts.'
              : 'Anyone will see the rooms and people in your photos. Scan only places you have permission to show, with nothing private, offensive or illegal.'}
          </Text>
        ) : null}
        <PillButton
          label={newEveryone && !everyone ? 'Agree and save' : 'Save'}
          disabled={busy || newEveryone === everyone}
          onPress={() =>
            void run(async () => {
              await setAutoPublish(user.uid, newEveryone);
              setEveryone(newEveryone);
            }, 'Could not save. Please try again.')
          }
        />
      </BottomSheet>

      <BottomSheet visible={sheet === 'data'} title="Download my data" onClose={close}>
        <Text style={sheetStyles.body}>
          Creates a file with your account details, settings, list of captures and community posts. Save the pictures
          themselves from the Library.
        </Text>
        <Text style={sheetStyles.body}>
          Comments and likes aren't in the file. For a copy of those, write to {SUPPORT_EMAIL}.
        </Text>
        {errorText}
        {busy ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <PillButton
            label="Create file"
            onPress={() =>
              void run(() => exportMyData(savedPanoramas, drafts), 'Could not create the file. Please try again.')
            }
          />
        )}
      </BottomSheet>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 12, marginTop: 20 },
  cameraBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.textPrimary,
    backgroundColor: colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.textPrimary, fontSize: 20, textAlign: 'center' },
  editBtn: {
    height: 44,
    paddingHorizontal: 22,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(243, 247, 239, 0.7)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  editText: { color: colors.textPrimary, fontSize: 15 },
  pressed: { opacity: 0.7 },
  deleteGap: { height: 16 },
  sheetLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
});
