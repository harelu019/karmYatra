import { AMBIENT_SOUNDS, BUILTIN_AMBIENT_MIXES, normalizeAmbientMix, normalizeAmbientSound, type AmbientMix } from './ambientSounds';
import { safeJsonParse } from '@/lib/safeJson';

export interface SavedAmbientPreset { id: string; name: string; layers: AmbientMix }

/** Shared by playback and its controls so a timer transition never starts an
 * otherwise blocked mix or displays an inaccurate playback state. */
export function focusAmbientPlaybackBlock(
  session: { status: string; phase: string } | null,
  settings: { soundEnabled: boolean; playAmbientOnlyInSession: boolean; soundFollowsTimer: boolean },
  standaloneBreak: boolean,
): string | null {
  if (!settings.soundEnabled) return 'Enable sound feedback in Settings to listen.';
  if (standaloneBreak) return 'End your Break to listen.';
  if (settings.playAmbientOnlyInSession && (session?.status !== 'running' || session.phase !== 'focus')) return 'Start or resume Focus to listen.';
  if (settings.soundFollowsTimer && session && session.phase !== 'focus') return 'Audio resumes in Focus. You can change this in Settings.';
  return null;
}
export function normalizeAmbientPresets(value: unknown): SavedAmbientPreset[] {
  if (!Array.isArray(value)) return [];
  const used = new Set(BUILTIN_AMBIENT_MIXES.map(preset => preset.id));
  return value.flatMap(item => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || used.has(item.id) || typeof item.name !== 'string') return [];
    const name = item.name.trim().slice(0, 80);
    if (!name) return [];
    used.add(item.id);
    return [{ id: item.id, name, layers: normalizeAmbientMix(item.layers) }];
  });
}
export function sameAmbientMix(a: AmbientMix, b: AmbientMix): boolean {
  const left = normalizeAmbientMix(a), right = normalizeAmbientMix(b);
  return left.length === right.length && left.every(layer => right.some(other => other.sound === layer.sound && other.gain === layer.gain));
}
export function ambientMixForSelection(selection: unknown, mix: unknown, presets: SavedAmbientPreset[]): AmbientMix {
  if (selection === 'mix') return normalizeAmbientMix(mix);
  if (typeof selection === 'string' && selection.startsWith('preset:')) {
    return normalizeAmbientMix([...BUILTIN_AMBIENT_MIXES, ...presets].find(preset => `preset:${preset.id}` === selection)?.layers ?? mix);
  }
  const sound = normalizeAmbientSound(selection);
  return sound === 'none' ? [] : [{ sound, gain: 1 }];
}
export function ambientSelectionForMix(mix: AmbientMix, presets: SavedAmbientPreset[], preferred?: string): string {
  const choices = [...BUILTIN_AMBIENT_MIXES, ...presets];
  const selected = choices.find(preset => `preset:${preset.id}` === preferred && sameAmbientMix(preset.layers, mix)) ?? choices.find(preset => sameAmbientMix(preset.layers, mix));
  if (selected) return `preset:${selected.id}`;
  if (!mix.length) return 'none';
  return mix.length === 1 && mix[0].gain === 1 ? mix[0].sound : 'mix';
}
export function ambientMixLabel(mix: AmbientMix, presets: SavedAmbientPreset[]): string {
  const preset = [...BUILTIN_AMBIENT_MIXES, ...presets].find(item => sameAmbientMix(item.layers, mix));
  if (preset) return preset.name;
  if (!mix.length) return 'Silent';
  if (mix.length === 1) return AMBIENT_SOUNDS.find(sound => sound.id === mix[0].sound)?.label ?? 'Ambient mix';
  return `${mix.length} sounds`;
}
/** The existing Break journal key also accepts the former single-sound string. */
export function readStoredAmbientMix(raw: string | null): AmbientMix {
  if (!raw) return [];
  const parsed: unknown = safeJsonParse<unknown>(raw, { fallback: raw });
  return typeof parsed === 'string' ? ambientMixForSelection(parsed, [], []) : normalizeAmbientMix(parsed);
}
