import React, { useEffect, useRef } from 'react';
import { Alert, Animated, Easing, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { WEBSITE_URL } from '../config/appInfo';
import { colors } from '../theme';

/** The card shown when the round badge on the floor of a 360° is tapped. */
export function WebsiteCard({ onClose }: { onClose: () => void }) {
  const shown = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(shown, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.back(1.4)),
      useNativeDriver: true,
    }).start();
  }, [shown]);

  const visit = () => {
    onClose();
    Linking.openURL(WEBSITE_URL).catch(() =>
      Alert.alert('Could not open the website', 'Please visit boring360.com in your browser.')
    );
  };

  return (
    <Animated.View
      style={[
        styles.backdrop,
        { opacity: shown.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) },
      ]}
      accessibilityViewIsModal
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <Animated.View
        style={[
          styles.card,
          {
            transform: [
              { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) },
              { scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
            ],
          },
        ]}
      >
        <Image source={require('../../assets/floor-badge.png')} style={styles.badge} accessibilityIgnoresInvertColors />
        <Text style={styles.title}>Visit our website</Text>
        <Text style={styles.copy}>See what else you can do with 360° at boring360.com</Text>
        <Pressable
          onPress={visit}
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          accessibilityRole="link"
          accessibilityLabel="Open boring360.com"
        >
          <Text style={styles.primaryText}>Open boring360.com</Text>
        </Pressable>
        <Pressable onPress={onClose} style={styles.secondary} accessibilityRole="button" accessibilityLabel="Not now">
          <View>
            <Text style={styles.secondaryText}>Not now</Text>
          </View>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(4, 22, 14, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  card: {
    width: '100%',
    maxWidth: 330,
    paddingTop: 28,
    paddingHorizontal: 24,
    paddingBottom: 12,
    borderRadius: 28,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 16 },
  },
  badge: { width: 116, height: 116, marginBottom: 18 },
  title: { color: colors.textPrimary, fontSize: 24, fontWeight: '500', letterSpacing: -0.3 },
  copy: { color: colors.textSecondary, fontSize: 14.5, lineHeight: 21, textAlign: 'center', marginTop: 6, marginBottom: 20 },
  primary: {
    alignSelf: 'stretch',
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { backgroundColor: colors.accentPressed },
  primaryText: { color: colors.accentInk, fontSize: 15.5, fontWeight: '700' },
  secondary: { alignSelf: 'stretch', height: 46, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.textSecondary, fontSize: 14.5, fontWeight: '600' },
});
