use anyhow::{Result, anyhow, ensure};
use ring::aead;
#[cfg(any(feature = "cli", test))]
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::Read,
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

pub const DEFAULT_SHARDS: usize = 40;
pub const MAX_SHARDS: usize = 100;
pub const MAX_BLOCK: usize = 16 * 1024 * 1024;
#[cfg(feature = "cli")]
pub const NOTES: &str = "soma.json";
pub const METADATA: [&str; 5] = [
    "layers.json",
    "descriptions.jsonl",
    "app-annotations.json",
    "source-materials.json",
    "validation.json",
];

pub fn shard(root: &Path, id: usize) -> PathBuf {
    root.join(format!("{id:02}.bin"))
}

pub fn check_name(model: &str) -> Result<()> {
    ensure!(
        !model.is_empty() && model.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'),
        "Invalid model name"
    );
    Ok(())
}

#[derive(Clone, Copy, Serialize, Deserialize)]
pub struct Span {
    pub shard: usize,
    pub offset: u64,
    pub size: usize,
    pub plain: usize,
    pub number: u64,
}

#[derive(Serialize, Deserialize)]
pub struct Index {
    #[serde(default = "default_shards")]
    pub shard_count: usize,
    pub model: String,
    pub source_sha256: String,
    pub systems: BTreeMap<String, Vec<Span>>,
    pub metadata: BTreeMap<String, Span>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview: Option<Span>,
}

impl Index {
    pub fn has_metadata(&self) -> bool {
        METADATA
            .iter()
            .all(|name| self.metadata.contains_key(*name))
    }
}

fn default_shards() -> usize {
    DEFAULT_SHARDS
}

#[cfg(feature = "cli")]
#[derive(Serialize, Deserialize)]
pub struct Instance {
    pub object_id: String,
    pub structure_id: String,
    pub name: String,
    pub layers: Vec<u32>,
    pub transform: [[f32; 4]; 4],
}

#[cfg(feature = "cli")]
#[derive(Serialize, Deserialize)]
pub struct Mesh {
    pub id: usize,
    pub material: usize,
    pub index_width: usize,
    pub lengths: [usize; 4],
    pub instances: Vec<Instance>,
}

#[cfg(feature = "cli")]
#[derive(Serialize, Deserialize)]
pub struct Scene {
    pub meshes: Vec<Mesh>,
    pub materials: BTreeMap<usize, serde_json::Value>,
}

pub struct Key(Zeroizing<[u8; 32]>);

impl Key {
    #[cfg(any(feature = "cli", test))]
    pub fn generate() -> Result<Self> {
        let mut secret = Zeroizing::new([0; 32]);
        SystemRandom::new()
            .fill(&mut *secret)
            .map_err(|_| anyhow!("Random key generation failed"))?;
        Ok(Self(secret))
    }

    #[cfg(feature = "cli")]
    pub fn encode(&self, index: Span) -> Result<Zeroizing<Vec<u8>>> {
        let mut bytes = Zeroizing::new(Vec::with_capacity(256));
        bytes.extend_from_slice(&*self.0);
        serde_json::to_writer(&mut *bytes, &index)?;
        Ok(bytes)
    }

    pub fn load(mut file: impl Read) -> Result<(Self, Span)> {
        let mut secret = Zeroizing::new([0; 32]);
        file.read_exact(&mut *secret)?;
        Ok((Self(secret), serde_json::from_reader(file)?))
    }

    fn cipher(&self) -> Result<aead::LessSafeKey> {
        let key = aead::UnboundKey::new(&aead::AES_256_GCM, &*self.0)
            .map_err(|_| anyhow!("Invalid AES key"))?;
        Ok(aead::LessSafeKey::new(key))
    }

    #[cfg(any(feature = "cli", test))]
    pub fn seal(&self, model: &str, number: u64, plain: &[u8]) -> Result<Vec<u8>> {
        ensure!(plain.len() <= MAX_BLOCK, "Block exceeds limit");
        let mut compressed = Zeroizing::new(zstd::bulk::compress(plain, 3)?);
        self.cipher()?
            .seal_in_place_append_tag(nonce(number), context(model, plain.len()), &mut *compressed)
            .map_err(|_| anyhow!("Encryption failed"))?;
        Ok(std::mem::take(&mut *compressed))
    }

    pub fn open(&self, model: &str, span: Span, bytes: Vec<u8>) -> Result<Zeroizing<Vec<u8>>> {
        ensure!(
            span.plain <= MAX_BLOCK && bytes.len() == span.size,
            "Invalid block size"
        );
        let mut compressed = Zeroizing::new(bytes);
        let data = self
            .cipher()?
            .open_in_place(
                nonce(span.number),
                context(model, span.plain),
                &mut compressed,
            )
            .map_err(|_| anyhow!("Block authentication failed"))?;
        let mut plain = Zeroizing::new(vec![0; span.plain]);
        let size = zstd::bulk::decompress_to_buffer(data, &mut plain[..])?;
        ensure!(size == span.plain, "Unexpected decoded length");
        Ok(plain)
    }
}

fn nonce(number: u64) -> aead::Nonce {
    let mut bytes = [0; 12];
    bytes[4..].copy_from_slice(&number.to_be_bytes());
    aead::Nonce::assume_unique_for_key(bytes)
}

fn context(model: &str, size: usize) -> aead::Aad<String> {
    aead::Aad::from(format!("pack/v1/{model}/{size}"))
}

#[cfg(test)]
#[path = "../tests/unit/format.rs"]
mod tests;
