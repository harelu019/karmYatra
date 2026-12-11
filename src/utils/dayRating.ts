// Day closure snapshots store ratings on a 0–5 scale and retain the journal scale separately.
// Older snapshots without that field keep their original 0–5 display.

export interface DayRatingSnapshot {
  rating?: number | null;
  ratingScale?: number | null;
}

/** Format a stored day rating on the scale the user saw, or return null when it is unrated. */
export function dayRatingLabel(snapshot?: DayRatingSnapshot | null): string | null {
  const rating = snapshot?.rating;
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return null;

  const scale = snapshot?.ratingScale;
  if (typeof scale === 'number' && Number.isInteger(scale) && scale > 0) {
    const value = Math.min(scale, Math.max(0, Math.round((rating * scale) / 5)));
    return value > 0 ? `${value}/${scale}` : null;
  }

  const value = Math.min(5, Math.round(rating * 10) / 10);
  return `${value}/5`;
}
