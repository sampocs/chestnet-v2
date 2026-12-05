import React, { useMemo } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatWeekRangeShort } from '../utils/dates';
import { formatDollars } from '../utils/currency';

const MENU_WIDTH = 260;
const MENU_MAX_HEIGHT = 380;
const ROW_HEIGHT = 46;

export interface WeekOption {
  weekStart: string;
  spent: number;
  isOverBudget: boolean;
}

interface WeekPickerProps {
  isVisible: boolean;
  anchorY: number; // window y the menu's top sits at
  options: WeekOption[]; // newest first
  selectedWeekStart: string;
  currentWeekStart: string;
  onSelect: (weekStart: string) => void;
  onClose: () => void;
}

// Dropdown under the week title: each week with what was spent, the viewed week checked.
export function WeekPicker({
  isVisible,
  anchorY,
  options,
  selectedWeekStart,
  currentWeekStart,
  onSelect,
  onClose,
}: WeekPickerProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Modal visible={isVisible} transparent animationType="fade" onRequestClose={onClose}>
      {/* Tapping anywhere outside the menu closes it. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.menu, { top: anchorY }]}>
        <ScrollView bounces={false}>
          {options.map((option, index) => {
            const isSelected = option.weekStart === selectedWeekStart;
            const label = option.weekStart === currentWeekStart ? 'This week' : formatWeekRangeShort(option.weekStart);
            return (
              <Pressable
                key={option.weekStart}
                onPress={() => onSelect(option.weekStart)}
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              >
                {index > 0 && <View style={styles.divider} />}
                <View style={styles.check}>
                  {isSelected && <Ionicons name="checkmark" size={16} color={colors.primaryText} />}
                </View>
                <Text style={[styles.label, isSelected && styles.selectedLabel]}>{label}</Text>
                <Text style={[styles.spent, option.isOverBudget && styles.spentOver]}>
                  {formatDollars(option.spent)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    menu: {
      position: 'absolute',
      alignSelf: 'center',
      width: MENU_WIDTH,
      maxHeight: MENU_MAX_HEIGHT,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
      shadowColor: '#0B0C0F',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 24,
    },
    row: {
      height: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: spacing.md,
    },
    rowPressed: {
      backgroundColor: colors.surfaceHover,
    },
    divider: {
      position: 'absolute',
      top: 0,
      left: 36,
      right: 0,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.divider,
    },
    check: {
      width: 36,
      alignItems: 'center',
    },
    label: {
      ...typography.body,
      fontSize: 15,
      flex: 1,
      color: colors.textPrimary,
    },
    selectedLabel: {
      fontFamily: 'Inter_600SemiBold',
      color: colors.primaryText,
    },
    spent: {
      ...typography.subheading,
      color: colors.textSecondary,
      fontVariant: tabularNums,
    },
    spentOver: {
      color: colors.danger,
    },
  });
}
