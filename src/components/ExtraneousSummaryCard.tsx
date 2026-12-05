import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatDollars } from '../utils/currency';
import { formatMonthShort } from '../utils/dates';
import type { MonthTotal } from '../types';

const CHART_HEIGHT = 84;
const MIN_BAR_HEIGHT = 2;
const LABEL_HEIGHT = 18;
const BAR_GAP = 8;

interface ExtraneousSummaryCardProps {
  average: number;
  yearTotal: number;
  months: MonthTotal[]; // oldest first, ending with the current month
  currentMonth: string; // YYYY-MM
}

// Monthly Extraneous average, a "this year" pill, and a bar per recent month scaled to the largest.
export function ExtraneousSummaryCard({ average, yearTotal, months, currentMonth }: ExtraneousSummaryCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const scaleMax = Math.max(...months.map((month) => month.extraneous), 1);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.caption}>Monthly average</Text>
          <Text style={styles.average}>{formatDollars(average)}</Text>
        </View>
        <View style={styles.pill}>
          <Text style={styles.pillText}>{formatDollars(yearTotal)} this year</Text>
        </View>
      </View>

      <View style={styles.chart}>
        {months.map((month) => {
          const barColor = month.month === currentMonth ? colors.extraneousStrong : colors.extraneous;
          const height = Math.max((month.extraneous / scaleMax) * CHART_HEIGHT, MIN_BAR_HEIGHT);
          return (
            <View key={month.month} style={styles.column}>
              <View style={[styles.bar, { height, backgroundColor: barColor }]} />
              <Text style={styles.barLabel}>{formatMonthShort(month.month)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingTop: 14,
      paddingHorizontal: 14,
      paddingBottom: spacing.xs,
      marginTop: spacing.md,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-end',
      marginBottom: 14,
    },
    caption: {
      ...typography.caption,
      color: colors.textTertiary,
    },
    average: {
      fontFamily: 'Inter_700Bold',
      fontSize: 26,
      letterSpacing: -0.8,
      color: colors.textPrimary,
      fontVariant: tabularNums,
      marginTop: 2,
    },
    // Neutral, unlike History's green pill: Extraneous has no budget to be under.
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: colors.inputBg,
      marginBottom: 4,
    },
    pillText: {
      ...typography.pill,
      color: colors.textSecondary,
      fontVariant: tabularNums,
    },
    chart: {
      height: CHART_HEIGHT + LABEL_HEIGHT,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: BAR_GAP,
    },
    column: {
      flex: 1,
      alignItems: 'center',
    },
    bar: {
      width: '100%',
      borderTopLeftRadius: 6,
      borderTopRightRadius: 6,
      borderBottomLeftRadius: 3,
      borderBottomRightRadius: 3,
    },
    barLabel: {
      ...typography.caption,
      fontSize: 10,
      lineHeight: 14,
      height: LABEL_HEIGHT,
      paddingTop: 4,
      color: colors.textTertiary,
    },
  });
}
