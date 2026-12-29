import type { ReactNode } from 'react';
import { AnchoredToolPanel } from '@/components/ui/anchored-tool-panel';
import { DialogClose } from '@/components/ui/dialog';
import { Bell, BellOff, ChevronDown, SlidersHorizontal, Volume2, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { resolveAlertPolicy, type AlertCategory, type AlertPolicyOverride } from '@/lib/alerts/policy';
import { ALARM_PRESET_OPTIONS, DEFAULT_ALARM_PRESET } from '@/lib/alerts/presets';
import { focusAudio } from '@/utils/focusSound';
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
  return <label className="flex min-h-9 cursor-pointer items-center justify-between gap-3 py-1.5 sm:min-h-12 sm:gap-4 sm:py-2">
    <span className="min-w-0"><span className="block text-xs font-medium sm:text-sm">{label}</span>{detail && <span className="mt-0.5 block text-[10.5px] text-muted-foreground sm:text-xs">{detail}</span>}</span>
    <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
  </label>;
}

function PolicySelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 py-1.5 text-xs font-medium sm:min-h-12 sm:py-2 sm:text-sm">
    <span>{label}</span>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="app-control h-8 w-auto min-w-[125px] text-xs font-normal sm:h-9 sm:min-w-[155px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="z-[10800]">
        {options.map(option => (
          <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>;
}

export interface AlertPolicyEditorProps {
  category: AlertCategory;
  override?: AlertPolicyOverride;
  onOverrideChange?: (value: AlertPolicyOverride) => void;
  fallback?: AlertPolicyOverride;
  children?: ReactNode;
}

export function useAlertPolicy({ category, override, onOverrideChange, fallback }: Omit<AlertPolicyEditorProps, 'children'>) {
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
  const reset = () => {
    if (onOverrideChange) onOverrideChange({});
    else { const next = { ...settings.alertCategoryPolicies }; delete next[category]; saveDefault(next); }
  };
  const enabled = current.enabled ?? defaults?.enabled ?? true;
  const summary = !enabled ? 'Off' : effective.paused ? 'Paused' : effective.quietUntil ? 'Quiet hours' : !effective.sound ? 'Silent' : effective.soundMode === 'alarm' ? 'Alarm' : 'Chime';
  const Icon = enabled ? Bell : BellOff;
  return { settings, updateSetting, defaults, current, effective, save, update, reset, enabled, summary, Icon };
}

export function AlertPolicyBody({ category, override, onOverrideChange, fallback, children }: AlertPolicyEditorProps) {
  const { settings, updateSetting, defaults, current, effective, save, update, enabled } = useAlertPolicy({ category, override, onOverrideChange, fallback });
  return <div className="px-3 py-1 sm:px-5 sm:py-2">
    {children && <section className="border-b border-border/70 py-1.5 sm:py-2">{children}</section>}
    <section className="divide-y divide-border/65">
      <PolicySwitch label="Enable alerts" checked={enabled} onChange={value => update({ enabled: value })} />
      <PolicySelect
        label="Sound"
        value={current.soundMode ?? 'default'}
        onChange={value => {
          const next = { ...current };
          if (value === 'default') delete next.soundMode; else next.soundMode = value as 'silent' | 'chime' | 'alarm';
          save(next);
        }}
        options={[
          { value: 'default', label: onOverrideChange ? 'Use category setting' : 'Use default' },
          { value: 'chime', label: 'Chime' },
          { value: 'alarm', label: 'Continuous alarm' },
          { value: 'silent', label: 'Silent' },
        ]}
      />
      {(current.soundMode ?? effective.soundMode) === 'alarm' && <>
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 py-1.5 text-xs font-medium sm:min-h-12 sm:py-2 sm:text-sm">
          <span>Alarm ringtone</span>
          <div className="flex items-center gap-1.5">
            <Select
              value={settings.alarmPreset || DEFAULT_ALARM_PRESET}
              onValueChange={preset => {
                void Promise.resolve(updateSetting('alarmPreset', preset)).catch(() => toast.error('Could not save alarm ringtone.'));
                const vol = settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0;
                if (vol > 0) focusAudio.previewChime(preset, vol);
              }}
            >
              <SelectTrigger aria-label="Alarm ringtone" className="app-control h-8 w-auto min-w-[125px] text-xs font-normal sm:h-9 sm:min-w-[155px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="z-[10800]">
                {ALARM_PRESET_OPTIONS.map(opt => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={() => focusAudio.previewChime(settings.alarmPreset || DEFAULT_ALARM_PRESET, settings.soundEnabled && !settings.alertSoundPaused ? settings.alertVolume : 0)}
              aria-label="Preview alarm ringtone"
              title="Preview alarm ringtone"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border text-primary transition hover:bg-primary/10 sm:h-9 sm:w-9"
            >
              <Volume2 className="size-3.5 sm:size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <PolicySelect
          label="Rise to volume"
          value={String(current.rampSeconds ?? defaults?.rampSeconds ?? 0)}
          onChange={value => update({ rampSeconds: Number(value) as 0 | 10 | 20 | 30 | 60 })}
          options={[
            { value: '0', label: 'Off' },
            ...[10, 20, 30, 60].map(n => ({ value: String(n), label: `${n} seconds` })),
          ]}
        />
      </>}
      <PolicySwitch label="Bring alert forward" detail="When supported by your desktop" checked={current.attention ?? effective.attention} onChange={value => update({ attention: value })} />
      <PolicySwitch label="System banner" checked={current.banner ?? effective.bannerEnabled} onChange={value => update({ banner: value })} />
    </section>
    <details className="group border-t border-border/65">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:min-h-11 sm:text-sm [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal aria-hidden="true" className="size-3.5 sm:size-4" /> Advanced
        <ChevronDown aria-hidden="true" className="ml-auto size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="divide-y divide-border/65">
        <PolicySwitch label="Allow during quiet hours" checked={current.quietException ?? defaults?.quietException ?? false} onChange={value => update({ quietException: value })} />
        <PolicySwitch label="Hide details in system banners" checked={current.privateBanner ?? effective.privateBanner} onChange={value => update({ privateBanner: value })} />
        <PolicySwitch label="Request fullscreen alert" checked={current.fullscreen ?? effective.fullscreen} onChange={value => update({ fullscreen: value })} />
        <label className="flex min-h-9 flex-wrap items-center justify-between gap-2 py-1.5 text-xs font-medium sm:min-h-12 sm:py-2 sm:text-sm">Overdue grace
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <Input
              type="text"
              inputMode="numeric"
              aria-label="Overdue grace in minutes"
              value={String(current.graceMinutes ?? effective.graceMinutes)}
              onChange={e => {
                const parsed = Number(e.target.value.replace(/[^\d]/g, ''));
                if (Number.isFinite(parsed)) update({ graceMinutes: Math.max(0, Math.min(1440, parsed)) });
              }}
              className="h-8 w-16 text-center font-mono tabular-nums text-xs sm:h-9 sm:w-20"
            /> min
          </span>
        </label>
      </div>
    </details>
  </div>;
}

/** Keeps the trigger in its host layout and edits alert policies in a shared overlay. */
export function AlertControl({ category, label, override, onOverrideChange, children, immersive, fallback }: AlertControlProps) {
  const { reset, summary, Icon } = useAlertPolicy({ category, override, onOverrideChange, fallback });

  const trigger = <><Icon className="size-3.5 shrink-0" aria-hidden="true" />
    <span className="focus-utility-pill-label min-w-0 truncate">{label}</span>
    <span className="focus-utility-pill-meta shrink-0 text-[10px] opacity-65">{summary}</span></>;
  const description = (onOverrideChange ? 'Settings for this alert' : 'Defaults for this alert category') + ' · ' + summary;
  return <AnchoredToolPanel label={label} description={description} trigger={trigger} immersive={immersive} hideHeading hideClose alertEditor unpadded>
      <div>
        <header className="flex items-start gap-2.5 border-b border-border/70 p-3 sm:gap-3 sm:p-5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary sm:size-10"><Icon aria-hidden="true" className="size-4 sm:size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold sm:text-base" aria-hidden="true">{label}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground sm:text-xs" aria-hidden="true">{description}</p>
          </div>
          <DialogClose asChild><Button type="button" size="icon" variant="ghost" aria-label="Close alert settings" className="size-8 shrink-0 sm:size-9"><X aria-hidden="true" className="size-4" /></Button></DialogClose>
        </header>
        <AlertPolicyBody category={category} override={override} onOverrideChange={onOverrideChange} fallback={fallback}>
          {children}
        </AlertPolicyBody>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 p-2.5 sm:px-5 sm:py-3">
          <button type="button" className="rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:py-1.5" onClick={reset}>
            {onOverrideChange ? 'Use category default' : 'Restore defaults'}
          </button>
          <DialogClose asChild><Button type="button" size="sm" className="h-8 px-3 text-xs sm:h-9 sm:text-sm">Done</Button></DialogClose>
        </footer>
      </div>
    </AnchoredToolPanel>;
}
