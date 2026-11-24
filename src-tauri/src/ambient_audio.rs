//! Original synthesized stereo ambience, shared byte-for-byte with the web app.
//! Read PCM directly from embedded WAV bytes: no decoder and no decoded heap copy.

pub struct PcmLoop {
    data: &'static [u8],
    cursor: usize,
    pub sample_rate: u32,
}

impl PcmLoop {
    pub fn from_wav(bytes: &'static [u8]) -> Result<Self, String> {
        if bytes.len() < 44 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
            return Err("Invalid ambient WAV".into());
        }
        let mut offset = 12;
        let mut rate = None;
        let mut pcm = None;
        while offset + 8 <= bytes.len() {
            let size = u32::from_le_bytes(bytes[offset + 4..offset + 8].try_into().unwrap()) as usize;
            let start = offset + 8;
            let end = start.checked_add(size).filter(|end| *end <= bytes.len()).ok_or("Truncated ambient WAV")?;
            match &bytes[offset..offset + 4] {
                b"fmt " => {
                    let fmt = &bytes[start..end];
                    if fmt.len() < 16 || u16::from_le_bytes([fmt[0], fmt[1]]) != 1
                        || u16::from_le_bytes([fmt[2], fmt[3]]) != 2
                        || u16::from_le_bytes([fmt[14], fmt[15]]) != 16 {
                        return Err("Ambient WAV must be stereo PCM16".into());
                    }
                    let hz = u32::from_le_bytes(fmt[4..8].try_into().unwrap());
                    let align = u16::from_le_bytes(fmt[12..14].try_into().unwrap());
                    if !(8_000..=48_000).contains(&hz) || align != 4 { return Err("Invalid ambient PCM format".into()); }
                    rate = Some(hz);
                }
                b"data" => { if size == 0 || size % 4 != 0 { return Err("Invalid ambient PCM frames".into()); } pcm = Some(&bytes[start..end]); }
                _ => {}
            }
            offset = end + (size & 1);
        }
        Ok(Self { data: pcm.ok_or("Missing ambient PCM")?, cursor: 0, sample_rate: rate.ok_or("Missing ambient format")? })
    }
}

impl Iterator for PcmLoop {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let sample = i16::from_le_bytes([self.data[self.cursor], self.data[self.cursor + 1]]) as f32 / 32768.0;
        self.cursor += 2;
        if self.cursor == self.data.len() { self.cursor = 0; }
        Some(sample)
    }
}

pub fn embedded_loop(sound: &str) -> Option<Result<PcmLoop, String>> {
    let bytes: &'static [u8] = match sound {
        "rain" => include_bytes!("../../public/audio/ambient/rain.wav"),
        "ocean" => include_bytes!("../../public/audio/ambient/ocean.wav"),
        "summer_night" => include_bytes!("../../public/audio/ambient/summer_night.wav"),
        "birds" => include_bytes!("../../public/audio/ambient/birds.wav"),
        "stream" => include_bytes!("../../public/audio/ambient/stream.wav"),
        "fireplace" => include_bytes!("../../public/audio/ambient/fireplace.wav"),
        "storm" => include_bytes!("../../public/audio/ambient/storm.wav"),
        _ => return None,
    };
    Some(PcmLoop::from_wav(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_loop_is_stereo_pcm_and_repeats_without_allocating() {
        for id in ["rain", "ocean", "summer_night", "birds", "stream", "fireplace", "storm"] {
            let mut source = embedded_loop(id).unwrap().unwrap();
            assert_eq!(source.sample_rate, 22_050);
            assert_eq!(source.data.len(), 20 * 22_050 * 4);
            let first = source.next().unwrap();
            for _ in 1..20 * 22_050 * 2 { assert!(source.next().unwrap().abs() < 0.8); }
            assert_eq!(source.next(), Some(first));
        }
    }
    #[test]
    fn malformed_audio_and_unknown_sources_are_rejected() {
        assert!(PcmLoop::from_wav(b"bad").is_err());
        assert!(embedded_loop("binaural_alpha").is_none());
    }
}
