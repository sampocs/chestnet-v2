import React, { useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatWeekRange } from '../utils/dates';
import { BudgetDisplay } from './BudgetDisplay';
import { WeekPicker, type WeekOption } from './WeekPicker';

const JUMP_HOLD_MS = 400;
const MENU_GAP = 8;
// The account button and the next-week arrow sit side by side. Their touch areas stop short of each other
// (inner slops of 4 + 4 inside a 16pt gap), so a slightly-off tap can't land on the wrong one.
const ACCOUNT_ICON_SIZE = 28;
const ACCOUNT_BUTTON_SIZE = 36;
const RIGHT_CONTROLS_GAP = 16;
const ACCOUNT_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 4 };
const NEXT_ARROW_HIT_SLOP = { top: 12, bottom: 12, left: 4, right: 12 };
// A swipe changes week once it travels this far, or is flicked this fast; vertical drags stay with the list.
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 600;
const SWIPE_ACTIVATE_X = 12;
const SWIPE_FAIL_Y = 12;
const SWIPE_FOLLOW = 0.35;
const BADGE_COLOR = '#E8A33D';
const BADGE_SIZE = 16;

interface WeekHeaderProps {
  weekStart: string;
  onPrevious: () => void;
  onNext: () => void;
  onJumpToCurrentWeek: () => void;
  onSelectWeek: (weekStart: string) => void;
  weekOptions: WeekOption[];
  currentWeekStart: string;
  spent: number;
  budget: number;
  isBudgetEditable: boolean;
  onBudgetChange: (newBudget: number) => void;
  onBudgetEditingChange?: (isEditing: boolean) => void;
  onOpenAccount: () => void;
  pendingBadge: number | null; // unsynced changes to flag on the account button; null hides the badge
}

export function WeekHeader({
  weekStart,
  onPrevious,
  onNext,
  onJumpToCurrentWeek,
  onSelectWeek,
  weekOptions,
  currentWeekStart,
  spent,
  budget,
  isBudgetEditable,
  onBudgetChange,
  onBudgetEditingChange,
  onOpenAccount,
  pendingBadge,
}: WeekHeaderProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const titleRef = useRef<React.ComponentRef<typeof View>>(null);
  const [menuTop, setMenuTop] = useState<number | null>(null);
  const [isEditingBudget, setIsEditingBudget] = useState(false);

  // Tap opens the week dropdown just below the title; hold jumps straight to this week.
  const openMenu = () => {
    titleRef.current?.measureInWindow((_x, y, _width, height) => setMenuTop(y + height + MENU_GAP));
  };
  const closeMenu = () => setMenuTop(null);

  // Swiping across the spent / budget totals pages weeks like a calendar: right goes back, left goes forward.
  // The totals trail the finger a little and spring home, so the swipe feels attached to them.
  const swipeOffset = useSharedValue(0);
  // Off while the budget is being typed, so dragging in the input can't change week under the edit.
  const swipe = Gesture.Pan()
    .enabled(!isEditingBudget)
    .activeOffsetX([-SWIPE_ACTIVATE_X, SWIPE_ACTIVATE_X])
    .failOffsetY([-SWIPE_FAIL_Y, SWIPE_FAIL_Y])
    .onUpdate((event) => {
      swipeOffset.value = event.translationX * SWIPE_FOLLOW;
    })
    .onEnd((event, success) => {
      if (!success) return;
      const goesBack = event.translationX > SWIPE_DISTANCE || event.velocityX > SWIPE_VELOCITY;
      const goesForward = event.translationX < -SWIPE_DISTANCE || event.velocityX < -SWIPE_VELOCITY;
      if (goesBack) scheduleOnRN(onPrevious);
      else if (goesForward) scheduleOnRN(onNext);
    })
    .onFinalize(() => {
      swipeOffset.value = withSpring(0);
    });
  const swipeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: swipeOffset.value }] }));
  const handleSelect = (selected: string) => {
    closeMenu();
    if (selected !== weekStart) onSelectWeek(selected);
  };

  return (
    <View style={styles.container}>
      <View style={styles.navRow}>
        <Pressable
          onPress={onPrevious}
          style={({ pressed }) => [
            styles.arrowButton,
            pressed && styles.arrowPressed,
          ]}
          hitSlop={12}
        >
          <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
        </Pressable>

        <Pressable
          ref={titleRef}
          onPress={openMenu}
          onLongPress={onJumpToCurrentWeek}
          delayLongPress={JUMP_HOLD_MS}
          hitSlop={8}
          style={({ pressed }) => [styles.titleButton, pressed && { opacity: 0.6 }]}
        >
          <Text style={styles.weekLabel}>{formatWeekRange(weekStart)}</Text>
          <Ionicons name="chevron-down" size={14} color={colors.textTertiary} />
        </Pressable>

        <View style={styles.rightControls}>
          <Pressable
            testID="account-button"
            onPress={onOpenAccount}
            hitSlop={ACCOUNT_HIT_SLOP}
            style={({ pressed }) => [styles.accountButton, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="person-circle-outline" size={ACCOUNT_ICON_SIZE} color={colors.textTertiary} />
            {pendingBadge !== null && (
              <View testID="sync-badge" style={styles.badge}>
                <Text style={styles.badgeText}>{pendingBadge}</Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={onNext}
            style={({ pressed }) => [
              styles.arrowButton,
              pressed && styles.arrowPressed,
            ]}
            hitSlop={NEXT_ARROW_HIT_SLOP}
          >
            <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      <GestureDetector gesture={swipe}>
        <Animated.View testID="week-totals" style={swipeStyle}>
          <BudgetDisplay
            spent={spent}
            budget={budget}
            isEditable={isBudgetEditable}
            onBudgetChange={onBudgetChange}
            onEditingChange={(isEditing) => {
              setIsEditingBudget(isEditing);
              onBudgetEditingChange?.(isEditing);
            }}
          />
        </Animated.View>
      </GestureDetector>

      <WeekPicker
        isVisible={menuTop !== null}
        anchorY={menuTop ?? 0}
        options={weekOptions}
        selectedWeekStart={weekStart}
        currentWeekStart={currentWeekStart}
        onSelect={handleSelect}
        onClose={closeMenu}
      />
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      paddingBottom: spacing.md,
    },
    navRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    rightControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: RIGHT_CONTROLS_GAP,
    },
    accountButton: {
      width: ACCOUNT_BUTTON_SIZE,
      height: ACCOUNT_BUTTON_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    arrowButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
    },
    arrowPressed: {
      backgroundColor: colors.surfaceHover,
      transform: [{ scale: 0.92 }],
    },
    titleButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    badge: {
      position: 'absolute',
      top: -1,
      right: -3,
      minWidth: BADGE_SIZE,
      height: BADGE_SIZE,
      borderRadius: BADGE_SIZE / 2,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: BADGE_COLOR,
    },
    badgeText: {
      ...typography.pill,
      fontSize: 10.5,
      color: '#FFFFFF',
    },
    weekLabel: {
      ...typography.subheading,
      fontSize: 15,
      color: colors.textPrimary,
    },
  });
}
