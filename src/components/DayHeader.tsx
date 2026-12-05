import React, { memo, useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatShortDate, getDayName } from '../utils/dates';
import { DayDot, type DayDotState } from './DayDot';

const LONG_PRESS_MS = 400;

interface DayHeaderProps {
  date: string;
  today: string;
  isEmpty: boolean;
  onLongPress: (date: string) => void;
}

// Dot, day name and date (or "Today"); long-press opens the add sheet for this day.
// Empty days collapse to this one dimmed line with a trailing dash, so days with spending stand out.
export const DayHeader = memo(function DayHeader({ date, today, isEmpty, onLongPress }: DayHeaderProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const isToday = date === today;
  const dotState: DayDotState = isToday ? 'today' : date < today ? 'past' : 'future';

  return (
    <Pressable onLongPress={() => onLongPress(date)} delayLongPress={LONG_PRESS_MS}>
      <View style={[styles.header, isEmpty && styles.emptyHeader]}>
        <DayDot state={dotState} />
        <Text style={[styles.dayName, isEmpty && styles.emptyDayName, isToday && styles.todayText]}>
          {getDayName(date)}
        </Text>
        <Text style={[styles.date, isToday && styles.todayText]}>
          {isToday ? 'Today' : formatShortDate(date)}
        </Text>
        {isEmpty && <Text style={styles.emptyDash}>—</Text>}
      </View>
    </Pressable>
  );
});

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginTop: 22,
      marginBottom: spacing.sm,
      marginHorizontal: spacing.xs,
    },
    dayName: {
      ...typography.subheading,
      color: colors.textPrimary,
    },
    date: {
      ...typography.caption,
      color: colors.textTertiary,
    },
    todayText: {
      color: colors.todayText,
    },
    emptyHeader: {
      marginBottom: 0,
    },
    emptyDayName: {
      color: colors.textTertiary,
    },
    emptyDash: {
      ...typography.caption,
      marginLeft: 'auto',
      color: colors.textTertiary,
      opacity: 0.7,
    },
  });
}
