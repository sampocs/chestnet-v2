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
export const DayHeader = memo(function DayHeader({ date, today, isEmpty, onLongPress }: DayHeaderProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const isToday = date === today;
  const dotState: DayDotState = isToday ? 'today' : date < today ? 'past' : 'future';

  return (
    <Pressable onLongPress={() => onLongPress(date)} delayLongPress={LONG_PRESS_MS}>
      <View style={styles.header}>
        <DayDot state={dotState} />
        <Text style={[styles.dayName, isToday && styles.todayText]}>{getDayName(date)}</Text>
        <Text style={[styles.date, isToday && styles.todayText]}>
          {isToday ? 'Today' : formatShortDate(date)}
        </Text>
      </View>
      {isEmpty && <Text style={styles.empty}>No purchases</Text>}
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
    empty: {
      ...typography.caption,
      color: colors.textTertiary,
      paddingTop: 2,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
    },
  });
}
