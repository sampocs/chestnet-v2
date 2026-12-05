export const lightColors = {
  // Backgrounds
  background: '#F5F6F8',
  surface: '#FFFFFF',
  surfaceHover: '#F0F1F4',

  // Primary accent
  primary: '#0FA56C',
  primaryText: '#07774C',
  primaryMuted: '#E2F4EA',
  todayText: '#07945E',

  // Progress bar + day dots
  progressStart: '#5EDBA5',
  progressEnd: '#0A9A63',
  dotFilled: '#10B077',
  dotFuture: '#B7E6CF',
  track: '#E4E6EA',
  historyTrack: '#EEF0F2',

  // Text hierarchy
  textPrimary: '#0B0C0F',
  textSecondary: '#5B6070',
  textTertiary: '#9095A1',

  // Semantic
  danger: '#D93C42',
  dangerMuted: '#FDECEC',
  overBar: '#E5484D',

  // Structural
  hairline: 'rgba(11,12,15,0.05)',
  inputBg: '#F3F4F6',
  scrim: 'rgba(11,12,15,0.28)',
  dropBorder: '#7FD3AE',
  dropBg: 'rgba(16,176,119,0.06)',
  divider: 'rgba(11,12,15,0.08)',
  cardBorder: 'rgba(16,176,119,0.35)',
  chartBar: '#7FD3AE',
  tabBarBg: 'rgba(250,250,252,0.88)',

  // Extraneous bucket
  extraneous: '#8EA6E6',
  extraneousStrong: '#3557B7',
  extraneousMuted: '#E8EEFB',
};

export type Colors = typeof lightColors;

export const darkColors: Colors = {
  // Backgrounds
  background: '#0D0F17',
  surface: '#1E2235',
  surfaceHover: '#282D42',

  // Primary accent
  primary: '#10B981',
  primaryText: '#34D399',
  primaryMuted: 'rgba(16,185,129,0.15)',
  todayText: '#34D399',

  // Progress bar + day dots
  progressStart: '#34D399',
  progressEnd: '#10B981',
  dotFilled: '#10B981',
  dotFuture: '#2F5E4A',
  track: '#323745',
  historyTrack: '#2A2F42',

  // Text hierarchy
  textPrimary: '#F0F0F3',
  textSecondary: '#9BA1B0',
  textTertiary: '#848B9E',

  // Semantic
  danger: '#F082A0',
  dangerMuted: 'rgba(240,130,160,0.15)',
  overBar: '#F0647E',

  // Structural
  hairline: 'rgba(255,255,255,0.06)',
  inputBg: '#1A1E2B',
  scrim: 'rgba(0,0,0,0.5)',
  dropBorder: 'rgba(16,185,129,0.55)',
  dropBg: 'rgba(16,185,129,0.08)',
  divider: 'rgba(255,255,255,0.08)',
  cardBorder: 'rgba(16,185,129,0.4)',
  chartBar: 'rgba(16,185,129,0.45)',
  tabBarBg: 'rgba(17,20,32,0.92)',

  // Extraneous bucket
  extraneous: 'rgba(110,140,230,0.55)',
  extraneousStrong: '#7D9BF0',
  extraneousMuted: 'rgba(110,140,230,0.15)',
};

// Each entry names the exact Inter face; React Native can't combine a custom
// fontFamily with fontWeight. Money values add fontVariant tabular-nums at the call site.
export const typography = {
  displayLarge: { fontFamily: 'Inter_700Bold', fontSize: 56, letterSpacing: -2.2 },
  display: { fontFamily: 'Inter_700Bold', fontSize: 48, letterSpacing: -1.9 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 34, letterSpacing: -1.2 },
  headline: { fontFamily: 'Inter_600SemiBold', fontSize: 17, letterSpacing: -0.3 },
  body: { fontFamily: 'Inter_400Regular', fontSize: 16, letterSpacing: -0.2 },
  bodyStrong: { fontFamily: 'Inter_600SemiBold', fontSize: 16, letterSpacing: -0.2 },
  subheading: { fontFamily: 'Inter_600SemiBold', fontSize: 14, letterSpacing: -0.15 },
  caption: { fontFamily: 'Inter_500Medium', fontSize: 13, letterSpacing: 0 },
  pill: { fontFamily: 'Inter_600SemiBold', fontSize: 12.5, letterSpacing: 0 },
  tab: { fontFamily: 'Inter_500Medium', fontSize: 10.5, letterSpacing: 0 },
} as const;

export const tabularNums = ['tabular-nums'] as ('tabular-nums')[];

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
} as const;

export const shadows = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  elevated: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 6,
  },
} as const;
