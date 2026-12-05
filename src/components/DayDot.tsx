import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export type DayDotState = 'past' | 'today' | 'future';

interface DayDotProps {
  state: DayDotState;
}

const DOT_SIZE = 7;
const TODAY_RING = 3.5;
const FUTURE_RING = 1.5;

export function DayDot({ state }: DayDotProps) {
  const { colors } = useTheme();

  if (state === 'future') {
    return (
      <View
        style={{
          width: DOT_SIZE,
          height: DOT_SIZE,
          borderRadius: DOT_SIZE / 2,
          borderWidth: FUTURE_RING,
          borderColor: colors.dotFuture,
        }}
      />
    );
  }

  // Today's ring is a translucent circle behind the dot so the layout box stays 7pt.
  return (
    <View style={{ width: DOT_SIZE, height: DOT_SIZE, alignItems: 'center', justifyContent: 'center' }}>
      {state === 'today' && (
        <View
          style={{
            position: 'absolute',
            width: DOT_SIZE + TODAY_RING * 2,
            height: DOT_SIZE + TODAY_RING * 2,
            borderRadius: (DOT_SIZE + TODAY_RING * 2) / 2,
            backgroundColor: colors.dotFilled,
            opacity: 0.18,
          }}
        />
      )}
      <View
        style={{
          width: DOT_SIZE,
          height: DOT_SIZE,
          borderRadius: DOT_SIZE / 2,
          backgroundColor: colors.dotFilled,
        }}
      />
    </View>
  );
}
