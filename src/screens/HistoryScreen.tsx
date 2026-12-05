import React, { useMemo, useState } from 'react';
import { View, FlatList, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { formatMonthName, getMonthKey, getTodayString, getWeekEnd, getWeekStart } from '../utils/dates';
import * as monthly from '../utils/monthly';
import { WeekHistoryRow } from '../components/WeekHistoryRow';
import { HistorySummaryCard } from '../components/HistorySummaryCard';
import { MonthHistoryRow } from '../components/MonthHistoryRow';
import { MonthlySummaryCard } from '../components/MonthlySummaryCard';
import type { WeekSummary } from '../types';

const CHART_WEEK_COUNT = 8;
const CHART_MONTH_COUNT = 6;

enum HistoryView {
  Weekly = 'weekly',
  Monthly = 'monthly',
}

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
  const [view, setView] = useState(HistoryView.Weekly);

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
  // Weekly is Everyday-only; Monthly also counts Extraneous.
  const hasEverydayPurchases = useMemo(
    () => Object.values(data.weeks).some((week) => week.purchases.length > 0),
    [data.weeks],
  );
  const hasMonthlyHistory = hasEverydayPurchases || data.extraneous.length > 0;
  const isEmpty = view === HistoryView.Monthly ? !hasMonthlyHistory : !hasEverydayPurchases;

  const today = getTodayString();
  const currentMonth = getMonthKey(today);
  const chartMonths = useMemo(
    () => monthly.monthlyTotals(data, CHART_MONTH_COUNT, today),
    [data, today],
  );
  const monthlyAverage = useMemo(() => monthly.monthlyAverage(chartMonths, currentMonth), [chartMonths, currentMonth]);
  const monthHistory = useMemo(() => monthly.monthlyHistory(data, today), [data, today]);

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

      <View style={styles.segments}>
        {[
          { value: HistoryView.Weekly, label: 'Weekly' },
          { value: HistoryView.Monthly, label: 'Monthly' },
        ].map((option) => {
          const isSelected = option.value === view;
          return (
            <Pressable
              key={option.value}
              testID={`history-${option.value}`}
              style={[styles.segment, isSelected && styles.segmentSelected]}
              onPress={() => setView(option.value)}
            >
              <Text style={[styles.segmentText, isSelected && styles.segmentTextSelected]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {isEmpty ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <Ionicons name="bar-chart-outline" size={26} color={colors.primaryText} />
          </View>
          <Text style={styles.emptyStateText}>No history yet</Text>
          <Text style={styles.emptyStateSubtext}>
            Log a purchase and your {view === HistoryView.Monthly ? 'months' : 'weeks'} will show up here
          </Text>
        </View>
      ) : view === HistoryView.Monthly ? (
        <ScrollView contentContainerStyle={styles.listContent}>
          <MonthlySummaryCard average={monthlyAverage} chartMonths={chartMonths} currentMonth={currentMonth} />
          <View style={[styles.monthCard, styles.monthListCard]}>
            {monthHistory.map((month, index) => (
              <MonthHistoryRow key={month.month} summary={month} isFirst={index === 0} today={today} />
            ))}
          </View>
        </ScrollView>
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
    segments: {
      flexDirection: 'row',
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      padding: 3,
      marginTop: spacing.sm,
      marginHorizontal: spacing.md,
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 7,
      borderRadius: 9,
    },
    segmentSelected: {
      backgroundColor: colors.surface,
      shadowColor: '#0B0C0F',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.1,
      shadowRadius: 1.5,
    },
    segmentText: {
      ...typography.subheading,
      fontSize: 13,
      color: colors.textSecondary,
    },
    segmentTextSelected: {
      color: colors.textPrimary,
    },
    monthListCard: {
      marginTop: spacing.md,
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
