//! Project-owned adapter limited to gix object IDs and packet lengths.

// Backdated changes must invalidate this dependency as well as its callers.
const _: Option<&str> = option_env!("GIT_KHRONOS_CORE_INPUT_ID");

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidLength(usize),
    InvalidChar,
    Overflow,
}

impl std::fmt::Display for Error {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidLength(n) => write!(out, "expected {n} hexadecimal digits"),
            Self::InvalidChar => out.write_str("invalid hexadecimal digit"),
            Self::Overflow => out.write_str("hexadecimal length overflow"),
        }
    }
}

#[inline]
fn ascii(digit: u8) -> u8 {
    b'0' + digit + if digit > 9 { b'a' - b'0' - 10 } else { 0 }
}

#[inline]
pub fn hex_encode<'a>(input: &[u8], out: &'a mut [u8]) -> Result<&'a mut str, Error> {
    let size = input.len().checked_mul(2).ok_or(Error::Overflow)?;
    if out.len() != size {
        return Err(Error::InvalidLength(size));
    }
    let write = |bytes: &[u8], dst: &mut [u8]| {
        for (pair, &byte) in dst.as_chunks_mut::<2>().0.iter_mut().zip(bytes) {
            pair[0] = ascii(byte >> 4);
            pair[1] = ascii(byte & 15);
        }
    };
    match input.len() {
        20 => write(&input[..20], &mut out[..40]),
        32 => write(&input[..32], &mut out[..64]),
        _ => write(input, out),
    }
    std::str::from_utf8_mut(out).map_err(|_| Error::InvalidChar)
}

#[inline]
fn value(byte: u8) -> u8 {
    let decimal = byte.wrapping_sub(b'0');
    let alpha = (byte | 32).wrapping_sub(b'a');
    if decimal < 10 {
        decimal
    } else if alpha < 6 {
        alpha + 10
    } else {
        255
    }
}

#[inline]
pub fn hex_decode(input: &[u8], out: &mut [u8]) -> Result<(), Error> {
    let size = out.len().checked_mul(2).ok_or(Error::Overflow)?;
    if input.len() != size {
        return Err(Error::InvalidLength(size));
    }
    let read = |input: &[u8], out: &mut [u8]| {
        let mut invalid = 0;
        for (pair, byte) in input.as_chunks::<2>().0.iter().zip(out) {
            let high = value(pair[0]);
            let low = value(pair[1]);
            invalid |= high | low;
            *byte = (high << 4) | low;
        }
        if invalid == 255 {
            Err(Error::InvalidChar)
        } else {
            Ok(())
        }
    };
    match out.len() {
        20 => read(&input[..40], &mut out[..20]),
        32 => read(&input[..64], &mut out[..32]),
        _ => read(input, out),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_packet_lengths_round_trip() {
        for length in 0..=u16::MAX {
            let bytes = length.to_be_bytes();
            let mut encoded = [0; 4];
            let text = hex_encode(&bytes, &mut encoded).expect("two byte header");
            assert_eq!(&*text, format!("{length:04x}"));
            let mut decoded = [0; 2];
            hex_decode(text.as_bytes(), &mut decoded).expect("valid hex");
            assert_eq!(bytes, decoded);
        }
    }

    #[test]
    fn every_byte_and_position_in_short_and_full_object_ids() {
        for size in 1..=32 {
            let mut text = vec![b'0'; size * 2];
            let mut bytes = vec![0; size];
            for index in 0..text.len() {
                for input in 0..=u8::MAX {
                    text[index] = input;
                    let result = hex_decode(&text, &mut bytes);
                    if let Some(value) = char::from(input).to_digit(16) {
                        result.expect("valid hex");
                        let mut expected = [0u8; 32];
                        expected[index / 2] = (value as u8) << (4 * (1 - index % 2));
                        assert_eq!(bytes, &expected[..size]);
                    } else {
                        assert_eq!(result, Err(Error::InvalidChar));
                    }
                }
                text[index] = b'0';
            }
        }
    }

    #[test]
    fn mismatched_widths_are_rejected() {
        for width in [0, 1, 3, 4] {
            let mut text = vec![0; width];
            assert_eq!(hex_encode(&[0], &mut text), Err(Error::InvalidLength(2)));
            assert_eq!(hex_decode(&text, &mut [0]), Err(Error::InvalidLength(2)));
        }
    }
}
