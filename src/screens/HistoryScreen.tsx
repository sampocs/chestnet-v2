import React, { useMemo } from 'react';
import { View, FlatList, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { getWeekEnd, getWeekStart } from '../utils/dates';
import { formatDollars } from '../utils/currency';
import { WeekHistoryRow } from '../components/WeekHistoryRow';
import type { WeekSummary } from '../types';

export default function HistoryScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { data } = useAppContext();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const currentWeekStart = getWeekStart(new Date());

  const summaries: WeekSummary[] = useMemo(() => {
    return Object.values(data.weeks)
      .filter((week) => {
        if (week.startDate > currentWeekStart) {
          return week.purchases.length > 0;
        }
        return true;
      })
      .map((week) => ({
        startDate: week.startDate,
        endDate: getWeekEnd(week.startDate),
        totalSpent: week.purchases.reduce((sum, p) => sum + p.amount, 0),
        budget: week.budget,
        isOverBudget:
          week.purchases.reduce((sum, p) => sum + p.amount, 0) > week.budget,
      }))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [data.weeks, currentWeekStart]);

  const weeklyAverage = useMemo(() => {
    if (summaries.length === 0) return 0;
    const total = summaries.reduce((sum, s) => sum + s.totalSpent, 0);
    return Math.round(total / summaries.length);
  }, [summaries]);

  const underBudgetCount = summaries.filter((summary) => !summary.isOverBudget).length;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Text style={styles.title}>History</Text>

      {summaries.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyStateText}>No history yet</Text>
          <Text style={styles.emptyStateSubtext}>
            Your weekly spending will appear here
          </Text>
        </View>
      ) : (
        <FlatList
          data={summaries}
          keyExtractor={(item) => item.startDate}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <View style={styles.averageContainer}>
              <Text style={styles.averageLabel}>Weekly average</Text>
              <Text style={styles.averageValue}>
                {formatDollars(weeklyAverage)}
              </Text>
              <View style={styles.pill}>
                <Text style={styles.pillText}>
                  {underBudgetCount} of {summaries.length} weeks under budget
                </Text>
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <WeekHistoryRow
              summary={item}
              isCurrent={item.startDate === currentWeekStart}
              onPress={() => navigation.navigate('Purchases', { weekStart: item.startDate })}
            />
          )}
        />
      )}
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    title: {
      ...typography.title,
      color: colors.textPrimary,
      paddingHorizontal: 20,
      paddingTop: spacing.sm,
    },
    listContent: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xxl,
    },
    averageContainer: {
      alignItems: 'center',
      paddingTop: 18,
      paddingBottom: spacing.md,
      gap: 6,
    },
    averageLabel: {
      ...typography.caption,
      color: colors.textTertiary,
    },
    averageValue: {
      ...typography.display,
      color: colors.textPrimary,
      fontVariant: tabularNums,
    },
    pill: {
      marginTop: 6,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: colors.primaryMuted,
    },
    pillText: {
      ...typography.pill,
      color: colors.primaryText,
      fontVariant: tabularNums,
    },
    emptyState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyStateText: {
      ...typography.subheading,
      color: colors.textSecondary,
    },
    emptyStateSubtext: {
      ...typography.caption,
      color: colors.textTertiary,
      marginTop: spacing.xs,
    },
  });
}
