import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatDollars } from '../utils/currency';
import { formatMonthLong, formatMonthShort } from '../utils/dates';
import { useChartScrub } from '../hooks/useChartScrub';
import type { MonthTotal, MonthlyAverage } from '../types';

const CHART_HEIGHT = 84;
const MIN_BAR_HEIGHT = 2;
const LABEL_HEIGHT = 18;
const BAR_GAP = 8;
const UNSELECTED_BAR_OPACITY = 0.35;

interface MonthlySummaryCardProps {
  average: MonthlyAverage;
  chartMonths: MonthTotal[]; // oldest first, ending with the current month
  currentMonth: string; // YYYY-MM
}

// Monthly average split into Everyday / Extraneous tiles, plus a stacked bar per recent month.
// Hold and slide across the chart to scrub: the header and tiles swap to the month under the finger.
export function MonthlySummaryCard({ average, chartMonths, currentMonth }: MonthlySummaryCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const scrub = useChartScrub(chartMonths.length, BAR_GAP);

  // While scrubbing, the selected month's figures stand in for the averages.
  const selectedMonth = scrub.selectedIndex === null ? null : chartMonths[scrub.selectedIndex];
  const headerCaption = selectedMonth ? formatMonthLong(selectedMonth.month, `${currentMonth}-01`) : 'Monthly average';
  const shown = selectedMonth ?? average;

  const scaleMax = Math.max(...chartMonths.map((month) => month.total), 1);

  return (
    <View style={styles.card}>
      <Text style={styles.caption}>{headerCaption}</Text>
      <Text style={styles.average}>{formatDollars(Math.round(shown.total))}</Text>

      <View style={styles.tiles}>
        <View style={styles.tile}>
          <Text style={styles.tileCaption}>Everyday</Text>
          <Text style={styles.tileValue}>{formatDollars(Math.round(shown.everyday))}</Text>
        </View>
        <View style={styles.tile}>
          <Text style={[styles.tileCaption, styles.extraneousCaption]}>Extraneous</Text>
          <Text style={styles.tileValue}>{formatDollars(Math.round(shown.extraneous))}</Text>
        </View>
      </View>

      <GestureDetector gesture={scrub.gesture}>
        <View style={styles.chart} onLayout={scrub.onLayout}>
          {chartMonths.map((month, index) => {
            const isDimmed = scrub.selectedIndex !== null && scrub.selectedIndex !== index;
            const barHeight = Math.max((month.total / scaleMax) * CHART_HEIGHT, MIN_BAR_HEIGHT);
            // Segments share the bar's height by their share of the month's total.
            const extraneousHeight = month.total > 0 ? (month.extraneous / month.total) * barHeight : 0;
            const everydayColor = month.month === currentMonth ? colors.dotFilled : colors.chartBar;
            return (
              <View key={month.month} style={styles.column}>
                <View style={[styles.bar, { height: barHeight }, isDimmed && styles.dimmedBar]}>
                  {extraneousHeight > 0 && (
                    <View style={{ height: extraneousHeight, backgroundColor: colors.extraneous }} />
                  )}
                  <View style={{ flex: 1, backgroundColor: everydayColor }} />
                </View>
                <Text style={[styles.barLabel, scrub.selectedIndex === index && styles.selectedBarLabel]}>
                  {formatMonthShort(month.month)}
                </Text>
              </View>
            );
          })}
        </View>
      </GestureDetector>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.chartBar }]} />
          <Text style={styles.legendText}>Everyday</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: colors.extraneous }]} />
          <Text style={styles.legendText}>Extraneous</Text>
        </View>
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
      paddingBottom: spacing.sm,
      marginTop: spacing.md,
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
    dimmedBar: {
      opacity: UNSELECTED_BAR_OPACITY,
    },
    selectedBarLabel: {
      color: colors.textPrimary,
      fontFamily: 'Inter_600SemiBold',
    },
    tiles: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
      marginBottom: 14,
    },
    tile: {
      flex: 1,
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
    },
    tileCaption: {
      ...typography.caption,
      color: colors.textTertiary,
    },
    extraneousCaption: {
      color: colors.extraneousStrong,
    },
    tileValue: {
      ...typography.bodyStrong,
      color: colors.textPrimary,
      fontVariant: tabularNums,
      marginTop: 2,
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
      overflow: 'hidden',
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
      fontVariant: tabularNums,
    },
    legend: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.md,
      paddingTop: spacing.xs,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    swatch: {
      width: 8,
      height: 8,
      borderRadius: 2,
    },
    legendText: {
      ...typography.caption,
      fontSize: 11,
      color: colors.textTertiary,
    },
  });
}
