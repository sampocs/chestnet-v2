import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, FlatList, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { formatShortDate, getMonthKey, getTodayString, getWeekStart, parseDate } from '../utils/dates';
import { formatDollars } from '../utils/currency';
import { groupByMonth, monthlyAverage, monthlyTotals, yearToDateTotal } from '../utils/monthly';
import { ExtraneousSummaryCard } from '../components/ExtraneousSummaryCard';
import { PurchaseRow, DayCard } from '../components/PurchaseRow';
import { PurchaseSheet, type PurchaseSheetHandle, type NewPurchaseInput } from '../components/PurchaseSheet';
import { UndoToast } from '../components/UndoToast';
import { useHaptics } from '../hooks/useHaptics';
import { Bucket, type Purchase } from '../types';

const CHART_MONTH_COUNT = 6;
const ADD_BUTTON_SIZE = 36;
const TOAST_HEIGHT = 48;

// The list scrolls clear of the undo toast pinned above the tab bar.
const LIST_PADDING_BOTTOM = spacing.md + TOAST_HEIGHT + spacing.md;

// What the undo toast offers to reverse: a delete, an add to Everyday, or a move to Everyday.
interface PendingUndo {
  purchaseId: string;
  message: string;
  undo: () => void;
}

export default function ExtraneousScreen() {
  const insets = useSafeAreaInsets();
  const { data, dispatch } = useAppContext();
  const { colors } = useTheme();
  const haptics = useHaptics();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const sheetRef = useRef<PurchaseSheetHandle>(null);

  const [pendingUndo, setPendingUndo] = useState<PendingUndo | null>(null);

  const today = getTodayString();
  const currentMonth = getMonthKey(today);

  // Summary figures: the chart's 6 months also feed the average (completed months only).
  const chartMonths = useMemo(() => monthlyTotals(data, CHART_MONTH_COUNT, today), [data, today]);
  const average = Math.round(monthlyAverage(chartMonths, currentMonth).extraneous);
  const yearTotal = useMemo(() => yearToDateTotal(data.extraneous, today), [data.extraneous, today]);
  const monthGroups = useMemo(() => groupByMonth(data.extraneous, today), [data.extraneous, today]);

  // Sheet entry points.
  const handleAddPress = useCallback(() => {
    sheetRef.current?.open({ mode: 'add', date: getTodayString() });
  }, []);

  const handleRowPress = useCallback((purchase: Purchase) => {
    sheetRef.current?.open({ mode: 'edit', purchase });
  }, []);

  // Sheet results.
  const handleAdd = useCallback(
    ({ name, amount, date }: NewPurchaseInput) => {
      const purchase: Purchase = { id: Crypto.randomUUID(), name, amount, date };
      dispatch({ type: 'ADD_EXTRANEOUS', purchase });
      haptics.success();
    },
    [dispatch, haptics],
  );

  const handleSave = useCallback(
    (purchase: Purchase) => {
      dispatch({ type: 'EDIT_EXTRANEOUS', purchase });
    },
    [dispatch],
  );

  // Remember the original index so Undo can put the same object back in place.
  const handleDelete = useCallback(
    (purchase: Purchase) => {
      const index = data.extraneous.findIndex((p) => p.id === purchase.id);
      dispatch({ type: 'DELETE_EXTRANEOUS', purchaseId: purchase.id });
      haptics.impact();
      setPendingUndo({
        purchaseId: purchase.id,
        message: `Deleted ${purchase.name}`,
        undo: () => dispatch({ type: 'RESTORE_EXTRANEOUS', purchase, index }),
      });
    },
    [dispatch, haptics, data.extraneous],
  );

  // Receipt button while adding: the new purchase goes to Everyday, in its date's week
  // (created first if that week has never been opened).
  const handleAddToEveryday = useCallback(
    ({ name, amount, date }: NewPurchaseInput) => {
      const purchase: Purchase = { id: Crypto.randomUUID(), name, amount, date };
      const weekStart = getWeekStart(parseDate(date));
      dispatch({ type: 'ENSURE_WEEK_EXISTS', weekStart });
      dispatch({ type: 'ADD_PURCHASE', weekStart, purchase });
      haptics.success();
      setPendingUndo({
        purchaseId: purchase.id,
        message: 'Moved to Everyday',
        undo: () => dispatch({ type: 'DELETE_PURCHASE', weekStart, purchaseId: purchase.id }),
      });
    },
    [dispatch, haptics],
  );

  // Receipt button while editing: the edits are saved as part of the move; Undo moves the original back.
  const handleMoveToEveryday = useCallback(
    (edited: Purchase) => {
      const original = data.extraneous.find((p) => p.id === edited.id);
      if (!original) return;
      dispatch({ type: 'MOVE_TO_EVERYDAY', purchaseId: edited.id, purchase: edited });
      haptics.success();
      setPendingUndo({
        purchaseId: edited.id,
        message: 'Moved to Everyday',
        undo: () =>
          dispatch({
            type: 'MOVE_TO_EXTRANEOUS',
            weekStart: getWeekStart(parseDate(edited.date)),
            purchaseId: edited.id,
            purchase: original,
          }),
      });
    },
    [dispatch, haptics, data.extraneous],
  );

  const handleUndo = useCallback(() => {
    pendingUndo?.undo();
    setPendingUndo(null);
  }, [pendingUndo]);

  const dismissToast = useCallback(() => setPendingUndo(null), []);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Extraneous</Text>
        <Pressable
          testID="extraneous-add"
          onPress={handleAddPress}
          hitSlop={8}
          style={({ pressed }) => [styles.addButton, pressed && styles.addButtonPressed]}
        >
          <Ionicons name="add" size={22} color="#FFFFFF" />
        </Pressable>
      </View>

      {monthGroups.length === 0 ? (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}>
            <Ionicons name="airplane-outline" size={26} color={colors.extraneousStrong} />
          </View>
          <Text style={styles.emptyStateText}>No extraneous purchases yet</Text>
          <Text style={styles.emptyStateSubtext}>Big or one-off purchases like flights and hotels go here</Text>
        </View>
      ) : (
        <FlatList
          data={monthGroups}
          keyExtractor={(group) => group.month}
          contentContainerStyle={styles.listContent}
          // "always": row taps come from gesture-handler, not a JS responder, so "handled" would let the
          // list dismiss the keyboard the edit sheet just raised.
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <ExtraneousSummaryCard
              average={average}
              yearTotal={yearTotal}
              months={chartMonths}
              currentMonth={currentMonth}
            />
          }
          renderItem={({ item: group }) => (
            <View>
              <Text style={styles.monthTitle}>
                {group.title} · {formatDollars(group.total)}
              </Text>
              <DayCard>
                {group.purchases.map((purchase, index) => (
                  <PurchaseRow
                    key={purchase.id}
                    purchase={purchase}
                    subtitle={formatShortDate(purchase.date)}
                    draggable={false}
                    onPress={handleRowPress}
                    isFirst={index === 0}
                    isLast={index === group.purchases.length - 1}
                  />
                ))}
              </DayCard>
            </View>
          )}
        />
      )}

      {pendingUndo && (
        <UndoToast
          key={pendingUndo.purchaseId}
          message={pendingUndo.message}
          onUndo={handleUndo}
          onDismiss={dismissToast}
          style={styles.toast}
        />
      )}

      <PurchaseSheet
        ref={sheetRef}
        bucket={Bucket.Extraneous}
        onAdd={handleAdd}
        onSave={handleSave}
        onDelete={handleDelete}
        onAddToOther={handleAddToEveryday}
        onMoveToOther={handleMoveToEveryday}
      />
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    // overflow hidden keeps the parked sheet from drawing over the tab bar.
    container: {
      flex: 1,
      overflow: 'hidden',
      backgroundColor: colors.background,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: spacing.sm,
    },
    title: {
      ...typography.title,
      color: colors.textPrimary,
    },
    addButton: {
      width: ADD_BUTTON_SIZE,
      height: ADD_BUTTON_SIZE,
      borderRadius: ADD_BUTTON_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    addButtonPressed: {
      transform: [{ scale: 0.93 }],
    },
    listContent: {
      paddingHorizontal: spacing.md,
      paddingBottom: LIST_PADDING_BOTTOM,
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
      backgroundColor: colors.extraneousMuted,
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
    toast: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      bottom: spacing.md,
    },
  });
}
