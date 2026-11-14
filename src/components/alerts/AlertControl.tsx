import { useSettings } from '@/context/SettingsContext';
import { resolveAlertPolicy, type AlertCategory, type AlertPolicyOverride } from '@/lib/alerts/policy';

/** Edits a category default. Existing session-specific choices remain separate. */
export function AlertControl({ category, label, override, onOverrideChange }: { category: AlertCategory; label: string; override?: AlertPolicyOverride; onOverrideChange?: (value: AlertPolicyOverride) => void }) {
  const { settings, updateSetting } = useSettings();
  const current = onOverrideChange ? (override ?? {}) : (settings.alertCategoryPolicies?.[category] ?? {});
  const effective = resolveAlertPolicy(settings, category, Date.now(), onOverrideChange ? current : undefined);
  const save = (value: AlertPolicyOverride) => { if (onOverrideChange) onOverrideChange(value); else void updateSetting('alertCategoryPolicies', { ...settings.alertCategoryPolicies, [category]: value }); };
  const update = (patch: AlertPolicyOverride) => {
    save({ ...current, ...patch });
  };
  const summary = !effective.enabled ? 'Off' : effective.quietUntil ? 'Silent during quiet hours' : effective.paused ? 'Paused' : effective.soundMode === 'alarm' ? 'Alarm' : effective.sound ? 'Chime' : 'Silent';
  return <details className="rounded-xl border border-border/60 px-3 py-2 text-xs">
    <summary className="cursor-pointer font-semibold">{label} · {summary}{onOverrideChange && Object.keys(current).length > 0 ? ' · override' : ''}{effective.banner ? ' · banner' : ''}</summary>
    <div className="mt-3 grid gap-2 font-normal">
      <label className="flex items-center gap-2"><input type="checkbox" checked={current.enabled ?? settings.alertCategoryPolicies?.[category]?.enabled ?? true} onChange={e => update({ enabled: e.target.checked })} /> Enable alerts</label>
      <label className="flex items-center justify-between gap-2">Sound <select aria-label={`${label} sound`} value={current.soundMode ?? 'default'} onChange={e => {
        const value = e.target.value;
        const next = { ...current };
        if (value === 'default') delete next.soundMode; else next.soundMode = value as 'silent' | 'chime' | 'alarm';
        save(next);
      }} className="rounded-lg border border-border bg-background px-2 py-1"><option value="default">Use sound default</option><option value="chime">Chime</option><option value="alarm">Continuous alarm</option><option value="silent">Silent</option></select></label>
      {current.soundMode === 'alarm' && <label className="flex items-center justify-between gap-2">Rise to volume <select value={current.rampSeconds ?? 0} onChange={e => update({ rampSeconds: Number(e.target.value) as 0 | 10 | 20 | 30 | 60 })} className="rounded-lg border border-border bg-background px-2 py-1"><option value={0}>Off</option>{[10, 20, 30, 60].map(n => <option key={n} value={n}>{n} seconds</option>)}</select></label>}
      <label className="flex items-center gap-2"><input type="checkbox" checked={current.attention ?? effective.attention} onChange={e => update({ attention: e.target.checked })} /> Bring alert forward when supported</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={effective.bannerEnabled} onChange={e => update({ banner: e.target.checked })} /> System banner</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={current.quietException ?? settings.alertCategoryPolicies?.[category]?.quietException ?? false} onChange={e => update({ quietException: e.target.checked })} /> Allow during quiet hours</label>
      <details><summary className="cursor-pointer text-muted-foreground">Advanced</summary><div className="mt-2 grid gap-2">
        <label className="flex items-center justify-between gap-2">Alert volume <select value={current.volume === undefined ? 'default' : String(current.volume)} onChange={e => { const next = { ...current }; if (e.target.value === 'default') delete next.volume; else next.volume = Number(e.target.value); save(next); }} className="rounded-lg border border-border bg-background px-2 py-1"><option value="default">Use sound volume</option>{[0, .25, .5, .75, 1].map(n => <option key={n} value={n}>{n * 100}%</option>)}</select></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={current.privateBanner ?? effective.privateBanner} onChange={e => update({ privateBanner: e.target.checked })} /> Hide details in system banners</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={current.fullscreen ?? effective.fullscreen} onChange={e => update({ fullscreen: e.target.checked })} /> Request fullscreen alert</label>
        <label className="flex items-center justify-between gap-2">Overdue grace (minutes) <input type="number" min="0" max="1440" value={current.graceMinutes ?? effective.graceMinutes} onChange={e => update({ graceMinutes: Math.max(0, Math.min(1440, Number(e.target.value))) })} className="w-20 rounded-lg border border-border bg-background px-2 py-1" /></label>
      </div></details>
      <button type="button" className="w-fit underline text-muted-foreground" onClick={() => { if (onOverrideChange) onOverrideChange({}); else { const next = { ...settings.alertCategoryPolicies }; delete next[category]; void updateSetting('alertCategoryPolicies', next); } }}>{onOverrideChange ? 'Use category default' : 'Reset category defaults'}</button>
      <p className="text-muted-foreground">App sound, notification permission and pause settings still apply.</p>
    </div>
  </details>;
}
