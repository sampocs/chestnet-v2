# History screen redesign

Same information as today, presented less monotonously. Chosen from HTML mocks: "C + F + G, compact header".

## Layout (top to bottom)

1. **Title** "History" (unchanged).
2. **Summary card**, a green-outlined card (`cardBorder`, radius 16, like the Purchases day cards):
   - Top row: "Weekly average" caption over the average in bold (26pt) on the left, and the "N of M under budget" pill on the right, aligned to the bottom of the average.
   - Below it, a bar chart of the 8 most recent weeks shown in the list, oldest on the left. Each bar's height is the week's spend divided by `max(largest spend shown, defaultBudget)`, out of 84pt. Bar colors:
     - `overBar` if the week is over its own budget;
     - `dotFilled` for the current week;
     - otherwise the new `chartBar` token (pale green).
     A 0-spend week shows a 2pt stub. A dashed `textTertiary` line marks `defaultBudget`. Under each bar is the day of the month its week starts on (caption, 10pt).
3. **Month groups.** Weeks are grouped by the month of their start date, newest first. Each group is a small uppercase month heading (e.g. "NOVEMBER", in `textSecondary`) over one green-outlined card. Rows inside the card are separated by inset hairline dividers.
4. **Week row** (no progress bar):
   - Left: the label, either "This week" (in `todayText`, semibold) or "Nov 22 – 28".
   - Right: an over/under chip, then the spend in bold over a smaller `/ $budget` (`textTertiary`).
     - Under or exactly on budget: chip reads "−$142" in `primaryText` on `primaryMuted`.
     - Over budget: chip reads "+$12" in `danger` on `dangerMuted`, and the spend is also `danger`.
   - Tapping a row opens that week on Purchases, as now. The pressed state uses `surfaceHover`.

## Unchanged

How the average and the under-budget count are computed, which weeks are listed (future weeks only when they have purchases), and the empty state.

## Build plan

One chunk, built inline:
- `src/constants/theme.ts`: add `chartBar`. Light `#7FD3AE`; dark `rgba(16,185,129,0.45)`.
- `src/components/HistorySummaryCard.tsx` (new): props `average`, `underCount`, `weekCount`, `chartWeeks: WeekSummary[]` (oldest first), `currentWeekStart`, `referenceBudget`.
- `src/components/WeekHistoryRow.tsx`: rewritten as described above. New prop `isFirst` controls the divider.
- `src/screens/HistoryScreen.tsx`: a `SectionList` grouped by month, with the summary card as the list header.
- `src/utils/dates.ts`: add `formatMonthName(weekStart)`, returning e.g. "November".
- Verify with `tsc` and screenshots in both themes in the simulator.
