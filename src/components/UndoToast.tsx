import React, { useEffect, useMemo, useRef } from 'react';
import { Text, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { Colors, typography, spacing, shadows } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

const VISIBLE_MS = 4000;

interface UndoToastProps {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
  style?: StyleProp<ViewStyle>;
}

// "<message> · Undo", e.g. "Deleted Coffee" or "Moved to Extraneous". Auto-dismisses after 4s; remount (new key) to restart the timer.
export function UndoToast({ message, onUndo, onDismiss, style }: UndoToastProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  useEffect(() => {
    const timer = setTimeout(() => onDismissRef.current(), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Animated.View entering={FadeInDown} exiting={FadeOutDown} style={[styles.toast, style]}>
      <Text style={styles.message} numberOfLines={1}>
        {message}
      </Text>
      <Text style={styles.separator}>·</Text>
      <Pressable testID="undo-toast-action" onPress={onUndo} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.6 }}>
        <Text style={styles.undo}>Undo</Text>
      </Pressable>
    </Animated.View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    toast: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      borderRadius: 14,
      paddingHorizontal: spacing.md,
      backgroundColor: colors.surface,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      ...shadows.elevated,
    },
    message: {
      ...typography.body,
      color: colors.textPrimary,
      flexShrink: 1,
    },
    separator: {
      ...typography.body,
      color: colors.textTertiary,
      marginHorizontal: spacing.sm,
    },
    undo: {
      ...typography.bodyStrong,
      color: colors.primaryText,
    },
  });
}
