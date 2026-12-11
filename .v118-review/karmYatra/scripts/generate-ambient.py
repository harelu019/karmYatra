"""Render the browser M4A and Tauri Ogg copies of synthetic ambience.
Reproduce: python scripts/generate-ambient.py (NumPy 2.3.5 + SciPy 1.17.0).
Only build-time DSP; playback loops compact encoded files without synthesis work.
"""
from pathlib import Path
import wave
import numpy as np
from scipy.signal import butter, sosfilt

RATE, SECONDS = 22050, 20
N = RATE * SECONDS
T = np.arange(N) / RATE
ROOT = Path(__file__).resolve().parents[1] / 'public/audio/ambient'
TAURI_ROOT = Path(__file__).resolve().parents[1] / 'src-tauri/audio/ambient'


def noise(rng, low=30, high=9000, slope=0):
    """Periodic band-limited stochastic texture, with no filter startup edge."""
    f = np.fft.rfftfreq(N, 1 / RATE)
    spectrum = np.fft.rfft(rng.normal(size=N))
    weight = (np.maximum(f, 1) / 1000) ** (slope / 2)
    weight *= 1 / np.sqrt(1 + (low / np.maximum(f, .01)) ** 6)
    weight *= 1 / np.sqrt(1 + (f / high) ** 8)
    spectrum *= weight
    spectrum[0] = 0
    x = np.fft.irfft(spectrum, n=N)
    return x / np.std(x)


def event(track, start, signal, pan=0):
    indices = (int(start * RATE) + np.arange(len(signal))) % N
    track[indices, 0] += signal * np.sqrt((1 - pan) / 2)
    track[indices, 1] += signal * np.sqrt((1 + pan) / 2)


def texture(rng, low, high, slope=0):
    common = noise(rng, low, high, slope)
    return np.column_stack([.7 * common + .3 * noise(rng, low, high, slope) for _ in range(2)])


def render(kind, seed):
    rng = np.random.default_rng(seed)
    if kind == 'rain':
        x = .10 * texture(rng, 200, 8500, -.3) + .055 * texture(rng, 45, 1500, -1)
        x *= (1 + .09 * np.sin(2 * np.pi * T / SECONDS))[:, None]
        # Many quiet droplets on a broad continuous rainfall bed.
        for _ in range(650):
            d = rng.uniform(.008, .055); t = np.arange(int(d * RATE)) / RATE
            s = rng.normal(size=len(t)) * np.exp(-t / (d / 5)) * np.minimum(t / .001, 1)
            event(x, rng.uniform(0, SECONDS), s * rng.uniform(.01, .05), rng.uniform(-.8, .8))
    elif kind == 'ocean':
        foam = texture(rng, 100, 6500, -.8)
        swell = (.5 + .5 * np.sin(2 * np.pi * T * 3 / SECONDS - .6)) ** 1.7
        smaller = .5 + .5 * np.sin(2 * np.pi * T * 7 / SECONDS)
        x = foam * (.035 + .16 * swell + .025 * smaller)[:, None]
        x += .075 * texture(rng, 30, 500, -1.4) * (.4 + .6 * swell)[:, None]
    elif kind == 'storm':
        x = .08 * texture(rng, 130, 7500, -.4) + .04 * texture(rng, 35, 900, -1.1)
        # Broad, softly arriving thunder rolls; no sharp alarm-like impacts.
        for start, duration in ((2.3, 5.0), (12.1, 6.0)):
            t = np.arange(int(duration * RATE)) / RATE
            rumble = sosfilt(butter(2, [35, 250], btype='bandpass', fs=RATE, output='sos'), rng.normal(size=len(t)))
            rumble /= max(np.std(rumble), 1e-9)
            env = np.sin(np.pi * t / duration) ** 2 * (1 + .25 * np.sin(2 * np.pi * 1.3 * t))
            event(x, start, rumble * env * .16, rng.uniform(-.4, .4))
    elif kind == 'summer_night':
        x = .012 * texture(rng, 80, 2200, -1)
        # Independent cricket clusters, each with a softly gated pulse train.
        for voice in range(7):
            freq = rng.uniform(2900, 4700); pan = rng.uniform(-.9, .9)
            for start in np.arange(rng.uniform(0, 2), SECONDS, rng.uniform(2.5, 4.5)):
                d = rng.uniform(.6, 1.5); t = np.arange(int(d * RATE)) / RATE
                pulse = np.maximum(0, np.sin(2 * np.pi * rng.uniform(18, 25) * t)) ** 3
                env = np.sin(np.pi * t / d) ** 2
                s = np.sin(2 * np.pi * freq * t + .3 * np.sin(2 * np.pi * 35 * t)) * pulse * env
                event(x, start, s * rng.uniform(.035, .075), pan)
    elif kind == 'birds':
        x = .018 * texture(rng, 100, 1800, -1.2)
        for _ in range(18):
            start = rng.uniform(0, SECONDS); pan = rng.uniform(-.85, .85)
            base = rng.uniform(1800, 3600)
            for syllable in range(rng.integers(2, 5)):
                d = rng.uniform(.08, .23); t = np.arange(int(d * RATE)) / RATE
                f = base + rng.uniform(500, 1700) * np.sin(np.pi * t / d) + 120 * np.sin(2 * np.pi * 32 * t)
                phase = 2 * np.pi * np.cumsum(f) / RATE
                env = np.sin(np.pi * t / d) ** 2
                s = (np.sin(phase) + .12 * np.sin(2 * phase)) * env * rng.uniform(.06, .14)
                event(x, start + syllable * .26, s, pan)
    elif kind == 'stream':
        x = .075 * texture(rng, 180, 7800, -.7) + .045 * texture(rng, 60, 1100, -1)
        for _ in range(500):
            d = rng.uniform(.025, .15); t = np.arange(int(d * RATE)) / RATE
            freq = rng.uniform(350, 1900)
            phase = 2 * np.pi * freq * (t + .16 * t * t / d)
            s = np.sin(phase) * (1 - np.exp(-t / .003)) * np.exp(-t / (d / 4))
            event(x, rng.uniform(0, SECONDS), s * rng.uniform(.025, .10), rng.uniform(-.85, .85))
    elif kind == 'fireplace':
        x = .065 * texture(rng, 35, 650, -1.5) + .025 * texture(rng, 250, 4500, -.7)
        x *= (1 + .14 * np.sin(2 * np.pi * T * 9 / SECONDS))[:, None]
        for _ in range(190):
            d = rng.uniform(.01, .09); t = np.arange(int(d * RATE)) / RATE
            s = rng.normal(size=len(t)) * (1 - np.exp(-t / .0004)) * np.exp(-t / (d / 5))
            # Round the high-frequency snap rather than hard-clipping a transient.
            s = sosfilt(butter(1, 5500, fs=RATE, output='sos'), s)
            event(x, rng.uniform(0, SECONDS), s * rng.uniform(.015, .16), rng.uniform(-.8, .8))
    else:
        raise ValueError(kind)
    # Consistent gentle loudness and peak headroom, without a loop fade/dip.
    x -= x.mean(axis=0)
    x *= min(.105 / np.sqrt(np.mean(x*x)), .72 / np.max(np.abs(x)))
    return np.rint(x * 32767).astype('<i2')


if __name__ == '__main__':
    import subprocess
    ROOT.mkdir(parents=True, exist_ok=True)
    TAURI_ROOT.mkdir(parents=True, exist_ok=True)
    for i, kind in enumerate(('rain', 'ocean', 'summer_night', 'birds', 'stream', 'fireplace', 'storm')):
        pcm = render(kind, 84721 + i)
        wav_path = ROOT / f'{kind}.wav'
        m4a_path = ROOT / f'{kind}.m4a'
        ogg_path = TAURI_ROOT / f'{kind}.ogg'
        with wave.open(str(wav_path), 'wb') as output:
            output.setparams((2, 2, RATE, N, 'NONE', 'not compressed'))
            output.writeframes(pcm.tobytes())
        subprocess.run([
            'ffmpeg', '-v', 'error', '-y', '-i', str(wav_path),
            '-c:a', 'aac', '-b:a', '64k', '-ar', str(RATE), '-ac', '2',
            '-movflags', '+faststart', str(m4a_path),
        ], check=True)
        # Tauri uses Vorbis because Rodio's MP4 decoder can panic on M4A startup.
        subprocess.run([
            'ffmpeg', '-v', 'error', '-y', '-i', str(wav_path),
            '-c:a', 'libvorbis', '-q:a', '4', '-ar', str(RATE), '-ac', '2',
            str(ogg_path),
        ], check=True)
        wav_path.unlink()
        print(f'{kind}: M4A {m4a_path.stat().st_size:,} bytes, Tauri Ogg {ogg_path.stat().st_size:,} bytes')
