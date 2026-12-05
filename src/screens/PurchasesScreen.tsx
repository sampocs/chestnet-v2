import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { Colors, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useAppContext } from '../context/AppContext';
import { getWeekStart, shiftWeek, getWeekDates, getTodayString } from '../utils/dates';
import { WeekHeader } from '../components/WeekHeader';
import type { WeekOption } from '../components/WeekPicker';
import { DayHeader } from '../components/DayHeader';
import { PurchaseRow, PurchaseCard, DayCard, ROW_GAP, ROW_HEIGHT, ROW_RADIUS } from '../components/PurchaseRow';
import { PurchaseSheet, type PurchaseSheetHandle, type NewPurchaseInput } from '../components/PurchaseSheet';
import { UndoToast } from '../components/UndoToast';
import { useDayDrag } from '../hooks/useDayDrag';
import { useHaptics } from '../hooks/useHaptics';
import { Bucket, type Purchase } from '../types';

const LIST_PADDING_HORIZONTAL = spacing.md;
const FAB_SIZE = 58;
const FAB_RIGHT = 20;
const FAB_BOTTOM = 20;
const FAB_PLUS_LENGTH = 16;
const FAB_PLUS_THICKNESS = 2.4;
const TOAST_HEIGHT = 48;

// Sections glide when rows or the drop slot come and go, so a dropped row slides from the slot into place.
const SECTION_TRANSITION = LinearTransition.duration(200);

// The screen ends at the top of the tab bar, so clearing the FAB (plus a margin) is
// enough for the last row to scroll fully into view.
const LIST_PADDING_BOTTOM = FAB_BOTTOM + FAB_SIZE + spacing.md;

// What the undo toast offers to reverse: a delete, an add to Extraneous, or a move to Extraneous.
interface PendingUndo {
  purchaseId: string;
  message: string;
  undo: () => void;
}

export default function PurchasesScreen() {
  const insets = useSafeAreaInsets();
  const route = useRoute<any>();
  const { data, dispatch } = useAppContext();
  const { colors } = useTheme();
  const haptics = useHaptics();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const sheetRef = useRef<PurchaseSheetHandle>(null);

  const [currentWeekStart, setCurrentWeekStart] = useState(() => getWeekStart(new Date()));
  const [pendingUndo, setPendingUndo] = useState<PendingUndo | null>(null);
  const [isEditingBudget, setIsEditingBudget] = useState(false);

  const week = data.weeks[currentWeekStart];
  const purchases = useMemo(() => week?.purchases ?? [], [week]);
  const budget = week?.budget ?? data.defaultBudget;
  const totalSpent = useMemo(() => purchases.reduce((sum, p) => sum + p.amount, 0), [purchases]);
  const weekDates = useMemo(() => getWeekDates(currentWeekStart), [currentWeekStart]);
  const today = getTodayString();

  const purchasesByDate = useMemo(() => {
    const grouped: Record<string, Purchase[]> = {};
    for (const purchase of purchases) {
      (grouped[purchase.date] ??= []).push(purchase);
    }
    return grouped;
  }, [purchases]);

  useEffect(() => {
    dispatch({ type: 'ENSURE_WEEK_EXISTS', weekStart: currentWeekStart });
  }, [currentWeekStart, dispatch]);

  // Changing weeks closes the sheet and drops any pending undo (that deletion or move stays done).
  const changeWeek = useCallback((weekStart: string) => {
    sheetRef.current?.close();
    setPendingUndo(null);
    setCurrentWeekStart(weekStart);
  }, []);

  useEffect(() => {
    if (route.params?.weekStart) changeWeek(route.params.weekStart);
  }, [route.params?.weekStart, changeWeek]);

  const handlePrevWeek = useCallback(() => {
    haptics.light();
    changeWeek(shiftWeek(currentWeekStart, -1));
  }, [haptics, changeWeek, currentWeekStart]);

  const handleNextWeek = useCallback(() => {
    haptics.light();
    changeWeek(shiftWeek(currentWeekStart, 1));
  }, [haptics, changeWeek, currentWeekStart]);

  const handleJumpToCurrentWeek = useCallback(() => {
    haptics.light();
    changeWeek(getWeekStart(new Date()));
  }, [haptics, changeWeek]);

  const handleSelectWeek = useCallback(
    (weekStart: string) => {
      haptics.light();
      changeWeek(weekStart);
    },
    [haptics, changeWeek],
  );

  // Dropdown weeks: anything with purchases, plus this week and the one being viewed; newest first.
  const thisWeekStart = getWeekStart(new Date());
  const weekOptions: WeekOption[] = useMemo(() => {
    return Object.values(data.weeks)
      .filter(
        (candidate) =>
          candidate.purchases.length > 0 ||
          candidate.startDate === thisWeekStart ||
          candidate.startDate === currentWeekStart,
      )
      .map((candidate) => {
        const spent = candidate.purchases.reduce((sum, purchase) => sum + purchase.amount, 0);
        return { weekStart: candidate.startDate, spent, isOverBudget: spent > candidate.budget };
      })
      .sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  }, [data.weeks, thisWeekStart, currentWeekStart]);

  const handleBudgetChange = useCallback(
    (newBudget: number) => {
      dispatch({ type: 'SET_BUDGET', weekStart: currentWeekStart, budget: newBudget });
    },
    [dispatch, currentWeekStart],
  );

  // Sheet entry points: + defaults to today when it's in this week, else the week's Sunday.
  const handleFabPress = useCallback(() => {
    const date = weekDates.includes(today) ? today : currentWeekStart;
    sheetRef.current?.open({ mode: 'add', date });
  }, [weekDates, today, currentWeekStart]);

  const handleDayLongPress = useCallback(
    (date: string) => {
      haptics.impact();
      sheetRef.current?.open({ mode: 'add', date });
    },
    [haptics],
  );

  const handleRowPress = useCallback((purchase: Purchase) => {
    sheetRef.current?.open({ mode: 'edit', purchase });
  }, []);

  // Sheet results.
  const handleAdd = useCallback(
    ({ name, amount, date }: NewPurchaseInput) => {
      const purchase: Purchase = { id: Crypto.randomUUID(), name, amount, date };
      dispatch({ type: 'ADD_PURCHASE', weekStart: currentWeekStart, purchase });
      haptics.success();
    },
    [dispatch, currentWeekStart, haptics],
  );

  const handleSave = useCallback(
    (purchase: Purchase) => {
      dispatch({ type: 'EDIT_PURCHASE', weekStart: currentWeekStart, purchase });
    },
    [dispatch, currentWeekStart],
  );

  // Remember the original index so Undo can put the same object back in place.
  const handleDelete = useCallback(
    (purchase: Purchase) => {
      const index = purchases.findIndex((p) => p.id === purchase.id);
      const weekStart = currentWeekStart;
      dispatch({ type: 'DELETE_PURCHASE', weekStart, purchaseId: purchase.id });
      haptics.impact();
      setPendingUndo({
        purchaseId: purchase.id,
        message: `Deleted ${purchase.name}`,
        undo: () => dispatch({ type: 'RESTORE_PURCHASE', weekStart, purchase, index }),
      });
    },
    [dispatch, currentWeekStart, haptics, purchases],
  );

  // Airplane button while adding: the new purchase goes straight to Extraneous, on the selected day.
  const handleAddToExtraneous = useCallback(
    ({ name, amount, date }: NewPurchaseInput) => {
      const purchase: Purchase = { id: Crypto.randomUUID(), name, amount, date: clampToToday(date) };
      dispatch({ type: 'ADD_EXTRANEOUS', purchase });
      haptics.success();
      setPendingUndo({
        purchaseId: purchase.id,
        message: 'Moved to Extraneous',
        undo: () => dispatch({ type: 'DELETE_EXTRANEOUS', purchaseId: purchase.id }),
      });
    },
    [dispatch, haptics],
  );

  // Airplane button while editing: the edits are saved as part of the move; Undo moves the original back.
  const handleMoveToExtraneous = useCallback(
    (edited: Purchase) => {
      const original = purchases.find((p) => p.id === edited.id);
      if (!original) return;
      const moved = { ...edited, date: clampToToday(edited.date) };
      dispatch({ type: 'MOVE_TO_EXTRANEOUS', weekStart: currentWeekStart, purchaseId: edited.id, purchase: moved });
      haptics.success();
      setPendingUndo({
        purchaseId: edited.id,
        message: 'Moved to Extraneous',
        undo: () => dispatch({ type: 'MOVE_TO_EVERYDAY', purchaseId: edited.id, purchase: original }),
      });
    },
    [dispatch, currentWeekStart, haptics, purchases],
  );

  const handleUndo = useCallback(() => {
    pendingUndo?.undo();
    setPendingUndo(null);
  }, [pendingUndo]);

  const dismissToast = useCallback(() => setPendingUndo(null), []);

  const handleMove = useCallback(
    (purchaseId: string, date: string) => {
      dispatch({ type: 'MOVE_PURCHASE', weekStart: currentWeekStart, purchaseId, date });
    },
    [dispatch, currentWeekStart],
  );

  const drag = useDayDrag({
    weekDates,
    listPaddingHorizontal: LIST_PADDING_HORIZONTAL,
    onMove: handleMove,
  });
  const { draggedPurchase, targetDate } = drag;
  const dropDate = draggedPurchase && targetDate !== draggedPurchase.date ? targetDate : null;

  return (
    <Animated.View ref={drag.rootRef} style={[styles.container, { paddingTop: insets.top }]}>
      <WeekHeader
        weekStart={currentWeekStart}
        onPrevious={handlePrevWeek}
        onNext={handleNextWeek}
        onJumpToCurrentWeek={handleJumpToCurrentWeek}
        onSelectWeek={handleSelectWeek}
        weekOptions={weekOptions}
        currentWeekStart={thisWeekStart}
        spent={totalSpent}
        budget={budget}
        isBudgetEditable
        onBudgetChange={handleBudgetChange}
        onBudgetEditingChange={setIsEditingBudget}
      />

      {/* A plain ScrollView renders all 7 days so section layouts are always measurable for drag hit-testing. */}
      <Animated.ScrollView
        ref={drag.scrollRef}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={drag.onContentSizeChange}
        scrollEnabled={!draggedPurchase}
        // "always": row taps come from gesture-handler, not a JS responder, so "handled" would let the
        // ScrollView dismiss the keyboard the edit sheet just raised. While the budget editor is open
        // (it has no Done key), "never" lets any tap on the list close its keyboard and save.
        keyboardShouldPersistTaps={isEditingBudget ? 'never' : 'always'}
        keyboardDismissMode="on-drag"
      >
        {weekDates.map((date, index) => {
          const dayPurchases = purchasesByDate[date] ?? [];
          const showsDropSlot = date === dropDate;
          return (
            <Animated.View
              key={date}
              layout={SECTION_TRANSITION}
              onLayout={(event) => drag.registerSection(index, event.nativeEvent.layout)}
            >
              <DayHeader
                date={date}
                today={today}
                isEmpty={dayPurchases.length === 0 && !showsDropSlot}
                onLongPress={handleDayLongPress}
              />
              {dayPurchases.length > 0 && (
                <DayCard>
                  {dayPurchases.map((purchase, rowIndex) => (
                    <PurchaseRow
                      key={purchase.id}
                      purchase={purchase}
                      onPress={handleRowPress}
                      dragHandlers={drag.handlers}
                      isDragSource={draggedPurchase?.id === purchase.id}
                      isFirst={rowIndex === 0}
                      isLast={rowIndex === dayPurchases.length - 1}
                    />
                  ))}
                </DayCard>
              )}
              {/* Last child of the section: useDayDrag settles a dropped row at section bottom - ROW_HEIGHT. */}
              {showsDropSlot && <View style={[styles.dropSlot, dayPurchases.length > 0 && styles.dropSlotAfterCard]} />}
            </Animated.View>
          );
        })}
      </Animated.ScrollView>

      <Pressable
        testID="everyday-add"
        style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        onPress={handleFabPress}
      >
        <View style={styles.fabPlusHorizontal} />
        <View style={styles.fabPlusVertical} />
      </Pressable>

      {pendingUndo && (
        <UndoToast
          key={pendingUndo.purchaseId}
          message={pendingUndo.message}
          onUndo={handleUndo}
          onDismiss={dismissToast}
          style={styles.toast}
        />
      )}

      {draggedPurchase && (
        <Animated.View pointerEvents="none" style={[styles.lifted, drag.overlayStyle]}>
          <PurchaseCard purchase={draggedPurchase} style={styles.liftedCard} />
        </Animated.View>
      )}

      <PurchaseSheet
        ref={sheetRef}
        bucket={Bucket.Everyday}
        weekDates={weekDates}
        onAdd={handleAdd}
        onSave={handleSave}
        onDelete={handleDelete}
        onAddToOther={handleAddToExtraneous}
        onMoveToOther={handleMoveToExtraneous}
      />
    </Animated.View>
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
    listContent: {
      paddingTop: spacing.sm,
      paddingHorizontal: LIST_PADDING_HORIZONTAL,
      paddingBottom: LIST_PADDING_BOTTOM,
    },
    dropSlot: {
      height: ROW_HEIGHT,
      borderRadius: ROW_RADIUS,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.dropBorder,
      backgroundColor: colors.dropBg,
    },
    dropSlotAfterCard: {
      marginTop: ROW_GAP,
    },
    lifted: {
      position: 'absolute',
      top: 0,
      left: 0,
    },
    liftedCard: {
      marginBottom: 0,
      shadowColor: '#0B0C0F',
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.18,
      shadowRadius: 20,
    },
    fab: {
      position: 'absolute',
      right: FAB_RIGHT,
      bottom: FAB_BOTTOM,
      width: FAB_SIZE,
      height: FAB_SIZE,
      borderRadius: FAB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.32,
      shadowRadius: 12,
    },
    fabPressed: {
      transform: [{ scale: 0.93 }],
    },
    fabPlusHorizontal: {
      position: 'absolute',
      width: FAB_PLUS_LENGTH,
      height: FAB_PLUS_THICKNESS,
      borderRadius: FAB_PLUS_THICKNESS / 2,
      backgroundColor: '#FFFFFF',
    },
    fabPlusVertical: {
      position: 'absolute',
      width: FAB_PLUS_THICKNESS,
      height: FAB_PLUS_LENGTH,
      borderRadius: FAB_PLUS_THICKNESS / 2,
      backgroundColor: '#FFFFFF',
    },
    // Sits left of the FAB, vertically centred on it, just above the tab bar.
    toast: {
      position: 'absolute',
      left: spacing.md,
      right: FAB_RIGHT + FAB_SIZE + spacing.sm,
      bottom: FAB_BOTTOM + (FAB_SIZE - TOAST_HEIGHT) / 2,
    },
  });
}

// Extraneous has no future dates (its picker stops at today), so a later weekday picked on Everyday becomes today.
function clampToToday(date: string): string {
  const today = getTodayString();
  return date > today ? today : date;
}
