import { useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { useHaptics } from './useHaptics';

const SCRUB_HOLD_MS = 150;

interface ChartScrub {
  selectedIndex: number | null; // null while the finger is up
  gesture: ReturnType<typeof Gesture.Pan>;
  onLayout: (event: LayoutChangeEvent) => void;
}

// Hold and slide across a row of equal-width bars to select the one under the finger, with a tick per change.
// barGap must match the chart row's `gap`, so slot edges line up with the drawn bars.
export function useChartScrub(barCount: number, barGap: number): ChartScrub {
  const haptics = useHaptics();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const chartWidth = useRef(0);
  const lastIndex = useRef<number | null>(null);

  const selectAt = (x: number) => {
    const slotWidth = (chartWidth.current + barGap) / barCount;
    const index = Math.min(Math.max(Math.floor(x / slotWidth), 0), barCount - 1);
    // Tick only when the finger crosses into a new bar; the ref keeps the haptic out of the state updater.
    if (lastIndex.current === index) return;
    lastIndex.current = index;
    haptics.selection();
    setSelectedIndex(index);
  };

  const gesture = Gesture.Pan()
    .runOnJS(true)
    .enabled(barCount > 0)
    .activateAfterLongPress(SCRUB_HOLD_MS)
    .onStart((event) => selectAt(event.x))
    .onUpdate((event) => selectAt(event.x))
    .onFinalize(() => {
      lastIndex.current = null;
      setSelectedIndex(null);
    });

  const onLayout = (event: LayoutChangeEvent) => {
    chartWidth.current = event.nativeEvent.layout.width;
  };

  return { selectedIndex, gesture, onLayout };
}
