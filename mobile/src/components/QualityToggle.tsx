import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii } from '../theme';
import type { AiQualityPreset } from '../types';

interface QualityToggleProps {
  value: AiQualityPreset;
  onChange: (next: AiQualityPreset) => void;
  /** Shows a small spinner in the selected half while that size is loading. */
  loading?: boolean;
  disabled?: boolean;
}

/** The 8K | 4K switch used in the viewer and the share sheet. */
export function QualityToggle({ value, onChange, loading = false, disabled = false }: QualityToggleProps) {
  return (
    <View style={styles.track} accessibilityRole="radiogroup">
      {(['8k', '4k'] as const).map((size) => {
        const selected = value === size;
        return (
          <Pressable
            key={size}
            onPress={() => onChange(size)}
            disabled={disabled || selected}
            hitSlop={6}
            style={[styles.half, selected && styles.halfSelected]}
            accessibilityRole="radio"
            accessibilityLabel={size.toUpperCase()}
            accessibilityState={{ selected, disabled, busy: selected && loading }}
          >
            {selected && loading ? <ActivityIndicator size={12} color={colors.accentInk} /> : null}
            <Text style={[styles.text, selected && styles.textSelected]}>{size.toUpperCase()}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 38,
    padding: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.hudGlass,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
  },
  half: {
    minWidth: 46,
    paddingHorizontal: 10,
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfSelected: { backgroundColor: colors.accent },
  text: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  textSelected: { color: colors.accentInk },
});
