const parts = (now: Date, timeZone: string): Record<string, string> => {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return Object.fromEntries(formatted.map((p) => [p.type, p.value]));
};

/** The calendar date (YYYY-MM-DD) at this instant in the given IANA timezone. */
export const localDate = (now: Date, timeZone: string): string => {
  const p = parts(now, timeZone);
  return `${p["year"]}-${p["month"]}-${p["day"]}`;
};

/** Minutes since local midnight at this instant in the given IANA timezone. */
export const localMinutes = (now: Date, timeZone: string): number => {
  const p = parts(now, timeZone);
  return Number(p["hour"]) * 60 + Number(p["minute"]);
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Day of the week at this instant in the given timezone, 0 for Sunday. */
export const localWeekday = (now: Date, timeZone: string): number =>
  WEEKDAYS.indexOf(new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(now) as (typeof WEEKDAYS)[number]);
