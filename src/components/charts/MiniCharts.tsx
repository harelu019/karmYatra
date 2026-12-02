import * as React from 'react';

export function computeNiceMax(rawMax: number, ticks = 4): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return ticks;
  const roughStep = rawMax / ticks;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  const candidates = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const factor = candidates.find((c) => normalized <= c) ?? 10;
  const niceStep = factor * magnitude;
  return Math.max(ticks, Math.ceil(niceStep * ticks));
}

export function shouldShowAxisLabel(index: number, total: number, maxLabels = 8): boolean {
  if (total <= maxLabels) return true;
  if (index === 0 || index === total - 1) return true;
  const stride = Math.ceil(total / maxLabels);
  return index % stride === 0 && total - 1 - index >= Math.ceil(stride / 2);
}

export function buildLineSegments(
  points: Array<{ x: number; y: number | null }>,
): Array<Array<{ x: number; y: number }>> {
  const valid = points.filter((p): p is { x: number; y: number } => p.y !== null && Number.isFinite(p.y));
  return valid.length ? [valid] : [];
}

export function buildSmoothSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export interface MiniBarSeries<T> {
  key: string;
  label: string;
  getValue: (item: T) => number;
  getColor: (item: T, index: number) => string;
  radiusClassName?: string;
}

export function MiniBarChart<T>({
  data,
  series,
  getLabel,
  getAriaLabel,
  renderTooltip,
  onBarClick,
  isClickable,
  yTickFormatter = (v) => `${v}`,
  heightClassName = 'h-64',
}: {
  data: T[];
  series: MiniBarSeries<T>[];
  getLabel: (item: T, index: number) => string;
  getAriaLabel?: (item: T, index: number) => string;
  renderTooltip: (item: T, index: number) => React.ReactNode;
  onBarClick?: (item: T, index: number) => void;
  isClickable?: (item: T, index: number) => boolean;
  yTickFormatter?: (value: number) => string;
  heightClassName?: string;
}) {
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);

  const rawMax = React.useMemo(() => {
    let max = 0;
    for (const item of data) {
      for (const s of series) {
        const val = s.getValue(item);
        if (Number.isFinite(val) && val > max) max = val;
      }
    }
    return max;
  }, [data, series]);

  const niceMax = React.useMemo(() => computeNiceMax(rawMax, 4), [rawMax]);
  const ticks = React.useMemo(() => [4, 3, 2, 1, 0].map((i) => Math.round((niceMax * i) / 4)), [niceMax]);
  const activeItem = activeIndex !== null ? data[activeIndex] : undefined;

  return (
    <div
      className={`relative flex w-full select-none flex-col ${heightClassName}`}
      onMouseLeave={() => setActiveIndex(null)}
    >
      {/* Plot row: Y-axis + grid + columns */}
      <div className="relative flex min-h-0 flex-1 gap-2 pt-2">
        {/* Y-axis labels */}
        <div className="flex w-9 shrink-0 flex-col justify-between pb-0.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
          {ticks.map((tick, idx) => (
            <span key={idx} className="leading-none">
              {yTickFormatter(tick)}
            </span>
          ))}
        </div>

        {/* Chart area */}
        <div className="relative min-w-0 flex-1">
          {/* Horizontal gridlines */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col justify-between">
            {ticks.map((_, idx) => (
              <div
                key={idx}
                className={idx === ticks.length - 1 ? 'border-b border-border/55' : 'border-t border-dashed border-border/45'}
              />
            ))}
          </div>

          {/* Interactive column grid */}
          <div
            className="relative z-10 grid h-full items-stretch gap-0.5 sm:gap-1"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
          >
            {data.map((item, idx) => {
              const clickable = Boolean(onBarClick && (isClickable ? isClickable(item, idx) : true));
              const isActive = activeIndex === idx;
              const label = getLabel(item, idx);
              const ariaLabel = getAriaLabel ? getAriaLabel(item, idx) : label;
              const barsContent = (
                <div className="flex h-full w-full items-end justify-center gap-[2px] px-0.5">
                  {series.map((s) => {
                    const value = Math.max(0, s.getValue(item) || 0);
                    const pct = niceMax > 0 ? Math.min(100, (value / niceMax) * 100) : 0;
                    const color = s.getColor(item, idx);
                    return (
                      <div
                        key={s.key}
                        className={`min-w-[3px] max-w-9 flex-1 transition-[height,opacity] duration-200 ${s.radiusClassName ?? 'rounded-t-[4px]'} ${
                          activeIndex !== null && !isActive ? 'opacity-75' : 'opacity-100'
                        }`}
                        style={{
                          height: value > 0 ? `max(2px, ${pct.toFixed(2)}%)` : '0%',
                          backgroundColor: color,
                        }}
                      />
                    );
                  })}
                </div>
              );

              const sharedHandlers = {
                onMouseEnter: () => setActiveIndex(idx),
                onFocus: () => setActiveIndex(idx),
                onBlur: (event: React.FocusEvent) => {
                  if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) {
                    setActiveIndex(null);
                  }
                },
              };

              const colClass = `group relative flex h-full min-w-0 items-end rounded-t-md transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary/70 ${
                isActive ? 'bg-muted/35' : 'hover:bg-muted/25'
              } ${clickable ? 'cursor-pointer' : 'cursor-default'}`;

              return clickable ? (
                <button
                  key={idx}
                  type="button"
                  aria-label={ariaLabel}
                  onClick={() => onBarClick?.(item, idx)}
                  className={colClass}
                  {...sharedHandlers}
                >
                  {barsContent}
                </button>
              ) : (
                <div
                  key={idx}
                  role="img"
                  tabIndex={0}
                  aria-label={ariaLabel}
                  className={colClass}
                  {...sharedHandlers}
                >
                  {barsContent}
                </div>
              );
            })}
          </div>

          {/* Floating tooltip */}
          {activeIndex !== null && activeItem !== undefined && (
            <div
              role="status"
              className="pointer-events-none absolute top-1 z-20 max-w-[220px] -translate-x-1/2"
              style={{
                left: `${Math.min(84, Math.max(16, ((activeIndex + 0.5) / Math.max(1, data.length)) * 100))}%`,
              }}
            >
              {renderTooltip(activeItem, activeIndex)}
            </div>
          )}
        </div>
      </div>

      {/* X-axis labels */}
      <div className="mt-1.5 flex pl-11">
        <div
          className="grid w-full gap-0.5 sm:gap-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
        >
          {data.map((item, idx) => (
            <span
              key={idx}
              className="truncate text-center font-mono text-[10px] leading-tight text-muted-foreground"
            >
              {shouldShowAxisLabel(idx, data.length, data.length <= 12 ? 12 : 8) ? getLabel(item, idx) : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface MiniDonutSlice {
  name: string;
  value: number;
  color: string;
}

export function MiniDonutChart({
  data,
  innerRadius = 45,
  outerRadius = 65,
  size = 156,
  renderTooltip,
}: {
  data: MiniDonutSlice[];
  innerRadius?: number;
  outerRadius?: number;
  size?: number;
  renderTooltip: (item: MiniDonutSlice, index: number) => React.ReactNode;
}) {
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const total = React.useMemo(() => data.reduce((sum, d) => sum + Math.max(0, d.value), 0), [data]);
  const center = size / 2;
  const strokeWidth = outerRadius - innerRadius;
  const midRadius = (innerRadius + outerRadius) / 2;
  const circumference = 2 * Math.PI * midRadius;
  const gapPx = data.length > 1 ? 3 : 0;

  let accumulatedOffset = 0;
  const segments = data.map((slice) => {
    const fraction = total > 0 ? Math.max(0, slice.value) / total : 0;
    const rawLen = fraction * circumference;
    const dashLen = Math.max(0, rawLen - gapPx);
    const dashOffset = -accumulatedOffset;
    accumulatedOffset += rawLen;
    return { slice, dashLen, dashOffset };
  });

  const activeSlice = activeIndex !== null ? data[activeIndex] : undefined;

  return (
    <div
      className="relative flex h-full w-full items-center justify-center"
      onMouseLeave={() => setActiveIndex(null)}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        role="img"
        aria-label="Focus categories distribution"
      >
        <g transform={`rotate(-90 ${center} ${center})`}>
          {segments.map(({ slice, dashLen, dashOffset }, idx) => (
            <circle
              key={slice.name + idx}
              cx={center}
              cy={center}
              r={midRadius}
              fill="none"
              stroke={slice.color}
              strokeWidth={activeIndex === idx ? strokeWidth + 3 : strokeWidth}
              strokeDasharray={`${dashLen} ${circumference}`}
              strokeDashoffset={dashOffset}
              tabIndex={0}
              aria-label={`${slice.name}: ${slice.value}`}
              className="cursor-pointer transition-[stroke-width,opacity] duration-150 focus:outline-none"
              style={{ opacity: activeIndex !== null && activeIndex !== idx ? 0.65 : 1 }}
              onMouseEnter={() => setActiveIndex(idx)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
            />
          ))}
        </g>
      </svg>

      {activeIndex !== null && activeSlice && (
        <div role="status" className="pointer-events-none absolute top-0 left-1/2 z-20 -translate-x-1/2">
          {renderTooltip(activeSlice, activeIndex)}
        </div>
      )}
    </div>
  );
}

export function MiniDualLineChart<T>({
  data,
  getLabel,
  getPrimary,
  getSecondary,
  getAriaLabel,
  renderTooltip,
  onPointClick,
  isClickable,
  primaryColor = '#10b981',
  secondaryColor = '#f59e0b',
  heightClassName = 'h-64',
}: {
  data: T[];
  getLabel: (item: T, index: number) => string;
  getPrimary: (item: T) => number | null;
  getSecondary: (item: T) => number | null;
  getAriaLabel?: (item: T, index: number) => string;
  renderTooltip: (item: T, index: number) => React.ReactNode;
  onPointClick?: (item: T, index: number) => void;
  isClickable?: (item: T, index: number) => boolean;
  primaryColor?: string;
  secondaryColor?: string;
  heightClassName?: string;
}) {
  const [activeIndex, setActiveIndex] = React.useState<number | null>(null);
  const count = Math.max(1, data.length);
  const yTicks = [100, 75, 50, 25, 0];

  const { primaryPath, secondaryPath, primaryDots, secondaryDots } = React.useMemo(() => {
    const w = 600;
    const h = 200;
    const colWidth = w / count;
    const pPts = data.map((item, idx) => {
      const val = getPrimary(item);
      const x = (idx + 0.5) * colWidth;
      const y = val === null ? null : h - (Math.max(0, Math.min(100, val)) / 100) * h;
      return { x, y, val, pctX: ((idx + 0.5) / count) * 100, pctY: val === null ? null : 100 - Math.max(0, Math.min(100, val)) };
    });
    const sPts = data.map((item, idx) => {
      const val = getSecondary(item);
      const x = (idx + 0.5) * colWidth;
      const norm = val === null ? null : ((Math.max(1, Math.min(5, val)) - 1) / 4) * 100;
      const y = norm === null ? null : h - (norm / 100) * h;
      return { x, y, val, pctX: ((idx + 0.5) / count) * 100, pctY: norm === null ? null : 100 - norm };
    });

    const pSegs = buildLineSegments(pPts.map(({ x, y }) => ({ x, y })));
    const sSegs = buildLineSegments(sPts.map(({ x, y }) => ({ x, y })));

    return {
      primaryPath: pSegs.map(buildSmoothSvgPath).join(' '),
      secondaryPath: sSegs.map(buildSmoothSvgPath).join(' '),
      primaryDots: pPts.map((pt, idx) => (pt.pctY !== null ? { idx, left: pt.pctX, top: pt.pctY } : null)),
      secondaryDots: sPts.map((pt, idx) => (pt.pctY !== null ? { idx, left: pt.pctX, top: pt.pctY } : null)),
    };
  }, [data, count, getPrimary, getSecondary]);

  const activeItem = activeIndex !== null ? data[activeIndex] : undefined;

  return (
    <div
      className={`relative flex w-full select-none flex-col ${heightClassName}`}
      onMouseLeave={() => setActiveIndex(null)}
    >
      <div className="relative flex min-h-0 flex-1 gap-2 pt-2">
        {/* Left percentage axis */}
        <div className="flex w-9 shrink-0 flex-col justify-between pb-0.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
          {yTicks.map((t) => (
            <span key={t} className="leading-none">
              {t}%
            </span>
          ))}
        </div>

        {/* Plot */}
        <div className="relative min-w-0 flex-1">
          {/* Gridlines */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col justify-between">
            {yTicks.map((t, idx) => (
              <div
                key={t}
                className={idx === yTicks.length - 1 ? 'border-b border-border/55' : 'border-t border-dashed border-border/45'}
              />
            ))}
          </div>

          {/* Crisp SVG curves */}
          <svg
            aria-hidden="true"
            viewBox="0 0 600 200"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            {primaryPath && (
              <path
                d={primaryPath}
                fill="none"
                stroke={primaryColor}
                strokeWidth="2.2"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {secondaryPath && (
              <path
                d={secondaryPath}
                fill="none"
                stroke={secondaryColor}
                strokeWidth="2.2"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>

          {/* Circular dots (non-distorted in CSS percentage coordinates) */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {primaryDots.map((dot) =>
              dot ? (
                <span
                  key={`p-${dot.idx}`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-card transition-transform duration-150 ${
                    activeIndex === dot.idx ? 'h-2.5 w-2.5 scale-110' : 'h-2 w-2'
                  }`}
                  style={{ left: `${dot.left}%`, top: `${dot.top}%`, backgroundColor: primaryColor }}
                />
              ) : null,
            )}
            {secondaryDots.map((dot) =>
              dot ? (
                <span
                  key={`s-${dot.idx}`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-card transition-transform duration-150 ${
                    activeIndex === dot.idx ? 'h-2.5 w-2.5 scale-110' : 'h-2 w-2'
                  }`}
                  style={{ left: `${dot.left}%`, top: `${dot.top}%`, backgroundColor: secondaryColor }}
                />
              ) : null,
            )}
          </div>

          {/* Column hover/keyboard targets */}
          <div
            className="relative z-10 grid h-full"
            style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
          >
            {data.map((item, idx) => {
              const clickable = Boolean(onPointClick && (isClickable ? isClickable(item, idx) : true));
              const isActive = activeIndex === idx;
              const label = getLabel(item, idx);
              const ariaLabel = getAriaLabel ? getAriaLabel(item, idx) : label;
              const colClass = `relative h-full focus:outline-none focus-visible:ring-1 focus-visible:ring-primary/70 ${
                clickable ? 'cursor-pointer' : 'cursor-default'
              }`;
              const handlers = {
                onMouseEnter: () => setActiveIndex(idx),
                onFocus: () => setActiveIndex(idx),
                onBlur: (event: React.FocusEvent) => {
                  if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) {
                    setActiveIndex(null);
                  }
                },
              };
              const crosshair = isActive ? (
                <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border" />
              ) : null;

              return clickable ? (
                <button
                  key={idx}
                  type="button"
                  aria-label={ariaLabel}
                  onClick={() => onPointClick?.(item, idx)}
                  className={colClass}
                  {...handlers}
                >
                  {crosshair}
                </button>
              ) : (
                <div
                  key={idx}
                  role="img"
                  tabIndex={0}
                  aria-label={ariaLabel}
                  className={colClass}
                  {...handlers}
                >
                  {crosshair}
                </div>
              );
            })}
          </div>

          {/* Floating tooltip */}
          {activeIndex !== null && activeItem !== undefined && (
            <div
              role="status"
              className="pointer-events-none absolute top-1 z-20 max-w-[220px] -translate-x-1/2"
              style={{
                left: `${Math.min(84, Math.max(16, ((activeIndex + 0.5) / count) * 100))}%`,
              }}
            >
              {renderTooltip(activeItem, activeIndex)}
            </div>
          )}
        </div>
      </div>

      {/* X-axis labels */}
      <div className="mt-1.5 flex pl-11">
        <div
          className="grid w-full gap-0.5 sm:gap-1"
          style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        >
          {data.map((item, idx) => (
            <span key={idx} className="truncate text-center font-mono text-[10px] leading-tight text-muted-foreground">
              {shouldShowAxisLabel(idx, data.length, data.length <= 10 ? 10 : 7) ? getLabel(item, idx) : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
