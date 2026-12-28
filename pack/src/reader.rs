use crate::{
    Library,
    format::{Index, Key, MAX_BLOCK, MAX_SHARDS, METADATA, Span, shard},
};
#[cfg(feature = "cli")]
use crate::{format::Scene, source};
use anyhow::{Context, Result, ensure};
#[cfg(feature = "cli")]
use ring::digest;
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};
#[cfg(feature = "cli")]
use std::{collections::BTreeSet, fs};
use zeroize::Zeroizing;

struct Reader<'a> {
    path: &'a Path,
    shard_count: usize,
    key: &'a Key,
    model: &'a str,
    #[cfg(feature = "cli")]
    files: BTreeSet<usize>,
    #[cfg(feature = "cli")]
    bytes: usize,
    #[cfg(feature = "cli")]
    blocks: usize,
}

fn check_span(span: Span, length: u64) -> Result<()> {
    ensure!(span.size <= MAX_BLOCK + 128 * 1024, "Invalid block range");
    ensure!(
        span.offset <= length && span.size as u64 <= length - span.offset,
        "Truncated shard"
    );
    Ok(())
}

impl Reader<'_> {
    fn read(&mut self, span: Span) -> Result<Zeroizing<Vec<u8>>> {
        ensure!(span.shard < self.shard_count, "Invalid shard index");
        let path = shard(self.path, span.shard);
        ensure!(path.symlink_metadata()?.is_file(), "Invalid shard");
        let mut file = File::open(path)?;
        check_span(span, file.metadata()?.len())?;
        file.seek(SeekFrom::Start(span.offset))?;
        let mut bytes = vec![0; span.size];
        file.read_exact(&mut bytes)?;
        #[cfg(feature = "cli")]
        {
            self.bytes += bytes.len();
            self.files.insert(span.shard);
            self.blocks += 1;
        }
        self.key.open(self.model, span, bytes)
    }
}

fn open<'a>(
    model: &'a str,
    (path, key, location): (&'a Path, &'a Key, Span),
) -> Result<(Reader<'a>, Index)> {
    let mut reader = Reader {
        path,
        shard_count: MAX_SHARDS,
        key,
        model,
        #[cfg(feature = "cli")]
        files: BTreeSet::new(),
        #[cfg(feature = "cli")]
        bytes: 0,
        #[cfg(feature = "cli")]
        blocks: 0,
    };
    let index: Index = serde_json::from_slice(&reader.read(location)?)?;
    ensure!(index.model == model, "Wrong model index");
    ensure!(
        (1..=MAX_SHARDS).contains(&index.shard_count) && location.shard < index.shard_count,
        "Invalid shard count or index location"
    );
    reader.shard_count = index.shard_count;
    Ok((reader, index))
}

#[derive(Serialize)]
pub struct ModelInfo {
    pub model: String,
    pub systems: Vec<String>,
    pub metadata: BTreeMap<String, Value>,
}

fn parse_metadata(name: &str, bytes: &[u8]) -> Result<Value> {
    if name.ends_with(".jsonl") {
        let mut rows = Vec::new();
        for (line, text) in std::str::from_utf8(bytes)?.lines().enumerate() {
            if text.trim().is_empty() {
                continue;
            }
            let row: Value = serde_json::from_str(text)
                .with_context(|| format!("Invalid {name} at line {}", line + 1))?;
            ensure!(
                row.is_object(),
                "Invalid {name} record at line {}",
                line + 1
            );
            rows.push(row);
        }
        return Ok(Value::Array(rows));
    }
    let document: Value =
        serde_json::from_slice(bytes).with_context(|| format!("Invalid {name}"))?;
    ensure!(document.is_object(), "Invalid {name} document");
    Ok(document)
}

impl Library {
    pub fn available_models(&self) -> Result<Vec<String>> {
        let mut models = Vec::new();
        let mut lengths = Vec::new();
        for model in self.models() {
            let (reader, index) = open(model, self.credentials(model)?)?;
            if lengths.is_empty() {
                for id in 0..index.shard_count {
                    let file = shard(reader.path, id).symlink_metadata()?;
                    ensure!(file.is_file(), "Invalid shard");
                    lengths.push(file.len());
                }
            }
            ensure!(
                index.shard_count == lengths.len(),
                "Inconsistent shard counts"
            );
            ensure!(
                index.metadata.len() == METADATA.len()
                    && METADATA
                        .iter()
                        .all(|name| index.metadata.contains_key(*name))
                    && !index.systems.is_empty()
                    && index.systems.values().all(|blocks| !blocks.is_empty()),
                "Incomplete model index"
            );
            for span in index
                .metadata
                .values()
                .chain(index.preview.iter())
                .chain(index.systems.values().flatten())
            {
                let length = *lengths.get(span.shard).context("Invalid shard index")?;
                check_span(*span, length)?;
            }
            models.push(model.to_owned());
        }
        Ok(models)
    }

    pub fn model_info(&self, model: &str) -> Result<ModelInfo> {
        let (mut reader, index) = open(model, self.credentials(model)?)?;
        ensure!(
            index.metadata.len() == METADATA.len(),
            "Unexpected metadata count"
        );
        let mut metadata = BTreeMap::new();
        for name in METADATA {
            let span = index
                .metadata
                .get(name)
                .with_context(|| format!("Missing {name}"))?;
            let bytes = reader.read(*span)?;
            metadata.insert(name.to_owned(), parse_metadata(name, &bytes)?);
        }
        ensure!(
            metadata["layers.json"]["model"].as_str() == Some(model),
            "Wrong model layers"
        );
        Ok(ModelInfo {
            model: index.model,
            systems: index.systems.into_keys().collect(),
            metadata,
        })
    }

    pub fn systems(&self, model: &str) -> Result<Vec<String>> {
        let (_, index) = open(model, self.credentials(model)?)?;
        Ok(index.systems.into_keys().collect())
    }

    pub fn preview(&self, model: &str) -> Result<Option<Vec<u8>>> {
        let (mut reader, index) = open(model, self.credentials(model)?)?;
        let Some(span) = index.preview else {
            return Ok(None);
        };
        let mut bytes = reader.read(span)?;
        Ok(Some(std::mem::take(&mut *bytes)))
    }

    pub fn system_bytes(&self, model: &str, system: &str) -> Result<Vec<u8>> {
        let (mut reader, index) = open(model, self.credentials(model)?)?;
        let blocks = index.systems.get(system).context("Unknown system")?;
        let scene = blocks.first().context("Missing scene")?;
        let size = blocks
            .iter()
            .try_fold(4usize, |sum, block| sum.checked_add(block.plain))
            .filter(|&size| size <= 256 * 1024 * 1024)
            .context("Invalid system size")?;
        let mut output = Zeroizing::new(Vec::with_capacity(size));
        output.extend_from_slice(&(scene.plain as u32).to_le_bytes());
        for &block in blocks {
            output.extend_from_slice(&reader.read(block)?);
        }
        Ok(std::mem::take(&mut *output))
    }
}

#[cfg(feature = "cli")]
fn read_system(
    reader: &mut Reader<'_>,
    blocks: &[Span],
    mut upload: impl FnMut(Zeroizing<Vec<u8>>),
) -> Result<Scene> {
    let (first, geometry) = blocks.split_first().context("Missing scene")?;
    let scene: Scene = serde_json::from_slice(&reader.read(*first)?)?;
    let mut meshes = scene.meshes.iter();
    for block in geometry {
        let bytes = reader.read(*block)?;
        let mut offset = 0;
        while offset < bytes.len() {
            let mesh = meshes.next().context("Unexpected mesh data")?;
            let [position, normal, color, indices] = mesh.lengths;
            ensure!(
                position > 0
                    && position % 12 == 0
                    && normal == position
                    && color == position / 12 * 8
                    && matches!(mesh.index_width, 2 | 4)
                    && indices > 0
                    && indices % (3 * mesh.index_width) == 0
                    && scene.materials.contains_key(&mesh.material)
                    && !mesh.instances.is_empty(),
                "Invalid mesh"
            );
            for size in mesh.lengths {
                ensure!(size <= bytes.len() - offset, "Mesh crosses block boundary");
                offset += size;
            }
        }
        upload(bytes);
    }
    ensure!(meshes.next().is_none(), "Missing mesh data");
    Ok(scene)
}

#[cfg(feature = "cli")]
pub fn measure(path: &Path, keys: &Path, model: &str, system: &str, stream: bool) -> Result<()> {
    let library = Library::for_cli(path, keys)?;
    let (mut reader, index) = open(model, library.credentials(model)?)?;
    let blocks = index.systems.get(system).with_context(|| {
        format!(
            "Unknown system {system}. Available: {:?}",
            index.systems.keys()
        )
    })?;
    let index_bytes = reader.bytes;
    let mut retained = Vec::new();
    let mut hash = digest::Context::new(&digest::SHA256);
    let mut geometry_bytes = 0;
    let scene = read_system(&mut reader, blocks, |data| {
        geometry_bytes += data.len();
        hash.update(&data);
        if !stream {
            retained.push(data);
        }
    })?;
    let instances = scene
        .meshes
        .iter()
        .map(|mesh| mesh.instances.len())
        .sum::<usize>();
    println!(
        "model={model} system={system} meshes={} instances={instances} stream={stream}",
        scene.meshes.len()
    );
    println!(
        "shards={:?} blocks={} index_bytes={index_bytes} scene_bytes={} geometry_read_bytes={} read_bytes={}",
        reader.files,
        reader.blocks,
        blocks[0].size,
        reader.bytes - index_bytes - blocks[0].size,
        reader.bytes
    );
    println!(
        "geometry_bytes={geometry_bytes} retained_bytes={} sha256={}",
        retained.iter().map(|b| b.len()).sum::<usize>(),
        hex_digest(hash)
    );
    std::hint::black_box((&retained, &scene));
    Ok(())
}

#[cfg(feature = "cli")]
fn hex_digest(hash: digest::Context) -> String {
    hash.finish()
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(feature = "cli")]
fn verify_shards(path: &Path, count: usize) -> Result<()> {
    let size = fs::metadata(shard(path, 0))?.len();
    for id in 0..count {
        ensure!(
            fs::metadata(shard(path, id))?.len() == size,
            "Unequal shard sizes"
        );
    }
    for entry in fs::read_dir(path)? {
        let file = entry?.path();
        if file.extension().is_some_and(|ext| ext == "bin") {
            ensure!(
                file.file_stem()
                    .and_then(|name| name.to_str())
                    .and_then(|name| name.parse::<usize>().ok())
                    .is_some_and(|id| id < count && file == shard(path, id)),
                "Unexpected shard: {}",
                file.display()
            );
        }
    }
    Ok(())
}

#[cfg(feature = "cli")]
pub fn verify(root: &Path, path: &Path, keys: &Path) -> Result<()> {
    let mut shard_count = None;
    let mut systems = 0;
    let mut metadata = 0;
    let mut meshes = 0;
    let mut bytes = 0;
    let library = Library::for_cli(path, keys)?;
    for model in library.models() {
        let (mut reader, index) = open(model, library.credentials(model)?)?;
        if let Some(count) = shard_count {
            ensure!(index.shard_count == count, "Inconsistent shard counts");
        } else {
            verify_shards(path, index.shard_count)?;
            shard_count = Some(index.shard_count);
        }
        let file = root.join(format!("{model}.glb"));
        ensure!(
            source::hash(&file)? == index.source_sha256,
            "Source mismatch: {model}"
        );
        let glb = gltf::Gltf::from_reader(File::open(&file)?)?;
        let originals = source::systems(&glb)?;
        if let Some(span) = index.preview {
            ensure!(
                *reader.read(span)? == crate::preview::png(model, &originals)?,
                "Preview mismatch: {model}"
            );
        }
        ensure!(
            originals.len() == index.systems.len(),
            "System count differs"
        );
        for system in originals {
            let blocks = index.systems.get(&system.name).context("Missing system")?;
            let mut parts = system.geometry.iter().flatten();
            let mut matches = true;
            let scene = read_system(&mut reader, blocks, |data| {
                let mut remaining = &data[..];
                while !remaining.is_empty() {
                    let Some(part) = parts.next() else {
                        matches = false;
                        break;
                    };
                    if !remaining.starts_with(part) {
                        matches = false;
                        break;
                    }
                    remaining = &remaining[part.len()..];
                }
            })?;
            ensure!(
                matches && parts.next().is_none(),
                "Geometry mismatch: {model}/{}",
                system.name
            );
            ensure!(
                serde_json::to_vec(&scene)? == serde_json::to_vec(&system.scene)?,
                "Scene mismatch: {model}/{}",
                system.name
            );
            meshes += scene.meshes.len();
            systems += 1;
        }
        ensure!(
            index.metadata.len() == METADATA.len(),
            "Metadata count differs"
        );
        for name in METADATA {
            let span = index.metadata.get(name).context("Missing metadata")?;
            ensure!(
                *reader.read(*span)? == fs::read(root.join(model).join(name))?,
                "Metadata mismatch: {model}/{name}"
            );
            metadata += 1;
        }
        bytes += reader.bytes;
    }
    println!(
        "verified_models={} systems={systems} meshes={meshes} metadata={metadata} read_bytes={bytes}",
        library.models().count()
    );
    Ok(())
}
