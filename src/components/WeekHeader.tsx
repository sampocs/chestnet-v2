import React, { useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, typography, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatWeekRange } from '../utils/dates';
import { BudgetDisplay } from './BudgetDisplay';
import { WeekPicker, type WeekOption } from './WeekPicker';

const JUMP_HOLD_MS = 400;
const MENU_GAP = 8;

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
}: WeekHeaderProps) {
  const { colors, isDark, toggleTheme } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const titleRef = useRef<View>(null);
  const [menuTop, setMenuTop] = useState<number | null>(null);

  // Tap opens the week dropdown just below the title; hold jumps straight to this week.
  const openMenu = () => {
    titleRef.current?.measureInWindow((_x, y, _width, height) => setMenuTop(y + height + MENU_GAP));
  };
  const closeMenu = () => setMenuTop(null);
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
            onPress={toggleTheme}
            hitSlop={8}
            style={({ pressed }) => [pressed && { opacity: 0.6 }]}
          >
            <Ionicons
              name={isDark ? 'sunny-outline' : 'moon-outline'}
              size={18}
              color={colors.textTertiary}
            />
          </Pressable>

          <Pressable
            onPress={onNext}
            style={({ pressed }) => [
              styles.arrowButton,
              pressed && styles.arrowPressed,
            ]}
            hitSlop={12}
          >
            <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      <BudgetDisplay
        spent={spent}
        budget={budget}
        isEditable={isBudgetEditable}
        onBudgetChange={onBudgetChange}
        onEditingChange={onBudgetEditingChange}
      />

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
      gap: spacing.sm,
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
    weekLabel: {
      ...typography.subheading,
      fontSize: 15,
      color: colors.textPrimary,
    },
  });
}
