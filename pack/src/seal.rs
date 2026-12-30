use crate::Library;
use anyhow::{Context, Result, anyhow, ensure};
use ring::{aead, hkdf};
use serde::Deserialize;
use std::path::Path;
use zeroize::Zeroizing;

const PURPOSE: &[u8] = b"soma/pack-key/v1";

#[derive(Deserialize)]
struct Lease {
    release: String,
    expires_at: u64,
}

pub struct Sealed {
    pub library: Library,
    pub expires_at: u64,
}

pub fn unseal(
    folder: &Path,
    sealed: &[u8],
    token: &str,
    release: &str,
    now: u64,
) -> Result<Sealed> {
    let end = sealed
        .iter()
        .position(|byte| *byte == b'\n')
        .context("Invalid sealed key")?;
    let (line, body) = (&sealed[..end], &sealed[end + 1..]);
    let (nonce, body) = body
        .split_first_chunk::<{ aead::NONCE_LEN }>()
        .context("Invalid sealed key")?;
    let secret = hkdf::Salt::new(hkdf::HKDF_SHA256, &[]).extract(token.as_bytes());
    let key: aead::UnboundKey = secret
        .expand(&[PURPOSE], &aead::AES_256_GCM)
        .map_err(|_| anyhow!("Key derivation failed"))?
        .into();
    let mut data = Zeroizing::new(body.to_vec());
    let keyring = aead::LessSafeKey::new(key)
        .open_in_place(
            aead::Nonce::assume_unique_for_key(*nonce),
            aead::Aad::from(line),
            &mut data,
        )
        .map_err(|_| anyhow!("The key belongs to another account or session"))?;
    let lease: Lease = serde_json::from_slice(line)?;
    ensure!(lease.release == release, "The key belongs to another pack");
    ensure!(lease.expires_at > now, "The key has expired");
    Ok(Sealed {
        library: Library::from_keyring(folder, keyring)?,
        expires_at: lease.expires_at,
    })
}

#[cfg(test)]
#[path = "../tests/unit/seal.rs"]
mod tests;
