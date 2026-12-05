# Extraneous bucket

Chestnut tracks two kinds of variable spending. **Everyday** spending is the existing weekly-budgeted purchases. **Extraneous** spending covers larger purchases that come at irregular times, like flights, hotels or a big car service. The Extraneous bucket is funded per paycheck outside the app. The app records **spending only**: it has no inflow setting and no running balance. The bank account is the real balance. The user decides which bucket each purchase goes in and can move it between buckets later.

Chosen from HTML mocks: Extraneous tab "A: spending only", sheet "B: split button", History "A: Weekly | Monthly switch".

## Data

- `AppData` gains `extraneous: Purchase[]`. `Purchase` keeps its existing shape (`id`, `name`, `amount`, `date`).
- `loadAppData` fills in `extraneous: []` when saved data doesn't have it, so no migration is needed. `DEFAULT_APP_DATA`, the reducer's initial state and `generateSeedData` all include it. The seed data adds a handful of Extraneous purchases spread over the last 6 months.
- New reducer actions:
  - `ADD_EXTRANEOUS`, `EDIT_EXTRANEOUS`, `DELETE_EXTRANEOUS`, and `RESTORE_EXTRANEOUS` (with an index, like `RESTORE_PURCHASE`).
  - `MOVE_TO_EXTRANEOUS { weekStart, purchaseId, purchase }` removes the purchase from that week and appends `purchase`, which is the edited version and keeps the same id, to `extraneous`.
  - `MOVE_TO_EVERYDAY { purchaseId, purchase }` removes the purchase from `extraneous` and appends `purchase` to the week containing `purchase.date` (`getWeekStart` of the date). If that week doesn't exist yet, it is created with `defaultBudget`.
- An undo of a move dispatches the opposite move with the original purchase.
- Monthly figures are pure functions in a new `src/utils/monthly.ts` with no React imports:
  - `monthlyTotals(data, monthCount, today)` returns `MonthTotal[]` (`{ month: 'YYYY-MM', everyday, extraneous, total }`), oldest first, ending with the current month.
    - Everyday purchases are counted by **their own date**, not by their week's start, so a week that spans two months splits correctly.
    - Future-dated purchases are left out.
  - `monthlyAverage(totals, currentMonth)` returns `{ everyday, extraneous, total }`. It averages **completed months only**: it skips the current month and the leading months that have no purchases in either bucket. It returns zeros if no month qualifies.
  - `yearToDateTotal(purchases, today)` adds up Extraneous purchases dated from Jan 1 to today.
  - `groupByMonth(purchases)` returns month groups, newest first, each with its purchases sorted newest first and a `total`.
- The new `MonthTotal`, `MonthlyAverage` and `MonthGroup` types go in `src/types/index.ts`.

## Tabs

The tabs are **Everyday · Extraneous · History**:
- Everyday is the current `PurchasesScreen`, renamed to "Everyday" in the tab bar. It keeps its `receipt-outline` icon.
- Extraneous is in the middle, with the `airplane-outline` icon.

### Extraneous screen (`src/screens/ExtraneousScreen.tsx`)
1. **Title row:** "Extraneous" on the left and a round + on the right, which opens the sheet in Extraneous mode with today's date.
2. **Summary card** (`ExtraneousSummaryCard`), green-outlined like the History card:
   - The "Monthly average" caption sits above the average in bold, taken from `monthlyAverage(...).extraneous`.
   - On the right is a neutral pill reading "$X this year".
   - Below that is a bar chart of the last 6 months, oldest on the left. Each bar's height is that month's total divided by the largest total shown, out of 84pt. Bars use the `extraneous` token, and the current month uses `extraneousStrong`. A 0-spend month shows a 2pt stub. Under each bar is the month's short name ("Jul").
3. **Month groups:** an uppercase month heading with its total ("NOVEMBER · $640"), over a card of purchase rows separated by inset hairline dividers.
4. **Rows:** these reuse `PurchaseRow` (icon tile, name, amount), but the subtitle is the date ("Nov 18") and hold-to-drag is turned off. Tapping a row opens the sheet in edit mode. Deleting from the sheet shows the existing `UndoToast`.
5. **Empty state:** an airplane icon with "No extraneous purchases yet" and "Big or one-off purchases like flights and hotels go here".

### Colors
There are new tokens in `theme.ts`:
- `extraneous`: a muted blue bar. Light `#8EA6E6`, dark `rgba(110,140,230,0.55)`.
- `extraneousStrong`: light `#3557B7`, dark `#7D9BF0`.
- `extraneousMuted`: light `#E8EEFB`, dark `rgba(110,140,230,0.15)`.

## Purchase sheet

`PurchaseSheet` takes a `bucket: Bucket` prop (`export enum Bucket { Everyday = 'everyday', Extraneous = 'extraneous' }`).

- **Date control:**
  - In `everyday`, the date control is the existing 7-day segment row.
  - In `extraneous`, it is a date field of the same height showing "Fri, Dec 5". Tapping it dismisses the keyboard and expands a `display="spinner"` iOS date picker (`@react-native-community/datetimepicker`, with a maximum date of today) under the field, inside the sheet. Tapping the field again, or focusing a text input, collapses it. It defaults to today when adding.
- **Split button:** the submit row is `[Add|Save] [other-bucket button]`. The square button is 50×50, colored with `extraneousMuted`/`extraneousStrong` and labeled ✈ in Everyday mode, or `primaryMuted`/`primaryText` and labeled with a receipt icon in Extraneous mode. Its `onPress` calls a new `onAddToOther` / `onMoveToOther` callback, and it is disabled whenever Add is.
  - When adding, it adds the purchase to the other bucket.
  - When editing, it saves the edits **and** moves the purchase.
- **Date carried over on a move:** a move from Everyday keeps the selected day as the date. A move from Extraneous keeps the selected date, so the purchase lands in that date's week.
- **Undo toast:** every add-to-other and move shows `UndoToast` with "Moved to Extraneous" or "Moved to Everyday". For an add-to-other, Undo removes the purchase. For a move, Undo moves it back.

## History

`HistoryScreen` gets a Weekly | Monthly segmented control under the title. Weekly is the default, and the choice is not saved between launches.
- **Weekly** is today's screen, unchanged and Everyday only.
- **Monthly**:
  - **Summary card** (`MonthlySummaryCard`):
    - "Monthly average" over the average total in bold.
    - Below it, two stat tiles: "Everyday $2,800" and "Extraneous $760" (the Extraneous caption in `extraneousStrong`).
    - A stacked bar chart of the last 6 months: Everyday (`chartBar`, or `dotFilled` for the current month) at the bottom and Extraneous (`extraneous`) on top. Heights are scaled to the largest month total. There's a legend underneath.
  - **Month list:** a green-outlined card with one row per month, newest first, from the current month back to the first month with any purchase. Each row has the month name on the left and, on the right, the total in bold over a smaller "$2,800 + $640" line, with the second figure in `extraneousStrong`. Rows can't be tapped.
  - **Empty state:** the existing one, shown when neither bucket has any purchases.

## Out of scope

Inflow, budget or balance for Extraneous. Tapping a monthly row to drill in. Search and filtering. Choosing the bucket automatically by amount.

## Testing

- **E2E (primary): Maestro**, set up like archie. There's a `maestro/` folder with a README and a `make maestro` target that sets the `PATH` for Java 17 and `~/.maestro/bin`. It drives the debug build on a booted simulator (`npx expo run:ios`). Each flow starts with `launchApp: clearState: true`. Testable elements get `testID`s (e.g. `tab-extraneous`, `extraneous-add`, `sheet-name`, `sheet-amount`, `sheet-submit`, `sheet-other`, `history-monthly`). Flows:
  - `extraneous_add.yaml`: Extraneous tab, tap +, type "Flight to Lisbon" for $1140, tap Add. The row appears under the current month, the heading shows $1,140, and the card shows "$1,140 this year".
  - `move_buckets.yaml`: on Everyday, add "Golf clubs" for $480 with ✈. Check the toast, that the row is absent from Everyday, and that it is present on Extraneous. Open it there and tap the receipt button. The toast shows, and the row is back on Everyday this week and gone from Extraneous. Then tap Undo and check it's back on Extraneous.
  - `history_monthly.yaml`: add one Everyday purchase ($40) and one Extraneous purchase ($300). Go to History → Monthly. The current month's row shows $340 with "$40 + $300". Switch back to Weekly and the week row shows $40.
- **Unit (only the maths): Jest** with the `jest-expo` preset and an `npm test` script, for `src/utils/monthly.ts` and the two move reducer cases:
  - a week from Nov 30 to Dec 6 splits between the two months;
  - the average skips the current month and the leading empty months;
  - year-to-date stops at Jan 1;
  - future-dated purchases are left out;
  - `MOVE_TO_EVERYDAY` creates a missing week with `defaultBudget`.
- `npx tsc --noEmit` is clean. Simulator screenshots of all three tabs and both sheet modes, in light and dark mode.

## Build plan

Three chunks. Chunk 1 has to come first; chunks 2 and 3 both depend on it and touch different files, so they can be built in parallel after it.

### Chunk 1: data, maths, tests
- **Files:** `src/types/index.ts`, `src/utils/storage.ts`, `src/context/AppContext.tsx` (the new actions and the initial state), `src/utils/seedData.ts`, `src/utils/monthly.ts` (new), `src/utils/dates.ts` (`getMonthKey(dateStr)`, `formatMonthShort('YYYY-MM')` → "Jul", `formatMonthLong` → "November", `formatDateMedium` → "Fri, Dec 5").
- **Produces:** the `Bucket` type, the reducer actions above, `monthlyTotals`, `monthlyAverage`, `yearToDateTotal`, `groupByMonth`, and the theme tokens `extraneous`, `extraneousStrong` and `extraneousMuted` in `src/constants/theme.ts`.
- **Also:** Jest setup (`jest`, `jest-expo`, `@types/jest`, and `"test": "jest"`), `src/utils/__tests__/monthly.test.ts`, and `src/context/__tests__/appReducer.test.ts`. That means exporting `appReducer` from `AppContext.tsx`.
- **Depends on:** none.

### Chunk 2: Extraneous tab and sheet
- **Files:** `src/screens/ExtraneousScreen.tsx` (new), `src/components/ExtraneousSummaryCard.tsx` (new), `src/components/PurchaseSheet.tsx` (the `bucket` prop, the date field and the split button), `src/components/PurchaseRow.tsx` (an optional `subtitle` prop and a `draggable` flag), `src/screens/PurchasesScreen.tsx` (wiring for the ✈ add and move, the move toasts and testIDs), `src/navigation/TabNavigator.tsx` (three tabs and the rename), `package.json` (`@react-native-community/datetimepicker` via `npx expo install`).
- **Consumes:** Chunk 1's actions, `groupByMonth`, `monthlyTotals`, `monthlyAverage`, `yearToDateTotal` and the tokens.
- **Key decisions:**
  - The sheet stays one component with the bucket passed as a prop. Don't fork it.
  - The move-toast state lives in each screen next to the existing delete undo state.
  - The date picker needs a native rebuild (`npx expo run:ios`).
- **Depends on:** chunk 1.

### Chunk 3: History Monthly
- **Files:** `src/screens/HistoryScreen.tsx` (the segmented control, keeping today's Weekly view as is), `src/components/MonthlySummaryCard.tsx` (new), `src/components/MonthHistoryRow.tsx` (new).
- **Consumes:** `monthlyTotals`, `monthlyAverage` and the tokens.
- **Depends on:** chunk 1.

### Wrap-up, after chunks 2 and 3 (run inline)
- The `maestro/` folder with the three flows and a README, a `maestro` target in the `Makefile`, and testIDs added wherever a flow needs one.
- Run `make maestro`, `npm test` and `tsc`, then take simulator screenshots in both themes.
