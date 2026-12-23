import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Ellipse } from 'react-native-svg';
import { SphereLogo } from './SphereLogo';
import { useProfilePhoto } from '../services/profile';
import { colors, displayFont, radii, TAB_BAR_HEIGHT } from '../theme';
import type { AppUserSession } from '../types';

/** "Boring360" wordmark: the B-face disc stands in for the "B". */
export function Wordmark({ height = 34 }: { height?: number }) {
  const fontSize = Math.round(height * 0.92);
  return (
    <View style={[styles.wordmarkRow, { height }]} accessibilityRole="header" accessibilityLabel="Boring360">
      <SphereLogo size={height} />
      <Text style={[styles.wordmarkText, { fontSize, lineHeight: height + 2, marginLeft: -height * 0.06 }]}>
        oring
        <Text style={styles.wordmarkNum}>360</Text>
      </Text>
    </View>
  );
}

/** Up to two initials: "Guest" -> "GU", "Ada King Lovelace" -> "AL". */
export function userInitials(user: AppUserSession | null): string {
  const source = (user?.displayName || user?.email?.split('@')[0] || 'Guest').trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase() || 'GU';
}

/** Google sends a 96 px picture; ask for one sharp enough for the biggest avatar. */
function accountPhotoUri(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/=s\d+(-c)?$/, '=s256-c');
}

/** The photo picked in the app, else the sign-in account's picture, else initials. */
export function Avatar({ user, size = 52 }: { user: AppUserSession | null; size?: number }) {
  const picked = useProfilePhoto(user?.uid);
  const account = accountPhotoUri(user?.photoURL);
  const [failedUri, setFailedUri] = React.useState<string | null>(null);
  const photo = picked ?? (account !== failedUri ? account : null);
  if (photo) {
    return (
      <Image
        source={{ uri: photo }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent }}
        onError={() => {
          if (photo === account) setFailedUri(account);
        }}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.avatarText, { fontSize: Math.round(size * 0.34) }]}>{userInitials(user)}</Text>
    </View>
  );
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Big rounded pill: lime (primary) or dark outlined (secondary). */
export function PillButton({
  label,
  onPress,
  variant = 'primary',
  trailingArrow,
  icon,
  disabled,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  trailingArrow?: boolean;
  icon?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const primary = variant === 'primary';
  const ink = primary ? colors.accentInk : colors.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.pill,
        primary ? styles.pillPrimary : styles.pillSecondary,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={20} color={ink} /> : null}
      <Text style={[styles.pillText, { color: ink }]} numberOfLines={1}>
        {label}
      </Text>
      {trailingArrow ? <Ionicons name="arrow-forward" size={22} color={ink} style={styles.pillArrow} /> : null}
    </Pressable>
  );
}

/** Lime pill switch from the settings reference. */
export function Toggle({
  value,
  onValueChange,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  accessibilityLabel: string;
}) {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [anim, value]);

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      hitSlop={12}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={accessibilityLabel}
      style={[styles.toggleTrack, value ? styles.toggleTrackOn : styles.toggleTrackOff]}
    >
      <Animated.View
        style={[
          styles.toggleKnob,
          { backgroundColor: value ? colors.canvas : colors.textSecondary },
          { transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 17] }) }] },
        ]}
      />
    </Pressable>
  );
}

/** Lime heading above a settings group. */
export function GroupHeading({ title }: { title: string }) {
  return (
    <Text style={styles.groupHeading} accessibilityRole="header">
      {title}
    </Text>
  );
}

/** Rounded card holding GroupRows, with a hairline between them. */
export function SettingsGroup({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children);
  return (
    <View style={styles.group}>
      {rows.map((row, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={styles.groupDivider} /> : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

/** One settings row: icon, title + subtitle, then a value / control / chevron. */
export function GroupRow({
  icon,
  title,
  subtitle,
  value,
  valueOk,
  right,
  chevron,
  danger,
  disabled,
  onPress,
}: {
  /** An Ionicons name, or any element of about the same size. */
  icon: IconName | React.ReactElement;
  title: string;
  subtitle?: string;
  value?: string;
  /** Shows a lime tick before the value. */
  valueOk?: boolean;
  right?: React.ReactNode;
  chevron?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <View style={styles.groupIcon}>
        {typeof icon === 'string' ? <Ionicons name={icon} size={25} color={colors.textPrimary} /> : icon}
      </View>
      <View style={styles.groupText}>
        <Text style={[styles.groupTitle, danger && { color: '#F59A8C' }]}>{title}</Text>
        {subtitle ? <Text style={styles.groupSub}>{subtitle}</Text> : null}
      </View>
      {valueOk ? <Ionicons name="checkmark" size={19} color={colors.accent} /> : null}
      {value ? <Text style={styles.groupValue}>{value}</Text> : null}
      {right}
      {chevron ? <Ionicons name="chevron-forward" size={20} color={colors.textPrimary} /> : null}
    </>
  );
  const rowStyle = [styles.groupRow, disabled && styles.disabled];
  if (!onPress) return <View style={rowStyle}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [...rowStyle, pressed && styles.groupPressed]}
    >
      {body}
    </Pressable>
  );
}

/** Scrolling settings page: thin title, orbit drawing, and a back link on inner pages. */
export function SettingsPage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack?: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[
        styles.pageContent,
        { paddingTop: insets.top + 8, paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8) + 24 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.pageOrbit, { top: insets.top + 10 }]} pointerEvents="none">
        <Svg width={92} height={48} viewBox="0 0 92 48" fill="none">
          <Ellipse cx="45" cy="26" rx="43" ry="15" stroke="rgba(243,247,239,0.4)" strokeWidth={0.7} transform="rotate(-16 45 26)" />
          <Ellipse cx="45" cy="26" rx="30" ry="9.5" stroke="rgba(243,247,239,0.4)" strokeWidth={0.7} transform="rotate(-16 45 26)" />
          <Circle cx="71" cy="8" r="3.8" fill={colors.accent} />
        </Svg>
      </View>
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [styles.backLink, pressed && styles.groupPressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to Settings"
        >
          <Ionicons name="arrow-back" size={21} color={colors.textPrimary} />
          <Text style={styles.backText}>Settings</Text>
        </Pressable>
      ) : null}
      <Text style={styles.pageTitle} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </ScrollView>
  );
}

/** Sheet from the bottom edge; tapping outside closes it. */
export function BottomSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.sheetBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Pick one of a few options, each with a line of explanation. */
export function ChoiceList<T extends string | boolean>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T;
  options: { value: T; title: string; body: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.choices} accessibilityRole="radiogroup">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            style={[styles.choice, selected && styles.choiceSelected]}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
          >
            <Ionicons
              name={selected ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={selected ? colors.accent : colors.textSecondary}
            />
            <View style={styles.choiceText}>
              <Text style={sheetStyles.strong}>{option.title}</Text>
              <Text style={sheetStyles.body}>{option.body}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Text and fields inside a BottomSheet. */
export const sheetStyles = StyleSheet.create({
  strong: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  body: { color: colors.textSecondary, fontSize: 14.5, lineHeight: 21 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.elevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.textPrimary,
    fontSize: 16,
  },
});

const styles = StyleSheet.create({
  wordmarkRow: { flexDirection: 'row', alignItems: 'center' },
  wordmarkText: {
    color: colors.accent,
    fontWeight: '600',
    letterSpacing: -0.8,
    includeFontPadding: false,
  },
  wordmarkNum: { fontFamily: displayFont, fontWeight: '300', letterSpacing: -0.5 },
  avatar: {
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: colors.accentInk, fontWeight: '700' },
  pill: {
    height: 58,
    borderRadius: radii.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    gap: 6,
  },
  pillPrimary: { backgroundColor: colors.accent },
  pillSecondary: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  pillText: { fontSize: 17.5, fontWeight: '500', letterSpacing: -0.2 },
  pillArrow: { marginLeft: -2 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.45 },
  toggleTrack: {
    width: 41,
    height: 23,
    borderRadius: 12,
    paddingHorizontal: 3.5,
    justifyContent: 'center',
  },
  toggleTrackOn: { backgroundColor: colors.accent },
  toggleTrackOff: { backgroundColor: 'rgba(255,255,255,0.16)' },
  toggleKnob: { width: 17, height: 17, borderRadius: 9 },
  groupHeading: { marginTop: 20, marginBottom: 10, marginLeft: 2, color: colors.accent, fontSize: 15.5 },
  group: { borderRadius: radii.md, backgroundColor: colors.panel, paddingHorizontal: 12 },
  groupDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(243, 247, 239, 0.18)' },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50, paddingVertical: 8 },
  groupPressed: { opacity: 0.6 },
  groupIcon: { width: 42, alignItems: 'center' },
  groupText: { flex: 1, gap: 1, paddingLeft: 4 },
  groupTitle: { color: colors.textPrimary, fontSize: 15.5, fontWeight: '500' },
  groupSub: { color: colors.textPrimary, opacity: 0.82, fontSize: 13, lineHeight: 18 },
  groupValue: { color: colors.textPrimary, opacity: 0.9, fontSize: 14.5 },
  page: { flex: 1, backgroundColor: colors.canvas },
  pageContent: { paddingHorizontal: 20 },
  pageOrbit: { position: 'absolute', right: 22 },
  backLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, minHeight: 36 },
  backText: { color: colors.textPrimary, fontSize: 15 },
  pageTitle: {
    marginTop: 4,
    color: colors.textPrimary,
    fontFamily: displayFont,
    fontWeight: '300',
    fontSize: 31,
    lineHeight: 42,
    letterSpacing: -0.4,
  },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  sheet: {
    padding: 24,
    gap: 14,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    backgroundColor: colors.panel,
  },
  choices: { gap: 10 },
  choice: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  choiceSelected: { borderColor: colors.accent, backgroundColor: colors.elevated },
  choiceText: { flex: 1, gap: 2 },
  sheetTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
});
