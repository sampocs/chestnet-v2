import React, { useMemo } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Colors } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';

// Screens lay out their list padding and undo toast around the button, so its geometry is shared.
export const FAB_SIZE = 58;
export const FAB_RIGHT = 20;
export const FAB_BOTTOM = 20;
const FAB_PLUS_LENGTH = 16;
const FAB_PLUS_THICKNESS = 2.4;

interface AddFabProps {
  testID: string;
  onPress: () => void;
}

// The floating + in the bottom-right corner that opens a screen's add sheet.
export function AddFab({ testID, onPress }: AddFabProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="Add purchase"
      style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
      onPress={onPress}
    >
      <View style={styles.plusHorizontal} />
      <View style={styles.plusVertical} />
    </Pressable>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    fab: {
      position: 'absolute',
      right: FAB_RIGHT,
      bottom: FAB_BOTTOM,
      width: FAB_SIZE,
      height: FAB_SIZE,
      borderRadius: FAB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.32,
      shadowRadius: 12,
    },
    fabPressed: {
      transform: [{ scale: 0.93 }],
    },
    plusHorizontal: {
      position: 'absolute',
      width: FAB_PLUS_LENGTH,
      height: FAB_PLUS_THICKNESS,
      borderRadius: FAB_PLUS_THICKNESS / 2,
      backgroundColor: '#FFFFFF',
    },
    plusVertical: {
      position: 'absolute',
      width: FAB_PLUS_THICKNESS,
      height: FAB_PLUS_LENGTH,
      borderRadius: FAB_PLUS_THICKNESS / 2,
      backgroundColor: '#FFFFFF',
    },
  });
}
