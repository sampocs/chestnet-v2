import React, { useState, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  type TextInputInstance,
} from 'react-native';
import { Colors, typography, tabularNums, spacing, radii } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { MAX_AMOUNT_DIGITS } from '../sync/inputLimits';
import { formatDollars, parseDollarInput } from '../utils/currency';
import { ProgressBar } from './ProgressBar';

interface BudgetDisplayProps {
  spent: number;
  budget: number;
  isEditable: boolean;
  onBudgetChange: (newBudget: number) => void;
  onEditingChange?: (isEditing: boolean) => void;
}

export function BudgetDisplay({
  spent,
  budget,
  isEditable,
  onBudgetChange,
  onEditingChange,
}: BudgetDisplayProps) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const inputRef = useRef<TextInputInstance>(null);

  const { width: screenWidth } = useWindowDimensions();

  const isOverBudget = spent > budget;
  const pillLabel = isOverBudget
    ? `${formatDollars(spent - budget)} over`
    : `${formatDollars(budget - spent)} left this week`;

  const handleStartEdit = () => {
    if (!isEditable) return;
    setEditValue(String(budget));
    setIsEditing(true);
    onEditingChange?.(true);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleSubmit = () => {
    const newBudget = parseDollarInput(editValue);
    if (newBudget > 0) {
      onBudgetChange(newBudget);
    }
    setIsEditing(false);
    onEditingChange?.(false);
  };

  const progress = budget > 0 ? Math.min(spent / budget, 1) : 0;

  return (
    <View style={styles.container}>
      <View style={styles.textRow}>
        <Text style={styles.spent}>{formatDollars(spent)}</Text>
        <Text style={styles.separator}> / </Text>
        {isEditing ? (
          <TextInput
            ref={inputRef}
            style={styles.budgetInput}
            value={editValue}
            maxLength={MAX_AMOUNT_DIGITS}
            onChangeText={setEditValue}
            // Saves on blur (tap the list or scroll). No returnKeyType: on a number pad React Native
            // turns it into a floating "Done" accessory bar.
            onBlur={handleSubmit}
            keyboardType="number-pad"
            selectTextOnFocus
            keyboardAppearance={isDark ? 'dark' : 'light'}
          />
        ) : (
          <Pressable onPress={handleStartEdit} hitSlop={8}>
            <Text style={styles.budget}>{formatDollars(budget)}</Text>
          </Pressable>
        )}
      </View>
      <View style={[styles.barWrap, { width: screenWidth - 64 }]}>
        <ProgressBar progress={progress} isOver={isOverBudget} height={6} />
      </View>
      <View style={[styles.pill, isOverBudget && styles.pillOver]}>
        <Text style={[styles.pillText, isOverBudget && styles.pillTextOver]}>{pillLabel}</Text>
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    container: {
      alignItems: 'center',
    },
    textRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'center',
    },
    barWrap: {
      marginTop: 18,
    },
    pill: {
      marginTop: 12,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      backgroundColor: colors.primaryMuted,
    },
    pillOver: {
      backgroundColor: colors.dangerMuted,
    },
    pillText: {
      ...typography.pill,
      color: colors.primaryText,
      fontVariant: tabularNums,
    },
    pillTextOver: {
      color: colors.danger,
    },
    spent: {
      ...typography.displayLarge,
      color: colors.textPrimary,
      fontVariant: tabularNums,
    },
    separator: {
      ...typography.caption,
      fontSize: 20,
      color: colors.textTertiary,
    },
    budget: {
      ...typography.caption,
      fontSize: 20,
      color: colors.textTertiary,
      fontVariant: tabularNums,
    },
    budgetInput: {
      ...typography.caption,
      fontSize: 20,
      fontVariant: tabularNums,
      color: colors.textPrimary,
      backgroundColor: colors.inputBg,
      borderRadius: radii.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      minWidth: 80,
      textAlign: 'center',
    },
  });
}
