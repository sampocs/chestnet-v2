import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayoutRectangle } from 'react-native';
import Animated, {
  measure,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useScrollOffset,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ROW_HEIGHT } from '../components/PurchaseRow';
import { useHaptics } from './useHaptics';
import type { Purchase } from '../types';

const AUTO_SCROLL_ZONE = 80;
const MAX_AUTO_SCROLL_PER_FRAME = 14;
const SETTLE_MS = 200;
const LIFT_MS = 150;
const LIFT_SCALE = 0.03;
const NO_TARGET = -1;

interface SectionLayout {
  y: number;
  height: number;
}

// Worklets a row's gesture calls; all coordinates are window (absolute) coordinates.
export interface DayDragHandlers {
  start: (purchase: Purchase, absoluteX: number, absoluteY: number, x: number, y: number) => void;
  move: (absoluteX: number, absoluteY: number) => void;
  end: (purchaseId: string, didSucceed: boolean) => void;
  abandonStale: () => void;
}

interface UseDayDragOptions {
  weekDates: string[];
  listPaddingHorizontal: number;
  onMove: (purchaseId: string, date: string) => void;
}

// Hold-to-drag between day sections: tracks each section's layout in content
// coordinates, picks the day under the finger, auto-scrolls near the list edges,
// and drives the lifted copy that the screen renders in an overlay.
export function useDayDrag({ weekDates, listPaddingHorizontal, onMove }: UseDayDragOptions) {
  const haptics = useHaptics();
  const { light: hapticLight, success: hapticSuccess } = haptics;
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const rootRef = useAnimatedRef<Animated.View>();
  const scrollOffset = useScrollOffset(scrollRef);

  // React state only changes on lift, target change and drop, so rows stay untouched.
  const [draggedPurchase, setDraggedPurchase] = useState<Purchase | null>(null);
  const [targetDate, setTargetDate] = useState<string | null>(null);

  const weekDatesValue = useSharedValue(weekDates);
  const sectionLayouts = useSharedValue<SectionLayout[]>([]);
  const sectionLayoutsRef = useRef<SectionLayout[]>([]);
  const contentHeight = useSharedValue(0);

  // Geometry captured when the drag starts (window coordinates unless noted).
  const isDragging = useSharedValue(false);
  const isSettling = useSharedValue(false);
  const draggedId = useSharedValue('');
  const listTop = useSharedValue(0);
  const listHeight = useSharedValue(0);
  const rootTop = useSharedValue(0);
  const rootLeft = useSharedValue(0);
  const touchX = useSharedValue(0);
  const touchY = useSharedValue(0);
  const rowLeft = useSharedValue(0); // relative to the screen root
  const originContentY = useSharedValue(0); // row top in list content coordinates
  const rowWidth = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const sourceIndex = useSharedValue(NO_TARGET);
  const targetIndex = useSharedValue(NO_TARGET);

  // Lifted copy position (relative to the screen root) and lift amount (0..1).
  const overlayX = useSharedValue(0);
  const overlayY = useSharedValue(0);
  const lift = useSharedValue(0);

  useEffect(() => {
    weekDatesValue.value = weekDates;
  }, [weekDates, weekDatesValue]);

  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  const registerSection = useCallback(
    (index: number, layout: LayoutRectangle) => {
      sectionLayoutsRef.current[index] = { y: layout.y, height: layout.height };
      sectionLayouts.value = [...sectionLayoutsRef.current];
    },
    [sectionLayouts],
  );

  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      contentHeight.value = height;
    },
    [contentHeight],
  );

  // Each frame of a drag: auto-scroll near the edges, then re-pick the target day.
  const onFrame = useCallback(() => {
    'worklet';
    if (!isDragging.value) return;

    // Speed grows with how far the finger is into the 80pt edge zone.
    const listY = fingerY.value - listTop.value;
    const topDepth = Math.min(Math.max(AUTO_SCROLL_ZONE - listY, 0), AUTO_SCROLL_ZONE);
    const bottomDepth = Math.min(Math.max(AUTO_SCROLL_ZONE - (listHeight.value - listY), 0), AUTO_SCROLL_ZONE);
    const delta = ((bottomDepth - topDepth) / AUTO_SCROLL_ZONE) * MAX_AUTO_SCROLL_PER_FRAME;
    const maxOffset = Math.max(contentHeight.value - listHeight.value, 0);
    const nextOffset = Math.min(Math.max(scrollOffset.value + delta, 0), maxOffset);
    if (delta !== 0 && nextOffset !== scrollOffset.value) {
      scrollTo(scrollRef, 0, nextOffset, false);
    }

    // The finger's content-y picks the last section starting above it; outside the list means no target.
    let nextTarget = NO_TARGET;
    if (listY >= 0 && listY <= listHeight.value) {
      const contentY = listY + scrollOffset.value;
      const layouts = sectionLayouts.value;
      nextTarget = 0;
      for (let index = 0; index < layouts.length; index++) {
        if (layouts[index] && contentY >= layouts[index].y) nextTarget = index;
      }
    }
    if (nextTarget === targetIndex.value) return;

    targetIndex.value = nextTarget;
    const nextDate = nextTarget === NO_TARGET ? null : weekDatesValue.value[nextTarget];
    scheduleOnRN(setTargetDate, nextDate);
    if (nextTarget !== NO_TARGET) scheduleOnRN(hapticLight);
  }, [
    isDragging, fingerY, listTop, listHeight, contentHeight, scrollOffset, scrollRef,
    sectionLayouts, targetIndex, weekDatesValue, hapticLight,
  ]);

  const frameCallback = useFrameCallback(onFrame, false);

  const beginDrag = useCallback(
    (purchase: Purchase) => {
      haptics.impact();
      setDraggedPurchase(purchase);
      setTargetDate(purchase.date);
      frameCallback.setActive(true);
    },
    [haptics, frameCallback],
  );

  // Runs once the lifted copy has settled; `date` is set only for a real move.
  const finishDrag = useCallback(
    (purchaseId: string, date: string | null) => {
      frameCallback.setActive(false);
      if (date) onMoveRef.current(purchaseId, date);
      setDraggedPurchase(null);
      setTargetDate(null);
    },
    [frameCallback],
  );

  const handlers = useMemo<DayDragHandlers>(() => {
    const start = (purchase: Purchase, absoluteX: number, absoluteY: number, x: number, y: number) => {
      'worklet';
      // Ignore a new lift while the previous drop is still settling: its finishDrag would
      // otherwise clear this drag's state and stop the frame callback.
      if (isDragging.value || isSettling.value) return;

      const list = measure(scrollRef);
      const root = measure(rootRef);
      if (!list || !root) return;

      // Snapshot list/root geometry; the row's top-left is the finger minus its offset inside the row.
      listTop.value = list.pageY;
      listHeight.value = list.height;
      rootTop.value = root.pageY;
      rootLeft.value = root.pageX;
      touchX.value = x;
      touchY.value = y;
      rowLeft.value = list.pageX + listPaddingHorizontal - root.pageX;
      rowWidth.value = list.width - listPaddingHorizontal * 2;
      originContentY.value = absoluteY - y - list.pageY + scrollOffset.value;

      // Lift the copy in place, then let the frame callback take over.
      overlayX.value = absoluteX - x - root.pageX;
      overlayY.value = absoluteY - y - root.pageY;
      fingerY.value = absoluteY;
      sourceIndex.value = weekDatesValue.value.indexOf(purchase.date);
      targetIndex.value = sourceIndex.value;
      lift.value = withTiming(1, { duration: LIFT_MS });
      draggedId.value = purchase.id;
      isDragging.value = true;
      scheduleOnRN(beginDrag, purchase);
    };

    const move = (absoluteX: number, absoluteY: number) => {
      'worklet';
      if (!isDragging.value) return;
      fingerY.value = absoluteY;
      overlayX.value = absoluteX - touchX.value - rootLeft.value;
      overlayY.value = absoluteY - touchY.value - rootTop.value;
    };

    // Only the row that lifted can end the drag, so a stray finalize from another row can't drop it.
    const end = (purchaseId: string, didSucceed: boolean) => {
      'worklet';
      if (!isDragging.value || purchaseId !== draggedId.value) return;
      isDragging.value = false;
      isSettling.value = true;

      // A different day settles the copy into that day's drop slot (the last row position);
      // anything else floats it back to where it started.
      const target = targetIndex.value;
      const isMove = didSucceed && target !== NO_TARGET && target !== sourceIndex.value;
      const layout = sectionLayouts.value[target];
      const destinationContentY = isMove && layout
        ? layout.y + layout.height - ROW_HEIGHT
        : originContentY.value;
      const destinationY = listTop.value + destinationContentY - scrollOffset.value - rootTop.value;
      const date = isMove ? weekDatesValue.value[target] : null;
      if (isMove) scheduleOnRN(hapticSuccess);

      lift.value = withTiming(0, { duration: SETTLE_MS });
      overlayX.value = withTiming(rowLeft.value, { duration: SETTLE_MS });
      overlayY.value = withTiming(destinationY, { duration: SETTLE_MS }, () => {
        isSettling.value = false;
        scheduleOnRN(finishDrag, draggedId.value, date);
      });
    };

    // Floats an orphaned lifted copy back home when a new touch lands while it's still up.
    const abandonStale = () => {
      'worklet';
      if (isDragging.value) end(draggedId.value, false);
    };

    return { start, move, end, abandonStale };
  }, [
    scrollRef, rootRef, listTop, listHeight, rootTop, rootLeft, touchX, touchY, rowLeft, rowWidth,
    originContentY, scrollOffset, overlayX, overlayY, fingerY, sourceIndex, targetIndex, weekDatesValue,
    lift, isDragging, isSettling, draggedId, sectionLayouts, beginDrag, finishDrag, hapticSuccess, listPaddingHorizontal,
  ]);

  const overlayStyle = useAnimatedStyle(() => ({
    width: rowWidth.value,
    transform: [
      { translateX: overlayX.value },
      { translateY: overlayY.value },
      { scale: 1 + LIFT_SCALE * lift.value },
    ],
  }));

  return {
    scrollRef,
    rootRef,
    handlers,
    registerSection,
    onContentSizeChange,
    draggedPurchase,
    targetDate,
    overlayStyle,
  };
}
