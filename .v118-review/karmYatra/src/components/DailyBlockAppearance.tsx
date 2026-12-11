import { getOverageColor, type SegmentCapacity } from '@/utils/taskCapacity';

const gradients = [
  'from-cyan-400 via-sky-500 to-indigo-500',
  'from-emerald-400 via-teal-500 to-cyan-500',
  'from-amber-300 via-orange-400 to-rose-400',
  'from-fuchsia-400 via-pink-500 to-rose-500',
];

export function dailyBlockGradient(index: number) {
  return gradients[index % gradients.length] ?? gradients[0];
}

export function DailyBlockAccent({ colorClass, className = '' }: { colorClass: string; className?: string }) {
  return <span aria-hidden="true" className={`block bg-gradient-to-r ${colorClass} ${className}`} />;
}

export function DailyBlockCapacityFill({ capacity }: { capacity: SegmentCapacity }) {
  if (!capacity.hasEstimates) return null;
  return <span aria-hidden="true"
    className="pointer-events-none absolute inset-x-0 bottom-0 top-1.5 motion-safe:transition-[width] motion-safe:duration-300"
    style={{
      width: `${Math.min(100, capacity.fillPercent)}%`,
      backgroundColor: capacity.isOverbooked ? getOverageColor(capacity.overageRatio) : 'hsl(var(--primary) / 0.16)',
      opacity: capacity.isOverbooked ? 0.28 : 1,
    }} />;
}

export function formatBlockClock(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour % 24 >= 12 ? 'PM' : 'AM'}`;
}
