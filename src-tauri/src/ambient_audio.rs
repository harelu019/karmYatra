//! Original synthesized stereo ambience, shared byte-for-byte with the web app.
//! Stream AAC/M4A frames directly from embedded bytes without keeping a decoded PCM buffer in memory.

use rodio::{source::SamplesConverter, Decoder, Source};
use std::{io::Cursor, time::Duration};

type M4aDecoder = SamplesConverter<Decoder<Cursor<&'static [u8]>>, f32>;

pub struct EmbeddedLoop {
    bytes: &'static [u8],
    decoder: M4aDecoder,
    channels: u16,
    pub sample_rate: u32,
}

impl EmbeddedLoop {
    pub fn from_m4a(bytes: &'static [u8]) -> Result<Self, String> {
        if bytes.len() < 12 || &bytes[4..8] != b"ftyp" {
            return Err("Invalid ambient M4A".into());
        }
        let decoder = Decoder::new(Cursor::new(bytes))
            .map_err(|error| format!("Ambient M4A could not be decoded: {error}"))?;
        let channels = decoder.channels();
        let sample_rate = decoder.sample_rate();
        if channels != 2 || !(8_000..=48_000).contains(&sample_rate) {
            return Err("Invalid ambient audio format".into());
        }
        Ok(Self {
            bytes,
            decoder: decoder.convert_samples::<f32>(),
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
        let next_decoder = Decoder::new(Cursor::new(self.bytes)).ok()?.convert_samples::<f32>();
        self.decoder = next_decoder;
        self.decoder.next()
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
        "rain" => include_bytes!("../../public/audio/ambient/rain.m4a"),
        "ocean" => include_bytes!("../../public/audio/ambient/ocean.m4a"),
        "summer_night" => include_bytes!("../../public/audio/ambient/summer_night.m4a"),
        "birds" => include_bytes!("../../public/audio/ambient/birds.m4a"),
        "stream" => include_bytes!("../../public/audio/ambient/stream.m4a"),
        "fireplace" => include_bytes!("../../public/audio/ambient/fireplace.m4a"),
        "storm" => include_bytes!("../../public/audio/ambient/storm.m4a"),
        _ => return None,
    };
    Some(EmbeddedLoop::from_m4a(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_loop_is_stereo_m4a_and_repeats_across_the_loop_seam() {
        for id in ["rain", "ocean", "summer_night", "birds", "stream", "fireplace", "storm"] {
            let mut source = embedded_loop(id).unwrap().unwrap();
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
    }

    #[test]
    fn malformed_audio_and_unknown_sources_are_rejected() {
        assert!(EmbeddedLoop::from_m4a(b"bad").is_err());
        assert!(embedded_loop("binaural_alpha").is_none());
    }
}
