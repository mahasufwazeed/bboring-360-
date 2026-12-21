import React, { useState } from 'react';
import { Alert, Linking, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Ellipse, Line, Path } from 'react-native-svg';
import { BottomSheet, GroupHeading, GroupRow, PillButton, SettingsGroup, SettingsPage, sheetStyles } from './ui';
import { openSupportEmail, SUPPORT_EMAIL } from '../config/appInfo';
import { CommunityError, sendUpgradeRequest } from '../services/community';
import { colors, radii } from '../theme';
import type { AppUserSession } from '../types';

const PLAY_ORDERS_URL = 'https://play.google.com/store/account/orderhistory';
const PLAY_SUBSCRIPTIONS_URL = 'https://play.google.com/store/account/subscriptions?package=com.boring360.app';

const FAQ = [
  ['Is Boring360 free?', 'Yes. Scanning, saving, sharing and the community are free right now.'],
  ['Can I be charged?', 'No. There is nothing to buy in the app, so nothing can be charged.'],
  ['When will paid plans arrive?', "We haven't set a date. You can send us a request from View upgrade options."],
] as const;

const openUrl = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Could not open Google Play'));

interface ManageSubscriptionScreenProps {
  user: AppUserSession;
  onBack: () => void;
  onSignIn: () => void;
}

/**
 * Settings > Manage subscription. There are no paid plans yet, so this says only what is true:
 * the free plan without a scan limit, and a request form that reaches the team.
 */
export function ManageSubscriptionScreen({ user, onBack, onSignIn }: ManageSubscriptionScreenProps) {
  const isGuest = user.mode === 'guest';
  const [sheet, setSheet] = useState<'upgrade' | 'faq' | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (state !== 'sending') setSheet(null);
  };

  const send = async () => {
    if (state === 'sending' || !user.email) return;
    setState('sending');
    setError(null);
    try {
      await sendUpgradeRequest({ name: user.displayName || user.email.split('@')[0], email: user.email, message: note });
      setState('sent');
      setNote('');
    } catch (err) {
      setState('idle');
      setError(
        err instanceof CommunityError && err.status === 0
          ? 'No connection. Please try again.'
          : `Could not send your request. You can write to ${SUPPORT_EMAIL} instead.`
      );
    }
  };

  return (
    <SettingsPage title="Manage subscription" onBack={onBack}>
      <View style={styles.planCard}>
        <View style={styles.planTop}>
          <View style={styles.planText}>
            <Text style={styles.planLabel}>Current plan</Text>
            <Text style={styles.planName}>Free plan</Text>
          </View>
          <GlobeArt />
        </View>
        <View style={styles.rule} />
        <View style={styles.scans}>
          <Ionicons name="aperture-outline" size={27} color={colors.textPrimary} />
          <Text style={styles.scansText}>
            <Text style={styles.scansStrong}>No limit</Text> on scans right now
          </Text>
        </View>
        <PillButton
          label="View upgrade options"
          trailingArrow
          onPress={() => {
            setState('idle');
            setError(null);
            setSheet('upgrade');
          }}
          style={styles.planButton}
        />
      </View>

      <GroupHeading title="Billing" />
      <SettingsGroup>
        <GroupRow icon="receipt-outline" title="Purchase history" chevron onPress={() => openUrl(PLAY_ORDERS_URL)} />
        <GroupRow
          icon="logo-google-playstore"
          title="Manage in Google Play"
          subtitle="View or cancel a paid subscription"
          chevron
          onPress={() => openUrl(PLAY_SUBSCRIPTIONS_URL)}
        />
        <GroupRow
          icon="refresh-outline"
          title="Restore purchases"
          subtitle="Already paid on another device?"
          chevron
          onPress={() =>
            Alert.alert(
              'Nothing to restore',
              `Boring360 has no paid plans yet, so there are no purchases to bring back. If you were charged, write to ${SUPPORT_EMAIL}.`
            )
          }
        />
      </SettingsGroup>

      <GroupHeading title="Help" />
      <SettingsGroup>
        <GroupRow icon="help-circle-outline" title="Subscription FAQ" chevron onPress={() => setSheet('faq')} />
        <GroupRow icon="mail-outline" title="Contact support" chevron onPress={() => openSupportEmail('Boring360 subscription')} />
      </SettingsGroup>

      <BottomSheet visible={sheet === 'upgrade'} title="Upgrade options" onClose={close}>
        {state === 'sent' ? (
          <>
            <Text style={sheetStyles.body}>Your request was sent. We'll reply to {user.email}.</Text>
            <PillButton label="Done" onPress={close} />
          </>
        ) : isGuest || !user.email ? (
          <>
            <Text style={sheetStyles.body}>
              Paid plans aren't available yet. Sign in to tell us what you need, and we'll reply by email.
            </Text>
            <PillButton
              label="Sign in"
              onPress={() => {
                setSheet(null);
                onSignIn();
              }}
            />
          </>
        ) : (
          <>
            <Text style={sheetStyles.body}>
              Paid plans aren't available yet. Tell us what you need, for example more scans for your business, and
              we'll reply by email.
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              editable={state === 'idle'}
              maxLength={1000}
              multiline
              textAlignVertical="top"
              placeholder="What would you use it for? (optional)"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="What would you use it for, optional"
              style={[sheetStyles.input, styles.note]}
            />
            <Text style={sheetStyles.body}>Sends your name, {user.email} and this note to the Boring360 team.</Text>
            {error ? (
              <Text style={sheetStyles.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}
            <PillButton
              label={state === 'sending' ? 'Sending…' : 'Send request'}
              disabled={state === 'sending'}
              onPress={() => void send()}
            />
          </>
        )}
      </BottomSheet>

      <BottomSheet visible={sheet === 'faq'} title="Subscription FAQ" onClose={close}>
        {FAQ.map(([question, answer]) => (
          <View key={question} style={styles.faq}>
            <Text style={sheetStyles.strong}>{question}</Text>
            <Text style={sheetStyles.body}>{answer}</Text>
          </View>
        ))}
      </BottomSheet>
    </SettingsPage>
  );
}

function GlobeArt() {
  const line = { stroke: colors.textPrimary, strokeWidth: 0.9, fill: 'none' } as const;
  return (
    <Svg width={132} height={88} viewBox="0 0 132 88">
      <Circle cx="64" cy="44" r="40" {...line} />
      <Ellipse cx="64" cy="44" rx="27" ry="40" {...line} />
      <Ellipse cx="64" cy="44" rx="11" ry="40" {...line} />
      <Line x1="24" y1="44" x2="104" y2="44" {...line} />
      <Path d="M29.5 24 Q64 32 98.5 24 M29.5 64 Q64 56 98.5 64" {...line} />
      {/* The far side of the orbit is hidden behind the globe. */}
      <Path
        d="M25 44 C6 51 -2 59 3 64 C12 72 58 64 94 49 C126 36 136 26 127 23 C122 21 111 22 100 25"
        stroke={colors.accent}
        strokeWidth={1.6}
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx="116" cy="22.5" r="4.2" fill={colors.accent} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  planCard: { marginTop: 18, padding: 14, borderRadius: radii.md, backgroundColor: colors.panel },
  planTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  planText: { gap: 4, flexShrink: 1 },
  planLabel: { color: colors.accent, fontSize: 14.5 },
  planName: { color: colors.textPrimary, fontSize: 27, fontWeight: '600' },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 12, backgroundColor: 'rgba(243, 247, 239, 0.45)' },
  scans: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  scansText: { flex: 1, color: colors.textPrimary, fontSize: 17 },
  scansStrong: { color: colors.accent, fontWeight: '700' },
  planButton: { height: 48, marginTop: 14 },
  note: { minHeight: 92 },
  faq: { gap: 3 },
});
