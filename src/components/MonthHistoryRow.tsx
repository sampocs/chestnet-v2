import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatDollars } from '../utils/currency';
import { formatMonthLong } from '../utils/dates';
import type { MonthTotal } from '../types';

const CARD_RADIUS = 16;

interface MonthHistoryRowProps {
  summary: MonthTotal;
  isFirst: boolean;
  today: string; // YYYY-MM-DD; decides whether the label carries a year
}

// One month inside the monthly card: name on the left; total over "Everyday + Extraneous" on the right.
export function MonthHistoryRow({ summary, isFirst, today }: MonthHistoryRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={[styles.row, isFirst && styles.firstRow]} testID={`month-row-${summary.month}`}>
      {!isFirst && <View style={styles.divider} />}
      <Text style={styles.label}>{formatMonthLong(summary.month, today)}</Text>
      <View style={styles.right}>
        <Text style={styles.total}>{formatDollars(summary.total)}</Text>
        <Text style={styles.split}>
          {formatDollars(summary.everyday)} + <Text style={styles.splitExtraneous}>{formatDollars(summary.extraneous)}</Text>
        </Text>
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    row: {
      height: 56,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
    },
    firstRow: {
      borderTopLeftRadius: CARD_RADIUS,
      borderTopRightRadius: CARD_RADIUS,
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
    right: {
      alignItems: 'flex-end',
    },
    total: {
      ...typography.bodyStrong,
      color: colors.textPrimary,
      fontVariant: tabularNums,
    },
    split: {
      ...typography.caption,
      fontSize: 12.5,
      color: colors.textTertiary,
      fontVariant: tabularNums,
      marginTop: 1,
    },
    splitExtraneous: {
      color: colors.extraneousStrong,
    },
  });
}
