import * as React from "react";
import { Volume2, VolumeX, Headphones, Play, Square, Sparkles } from "lucide-react";
import { useSettings } from "@/context/SettingsContext";
import { focusAudio } from "@/utils/focusSound";
import { toast } from "@/lib/toast";

interface FocusSoundControllerProps {
  currentSound: string;
  isPlaying: boolean;
  onSelectSound: (sound: string) => void;
  onTogglePlay: (play: boolean) => void;
  preference?: 'focus' | 'chill';
  canPlay?: boolean;
}

const SOUND_OPTIONS = [
  { id: "none", label: "Silent" },
  { id: "white", label: "White Noise" },
  { id: "pink", label: "Pink Noise" },
  { id: "brown", label: "Brown Noise" },
  { id: "binaural_alpha", label: "Alpha 10 Hz", experimental: true },
  { id: "binaural_theta", label: "Theta 6 Hz", experimental: true },
  { id: "binaural_gamma", label: "Gamma 40 Hz", experimental: true },
  { id: "isochronic_focus", label: "Isochronic 10 Hz", experimental: true },
];

export function FocusSoundController({
  currentSound,
  isPlaying,
  onSelectSound,
  onTogglePlay,
  preference = 'focus',
  canPlay = true,
}: FocusSoundControllerProps) {
  const { settings, updateSetting } = useSettings();
  const selectedDef = SOUND_OPTIONS.find((s) => s.id === currentSound) || SOUND_OPTIONS[0];

  const remember = (sound: string) => {
    onSelectSound(sound);
    if (preference === 'focus') void updateSetting("soundDefault", sound).catch(() => toast.error("The sound preference could not be saved."));
  };

  const startSound = async (sound: string) => {
    if (!canPlay) { if (preference === 'chill') remember(sound); return; }
    if (!settings.soundEnabled) {
      toast.error("Audio is disabled in Settings. Turn on sound feedback to play a focus sound.");
      return;
    }
    // WebKit can leave AudioContext suspended unless resume() is requested in
    // the same native click that starts playback. A state update + effect is too late.
    const ready = await focusAudio.resumeFromUserGesture();
    if (!ready) {
      toast.error("Audio could not start. Check the system output device and try Play again.");
      return;
    }
    if (preference === 'chill') {
      remember(sound);
      onTogglePlay(true);
      return;
    }
    const started = await focusAudio.playSound(sound, settings.soundVolume);
    if (!started) {
      toast.error("Audio could not start. Check the system output device and try Play again.");
      return;
    }
    remember(sound);
    onTogglePlay(true);
  };

  return (
    <div className="app-glass-surface rounded-2xl border border-border/60 bg-card/70 surface-tint p-4 flex flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Headphones className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
            Audio Space
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isPlaying) {
              focusAudio.stop();
              onTogglePlay(false);
            } else {
              void startSound(currentSound);
            }
          }}
          disabled={currentSound === "none" || !canPlay}
          className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold transition ${
            isPlaying
              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
              : "bg-muted text-muted-foreground hover:text-foreground"
          } disabled:opacity-40`}
        >
          {isPlaying ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              Stop
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current" />
              Play
            </>
          )}
        </button>
      </div>

      {selectedDef.experimental && (
        <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-primary/5 border border-primary/20 text-[11px] text-muted-foreground">
          <Sparkles className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
          <span>
            <strong className="text-foreground">Experimental tone:</strong> Best experienced with stereo headphones.
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {SOUND_OPTIONS.map((opt) => {
          const isSelected = currentSound === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                if (opt.id === "none") {
                  if (canPlay) focusAudio.stop();
                  remember(opt.id);
                  onTogglePlay(false);
                } else {
                  void startSound(opt.id);
                }
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
                isSelected
                  ? "bg-primary/15 text-primary border border-primary/40 font-semibold"
                  : "bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground border border-transparent"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {currentSound !== "none" && (
        <div className="flex items-center gap-3 pt-1 border-t border-border/40">
          <button
            type="button"
            onClick={() => updateSetting("soundVolume", settings.soundVolume > 0 ? 0 : 50)}
            className="text-muted-foreground hover:text-foreground transition"
          >
            {settings.soundVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            aria-label="Ambient sound volume"
            type="range"
            min="0"
            max="100"
            value={settings.soundVolume}
            onChange={(e) => updateSetting("soundVolume", Number(e.target.value))}
            className="w-full accent-primary h-1.5 rounded-lg bg-muted cursor-pointer"
          />
          <span className="text-xs font-mono text-muted-foreground w-8 text-right">
            {settings.soundVolume}%
          </span>
        </div>
      )}
    </div>
  );
}
