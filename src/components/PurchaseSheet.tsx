import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Keyboard, type LayoutChangeEvent, type TextInputInstance } from 'react-native';
import Animated, { useAnimatedKeyboard, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { useHaptics } from '../hooks/useHaptics';
import { MAX_AMOUNT_DIGITS, MAX_NAME_LENGTH } from '../sync/inputLimits';
import { parseDollarInput } from '../utils/currency';
import { formatDateMedium, getTodayString, parseDate, toDateString } from '../utils/dates';
import { Bucket, type Purchase } from '../types';

export type PurchaseSheetOpenOptions =
  | { mode: 'add'; date: string }
  | { mode: 'edit'; purchase: Purchase };

export interface PurchaseSheetHandle {
  open: (options: PurchaseSheetOpenOptions) => void;
  close: () => void;
}

export interface NewPurchaseInput {
  name: string;
  amount: number;
  date: string;
}

interface PurchaseSheetProps {
  bucket: Bucket;
  weekDates?: string[]; // Everyday only: the 7 days offered as segments
  onAdd: (input: NewPurchaseInput) => void;
  onSave: (purchase: Purchase) => void;
  onDelete: (purchase: Purchase) => void;
  // The square split button: add to, or save and move to, the other bucket.
  onAddToOther: (input: NewPurchaseInput) => void;
  onMoveToOther: (purchase: Purchase) => void;
}

enum Field {
  Name = 'name',
  Amount = 'amount',
}

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const SLIDE_MS = 250;
const INITIAL_SHEET_HEIGHT = 420;
const HIDDEN_MARGIN = 40;
const SWIPE_CLOSE_DISTANCE = 80;
const SWIPE_CLOSE_VELOCITY = 800;
const OTHER_BUTTON_SIZE = 50;

// Shared add/edit sheet for both buckets. It is always mounted and parked off-screen, so opening
// is just focus + animation: the sheet rides the keyboard frame-by-frame and the list behind it
// never moves. Everyday picks a day from the week's segments; Extraneous picks any past date
// from an inline spinner.
export const PurchaseSheet = forwardRef<PurchaseSheetHandle, PurchaseSheetProps>(function PurchaseSheet(
  { bucket, weekDates = [], onAdd, onSave, onDelete, onAddToOther, onMoveToOther },
  ref,
) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const haptics = useHaptics();
  const tabBarHeight = useBottomTabBarHeight();
  // Deprecated in Reanimated 4.5 in favor of react-native-keyboard-controller; kept intentionally for now.
  const keyboard = useAnimatedKeyboard();

  const nameRef = useRef<TextInputInstance>(null);
  const amountRef = useRef<TextInputInstance>(null);
  const isOpenRef = useRef(false);

  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Purchase | null>(null);
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState('');
  const [focusedField, setFocusedField] = useState<Field | null>(null);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

  // progress: 0 = parked below the screen, 1 = sitting on the keyboard. dragY: swipe-down offset.
  const progress = useSharedValue(0);
  const dragY = useSharedValue(0);
  const sheetHeight = useSharedValue(INITIAL_SHEET_HEIGHT);

  const amount = parseDollarInput(amountText);
  const isValid = name.trim().length > 0 && amount > 0;

  const open = useCallback((options: PurchaseSheetOpenOptions) => {
    const purchase = options.mode === 'edit' ? options.purchase : null;
    setEditing(purchase);
    setName(purchase?.name ?? '');
    setAmountText(purchase ? String(purchase.amount) : '');
    setDate(purchase?.date ?? (options.mode === 'add' ? options.date : ''));
    setIsDatePickerOpen(false);
    setIsOpen(true);
    isOpenRef.current = true;

    // Focus synchronously so the keyboard starts rising on this same tap.
    nameRef.current?.focus();
    dragY.value = 0;
    progress.value = withTiming(1, { duration: SLIDE_MS });
  }, [dragY, progress]);

  // Dismissing the keyboard lets the sheet ride it down while it slides out.
  const close = useCallback(() => {
    if (!isOpenRef.current) return;
    isOpenRef.current = false;
    setIsOpen(false);
    setIsDatePickerOpen(false);
    Keyboard.dismiss();
    progress.value = withTiming(0, { duration: SLIDE_MS });
  }, [progress]);

  useImperativeHandle(ref, () => ({ open, close }), [open, close]);

  const handleSubmit = () => {
    if (!isValid) return;
    const trimmedName = name.trim();
    if (editing) {
      onSave({ ...editing, name: trimmedName, amount, date });
    } else {
      onAdd({ name: trimmedName, amount, date });
    }
    close();
  };

  // Same as submit, but the purchase lands in (or moves to) the other bucket, keeping the chosen date.
  const handleOther = () => {
    if (!isValid) return;
    const trimmedName = name.trim();
    if (editing) {
      onMoveToOther({ ...editing, name: trimmedName, amount, date });
    } else {
      onAddToOther({ name: trimmedName, amount, date });
    }
    close();
  };

  const handleDelete = () => {
    if (!editing) return;
    close();
    onDelete(editing);
  };

  const handleSelectDay = (day: string) => {
    if (day === date) return;
    haptics.light();
    setDate(day);
  };

  // The spinner sits where the keyboard was, so opening it puts the keyboard away.
  const handleToggleDatePicker = () => {
    Keyboard.dismiss();
    setIsDatePickerOpen((wasOpen) => !wasOpen);
  };

  const handleFocusField = (field: Field) => {
    setFocusedField(field);
    setIsDatePickerOpen(false);
  };

  const handleSheetLayout = (event: LayoutChangeEvent) => {
    sheetHeight.value = event.nativeEvent.layout.height;
  };

  // Swipe down past a threshold (or flick) closes; otherwise snap back. Off while the date spinner
  // is open, so spinning it never drags the sheet away.
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!isDatePickerOpen)
        .activeOffsetY(8)
        .failOffsetX([-20, 20])
        .onUpdate((event) => {
          dragY.value = Math.max(event.translationY, 0);
        })
        .onEnd((event) => {
          if (event.translationY > SWIPE_CLOSE_DISTANCE || event.velocityY > SWIPE_CLOSE_VELOCITY) {
            scheduleOnRN(close);
            return;
          }
          dragY.value = withTiming(0, { duration: SLIDE_MS });
        }),
    [close, dragY, isDatePickerOpen],
  );

  // The screen ends at the tab bar, so only the part of the keyboard above it lifts the sheet.
  const sheetStyle = useAnimatedStyle(() => {
    const keyboardLift = Math.max(keyboard.height.value - tabBarHeight, 0);
    const parkedOffset = sheetHeight.value + HIDDEN_MARGIN;
    return {
      transform: [
        { translateY: -keyboardLift * progress.value + (1 - progress.value) * parkedOffset + dragY.value },
      ],
    };
  });

  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  return (
    // box-none (not none) on the container: iOS refuses to focus a TextInput whose ancestor has
    // touches disabled, which would break the synchronous focus in open(). Only the scrim toggles.
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[styles.scrim, scrimStyle]} pointerEvents={isOpen ? 'auto' : 'none'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>

      <GestureDetector gesture={swipeGesture}>
        <Animated.View style={[styles.sheet, sheetStyle]} onLayout={handleSheetLayout}>
          <View style={styles.grabber} />

          <View style={styles.titleRow}>
            <Text style={styles.title}>{editing ? 'Edit purchase' : 'New purchase'}</Text>
            {editing && (
              <Pressable
                testID="sheet-delete"
                onPress={handleDelete}
                hitSlop={12}
                style={({ pressed }) => pressed && { opacity: 0.6 }}
              >
                <Text style={styles.delete}>Delete</Text>
              </Pressable>
            )}
          </View>

          <Text style={styles.label}>Item</Text>
          <TextInput
            testID="sheet-name"
            ref={nameRef}
            style={[styles.input, focusedField === Field.Name && styles.inputFocused]}
            value={name}
            maxLength={MAX_NAME_LENGTH}
            onChangeText={setName}
            placeholder="What did you buy?"
            placeholderTextColor={colors.textTertiary}
            selectionColor={colors.primary}
            keyboardAppearance={isDark ? 'dark' : 'light'}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => amountRef.current?.focus()}
            onFocus={() => handleFocusField(Field.Name)}
            onBlur={() => setFocusedField(null)}
          />

          <Text style={styles.label}>Amount</Text>
          <View style={[styles.input, styles.amountBox, focusedField === Field.Amount && styles.inputFocused]}>
            <Text style={[styles.amountText, !amountText && styles.placeholder]}>$</Text>
            <TextInput
              testID="sheet-amount"
              ref={amountRef}
              style={[styles.amountText, styles.amountInput]}
              value={amountText}
              maxLength={MAX_AMOUNT_DIGITS}
              onChangeText={setAmountText}
              placeholder="0"
              placeholderTextColor={colors.textTertiary}
              selectionColor={colors.primary}
              keyboardAppearance={isDark ? 'dark' : 'light'}
              // No returnKeyType: on a number pad React Native turns it into a floating "Done" accessory
              // bar that the sheet doesn't account for. The Add/Save button submits instead.
              keyboardType="number-pad"
              onFocus={() => handleFocusField(Field.Amount)}
              onBlur={() => setFocusedField(null)}
            />
          </View>

          {bucket === Bucket.Everyday ? (
            <View style={styles.segments}>
              {weekDates.map((day, index) => {
                const isSelected = day === date;
                return (
                  <Pressable
                    key={day}
                    style={[styles.segment, isSelected && styles.segmentSelected]}
                    onPress={() => handleSelectDay(day)}
                  >
                    <Text style={[styles.segmentText, isSelected && styles.segmentTextSelected]}>
                      {DAY_LETTERS[index]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <>
              <Pressable testID="sheet-date" style={styles.segments} onPress={handleToggleDatePicker}>
                <View style={[styles.segment, styles.dateField, isDatePickerOpen && styles.segmentSelected]}>
                  <Ionicons name="calendar-outline" size={14} color={colors.textSecondary} />
                  <Text style={[styles.segmentText, styles.segmentTextSelected]}>
                    {date ? formatDateMedium(date) : ''}
                  </Text>
                </View>
              </Pressable>
              {isDatePickerOpen && (
                <DateTimePicker
                  value={parseDate(date)}
                  mode="date"
                  display="spinner"
                  maximumDate={parseDate(getTodayString())}
                  themeVariant={isDark ? 'dark' : 'light'}
                  onValueChange={(_event, selected) => setDate(toDateString(selected))}
                  style={styles.datePicker}
                />
              )}
            </>
          )}

          <View style={styles.submitRow}>
            <Pressable
              testID="sheet-submit"
              onPress={handleSubmit}
              disabled={!isValid}
              style={({ pressed }) => [
                styles.submit,
                !isValid && styles.submitDisabled,
                pressed && styles.submitPressed,
              ]}
            >
              <Text style={styles.submitText}>{editing ? 'Save' : 'Add'}</Text>
            </Pressable>
            <Pressable
              testID="sheet-other"
              onPress={handleOther}
              disabled={!isValid}
              style={({ pressed }) => [
                styles.otherButton,
                bucket === Bucket.Everyday ? styles.otherButtonExtraneous : styles.otherButtonEveryday,
                !isValid && styles.submitDisabled,
                pressed && styles.submitPressed,
              ]}
            >
              {bucket === Bucket.Everyday ? (
                <Ionicons name="airplane" size={20} color={colors.extraneousStrong} />
              ) : (
                <Ionicons name="receipt-outline" size={20} color={colors.primaryText} />
              )}
            </Pressable>
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    scrim: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.scrim,
    },
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md,
    },
    grabber: {
      alignSelf: 'center',
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.track,
      marginBottom: 12,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    title: {
      ...typography.headline,
      color: colors.textPrimary,
    },
    delete: {
      ...typography.caption,
      fontSize: 15,
      color: colors.danger,
    },
    label: {
      ...typography.caption,
      fontSize: 12,
      color: colors.textTertiary,
      marginBottom: 5,
      marginLeft: 2,
    },
    // No lineHeight on inputs: iOS clips descenders and mis-centers single-line TextInput text.
    input: {
      ...typography.body,
      height: 46,
      borderRadius: 12,
      paddingHorizontal: 14,
      marginBottom: 10,
      color: colors.textPrimary,
      backgroundColor: colors.inputBg,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    inputFocused: {
      backgroundColor: colors.surface,
      borderColor: colors.dotFilled,
    },
    amountBox: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    amountText: {
      ...typography.bodyStrong,
      fontVariant: tabularNums,
      color: colors.textPrimary,
    },
    amountInput: {
      flex: 1,
      height: '100%',
    },
    placeholder: {
      color: colors.textTertiary,
    },
    segments: {
      flexDirection: 'row',
      backgroundColor: colors.inputBg,
      borderRadius: 12,
      padding: 3,
      marginTop: spacing.xs,
      marginBottom: 14,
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
    // Same height as the segment row, so switching buckets doesn't resize the sheet.
    dateField: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 6,
    },
    datePicker: {
      marginTop: -spacing.xs,
      marginBottom: spacing.sm,
    },
    submitRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    submit: {
      flex: 1,
      height: 50,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    otherButton: {
      width: OTHER_BUTTON_SIZE,
      height: OTHER_BUTTON_SIZE,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    otherButtonExtraneous: {
      backgroundColor: colors.extraneousMuted,
    },
    otherButtonEveryday: {
      backgroundColor: colors.primaryMuted,
    },
    submitDisabled: {
      opacity: 0.4,
    },
    submitPressed: {
      opacity: 0.85,
    },
    submitText: {
      ...typography.bodyStrong,
      color: '#FFFFFF',
    },
  });
}
