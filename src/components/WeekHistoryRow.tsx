import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, typography, tabularNums, radii } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatWeekRangeShort } from '../utils/dates';
import { formatDollars } from '../utils/currency';
import { ProgressBar } from './ProgressBar';
import type { WeekSummary } from '../types';

interface WeekHistoryRowProps {
  summary: WeekSummary;
  isCurrent: boolean;
  onPress?: () => void;
}

export function WeekHistoryRow({ summary, isCurrent, onPress }: WeekHistoryRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const label = isCurrent ? 'This week' : formatWeekRangeShort(summary.startDate);
  const progress = summary.budget > 0 ? summary.totalSpent / summary.budget : 0;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.container, pressed && styles.pressed]}
    >
      <View style={styles.topRow}>
        <Text style={styles.weekLabel}>{label}</Text>
        <Text style={styles.spent}>
          {formatDollars(summary.totalSpent)}
          <Text style={styles.budget}> / {formatDollars(summary.budget)}</Text>
        </Text>
      </View>
      <View style={styles.bar}>
        <ProgressBar
          progress={progress}
          isOver={summary.isOverBudget}
          height={4}
          trackColor={colors.historyTrack}
        />
      </View>
    </Pressable>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      backgroundColor: colors.surface,
      borderRadius: radii.md + 2,
      paddingTop: 13,
      paddingBottom: 12,
      paddingHorizontal: 16,
      marginBottom: 6,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      shadowColor: '#0B0C0F',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 2,
    },
    pressed: {
      backgroundColor: colors.surfaceHover,
    },
    topRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'baseline',
    },
    weekLabel: {
      ...typography.body,
      color: colors.textPrimary,
    },
    spent: {
      ...typography.bodyStrong,
      color: colors.textPrimary,
      fontVariant: tabularNums,
    },
    budget: {
      ...typography.caption,
      color: colors.textTertiary,
      fontVariant: tabularNums,
    },
    bar: {
      marginTop: 10,
    },
  });
}
