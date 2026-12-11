// Shared chart utilities used by ExpandCardModal instances

export const DAY_NAMES  = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
export const MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

export interface ChartBar {
  value: number;
  /** Optional raw value used in tooltip when bar is range-normalized (e.g. body weight). */
  tooltipValue?: number;
  label: string;
  showLabel: boolean;
  isToday: boolean;
  /** YYYY-MM-DD date this bar represents (omitted for weekly-averaged 90-day bars). */
  date?: string;
  /** The day (or, for weekly bars, at least one day) has data. Days with nothing logged are
   *  left out of averages; a logged day can still be 0 (e.g. a day marked "didn't eat"). */
  logged?: boolean;
}

/**
 * Build chart bars from raw data.
 *
 * - period 7/30: zero-fills every day in the window.
 * - period 90 (default): groups into weekly averages (13 bars).
 * - period 90 + rawPoints: returns only actual data points within the window,
 *   no zero-fill or averaging. Ideal for sparse data like body weight.
 * - interpolate: linearly interpolate between known values instead of
 *   dropping to 0 on days without data (ideal for body weight).
 * - `logged` on a point says whether that day has data; without it, a value above 0 counts as data.
 */
export function buildChartBars(
  rawData: { date: string; value: number; logged?: boolean }[],
  period: 7 | 30 | 90,
  options?: { rawPoints?: boolean; interpolate?: boolean },
): ChartBar[] {
  const byDate: Record<string, number> = {};
  const loggedDates = new Set<string>();
  rawData.forEach(d => {
    byDate[d.date] = d.value;
    if (d.logged ?? d.value > 0) loggedDates.add(d.date);
  });

  // ── Raw-points mode (90 days, actual entries only, no averaging) ──
  if (period === 90 && options?.rawPoints) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 89);
    const cutoffStr = localDateStr(cutoff);
    const todayStr  = localDateStr(new Date());
    let prevMonth   = -1;
    return rawData
      .filter(d => d.date >= cutoffStr && loggedDates.has(d.date))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => {
        const date    = new Date(d.date + "T12:00:00");
        const month   = date.getMonth();
        const showLabel = month !== prevMonth;
        if (showLabel) prevMonth = month;
        return {
          value:        d.value,
          tooltipValue: d.value,
          label:        MONTH_ABBR[month],
          showLabel,
          isToday: d.date === todayStr,
          date: d.date,
          logged: true,
        };
      });
  }

  // ── Weekly-average mode (90 days, default) ──
  if (period === 90) {
    const filled = options?.interpolate ? interpolateDays(byDate, 90) : byDate;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 89);
    const weeks: ChartBar[] = [];
    let weekTotal = 0, weekCount = 0, weekFirst: Date | null = null;
    let prevMonth = -1;
    for (let i = 0; i < 90; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      if (!weekFirst) weekFirst = d;
      const ds = localDateStr(d);
      const v = filled[ds] ?? 0;
      if (loggedDates.has(ds) || (options?.interpolate && v > 0)) { weekTotal += v; weekCount++; }
      if (((i + 1) % 7 === 0) || i === 89) {
        const month = (weekFirst as Date).getMonth();
        weeks.push({
          value: weekCount > 0 ? weekTotal / weekCount : 0,
          label: MONTH_ABBR[month],
          showLabel: month !== prevMonth,
          isToday: false,
          logged: weekCount > 0,
        });
        prevMonth = month;
        weekTotal = 0; weekCount = 0; weekFirst = null;
      }
    }
    return weeks;
  }

  const filled = options?.interpolate ? interpolateDays(byDate, period) : byDate;

  const today = new Date();
  return Array.from({ length: period }, (_, idx) => {
    const offset = period - 1 - idx;
    const d = new Date(today);
    d.setDate(today.getDate() - offset);
    const ds = localDateStr(d);
    const isToday = offset === 0;
    let label = "", showLabel = false;
    if (period === 7) {
      label = DAY_NAMES[d.getDay()];
      showLabel = true;
    } else {
      label = String(d.getDate());
      showLabel = idx % 5 === 0 || idx === period - 1;
    }
    return { value: filled[ds] ?? 0, label, showLabel, isToday, date: ds, logged: loggedDates.has(ds) || (!!options?.interpolate && (filled[ds] ?? 0) > 0) };
  });
}

function interpolateDays(
  byDate: Record<string, number>,
  period: number,
): Record<string, number> {
  const today = new Date();
  const dates: string[] = [];
  for (let i = period - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dates.push(localDateStr(d));
  }

  const result: Record<string, number> = { ...byDate };
  const known = dates.filter(d => (byDate[d] ?? 0) > 0);
  if (known.length === 0) return result;

  for (let i = 0; i < dates.length; i++) {
    const ds = dates[i];
    if ((byDate[ds] ?? 0) > 0) continue;

    let prevIdx = -1, nextIdx = -1;
    for (let j = i - 1; j >= 0; j--) {
      if ((byDate[dates[j]] ?? 0) > 0) { prevIdx = j; break; }
    }
    for (let j = i + 1; j < dates.length; j++) {
      if ((byDate[dates[j]] ?? 0) > 0) { nextIdx = j; break; }
    }

    if (prevIdx >= 0 && nextIdx >= 0) {
      const t = (i - prevIdx) / (nextIdx - prevIdx);
      result[ds] = byDate[dates[prevIdx]] + t * (byDate[dates[nextIdx]] - byDate[dates[prevIdx]]);
    } else if (prevIdx >= 0) {
      result[ds] = byDate[dates[prevIdx]];
    } else if (nextIdx >= 0) {
      result[ds] = byDate[dates[nextIdx]];
    }
  }
  return result;
}

function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
