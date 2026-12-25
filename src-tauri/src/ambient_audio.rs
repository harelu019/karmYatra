//! Keep a compact Vorbis copy for Tauri; the browser continues to use the M4A files.
//! Rodio 0.20's Symphonia MP4 decoder can panic on these AAC loops during startup.

use rodio::{source::SamplesConverter, Decoder, Source};
use std::{io::Cursor, time::Duration};

type OggDecoder = SamplesConverter<Decoder<Cursor<&'static [u8]>>, f32>;

pub struct EmbeddedLoop {
    bytes: &'static [u8],
    decoder: OggDecoder,
    next_decoder: Option<OggDecoder>,
    channels: u16,
    pub sample_rate: u32,
}

impl EmbeddedLoop {
    fn open_decoder(bytes: &'static [u8]) -> Result<OggDecoder, String> {
        let decoder = Decoder::new(Cursor::new(bytes))
            .map_err(|error| format!("Ambient Ogg could not be decoded: {error}"))?;
        let channels = decoder.channels();
        let sample_rate = decoder.sample_rate();
        if channels != 2 || !(8_000..=48_000).contains(&sample_rate) {
            return Err("Invalid ambient audio format".into());
        }
        Ok(decoder.convert_samples::<f32>())
    }

    pub fn from_ogg(bytes: &'static [u8]) -> Result<Self, String> {
        if bytes.len() < 4 || &bytes[..4] != b"OggS" {
            return Err("Invalid ambient Ogg file".into());
        }
        let decoder = Self::open_decoder(bytes)?;
        let channels = decoder.channels();
        let sample_rate = decoder.sample_rate();
        // Pre-open the standby decoder off the seam sample path so wrapping
        // avoids cold decoder setup without holding ~3.5 MB of decoded PCM per loop.
        let next_decoder = Self::open_decoder(bytes).ok();
        Ok(Self {
            bytes,
            decoder,
            next_decoder,
            channels,
            sample_rate,
        })
    }
}

impl Iterator for EmbeddedLoop {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        if let Some(sample) = self.decoder.next() {
            return Some(sample);
        }
        let standby = self.next_decoder.take().or_else(|| Self::open_decoder(self.bytes).ok())?;
        self.decoder = standby;
        let first_sample = self.decoder.next();
        if self.next_decoder.is_none() {
            self.next_decoder = Self::open_decoder(self.bytes).ok();
        }
        first_sample
    }
}

impl Source for EmbeddedLoop {
    fn current_frame_len(&self) -> Option<usize> {
        self.decoder.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.channels
    }

    fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    fn total_duration(&self) -> Option<Duration> {
        None
    }
}

pub fn embedded_loop(sound: &str) -> Option<Result<EmbeddedLoop, String>> {
    let bytes: &'static [u8] = match sound {
        "rain" => include_bytes!("../audio/ambient/rain.ogg"),
        "ocean" => include_bytes!("../audio/ambient/ocean.ogg"),
        "summer_night" => include_bytes!("../audio/ambient/summer_night.ogg"),
        "birds" => include_bytes!("../audio/ambient/birds.ogg"),
        "stream" => include_bytes!("../audio/ambient/stream.ogg"),
        "fireplace" => include_bytes!("../audio/ambient/fireplace.ogg"),
        "storm" => include_bytes!("../audio/ambient/storm.ogg"),
        _ => return None,
    };
    Some(EmbeddedLoop::from_ogg(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_loop_is_stereo_ogg_and_repeats_across_the_loop_seam() {
        let mut panicked_assets = Vec::new();
        for id in ["rain", "ocean", "summer_night", "birds", "stream", "fireplace", "storm"] {
            // Keep decoder panics tied to an asset name so a native test failure is actionable.
            let decoded = std::panic::catch_unwind(|| embedded_loop(id).unwrap().unwrap());
            let Ok(mut source) = decoded else {
                panicked_assets.push(id);
                continue;
            };
            assert_eq!(source.sample_rate, 22_050);
            assert_eq!(source.channels, 2);
            let mut count = 0usize;
            for _ in 0..20 * 22_050 * 2 + 256 {
                let sample = source.next().unwrap();
                assert!(sample.abs() < 0.9);
                count += 1;
            }
            assert!(count > 20 * 22_050 * 2);
        }
        assert!(panicked_assets.is_empty(), "Ambient assets panicked while opening: {panicked_assets:?}");
    }

    #[test]
    fn loop_wrap_stays_finite_across_multiple_seams() {
        let mut source = embedded_loop("rain").unwrap().unwrap();
        let two_loops_plus_tail = 40 * 22_050 * 2 + 512;
        for idx in 0..two_loops_plus_tail {
            let sample = source.next().expect("loop must not terminate");
            assert!(sample.is_finite(), "non-finite sample at index {idx}");
            assert!(sample.abs() < 0.9, "clipped sample at index {idx}");
        }
        assert!(source.next_decoder.is_some(), "standby decoder should be pre-opened after wrap");
    }

    #[test]
    fn malformed_audio_and_unknown_sources_are_rejected() {
        assert!(EmbeddedLoop::from_ogg(b"bad").is_err());
        assert!(embedded_loop("binaural_alpha").is_none());
    }
}
