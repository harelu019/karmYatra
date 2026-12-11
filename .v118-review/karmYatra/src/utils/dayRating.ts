// One place that turns a saved day rating into the text people read.
//
// Storage rule: `DaySummarySnapshot.rating` is normalised to a 0–5 value (the same value that
// `journalRatingOutOfFive` returns). The journal's own star scale (3 or 5) is saved beside it
// as `ratingScale`, so the card can show what the person picked, such as "2/3".
// Snapshots saved before `ratingScale` existed have no scale. They are shown on the 0–5 scale
// they were saved with, and the value is rounded to one decimal place.

export interface DayRatingSnapshot {
  rating?: number | null;
  ratingScale?: number | null;
}

/** Return the label for a saved day rating, such as "2/3" or "4/5", or null when unrated. */
export function dayRatingLabel(snapshot?: DayRatingSnapshot | null): string | null {
  const rating = snapshot?.rating;
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return null;

  const scale = snapshot?.ratingScale;
  if (typeof scale === 'number' && Number.isInteger(scale) && scale > 0) {
    // Convert the 0–5 value back to the journal's own scale. Clamp it so it can never exceed the maximum.
    const value = Math.min(scale, Math.max(0, Math.round((rating * scale) / 5)));
    return value > 0 ? `${value}/${scale}` : null;
  }

  // Legacy snapshot: keep the 0–5 scale and show at most one decimal place, never above 5.
  const value = Math.min(5, Math.round(rating * 10) / 10);
  return `${value}/5`;
}
