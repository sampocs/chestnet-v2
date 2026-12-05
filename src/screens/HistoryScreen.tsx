import React, { useMemo } from 'react';
import { View, FlatList, Text, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { formatMonthName, getWeekEnd, getWeekStart } from '../utils/dates';
import { WeekHistoryRow } from '../components/WeekHistoryRow';
import { HistorySummaryCard } from '../components/HistorySummaryCard';
import type { WeekSummary } from '../types';

const CHART_WEEK_COUNT = 8;

interface MonthGroup {
  key: string; // YYYY-MM
  title: string;
  weeks: WeekSummary[];
}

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

  // The current week always exists (often empty), so "no history" means nothing has been logged yet.
  const hasAnyPurchases = useMemo(
    () => Object.values(data.weeks).some((week) => week.purchases.length > 0),
    [data.weeks],
  );

  const underBudgetCount = summaries.filter((summary) => !summary.isOverBudget).length;

  // The chart shows the most recent weeks, oldest on the left.
  const chartWeeks = useMemo(() => summaries.slice(0, CHART_WEEK_COUNT).reverse(), [summaries]);

  // Weeks are filed under the month they start in; summaries are already newest first.
  const monthGroups: MonthGroup[] = useMemo(() => {
    const groups: MonthGroup[] = [];
    for (const summary of summaries) {
      const key = summary.startDate.slice(0, 7);
      const last = groups[groups.length - 1];
      if (last && last.key === key) {
        last.weeks.push(summary);
      } else {
        groups.push({ key, title: formatMonthName(summary.startDate), weeks: [summary] });
      }
    }
    return groups;
  }, [summaries]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Text style={styles.title}>History</Text>

      {!hasAnyPurchases ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <Ionicons name="bar-chart-outline" size={26} color={colors.primaryText} />
          </View>
          <Text style={styles.emptyStateText}>No history yet</Text>
          <Text style={styles.emptyStateSubtext}>
            Log a purchase and your weeks will show up here
          </Text>
        </View>
      ) : (
        <FlatList
          data={monthGroups}
          keyExtractor={(group) => group.key}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <HistorySummaryCard
              average={weeklyAverage}
              underCount={underBudgetCount}
              weekCount={summaries.length}
              chartWeeks={chartWeeks}
              slotCount={CHART_WEEK_COUNT}
              currentWeekStart={currentWeekStart}
              referenceBudget={data.defaultBudget}
            />
          }
          renderItem={({ item: group }) => (
            <View>
              <Text style={styles.monthTitle}>{group.title}</Text>
              <View style={styles.monthCard}>
                {group.weeks.map((week, index) => (
                  <WeekHistoryRow
                    key={week.startDate}
                    summary={week}
                    isCurrent={week.startDate === currentWeekStart}
                    isFirst={index === 0}
                    isLast={index === group.weeks.length - 1}
                    onPress={() => navigation.navigate('Purchases', { weekStart: week.startDate })}
                  />
                ))}
              </View>
            </View>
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
    monthTitle: {
      ...typography.caption,
      fontFamily: 'Inter_600SemiBold',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: 22,
      marginBottom: spacing.sm,
      marginHorizontal: spacing.xs,
    },
    monthCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    emptyState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
      paddingBottom: 80,
    },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryMuted,
      marginBottom: 14,
    },
    emptyStateText: {
      ...typography.bodyStrong,
      color: colors.textPrimary,
    },
    emptyStateSubtext: {
      ...typography.caption,
      color: colors.textTertiary,
      marginTop: spacing.xs,
      textAlign: 'center',
    },
  });
}
