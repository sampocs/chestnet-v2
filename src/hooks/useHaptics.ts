import * as Haptics from 'expo-haptics';

// Module-level so callers get a stable object (safe in hook deps and memo props).
const haptics = {
  impact: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  success: () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  selection: () => Haptics.selectionAsync(),
};

export function useHaptics() {
  return haptics;
}
