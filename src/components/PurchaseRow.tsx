import React, { memo, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  interpolateColor,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import { Colors, typography, tabularNums, spacing } from '../constants/theme';
import { useTheme } from '../context/ThemeContext';
import { formatDollars } from '../utils/currency';
import { getPurchaseIcon } from '../utils/purchaseIcon';
import type { DayDragHandlers } from '../hooks/useDayDrag';
import type { Purchase } from '../types';

export const ROW_HEIGHT = 48;
export const ROW_GAP = 6;
export const ROW_RADIUS = 14;
export const DAY_CARD_RADIUS = 16;

const LONG_PRESS_MS = 300;
const TAP_MAX_DISTANCE = 10;
// A tap can't succeed after this long, so the pressed highlight clears itself even if the
// gesture's finalize callback never arrives.
const HIGHLIGHT_MAX_MS = 500;
const DRAGGING_SOURCE_OPACITY = 0.3;

// Rows are draggable by default (the Everyday week list); `draggable: false` rows are tap-only
// and need no drag wiring.
type DragProps =
  | { draggable?: true; dragHandlers: DayDragHandlers; isDragSource: boolean }
  | { draggable: false; dragHandlers?: undefined; isDragSource?: undefined };

type PurchaseRowProps = DragProps & {
  purchase: Purchase;
  onPress: (purchase: Purchase) => void;
  isFirst: boolean;
  isLast: boolean;
  subtitle?: string; // a second line under the name, e.g. the date on Extraneous
};

// Memoized with stable callbacks, so tapping or dragging one row never re-renders the others.
export const PurchaseRow = memo(function PurchaseRow({
  purchase,
  onPress,
  dragHandlers,
  isDragSource = false,
  isFirst,
  isLast,
  subtitle,
}: PurchaseRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const pressed = useSharedValue(0);

  // Hold 300ms to drag; a quick tap only wins once the long-press pan has failed, and the tap
  // itself fails once the finger moves past TAP_MAX_DISTANCE so scroll flicks never open the sheet.
  // Rows without drag handlers are tap-only.
  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDistance(TAP_MAX_DISTANCE)
      .onBegin(() => {
        // A fresh touch while a drag is still lifted means that drag lost its end event.
        dragHandlers?.abandonStale();
        pressed.value = withSequence(
          withTiming(1, { duration: 0 }),
          withDelay(HIGHLIGHT_MAX_MS, withTiming(0, { duration: 0 })),
        );
      })
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onPress, purchase);
      })
      .onFinalize(() => {
        pressed.value = 0;
      });
    if (!dragHandlers) return tap;

    const drag = Gesture.Pan()
      .activateAfterLongPress(LONG_PRESS_MS)
      .onStart((event) => {
        pressed.value = 0;
        dragHandlers.start(purchase, event.absoluteX, event.absoluteY, event.x, event.y);
      })
      .onUpdate((event) => {
        dragHandlers.move(event.absoluteX, event.absoluteY);
      })
      .onEnd((_event, success) => {
        dragHandlers.end(purchase.id, success);
      })
      // Backup for an interrupted gesture that skips onEnd; a no-op once onEnd has settled the drag.
      .onFinalize(() => {
        pressed.value = 0;
        dragHandlers.end(purchase.id, false);
      });
    return Gesture.Exclusive(drag, tap);
  }, [purchase, onPress, dragHandlers, pressed]);

  const pressedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(pressed.value, [0, 1], [colors.surface, colors.surfaceHover]),
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={`purchase-row-${purchase.name}`}
        style={[
          styles.groupedRow,
          isFirst && styles.firstRow,
          isLast && styles.lastRow,
          pressedStyle,
          isDragSource && { opacity: DRAGGING_SOURCE_OPACITY },
        ]}
      >
        {!isFirst && <View style={styles.divider} />}
        <RowContent purchase={purchase} subtitle={subtitle} styles={styles} />
      </Animated.View>
    </GestureDetector>
  );
});

interface PurchaseCardProps {
  purchase: Purchase;
  style?: React.ComponentProps<typeof Animated.View>['style'];
}

// A standalone card for the lifted copy shown while dragging (list rows sit inside a shared DayCard).
export function PurchaseCard({ purchase, style }: PurchaseCardProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Animated.View style={[styles.card, style]}>
      <RowContent purchase={purchase} styles={styles} />
    </Animated.View>
  );
}

// Small light-green tile: an icon guessed from the name, or the name's first letter.
function PurchaseTile({ name, styles, colors }: { name: string; styles: ReturnType<typeof makeStyles>; colors: Colors }) {
  const icon = getPurchaseIcon(name);
  return (
    <View style={styles.tile}>
      {icon ? (
        <Ionicons name={icon} size={16} color={colors.primaryText} />
      ) : (
        <Text style={styles.tileLetter}>{name.trim().charAt(0).toUpperCase()}</Text>
      )}
    </View>
  );
}

interface RowContentProps {
  purchase: Purchase;
  subtitle?: string;
  styles: ReturnType<typeof makeStyles>;
}

function RowContent({ purchase, subtitle, styles }: RowContentProps) {
  const { colors } = useTheme();
  const name = (
    <Text style={[styles.name, subtitle && styles.stackedName]} numberOfLines={1}>
      {purchase.name}
    </Text>
  );
  return (
    <>
      <PurchaseTile name={purchase.name} styles={styles} colors={colors} />
      {subtitle ? (
        <View style={styles.nameStack}>
          {name}
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
      ) : (
        name
      )}
      <Text style={styles.amount}>{formatDollars(purchase.amount)}</Text>
    </>
  );
}

// One white card holding a group of rows (a day on Everyday, a month on Extraneous), outlined in soft green.
export function DayCard({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return <View style={styles.dayCard}>{children}</View>;
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    card: {
      height: ROW_HEIGHT,
      borderRadius: ROW_RADIUS,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      shadowColor: '#0B0C0F',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 1,
    },
    dayCard: {
      borderRadius: DAY_CARD_RADIUS,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    groupedRow: {
      height: ROW_HEIGHT,
      paddingHorizontal: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
    },
    // Rounded to match the DayCard so the pressed highlight doesn't poke past its corners.
    firstRow: {
      borderTopLeftRadius: DAY_CARD_RADIUS,
      borderTopRightRadius: DAY_CARD_RADIUS,
    },
    lastRow: {
      borderBottomLeftRadius: DAY_CARD_RADIUS,
      borderBottomRightRadius: DAY_CARD_RADIUS,
    },
    // Inset to line up with the item names, past the tile.
    divider: {
      position: 'absolute',
      top: 0,
      left: spacing.md + 30 + 12,
      right: 0,
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.divider,
    },
    tile: {
      width: 30,
      height: 30,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primaryMuted,
      marginRight: 12,
    },
    tileLetter: {
      ...typography.subheading,
      color: colors.primaryText,
    },
    name: {
      ...typography.body,
      color: colors.textPrimary,
      flex: 1,
      marginRight: spacing.md,
    },
    // Takes the name's place (flex + margin) when there's a subtitle; the name then sizes to its text.
    nameStack: {
      flex: 1,
      marginRight: spacing.md,
    },
    stackedName: {
      flex: 0,
      marginRight: 0,
    },
    subtitle: {
      ...typography.caption,
      fontSize: 12,
      color: colors.textTertiary,
      marginTop: 1,
    },
    amount: {
      ...typography.bodyStrong,
      fontVariant: tabularNums,
      color: colors.textPrimary,
    },
  });
}
