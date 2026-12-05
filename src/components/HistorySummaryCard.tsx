import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatDollars } from '../utils/currency';
import { formatDayOfMonth, formatWeekRangeShort } from '../utils/dates';
import { useHaptics } from '../hooks/useHaptics';
import type { WeekSummary } from '../types';

const CHART_HEIGHT = 84;
const MIN_BAR_HEIGHT = 2;
const LABEL_HEIGHT = 18;
const DASH_COUNT = 48;
const SCRUB_HOLD_MS = 150;
const BAR_GAP = 8;
const UNSELECTED_BAR_OPACITY = 0.35;

interface HistorySummaryCardProps {
  average: number;
  underCount: number;
  weekCount: number;
  chartWeeks: WeekSummary[]; // oldest first
  slotCount: number; // bars keep this many slots' width, so a short history doesn't stretch them
  currentWeekStart: string;
  referenceBudget: number; // where the dashed budget line sits
}

// Weekly average, the under-budget pill, and a bar per recent week against the budget line.
// Hold and slide across the chart to scrub: the header swaps the average for the week under the finger.
export function HistorySummaryCard({
  average,
  underCount,
  weekCount,
  chartWeeks,
  slotCount,
  currentWeekStart,
  referenceBudget,
}: HistorySummaryCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const haptics = useHaptics();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const chartWidth = useRef(0);

  // Bars are right-aligned in slotCount equal slots; map a finger x to the week index under it.
  const emptySlots = Math.max(slotCount - chartWeeks.length, 0);
  const selectAt = (x: number) => {
    const slotWidth = (chartWidth.current + BAR_GAP) / slotCount;
    const slot = Math.min(Math.max(Math.floor(x / slotWidth), 0), slotCount - 1);
    const index = Math.max(slot - emptySlots, 0);
    setSelectedIndex((previous) => {
      if (previous !== index) haptics.selection();
      return index;
    });
  };

  const scrub = Gesture.Pan()
    .runOnJS(true)
    .activateAfterLongPress(SCRUB_HOLD_MS)
    .onStart((event) => selectAt(event.x))
    .onUpdate((event) => selectAt(event.x))
    .onFinalize(() => setSelectedIndex(null));

  const selectedWeek = selectedIndex === null ? null : chartWeeks[selectedIndex];
  const headerCaption = selectedWeek
    ? selectedWeek.startDate === currentWeekStart
      ? 'This week'
      : formatWeekRangeShort(selectedWeek.startDate)
    : 'Weekly average';
  const headerValue = selectedWeek ? selectedWeek.totalSpent : average;

  // Scale so both the tallest bar and the budget line fit.
  const scaleMax = Math.max(referenceBudget, ...chartWeeks.map((week) => week.totalSpent), 1);
  const budgetLineBottom = LABEL_HEIGHT + (referenceBudget / scaleMax) * CHART_HEIGHT;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.caption}>{headerCaption}</Text>
          <Text style={[styles.average, selectedWeek?.isOverBudget && styles.averageOver]}>
            {formatDollars(headerValue)}
          </Text>
        </View>
        <View style={styles.pill}>
          <Text style={styles.pillText}>
            {underCount} of {weekCount} under budget
          </Text>
        </View>
      </View>

      <GestureDetector gesture={scrub}>
        <View
          style={styles.chart}
          onLayout={(event: LayoutChangeEvent) => {
            chartWidth.current = event.nativeEvent.layout.width;
          }}
        >
          {/* iOS can't dash a single border side, so the budget line is a row of short dashes. */}
          <View style={[styles.budgetLine, { bottom: budgetLineBottom }]}>
            {Array.from({ length: DASH_COUNT }, (_, index) => (
              <View key={index} style={styles.dash} />
            ))}
          </View>
          {/* Empty slots on the left keep a short history right-aligned at the normal bar width. */}
          {Array.from({ length: Math.max(slotCount - chartWeeks.length, 0) }, (_, index) => (
            <View key={`empty-${index}`} style={styles.column} />
          ))}
          {chartWeeks.map((week, index) => {
            const isDimmed = selectedIndex !== null && selectedIndex !== index;
            const barColor = week.isOverBudget
              ? colors.overBar
              : week.startDate === currentWeekStart
                ? colors.dotFilled
                : colors.chartBar;
            const height = Math.max((week.totalSpent / scaleMax) * CHART_HEIGHT, MIN_BAR_HEIGHT);
            return (
              <View key={week.startDate} style={styles.column}>
                <View style={[styles.bar, { height, backgroundColor: barColor }, isDimmed && styles.dimmedBar]} />
                <Text style={[styles.barLabel, selectedIndex === index && styles.selectedBarLabel]}>
                  {formatDayOfMonth(week.startDate)}
                </Text>
              </View>
            );
          })}
        </View>
      </GestureDetector>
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
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: colors.primaryMuted,
      marginBottom: 4,
    },
    pillText: {
      ...typography.pill,
      color: colors.primaryText,
      fontVariant: tabularNums,
    },
    chart: {
      height: CHART_HEIGHT + LABEL_HEIGHT,
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: BAR_GAP,
    },
    budgetLine: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      justifyContent: 'space-between',
      opacity: 0.5,
    },
    dash: {
      width: 3,
      height: 1,
      backgroundColor: colors.textTertiary,
    },
    averageOver: {
      color: colors.danger,
    },
    dimmedBar: {
      opacity: UNSELECTED_BAR_OPACITY,
    },
    selectedBarLabel: {
      color: colors.textPrimary,
      fontFamily: 'Inter_600SemiBold',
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
      fontVariant: tabularNums,
    },
  });
}
