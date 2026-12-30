use crate::{
    format::{DEFAULT_SHARDS, Index, Key, MAX_SHARDS, METADATA, NOTES, Span, shard},
    keyring, preview, source,
};
use anyhow::{Context, Result, ensure};
use ring::rand::{SecureRandom, SystemRandom};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
};
use zeroize::Zeroizing;

#[derive(Serialize)]
pub struct Build {
    pub shards: usize,
    pub shard_bytes: u64,
    pub block_target_bytes: usize,
    pub key_sha256: String,
    pub models: BTreeMap<String, String>,
}

struct Model {
    key: Key,
    index: Index,
    next: u64,
}

impl Model {
    fn stage(&mut self, spool: &mut File, plain: &[u8]) -> Result<Span> {
        let number = self.next;
        self.next += 1;
        let bytes = self.key.seal(&self.index.model, number, plain)?;
        let offset = spool.stream_position()?;
        spool.write_all(&bytes)?;
        Ok(Span {
            shard: 0,
            offset,
            size: bytes.len(),
            plain: plain.len(),
            number,
        })
    }

    fn prepare(
        source: &Path,
        name: String,
        target: usize,
        shard_count: usize,
        spool: &mut File,
    ) -> Result<Self> {
        let path = source.join(format!("{name}.glb"));
        let glb = gltf::Gltf::from_reader(File::open(&path)?)?;
        let index = Index {
            shard_count,
            source_sha256: source::hash(&path)?,
            model: name,
            systems: BTreeMap::new(),
            metadata: BTreeMap::new(),
            preview: None,
        };
        let mut model = Self {
            key: Key::generate()?,
            index,
            next: 1,
        };
        let systems = source::systems(&glb)?;
        if let Some(view) = preview::view(source, &model.index.model)? {
            let png = Zeroizing::new(preview::png(&view, &systems)?);
            model.index.preview = Some(model.stage(spool, &png)?);
        }
        for system in systems {
            let scene = Zeroizing::new(serde_json::to_vec(&system.scene)?);
            let mut blocks = vec![model.stage(spool, &scene)?];
            let mut buffer = Zeroizing::new(Vec::with_capacity(target));
            for mesh in system.geometry {
                let size = mesh.iter().map(|v| v.len()).sum::<usize>();
                if !buffer.is_empty() && buffer.len() + size > target {
                    blocks.push(model.stage(spool, &buffer)?);
                    buffer.clear();
                }
                for part in mesh {
                    buffer.extend_from_slice(part);
                }
            }
            if !buffer.is_empty() {
                blocks.push(model.stage(spool, &buffer)?);
            }
            ensure!(
                model.index.systems.insert(system.name, blocks).is_none(),
                "Duplicate system"
            );
        }
        let folder = source.join(&model.index.model);
        let notes = folder.join(NOTES).exists().then_some(NOTES);
        if notes.is_none() {
            eprintln!("{} has no {NOTES}", model.index.model);
        }
        for name in METADATA.into_iter().chain(notes) {
            let bytes = Zeroizing::new(fs::read(folder.join(name))?);
            let span = model.stage(spool, &bytes)?;
            model.index.metadata.insert(name.to_owned(), span);
        }
        Ok(model)
    }

    fn groups(&mut self) -> impl Iterator<Item = Vec<&mut Span>> {
        self.index
            .systems
            .values_mut()
            .map(|blocks| blocks.iter_mut().collect())
            .chain(std::iter::once(
                self.index
                    .metadata
                    .values_mut()
                    .chain(self.index.preview.iter_mut())
                    .collect(),
            ))
    }

    fn write_index(&self, shards: &mut Shards) -> Result<(&str, &Key, Span)> {
        let json = Zeroizing::new(serde_json::to_vec(&self.index)?);
        let encrypted = self.key.seal(&self.index.model, 0, &json)?;
        let span = shards.append_index(&encrypted, json.len())?;
        Ok((&self.index.model, &self.key, span))
    }
}

struct Shards {
    files: Vec<File>,
    sizes: Vec<u64>,
}

impl Shards {
    fn create(output: &Path, count: usize) -> Result<Self> {
        let files = (0..count)
            .map(|i| File::create(shard(output, i)))
            .collect::<std::io::Result<_>>()?;
        Ok(Self {
            files,
            sizes: vec![0; count],
        })
    }

    fn smallest(&self) -> usize {
        self.sizes
            .iter()
            .enumerate()
            .min_by_key(|(_, size)| *size)
            .unwrap()
            .0
    }

    fn place(&mut self, spool: &mut File, models: &mut [Model]) -> Result<()> {
        let mut groups: Vec<_> = models.iter_mut().flat_map(Model::groups).collect();
        let target = spool.metadata()?.len().div_ceil(self.files.len() as u64);
        groups.sort_by_cached_key(|group| {
            std::cmp::Reverse(group.iter().map(|s| s.size).sum::<usize>())
        });
        for group in groups {
            let mut id = self.smallest();
            for span in group {
                if self.sizes[id] + span.size as u64 > target {
                    id = self.smallest();
                }
                spool.seek(SeekFrom::Start(span.offset))?;
                let copied = std::io::copy(
                    &mut (&mut *spool).take(span.size as u64),
                    &mut self.files[id],
                )?;
                ensure!(copied == span.size as u64, "Truncated staging file");
                span.shard = id;
                span.offset = self.sizes[id];
                self.sizes[id] += copied;
            }
        }
        Ok(())
    }

    fn append_index(&mut self, encrypted: &[u8], plain: usize) -> Result<Span> {
        let id = self.smallest();
        let span = Span {
            shard: id,
            offset: self.sizes[id],
            size: encrypted.len(),
            plain,
            number: 0,
        };
        self.files[id].write_all(encrypted)?;
        self.sizes[id] += encrypted.len() as u64;
        Ok(span)
    }

    fn finish(mut self) -> Result<u64> {
        let target = *self.sizes.iter().max().unwrap();
        let count = self.files.len();
        let total = target * count as u64;
        let padding = total - self.sizes.iter().sum::<u64>();
        let random = SystemRandom::new();
        let mut buffer = [0; 65536];
        for (file, size) in self.files.iter_mut().zip(self.sizes) {
            let mut remain = target - size;
            while remain > 0 {
                let count = remain.min(buffer.len() as u64) as usize;
                random
                    .fill(&mut buffer[..count])
                    .map_err(|_| anyhow::anyhow!("Padding generation failed"))?;
                file.write_all(&buffer[..count])?;
                remain -= count as u64;
            }
            file.sync_all()?;
        }
        println!("shards={count} bytes_each={target} total_bytes={total} padding_bytes={padding}");
        Ok(target)
    }
}

fn parent(path: &Path) -> Result<&Path> {
    let dir = path.parent().context("Expected a directory path")?;
    Ok(if dir.as_os_str().is_empty() {
        Path::new(".")
    } else {
        dir
    })
}

pub fn build(
    source: &Path,
    output: &Path,
    keys: &Path,
    selected: &[String],
    target: usize,
) -> Result<Build> {
    build_with_shards(source, output, keys, selected, target, DEFAULT_SHARDS)
}

pub fn build_with_shards(
    source: &Path,
    output: &Path,
    keys: &Path,
    selected: &[String],
    target: usize,
    shard_count: usize,
) -> Result<Build> {
    ensure!(
        (1..=MAX_SHARDS).contains(&shard_count),
        "Expected 1 to {MAX_SHARDS} shards"
    );
    ensure!(
        !output.exists() && !keys.exists() && output != keys,
        "Use new, separate output and key directories"
    );
    ensure!(
        !keys.starts_with(output) && !output.starts_with(keys),
        "Key and output directories must be separate"
    );
    let mut names = source::models(source)?;
    if !selected.is_empty() {
        names.retain(|name| selected.contains(name));
        ensure!(
            names.len() == selected.len(),
            "Unknown or duplicate model selection"
        );
    }
    let data = tempfile::tempdir_in(parent(output)?)?;
    let secrets = tempfile::tempdir_in(parent(keys)?)?;
    let mut spool = tempfile::tempfile_in(data.path())?;
    let mut models = Vec::new();
    for name in names {
        let model = Model::prepare(source, name.clone(), target, shard_count, &mut spool)
            .with_context(|| name)?;
        models.push(model);
    }
    let mut shards = Shards::create(data.path(), shard_count)?;
    shards.place(&mut spool, &mut models)?;
    drop(spool);
    let entries = models
        .iter()
        .map(|model| model.write_index(&mut shards))
        .collect::<Result<Vec<_>>>()?;
    let key_sha256 = keyring::write_archive(secrets.path(), entries.into_iter())?;
    let shard_bytes = shards.finish()?;
    fs::rename(data.path(), output)?;
    if let Err(error) = fs::rename(secrets.path(), keys) {
        fs::rename(output, data.path()).context("Could not roll back the incomplete pack")?;
        return Err(error.into());
    }
    println!("SOMA_PACK_KEY_SHA256={key_sha256}");
    println!("models={} block_target_bytes={target}", models.len());
    Ok(Build {
        shards: shard_count,
        shard_bytes,
        block_target_bytes: target,
        key_sha256,
        models: models
            .into_iter()
            .map(|model| (model.index.model, model.index.source_sha256))
            .collect(),
    })
}
