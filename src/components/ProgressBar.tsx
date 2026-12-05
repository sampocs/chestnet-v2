import React from 'react';
import { View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';

interface ProgressBarProps {
  progress: number;
  isOver: boolean;
  height: number;
  trackColor?: string;
}

// Straight horizontal gradient capped at 100%; solid red when over budget.
export function ProgressBar({ progress, isOver, height, trackColor }: ProgressBarProps) {
  const { colors } = useTheme();
  const radius = height / 2;
  const fillWidth = `${Math.min(Math.max(progress, 0), 1) * 100}%` as const;
  const fillStyle = { width: fillWidth, height, borderRadius: radius } as const;

  return (
    <View
      style={[
        styles.track,
        { height, borderRadius: radius, backgroundColor: trackColor ?? colors.track },
      ]}
    >
      {isOver ? (
        <View style={[fillStyle, { backgroundColor: colors.overBar }]} />
      ) : (
        <LinearGradient
          colors={[colors.progressStart, colors.progressEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={fillStyle}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
});
