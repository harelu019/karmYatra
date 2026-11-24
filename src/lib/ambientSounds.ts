/** Shared offline catalog. Nature ambience is original synthesis, not field recordings. */
export const AMBIENT_SOUNDS = [
  { id: 'none', label: 'Silent' },
  { id: 'white', label: 'White Noise' },
  { id: 'pink', label: 'Pink Noise' },
  { id: 'brown', label: 'Brown Noise' },
  { id: 'rain', label: 'Rain', asset: 'rain.wav' },
  { id: 'ocean', label: 'Ocean', asset: 'ocean.wav' },
  { id: 'summer_night', label: 'Summer Night', asset: 'summer_night.wav' },
  { id: 'birds', label: 'Birds', asset: 'birds.wav' },
  { id: 'stream', label: 'Stream', asset: 'stream.wav' },
  { id: 'fireplace', label: 'Fireplace', asset: 'fireplace.wav' },
  { id: 'storm', label: 'Storm', asset: 'storm.wav' },
] as const;

export type AmbientSoundId = typeof AMBIENT_SOUNDS[number]['id'];
export interface AmbientLayer { sound: AmbientSoundId; gain: number }
export type AmbientMix = AmbientLayer[];
export interface AmbientMixPreset { id: string; name: string; description?: string; layers: AmbientMix }

export function normalizeAmbientSound(value: unknown): AmbientSoundId {
  return AMBIENT_SOUNDS.some(sound => sound.id === value) ? value as AmbientSoundId : 'none';
}

/** Unknown/retired choices migrate to silence; duplicates never multiply playback. */
export function normalizeAmbientMix(value: unknown): AmbientMix {
  if (!Array.isArray(value)) return [];
  const seen = new Set<AmbientSoundId>();
  return value.flatMap(layer => {
    if (!layer || typeof layer !== 'object') return [];
    const sound = normalizeAmbientSound(layer.sound);
    if (sound === 'none' || seen.has(sound)) return [];
    seen.add(sound);
    const gain = typeof layer.gain === 'number' && Number.isFinite(layer.gain) ? Math.max(0, Math.min(1, layer.gain)) : .5;
    return [{ sound, gain }];
  });
}

export function ambientAssetUrl(id: AmbientSoundId): string | null {
  const sound = AMBIENT_SOUNDS.find(sound => sound.id === id);
  const configuredBase = import.meta.env?.BASE_URL;
  // Both the web root and Tauri's app-local protocol serve public assets at
  // their root. A relative './' base must not inherit a client-side route.
  const base = !configuredBase || configuredBase === './' ? '/' : configuredBase;
  return sound && 'asset' in sound ? `${base}audio/ambient/${sound.asset}` : null;
}

export const BUILTIN_AMBIENT_MIXES: AmbientMixPreset[] = [
  { id: 'deep-focus-1', name: 'Deep Focus 1', description: 'Steady masking', layers: [{ sound: 'pink', gain: .75 }, { sound: 'rain', gain: .25 }] },
  { id: 'deep-focus-2', name: 'Deep Focus 2', description: 'Gentle water ambience', layers: [{ sound: 'stream', gain: .75 }, { sound: 'ocean', gain: .25 }] },
  { id: 'mood-refresh', name: 'Mood Refresh', description: 'Bird and water sounds', layers: [{ sound: 'birds', gain: .55 }, { sound: 'stream', gain: .65 }] },
  { id: 'sleep-wind-down', name: 'Sleep / Wind Down', description: 'Gentle bedtime masking', layers: [{ sound: 'rain', gain: .65 }, { sound: 'ocean', gain: .35 }] },
];

/** Sum-normalized gains keep even a ten-layer mix within the original headroom. */
export function ambientLayerLevels(layers: AmbientMix): Map<AmbientSoundId, number> {
  const divisor = Math.max(1, layers.reduce((sum, layer) => sum + layer.gain, 0));
  return new Map(layers.map(layer => [layer.sound, layer.gain / divisor]));
}
