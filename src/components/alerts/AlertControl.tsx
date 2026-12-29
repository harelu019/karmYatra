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
  return <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 py-2">
    <span className="min-w-0"><span className="block text-sm font-medium">{label}</span>{detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}</span>
    <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
  </label>;
}

function PolicySelect({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm font-medium">
    <span>{label}</span>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="app-control h-9 w-auto min-w-[155px] text-xs font-normal">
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
  return <div className="px-4 py-2 sm:px-5">
    {children && <section className="border-b border-border/70 py-2">{children}</section>}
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
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm font-medium">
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
              <SelectTrigger aria-label="Alarm ringtone" className="app-control h-9 w-auto min-w-[155px] text-xs font-normal">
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
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-primary transition hover:bg-primary/10"
            >
              <Volume2 className="size-4" aria-hidden="true" />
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
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal aria-hidden="true" className="size-4" /> Advanced
        <ChevronDown aria-hidden="true" className="ml-auto size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="divide-y divide-border/65">
        <PolicySwitch label="Allow during quiet hours" checked={current.quietException ?? defaults?.quietException ?? false} onChange={value => update({ quietException: value })} />
        <PolicySwitch label="Hide details in system banners" checked={current.privateBanner ?? effective.privateBanner} onChange={value => update({ privateBanner: value })} />
        <PolicySwitch label="Request fullscreen alert" checked={current.fullscreen ?? effective.fullscreen} onChange={value => update({ fullscreen: value })} />
        <label className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-2 text-sm font-medium">Overdue grace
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
              className="h-9 w-20 text-center font-mono tabular-nums text-xs"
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
        <header className="flex items-start gap-3 border-b border-border/70 p-4 sm:p-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold" aria-hidden="true">{label}</p>
            <p className="mt-0.5 text-xs text-muted-foreground" aria-hidden="true">{description}</p>
          </div>
          <DialogClose asChild><Button type="button" size="icon" variant="ghost" aria-label="Close alert settings"><X aria-hidden="true" /></Button></DialogClose>
        </header>
        <AlertPolicyBody category={category} override={override} onOverrideChange={onOverrideChange} fallback={fallback}>
          {children}
        </AlertPolicyBody>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 p-3 sm:px-5">
          <button type="button" className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground" onClick={reset}>
            {onOverrideChange ? 'Use category default' : 'Restore defaults'}
          </button>
          <DialogClose asChild><Button type="button" size="sm">Done</Button></DialogClose>
        </footer>
      </div>
    </AnchoredToolPanel>;
}
