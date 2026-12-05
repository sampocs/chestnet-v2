# Chestnut UX Polish — Design

**Date:** 2026-12-04 · **Branch:** `ux-polish` · **Tier:** Medium

## Goal

Make the app feel fast, clean and polished without changing its basic shape (a weekly list of purchases with the weekly total on top):

1. Adding and editing a purchase open instantly. Opening them never shifts the list.
2. Nothing gets clipped by the keyboard or covered by the + button.
3. Hold a purchase and drag it to another day.
4. A new light-first visual style using Inter and green as the only accent. The colored left border on cards goes away. The Purchases and History screens are both restyled.

**Visual reference:** `docs/superpowers/specs/2026-12-04-ux-polish-mock.html`. Open it in a browser. It shows Purchases mid-drag, the edit sheet, and History. The mock is the source of truth for spacing, sizes and colors. Where this doc and the mock disagree, the doc wins.

## Current problems (root causes)

| Symptom | Cause in today's code |
|---|---|
| "+" opens slowly, form jumps | `PurchaseForm` mounts on tap and relies on `autoFocus`. It sits at `bottom: 0` until `keyboardWillShow` fires, then snaps up with no animation. |
| Tapping an item is slow, rows shift after the keyboard opens | Every tap rebuilds `renderItem` for every row. `EditRow` mounts and auto-focuses. `KeyboardAvoidingView` then resizes the list. `scrollToIndex` only runs after `keyboardDidShow`, so you see keyboard, pause, scroll. |
| Edit row and bottom rows clipped | `KeyboardAvoidingView` uses `keyboardVerticalOffset={insets.top}` (about 59pt), so the bottom of the list ends up under the keyboard. |
| Last row's amount hidden | The floating + button covers the right side of the bottom rows. |
| Moving a day is clunky | The only way to change an item's day is the ‹ › arrows on the edit header. |
| Dead code | `src/components/DaySection.tsx` and `src/components/PurchaseRow.tsx` are not imported anywhere. |

## Design

### 1. Visual system (theme + type)

**Font: Inter**, loaded with `@expo-google-fonts/inter` in `App.tsx`, alongside the existing splash-screen gate so there is no flash of unstyled text. Weights used: 400, 500, 600, 700. React Native can't combine a custom `fontFamily` with `fontWeight`, so each `typography` entry in `src/constants/theme.ts` names the exact face (`Inter_600SemiBold`, etc.) and does not set `fontWeight`. All money values use `fontVariant: ['tabular-nums']`.

| Token (typography) | Face | Size / letter-spacing | Used for |
|---|---|---|---|
| `displayLarge` | Inter 700 | 56 / -2.2 | Weekly total on Purchases |
| `display` | Inter 700 | 48 / -1.9 | Weekly average on History |
| `title` | Inter 700 | 34 / -1.2 | "History" screen title |
| `headline` | Inter 600 | 17 / -0.3 | Sheet title |
| `body` | Inter 400 | 16 / -0.2 | Item names, inputs |
| `bodyStrong` | Inter 600 | 16 / -0.2 | Amounts (tabular), Save button |
| `subheading` | Inter 600 | 14 / -0.15 | Day names, week label (15) |
| `caption` | Inter 500 | 13 / 0 | Dates, "No purchases", field labels (12) |
| `pill` | Inter 600 | 12.5 / 0 | "$X left" pill |
| `tab` | Inter 500 | 10.5 / 0 | Tab labels |

**Light colors** (the default; values taken from the mock):

| Token | Value | Notes |
|---|---|---|
| `background` | `#F5F6F8` | page |
| `surface` | `#FFFFFF` | rows, sheet, nav buttons |
| `surfaceHover` | `#F0F1F4` | pressed row |
| `textPrimary` | `#0B0C0F` | total, names, amounts |
| `textSecondary` | `#5B6070` | nav chevrons |
| `textTertiary` | `#9095A1` | dates, "/ $350", labels |
| `primary` | `#0FA56C` | FAB, Save, active tab, focus ring, caret |
| `primaryText` | `#07774C` | pill text, today label (`#07945E`) |
| `primaryMuted` | `#E2F4EA` | pill background |
| `progressStart` / `progressEnd` | `#5EDBA5` / `#0A9A63` | straight gradient bar (via `expo-linear-gradient`) |
| `dotFilled` | `#10B077` | past/today day dot |
| `dotFuture` | `#B7E6CF` | 1.5pt ring for future days |
| `track` | `#E4E6EA` | progress track (History track `#EEF0F2`) |
| `hairline` | `rgba(11,12,15,0.05)` | 0.5pt row outline |
| `inputBg` | `#F3F4F6` | sheet inputs, segmented control |
| `danger` / `dangerMuted` | `#D93C42` / `#FDECEC` | Delete, over-budget bar `#E5484D` |
| `scrim` | `rgba(11,12,15,0.28)` | behind the sheet |
| `tabBarBg` | `rgba(250,250,252,0.88)` | |

**Dark colors:** same tokens, same layout, on the existing navy (`background #0D0F17`, `surface #1E2235`). Brighter greens so they read on dark: `primary #10B981`, `primaryText #34D399`, `primaryMuted rgba(16,185,129,0.15)`, `dotFuture #2F5E4A`. The theme toggle stays in the header. Light stays the default.

**Components:**
- **Rows:** a day's purchases share one white card (16pt radius, 0.5pt hairline outline, very soft shadow), with 48pt rows separated by inset hairline dividers. Today's card gets a 1.5pt green ring and a soft green glow. The `borderLeft` accent is removed everywhere, including History.
- **Day header:** a 7pt dot, then the day name, then the date. No daily totals. Dot states: past = filled; today = filled with a 3.5pt soft green ring, and the name and "Today" in `primaryText`; future = hollow ring. Empty days collapse to just the header line, with the day name dimmed and a trailing dash.
- **Top of Purchases:** week nav with 36pt round white chevron buttons, then the total "$86" (displayLarge, black) with "/ $350" in tertiary. Below that, a 6pt straight gradient bar (track width = screen − 64), then a pill reading "$264 left this week". When over budget, the pill reads "$X over" using `danger` / `dangerMuted` and the bar turns `danger`.
- **FAB:** 58pt green circle with a drawn plus icon and a soft green shadow. The list gets enough bottom padding (FAB height + margins + tab bar) that the last row can always scroll clear of it.
- **Tab bar:** keep the Ionicons, using the new tint colors and tab font.

### 2. One shared add/edit sheet (`PurchaseSheet`)

- **Always mounted** in `PurchasesScreen` and hidden off-screen. It is driven by a ref API: `open({ mode: 'add', date })` / `open({ mode: 'edit', purchase })` / `close()`. Nothing mounts when you tap.
- **Opening:** the name `TextInput` gets `.focus()` synchronously on open. The sheet's `translateY` follows `useAnimatedKeyboard()` (Reanimated) so it rises frame-by-frame *with* the keyboard. The scrim fades in. No `KeyboardAvoidingView`, no list resizing, no `scrollToIndex`. **The list never moves when the sheet opens or closes.**
- **Contents (top to bottom):**
  1. Grabber.
  2. Title ("New purchase" / "Edit purchase"), with "Delete" on the right in edit mode only.
  3. "Item" field, then "Amount" field (number pad). Return on Item moves to Amount; Done on Amount submits.
  4. A 7-segment day picker (S M T W T F S) for the week being viewed. Defaults: add from + → today if today is in that week, otherwise the week's Sunday. Add from a long-pressed day header → that day. Edit → the purchase's day.
  5. Primary button: "Add" / "Save". It is disabled until there's a name and an amount > 0.
- **Dismiss:** tap the scrim, swipe the sheet down, or submit. Closing blurs the input (`Keyboard.dismiss()`), and the sheet rides the keyboard down.
- **Delete with undo:** Delete closes the sheet, removes the purchase, and shows a toast ("Deleted Drinks · Undo") above the tab bar for 4s. Undo re-inserts the same purchase object at its original index in the array. A new delete or a week change dismisses the toast; the earlier deletion stays deleted.
- **Removed:** `EditRow`, the edit-mode ‹ › day-header arrows, `scrollToEditingItem`, `onScrollToIndexFailed`, the old `PurchaseForm.tsx` (replaced by `PurchaseSheet.tsx`).

### 3. Hold-to-drag between days

- **Library:** add `react-native-reanimated` (pinned with `npx expo install`). `babel-preset-expo` picks up its plugin automatically. Gestures use the already-installed `react-native-gesture-handler`.
- **Gesture:** each row composes `Gesture.Tap()` (opens the edit sheet) with `Gesture.Pan().activateAfterLongPress(300)` (drag), using `Gesture.Exclusive(pan, tap)`. On activation: medium haptic, the original row dims to 30% opacity, and a "lifted" copy appears in a screen-level overlay (scale 1.03, bigger shadow, no tilt) that follows the finger.
- **Hit-testing:** `FlatList` is replaced by a `Animated.ScrollView` that renders every day section. A week is small, so virtualization isn't needed, and this makes measurement reliable. Each day section reports its `y`/`height` with `onLayout`, stored in a shared value. During the drag, the finger's content-y (finger y − list top + scroll offset) picks the day. That day shows a dashed green 48pt drop slot at the end of its items. A light haptic fires each time the target day changes.
- **Auto-scroll:** when the finger is within 80pt of the list's top or bottom edge, `scrollTo` (Reanimated) runs each frame, at a speed proportional to how far into that 80pt zone the finger is.
- **Drop:** if the target day differs from the item's day, dispatch a new reducer action `MOVE_PURCHASE { weekStart, purchaseId, date }`. It sets the new date and moves the purchase to the end of the array, so it lands last in that day. Success haptic. The lifted copy animates into the slot. Dropping on the same day, or ending the gesture outside the list, animates the copy back and changes nothing.
- **Long-press on a day header** still opens the add sheet for that day (unchanged behavior).

### 4. History

- **Header:** title "History", then the centered "Weekly average" label and the big value (`display`), then a pill: "N of M weeks under budget" (`primaryMuted`/`primaryText`).
- **Rows (Mini Bars):** label on the left. The label is "This week" for the current week, and "Jan 25 – 31" otherwise (crossing months: "Dec 28 – Jan 3"). On the right, "$304" in bodyStrong with " / $400" in tertiary caption. Below that, a 4pt bar of spent/budget, capped at 100%: the green gradient when under budget, solid `#E5484D` when over. Same row style as Purchases. Tapping a row still jumps to that week.
- `WeekHistoryRow` loses its `borderLeft`, the status badge and the current-week dot.

### 5. Performance / cleanup

- Purchase rows are a `React.memo` `PurchaseRow` component (new file, replacing the dead one) with stable callbacks. Tapping or dragging one row doesn't re-render the others.
- Delete `src/components/DaySection.tsx`. The old `PurchaseRow.tsx` gets rewritten.
- Restyle `BudgetDisplay`'s budget-edit input to the new tokens. Its behavior is unchanged.

## Out of scope

Reordering within a day, swipe-to-delete, multi-week drag, category or icons, changes to data storage, Android-specific polish.

## Error handling / edge cases

- Submit with an empty name or an amount ≤ 0: the button is disabled, and Done on the keyboard does nothing.
- Week navigation while the sheet is open: close the sheet first; the nav buttons sit under the scrim.
- Editing a purchase whose day the user changes in the sheet: Save dispatches `EDIT_PURCHASE` with the new date. Same week only; the day picker can't leave the viewed week.
- Fonts fail to load: keep the splash screen until `useFonts` resolves or errors. On error, fall back to the system font (no crash).

## Testing / verification

The repo has no test harness, and adding one is out of scope. Verification:
1. `npx tsc --noEmit` passes.
2. `npx expo prebuild --platform ios --clean`, then `npx expo run:ios` on the iOS simulator.
3. Screenshots in both themes: Purchases (empty week, normal week, over budget), add sheet, edit sheet, mid-drag, toast after delete, History.
4. Manual checks: tapping + or a row shows the sheet within the keyboard animation with no list movement. The last row scrolls clear of the FAB. A drag across 3+ days with auto-scroll moves the item. Undo restores a deleted item to its original position.

---

## Build plan

Two chunks, built in order (B builds on A's tokens and fonts).

### Chunk A — Visual system + History

- **Files:** `src/constants/theme.ts`, `App.tsx`, `src/navigation/TabNavigator.tsx`, `src/components/WeekHeader.tsx`, `src/components/BudgetDisplay.tsx`, `src/screens/HistoryScreen.tsx`, `src/components/WeekHistoryRow.tsx`, `src/utils/dates.ts` (add `formatWeekRangeShort` → "Jan 25 – 31" / "Dec 28 – Jan 3"), `package.json`.
- **Deps:** `npx expo install @expo-google-fonts/inter expo-font expo-linear-gradient`.
- **Produces:**
  - New `lightColors`/`darkColors` token sets and the `typography` scale from §1. The `Colors` type is unchanged in shape apart from the new keys.
  - A `ProgressBar` component (`src/components/ProgressBar.tsx`, props: `progress: number`, `isOver: boolean`, `height: number`, `trackColor?: string`) used by both screens.
  - A `DayDot` component (`src/components/DayDot.tsx`, prop `state: 'past' | 'today' | 'future'`).
- **Key decisions:** font loading gates `SplashScreen.hideAsync()` along with `isLoading`. Old token names that are still referenced get remapped or removed. No `fontWeight` alongside a custom `fontFamily`.
- **Verify:** tsc, plus simulator screenshots of the Purchases header and History in both themes.
- **Depends on:** none.

### Chunk B — Purchases screen: sheet, rows, drag, undo

- **Files:** `src/screens/PurchasesScreen.tsx` (rewrite around a ScrollView), new `src/components/PurchaseSheet.tsx`, rewritten `src/components/PurchaseRow.tsx`, new `src/components/DayHeader.tsx`, new `src/components/UndoToast.tsx`, new `src/hooks/useDayDrag.ts` (layout registry, target-day calculation, auto-scroll), `src/context/AppContext.tsx` (add `MOVE_PURCHASE` and `RESTORE_PURCHASE { weekStart, purchase, index }`). Delete `src/components/PurchaseForm.tsx` and `src/components/DaySection.tsx`.
- **Deps:** `npx expo install react-native-reanimated` (plus `react-native-worklets` if the pinned version requires it).
- **Consumes:** Chunk A tokens, typography, `DayDot`, `ProgressBar`.
- **Produces:** `PurchaseSheet` with the ref API `open({mode:'add', date} | {mode:'edit', purchase})` / `close()`. `PurchaseRow` props: `purchase`, `onPress(purchase)`, plus drag gesture wiring from `useDayDrag`.
- **Key decisions:** the sheet is always mounted and keyboard-driven via `useAnimatedKeyboard`. There is no `KeyboardAvoidingView` anywhere on this screen. Gesture is `Exclusive(longPressPan, tap)`. The drop target is computed from day-section layouts in content coordinates. Moving appends the purchase to the end of the array.
- **Verify:** tsc, `expo prebuild --clean` + `run:ios`, then the manual checks and screenshots listed under Testing.
- **Depends on:** Chunk A.
