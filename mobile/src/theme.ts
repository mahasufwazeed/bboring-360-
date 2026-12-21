import { Platform } from 'react-native';

// Boring360 palette (UI upgrade, 2026-12-10): deep forest-green canvas with a bright lime accent,
// taken from the B-face logo (assets/new-logo-source.jpg) and the reference screens.
// Main app and Lab use the same palette; the Lab capture flow (LAB_UI) is a separate switch.
export const colors = {
  /** Same green as the native splash in app.json. */
  canvas: '#07422A',
  panel: '#0E5136',
  elevated: '#175C40',
  interactive: '#22694B',
  hudGlass: 'rgba(25, 48, 35, 0.86)',
  hudGlassStrong: 'rgba(22, 42, 31, 0.95)',
  borderSubtle: 'rgba(255, 255, 255, 0.07)',
  borderStrong: 'rgba(255, 255, 255, 0.16)',
  /** Hairline between settings rows. */
  divider: 'rgba(255, 255, 255, 0.08)',
  textPrimary: '#F3F7EF',
  textSecondary: '#A9BDAE',
  textMuted: '#7E9584',
  accent: '#A6EA3F',
  accentPressed: '#8FD12E',
  accentInk: '#1B3324',
  accentTint: 'rgba(166, 234, 63, 0.14)',
  accentBorder: 'rgba(166, 234, 63, 0.50)',
  /** Capture target dot / direction arrow. */
  highlight: '#A6EA3F',
  ok: '#A6EA3F',
  okTint: 'rgba(166, 234, 63, 0.14)',
  okBorder: 'rgba(166, 234, 63, 0.50)',
  warn: '#F2B705',
  warnTint: 'rgba(242, 183, 5, 0.14)',
  warnBorder: 'rgba(242, 183, 5, 0.42)',
  danger: '#F2455C',
  dangerTint: 'rgba(242, 69, 92, 0.14)',
  dangerBorder: 'rgba(242, 69, 92, 0.42)',
  overlay: 'rgba(22, 42, 31, 0.92)',
};

/** RGB of the accent, for translucent accent fills: `accentAlpha(0.14)`. */
const ACCENT_RGB = '166, 234, 63';
export function accentAlpha(alpha: number): string {
  return `rgba(${ACCENT_RGB}, ${alpha})`;
}

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 26,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

/** Side padding of the tab screens. */
export const SCREEN_PADDING = 24;

/** Floating dock, and the gap between it and the system inset. */
export const DOCK_HEIGHT = 56;
export const DOCK_GAP = 6;

/** Space the dock takes above the system inset. */
export const TAB_BAR_HEIGHT = DOCK_HEIGHT + DOCK_GAP;

export const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

/** Light display text (big thin headlines in the reference screens). */
export const displayFont = Platform.select({
  android: 'sans-serif-light',
  default: undefined,
});
