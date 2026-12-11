export const scheduleColors = [
  { name: 'Ocean', value: '#1684bd' },
  { name: 'Lilac', value: '#8457d5' },
  { name: 'Rose', value: '#d04476' },
  { name: 'Jade', value: '#078b75' },
  { name: 'Amber', value: '#b7790e' },
  { name: 'Coral', value: '#d35b3a' },
];

export function validScheduleColor(value: string | undefined) {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

export function eventAccent(event: { color?: string; id: string; source?: string; sourceCalendarId?: string }) {
  const color = validScheduleColor(event.color);
  if (color) return color;
  if (!event.source || event.source === 'manual') return scheduleColors[0].value;
  const key = event.sourceCalendarId ?? event.source;
  let hash = 0;
  for (const letter of key) hash = (hash * 31 + letter.charCodeAt(0)) | 0;
  return scheduleColors[Math.abs(hash) % scheduleColors.length].value;
}
