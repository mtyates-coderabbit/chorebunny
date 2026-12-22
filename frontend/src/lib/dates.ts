/** Format a date using local calendar components as YYYY-MM-DD. */
export function formatLocalDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Return the weekday of a YYYY-MM-DD date using the backend's numbering (0 = Monday … 6 = Sunday). */
export function weekdayOf(date: string): number {
  return (new Date(date + "T00:00:00").getDay() + 6) % 7;
}
