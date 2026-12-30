use crate::pack::{Build, build_with_shards};
use anyhow::{Context, Result};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

#[derive(Serialize)]
struct Manifest<'a> {
    format: u32,
    release: &'a str,
    built_at: u64,
    tool_version: &'a str,
    #[serde(flatten)]
    build: &'a Build,
}

pub fn bundle(
    source: &Path,
    outputs: &Path,
    selected: &[String],
    target: usize,
    shard_count: usize,
) -> Result<PathBuf> {
    fs::create_dir_all(outputs)?;
    let work = tempfile::Builder::new()
        .prefix("pack-")
        .rand_bytes(6)
        .tempdir_in(outputs)?;
    let release = work
        .path()
        .file_name()
        .and_then(|name| name.to_str())
        .context("Invalid release name")?;
    let build = build_with_shards(
        source,
        &work.path().join("pack"),
        &work.path().join("keys"),
        selected,
        target,
        shard_count,
    )?;
    let manifest = Manifest {
        format: 1,
        release,
        built_at: SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs(),
        tool_version: env!("CARGO_PKG_VERSION"),
        build: &build,
    };
    let output = outputs.join(format!("{release}.zip"));
    write_zip(work.path(), &manifest, &output)?;
    Ok(output)
}

fn write_zip(folder: &Path, manifest: &Manifest, output: &Path) -> Result<()> {
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .unix_permissions(0o600);
    let mut zip = ZipWriter::new(tempfile::NamedTempFile::new_in(folder)?);
    zip.start_file("build.json", options)?;
    zip.write_all(&serde_json::to_vec_pretty(manifest)?)?;
    let shards = (0..manifest.build.shards).map(|id| format!("pack/{id:02}.bin"));
    for name in std::iter::once("keys/soma.key".to_owned()).chain(shards) {
        let mut file = File::open(folder.join(&name))?;
        let large = file.metadata()?.len() >= u64::from(u32::MAX);
        zip.start_file(name, options.large_file(large))?;
        io::copy(&mut file, &mut zip)?;
    }
    let file = zip.finish()?;
    file.as_file().sync_all()?;
    file.persist_noclobber(output)?;
    Ok(())
}

#[cfg(test)]
#[path = "../tests/unit/bundle.rs"]
mod tests;
