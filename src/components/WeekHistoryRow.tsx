import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatWeekRangeShort } from '../utils/dates';
import { formatDollars } from '../utils/currency';
import type { WeekSummary } from '../types';

const CARD_RADIUS = 16;

interface WeekHistoryRowProps {
  summary: WeekSummary;
  isCurrent: boolean;
  isFirst: boolean;
  isLast: boolean;
  onPress?: () => void;
}

// One week inside a month card: label on the left; over/under chip and spend on the right.
export function WeekHistoryRow({ summary, isCurrent, isFirst, isLast, onPress }: WeekHistoryRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const label = isCurrent ? 'This week' : formatWeekRangeShort(summary.startDate);
  const difference = Math.abs(summary.budget - summary.totalSpent);
  const chipLabel = `${summary.isOverBudget ? '+' : '−'}${formatDollars(difference)}`;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        isFirst && styles.firstRow,
        isLast && styles.lastRow,
        pressed && styles.pressed,
      ]}
    >
      {!isFirst && <View style={styles.divider} />}
      <Text style={[styles.label, isCurrent && styles.currentLabel]}>{label}</Text>
      <View style={styles.right}>
        <View style={[styles.chip, summary.isOverBudget && styles.chipOver]}>
          <Text style={[styles.chipText, summary.isOverBudget && styles.chipTextOver]}>{chipLabel}</Text>
        </View>
        <Text style={[styles.spent, summary.isOverBudget && styles.spentOver]}>
          {formatDollars(summary.totalSpent)}
          <Text style={styles.budget}> / {formatDollars(summary.budget)}</Text>
        </Text>
      </View>
    </Pressable>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    row: {
      height: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      backgroundColor: colors.surface,
    },
    // Rounded to match the month card so the pressed highlight doesn't poke past its corners.
    firstRow: {
      borderTopLeftRadius: CARD_RADIUS,
      borderTopRightRadius: CARD_RADIUS,
    },
    lastRow: {
      borderBottomLeftRadius: CARD_RADIUS,
      borderBottomRightRadius: CARD_RADIUS,
    },
    pressed: {
      backgroundColor: colors.surfaceHover,
    },
    divider: {
      position: 'absolute',
      top: 0,
      left: spacing.md,
      right: 0,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.divider,
    },
    label: {
      ...typography.body,
      color: colors.textPrimary,
    },
    currentLabel: {
      fontFamily: 'Inter_600SemiBold',
      color: colors.todayText,
    },
    right: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    chip: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 999,
      backgroundColor: colors.primaryMuted,
    },
    chipOver: {
      backgroundColor: colors.dangerMuted,
    },
    chipText: {
      ...typography.pill,
      fontSize: 11,
      color: colors.primaryText,
      fontVariant: tabularNums,
    },
    chipTextOver: {
      color: colors.danger,
    },
    spent: {
      ...typography.bodyStrong,
      color: colors.textPrimary,
      fontVariant: tabularNums,
    },
    spentOver: {
      color: colors.danger,
    },
    budget: {
      ...typography.caption,
      fontSize: 12.5,
      color: colors.textTertiary,
      fontVariant: tabularNums,
    },
  });
}
