import * as React from 'react';
import { Volume2, VolumeX, Headphones, Play, Square, Plus, Save, Pencil, Trash2, X } from 'lucide-react';
import { useSettings } from '@/context/SettingsContext';
import { focusAudio } from '@/utils/focusSound';
import { AMBIENT_SOUNDS, BUILTIN_AMBIENT_MIXES, normalizeAmbientMix, type AmbientMix, type AmbientSoundId } from '@/lib/ambientSounds';
import { ambientMixLabel, ambientSelectionForMix, sameAmbientMix, type SavedAmbientPreset } from '@/lib/ambientMixer';
import { toast } from '@/lib/toast';

interface FocusSoundControllerProps {
  currentMix: AmbientMix;
  isPlaying: boolean;
  onChangeMix: (mix: AmbientMix, selection?: string, persist?: boolean) => void;
  onTogglePlay: (play: boolean) => void;
  preference?: 'focus' | 'chill';
  canPlay?: boolean;
  blockedReason?: string;
}

export function FocusSoundController({ currentMix, isPlaying, onChangeMix, onTogglePlay, preference = 'focus', canPlay = true, blockedReason }: FocusSoundControllerProps) {
  const { settings, updateSettings } = useSettings();
  const [editing, setEditing] = React.useState<'new' | 'rename' | null>(null);
  const [name, setName] = React.useState('');
  const [deletePending, setDeletePending] = React.useState(false);
  const [activePresetId, setActivePresetId] = React.useState(() => [...BUILTIN_AMBIENT_MIXES, ...settings.ambientPresets].find(preset => sameAmbientMix(preset.layers, currentMix))?.id ?? '');
  const [masterVolume, setMasterVolume] = React.useState(settings.soundVolume);
  const draftMix = React.useRef<AmbientMix | null>(null);
  const draftVolume = React.useRef<number | null>(null);
  const latest = React.useRef({ onChangeMix, updateSettings });
  latest.current = { onChangeMix, updateSettings };
  const commitMix = () => {
    if (!draftMix.current) return;
    const layers = draftMix.current;
    draftMix.current = null;
    latest.current.onChangeMix(layers);
  };
  const commitVolume = () => {
    if (draftVolume.current === null) return;
    const volume = draftVolume.current;
    draftVolume.current = null;
    void latest.current.updateSettings({ soundVolume: volume });
  };
  React.useEffect(() => { if (draftVolume.current === null) setMasterVolume(settings.soundVolume); }, [settings.soundVolume]);
  React.useEffect(() => () => { commitMix(); commitVolume(); }, []);
  const nameId = React.useId();
  const operation = React.useRef(0);
  React.useEffect(() => () => { operation.current += 1; }, []);
  React.useEffect(() => { if (!canPlay) operation.current += 1; }, [canPlay]);
  const presets = React.useMemo(() => [...BUILTIN_AMBIENT_MIXES, ...settings.ambientPresets], [settings.ambientPresets]);
  const activePreset = presets.find(preset => preset.id === activePresetId);
  const userPreset = settings.ambientPresets.find(preset => preset.id === activePresetId);
  const matchingPreset = presets.find(preset => sameAmbientMix(preset.layers, currentMix));
  const dirty = Boolean(activePreset && !sameAmbientMix(activePreset.layers, currentMix));
  const selectedValue = activePreset ? dirty ? '' : activePreset.id : matchingPreset?.id ?? '';
  React.useEffect(() => {
    if (preference !== 'focus' || !settings.soundDefault.startsWith('preset:')) return;
    const selected = presets.find(preset => `preset:${preset.id}` === settings.soundDefault);
    if (selected && sameAmbientMix(selected.layers, currentMix)) setActivePresetId(selected.id);
  }, [settings.soundDefault, presets, currentMix, preference]);

  const play = async (mix: AmbientMix) => {
    const request = ++operation.current;
    if (!canPlay || !mix.length) return;
    if (!settings.soundEnabled) {
      toast.error('Audio is disabled in Settings. Turn on sound feedback to play an ambient mix.');
      return;
    }
    // Request resume inside the native gesture for WebKit.
    const ready = await focusAudio.resumeFromUserGesture();
    if (request !== operation.current) return;
    if (!ready) { toast.error('Audio could not start. Check your output device and try Play again.'); return; }
    onTogglePlay(true);
  };
  const choose = (mix: AmbientMix, presetId?: string) => {
    draftMix.current = null;
    setEditing(null); setDeletePending(false);
    setActivePresetId(presetId ?? '');
    onChangeMix(mix, presetId ? `preset:${presetId}` : undefined);
    if (!mix.length) {
      operation.current += 1;
      if (canPlay) void focusAudio.fadeAmbientSound(0.7);
      onTogglePlay(false);
    } else if (canPlay && !isPlaying) void play(mix);
  };
  const changeGain = (sound: AmbientSoundId, gain: number) => {
    const next = normalizeAmbientMix(currentMix.map(layer => layer.sound === sound ? { ...layer, gain } : layer));
    draftMix.current = next;
    onChangeMix(next, undefined, false);
    if (!next.length) { operation.current += 1; onTogglePlay(false); }
  };
  const savePresets = (next: SavedAmbientPreset[], selected?: SavedAmbientPreset) => {
    const patch = { ambientPresets: next, ...(preference === 'focus' ? {
      ambientMix: currentMix,
      soundDefault: selected ? `preset:${selected.id}` : ambientSelectionForMix(currentMix, next),
    } : {}) };
    void updateSettings(patch);
  };
  const saveNamed = () => {
    const title = name.trim().slice(0, 80);
    if (!title) return;
    const preset: SavedAmbientPreset = editing === 'rename' && userPreset
      ? { ...userPreset, name: title }
      : { id: `user-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`, name: title, layers: currentMix.map(layer => ({ ...layer })) };
    savePresets(editing === 'rename' ? settings.ambientPresets.map(item => item.id === preset.id ? preset : item) : [...settings.ambientPresets, preset], editing === 'rename' ? undefined : preset);
    setActivePresetId(preset.id); setEditing(null);
  };

  return <div className="rounded-2xl border border-border/60 bg-popover flex max-h-[min(620px,70dvh)] flex-col overflow-hidden">
    <div className="flex items-center justify-between gap-2.5 px-3 pt-3 pb-2 pr-10 sm:gap-3 sm:px-4 sm:pt-4 sm:pb-3 sm:pr-11">
      <div className="min-w-0 flex items-center gap-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Headphones className="size-3.5" /></span>
        <div><h3 className="text-xs font-semibold tracking-wide">Ambient mixer</h3><p className="text-[10px] text-muted-foreground">{preference === 'chill' ? 'Your Break mix' : 'Your Focus mix'}</p></div>
      </div>
      <button type="button" disabled={!currentMix.length || !canPlay} onClick={() => {
        if (isPlaying) { operation.current += 1; void focusAudio.fadeAmbientSound(0.7); onTogglePlay(false); }
        else void play(currentMix);
      }} className={`flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-40 sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-xs ${isPlaying ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
        {isPlaying ? <Square className="size-3 fill-current" /> : <Play className="size-3 fill-current" />}{isPlaying ? 'Stop' : 'Play'}
      </button>
    </div>
    <div className="space-y-2 overflow-y-auto px-3 pb-3 overscroll-contain sm:space-y-3 sm:px-4 sm:pb-4">
      <div>
        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground sm:mb-1.5" htmlFor={`${nameId}-preset`}>Starting mixes</label>
        <select id={`${nameId}-preset`} aria-label="Ambient preset" value={selectedValue} onChange={event => {
          if (event.target.value === 'silent') { choose([]); return; }
          const preset = presets.find(item => item.id === event.target.value);
          if (preset) choose(preset.layers.map(layer => ({ ...layer })), preset.id);
        }} className="app-control w-full px-2.5 py-1.5 text-xs sm:px-3 sm:py-2">
          <option value="">{currentMix.length ? dirty ? `Modified · ${activePreset?.name}` : 'Custom mix' : 'Choose a preset…'}</option>
          <option value="silent">Silent</option>
          <optgroup label="Built-in presets">{BUILTIN_AMBIENT_MIXES.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</optgroup>
          {settings.ambientPresets.length > 0 && <optgroup label="Your presets">{settings.ambientPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</optgroup>}
        </select>
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground sm:mt-1.5 sm:leading-relaxed">{(BUILTIN_AMBIENT_MIXES.find(preset => preset.id === selectedValue) as { description?: string } | undefined)?.description ?? 'Layer sounds and adjust their balance. Built-in mixes stay unchanged.'}</p>
      </div>
      <div className="flex flex-wrap gap-1 sm:gap-1.5" aria-label="Sounds in your mix">
        {AMBIENT_SOUNDS.filter(sound => sound.id !== 'none').map(sound => {
          const selected = currentMix.some(layer => layer.sound === sound.id);
          return <button key={sound.id} type="button" aria-pressed={selected} onClick={() => {
            setEditing(null); setDeletePending(false);
            const next = selected ? currentMix.filter(layer => layer.sound !== sound.id) : [...currentMix, { sound: sound.id, gain: .5 }];
            draftMix.current = null;
            onChangeMix(next);
            if (!next.length) { operation.current += 1; onTogglePlay(false); }
            else if (!isPlaying && !selected && canPlay) void play(next);
          }} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] transition-colors sm:px-2.5 sm:py-1.5 sm:text-[11px] ${selected ? 'border-primary/35 bg-primary/10 text-primary' : 'border-border/50 bg-muted/30 text-muted-foreground hover:text-foreground'}`}>
            {selected ? <Volume2 className="size-3" /> : <Plus className="size-3" />}{sound.label}
          </button>;
        })}
      </div>
      <div className="space-y-2 sm:space-y-2.5" aria-label="Individual sound levels">
        {currentMix.map(layer => <div key={layer.sound} className="flex items-center gap-2 sm:gap-3">
          <label htmlFor={`${nameId}-${layer.sound}`} className="w-20 shrink-0 truncate text-[10.5px] text-foreground sm:w-24 sm:text-[11px]">{AMBIENT_SOUNDS.find(sound => sound.id === layer.sound)?.label}</label>
          <input id={`${nameId}-${layer.sound}`} type="range" min="0" max="100" step="1" value={Math.round(layer.gain * 100)} aria-label={`${AMBIENT_SOUNDS.find(sound => sound.id === layer.sound)?.label} dominance`} onChange={event => changeGain(layer.sound, Number(event.target.value) / 100)} onPointerUp={commitMix} onKeyUp={commitMix} onBlur={commitMix} className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary" />
          <span className="w-7 text-right text-[10px] tabular-nums text-muted-foreground sm:w-8">{Math.round(layer.gain * 100)}%</span>
        </div>)}
        {!currentMix.length && <p className="rounded-xl bg-muted/30 px-3 py-2 text-center text-[11px] text-muted-foreground sm:py-3 sm:text-xs">Choose sounds to create your mix.</p>}
      </div>
      <div className="flex items-center gap-2 border-t border-border/40 pt-2 sm:gap-3 sm:pt-3">
        <button type="button" aria-label={masterVolume === 0 ? 'Unmute ambient sound' : 'Mute ambient sound'} onClick={() => { const volume = masterVolume > 0 ? 0 : 50; setMasterVolume(volume); draftVolume.current = null; focusAudio.setVolume(volume); void updateSettings({ soundVolume: volume }); }} className="text-muted-foreground hover:text-foreground">
          {masterVolume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
        <label htmlFor={`${nameId}-master`} className="text-[10.5px] sm:text-[11px]">Master</label>
        <input id={`${nameId}-master`} aria-label="Ambient master volume" type="range" min="0" max="100" value={masterVolume} onChange={event => { const volume = Number(event.target.value); draftVolume.current = volume; setMasterVolume(volume); focusAudio.setVolume(volume); }} onPointerUp={commitVolume} onKeyUp={commitVolume} onBlur={commitVolume} className="h-1.5 min-w-0 flex-1 cursor-pointer accent-primary" />
        <span className="w-7 text-right text-[10px] tabular-nums text-muted-foreground sm:w-8">{masterVolume}%</span>
      </div>
      <div className="border-t border-border/40 pt-2 sm:pt-3">
        {editing ? <form onSubmit={event => { event.preventDefault(); saveNamed(); }} className="flex gap-1.5 sm:gap-2">
          <label className="sr-only" htmlFor={nameId}>Preset name</label>
          <input id={nameId} autoFocus maxLength={80} value={name} onChange={event => setName(event.target.value)} placeholder="Name your mix" className="app-control min-w-0 flex-1 px-2.5 py-1 text-xs sm:py-1.5" />
          <button type="submit" disabled={!name.trim()} className="rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground disabled:opacity-40 sm:px-3 sm:py-1.5">Save</button>
          <button type="button" onClick={() => setEditing(null)} aria-label="Cancel preset name" className="p-1 text-muted-foreground"><X className="size-4" /></button>
        </form> : deletePending && userPreset ? <div className="flex items-center gap-2 text-[11px]">
          <span className="min-w-0 flex-1 truncate">Delete “{userPreset.name}”?</span>
          <button type="button" className="rounded-lg bg-destructive/10 px-2 py-1 text-destructive sm:py-1.5" onClick={() => { savePresets(settings.ambientPresets.filter(item => item.id !== userPreset.id)); setActivePresetId(''); setDeletePending(false); }}>Delete</button>
          <button type="button" className="px-1 py-1 text-muted-foreground sm:py-1.5" onClick={() => setDeletePending(false)}>Cancel</button>
        </div> : <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
          <button type="button" disabled={!currentMix.length} onClick={() => { setName(''); setEditing('new'); }} className="flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-[10.5px] font-medium text-primary disabled:opacity-40 sm:px-2.5 sm:py-1.5 sm:text-[11px]"><Plus className="size-3" />Save new</button>
          {userPreset && <>
            <button type="button" disabled={!dirty} onClick={() => { const next = { ...userPreset, layers: currentMix.map(layer => ({ ...layer })) }; savePresets(settings.ambientPresets.map(item => item.id === next.id ? next : item), next); }} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] text-muted-foreground hover:bg-muted disabled:opacity-40 sm:py-1.5 sm:text-[11px]"><Save className="size-3" />Update</button>
            <button type="button" onClick={() => { setName(userPreset.name); setEditing('rename'); }} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] text-muted-foreground hover:bg-muted sm:py-1.5 sm:text-[11px]"><Pencil className="size-3" />Rename</button>
            <button type="button" onClick={() => setDeletePending(true)} aria-label={`Delete ${userPreset.name}`} className="rounded-lg p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:p-1.5"><Trash2 className="size-3.5" /></button>
          </>}
          <span className="ml-auto text-[10px] text-muted-foreground">{ambientMixLabel(currentMix, settings.ambientPresets)}</span>
        </div>}
        {!canPlay && <p className="mt-1.5 text-[10px] text-muted-foreground sm:mt-2">{blockedReason ?? 'Playback is currently unavailable.'}</p>}
        <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground sm:mt-2 sm:leading-relaxed">Research-informed starting mixes; effects vary. Nature layers are generated soundscapes.</p>
      </div>
    </div>
  </div>;
}
