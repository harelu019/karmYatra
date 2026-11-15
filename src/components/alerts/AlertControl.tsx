import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Bell, BellOff, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { resolveAlertPolicy, type AlertCategory, type AlertPolicyOverride } from '@/lib/alerts/policy';
import { toast } from '@/lib/toast';

interface AlertControlProps {
  category: AlertCategory;
  label: string;
  override?: AlertPolicyOverride;
  onOverrideChange?: (value: AlertPolicyOverride) => void;
  children?: ReactNode;
  immersive?: boolean;
  fallback?: AlertPolicyOverride;
}

function PolicySwitch({ label, detail, checked, onChange }: {
  label: string; detail?: string; checked: boolean; onChange: (value: boolean) => void;
}) {
  return <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 py-2">
    <span className="min-w-0"><span className="block text-sm font-medium">{label}</span>{detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}</span>
    <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
  </label>;
}

function PolicySelect({ label, value, children, onChange }: {
  label: string; value: string; children: ReactNode; onChange: (value: string) => void;
}) {
  return <label className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm font-medium">
    {label}
    <span className="relative max-w-full">
      <select value={value} onChange={e => onChange(e.target.value)} className="min-h-9 max-w-full appearance-none rounded-xl border border-border bg-muted/45 py-1 pl-3 pr-8 text-xs outline-offset-2 focus-visible:outline-ring">{children}</select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </span>
  </label>;
}

/** Keeps the trigger in its host layout and edits alert policies in a shared overlay. */
export function AlertControl({ category, label, override, onOverrideChange, children, immersive, fallback }: AlertControlProps) {
  const { settings, updateSetting } = useSettings();
  const defaults = settings.alertCategoryPolicies?.[category];
  const current = onOverrideChange ? override ?? {} : defaults ?? {};
  const effective = resolveAlertPolicy(settings, category, Date.now(), onOverrideChange ? { ...fallback, ...current } : undefined);
  const saveDefault = (policies: typeof settings.alertCategoryPolicies) => {
    void Promise.resolve(updateSetting('alertCategoryPolicies', policies)).catch(() => toast.error('Could not save alert settings.'));
  };
  const save = (value: AlertPolicyOverride) => {
    if (onOverrideChange) onOverrideChange(value);
    else saveDefault({ ...settings.alertCategoryPolicies, [category]: value });
  };
  const update = (patch: AlertPolicyOverride) => save({ ...current, ...patch });
  const enabled = current.enabled ?? defaults?.enabled ?? true;
  const summary = !enabled ? 'Off' : effective.paused ? 'Paused' : effective.quietUntil ? 'Quiet hours' : !effective.sound ? 'Silent' : effective.soundMode === 'alarm' ? 'Alarm' : 'Chime';
  const Icon = enabled ? Bell : BellOff;

  return <Dialog.Root>
    <Dialog.Trigger asChild>
      <button type="button" className="focus-utility-pill" data-immersive={immersive || undefined}>
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{label}</span>
        <span className="shrink-0 text-[10px] opacity-65">{summary}</span>
      </button>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay data-alert-policy-editor className="ui-scrim fixed inset-0 z-[10700] bg-black/45" />
      <Dialog.Content data-alert-policy-editor className="ui-dialog app-popup-surface fixed left-1/2 top-1/2 z-[10701] grid max-h-[min(86dvh,680px)] w-[min(calc(100vw-1.5rem),480px)] -translate-x-1/2 -translate-y-1/2 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[var(--app-radius-panel)] border border-border bg-popover text-popover-foreground shadow-xl">
        <header className="flex items-start gap-3 border-b border-border/70 p-4 sm:p-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0 flex-1"><Dialog.Title className="text-base font-semibold">{label}</Dialog.Title>
            <Dialog.Description className="mt-0.5 text-xs text-muted-foreground">{onOverrideChange ? 'Settings for this alert' : 'Defaults for this alert category'} · {summary}</Dialog.Description></div>
          <Dialog.Close asChild><Button type="button" size="icon" variant="ghost" aria-label="Close alert settings"><X aria-hidden="true" /></Button></Dialog.Close>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-2 sm:px-5">
          {children && <section className="border-b border-border/70 py-2">{children}</section>}
          <section className="divide-y divide-border/65">
            <PolicySwitch label="Enable alerts" checked={enabled} onChange={value => update({ enabled: value })} />
            <PolicySelect label="Sound" value={current.soundMode ?? 'default'} onChange={value => {
              const next = { ...current };
              if (value === 'default') delete next.soundMode; else next.soundMode = value as 'silent' | 'chime' | 'alarm';
              save(next);
            }}><option value="default">{onOverrideChange ? 'Use category setting' : 'Use default'}</option><option value="chime">Chime</option><option value="alarm">Continuous alarm</option><option value="silent">Silent</option></PolicySelect>
            {(current.soundMode ?? effective.soundMode) === 'alarm' && <PolicySelect label="Rise to volume" value={String(current.rampSeconds ?? defaults?.rampSeconds ?? 0)} onChange={value => update({ rampSeconds: Number(value) as 0 | 10 | 20 | 30 | 60 })}>
              <option value="0">Off</option>{[10, 20, 30, 60].map(n => <option key={n} value={n}>{n} seconds</option>)}
            </PolicySelect>}
            <PolicySwitch label="Bring alert forward" detail="When supported by your desktop" checked={current.attention ?? effective.attention} onChange={value => update({ attention: value })} />
            <PolicySwitch label="System banner" checked={current.banner ?? effective.bannerEnabled} onChange={value => update({ banner: value })} />
          </section>
          <details className="group border-t border-border/65">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal aria-hidden="true" className="size-4" /> Advanced
              <ChevronDown aria-hidden="true" className="ml-auto size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="divide-y divide-border/65">
              <PolicySwitch label="Allow during quiet hours" checked={current.quietException ?? defaults?.quietException ?? false} onChange={value => update({ quietException: value })} />
              <PolicySelect label="Alert volume" value={current.volume === undefined ? 'default' : String(current.volume)} onChange={value => {
                const next = { ...current };
                if (value === 'default') delete next.volume; else next.volume = Number(value);
                save(next);
              }}><option value="default">Use default volume</option>{[0, .25, .5, .75, 1].map(n => <option key={n} value={n}>{n * 100}%</option>)}</PolicySelect>
              <PolicySwitch label="Hide details in system banners" checked={current.privateBanner ?? effective.privateBanner} onChange={value => update({ privateBanner: value })} />
              <PolicySwitch label="Request fullscreen alert" checked={current.fullscreen ?? effective.fullscreen} onChange={value => update({ fullscreen: value })} />
              <label className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm font-medium">Overdue grace
                <span className="flex items-center gap-2 text-xs text-muted-foreground"><input type="number" min={0} max={1440} aria-label="Overdue grace in minutes"
                  value={current.graceMinutes ?? effective.graceMinutes} onChange={e => update({ graceMinutes: Math.max(0, Math.min(1440, Number(e.target.value))) })}
                  className="h-9 w-20 rounded-xl border border-border bg-muted/45 px-3 text-foreground" /> min</span>
              </label>
            </div>
          </details>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 p-3 sm:px-5">
          <button type="button" className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => {
            if (onOverrideChange) onOverrideChange({});
            else { const next = { ...settings.alertCategoryPolicies }; delete next[category]; saveDefault(next); }
          }}>{onOverrideChange ? 'Use category default' : 'Restore defaults'}</button>
          <Dialog.Close asChild><Button type="button" size="sm">Done</Button></Dialog.Close>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
