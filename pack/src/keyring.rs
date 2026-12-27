use crate::format::{Key, Span, check_name};
use anyhow::{Context, Result, ensure};
use ring::digest;
use std::{
    collections::BTreeMap,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

pub struct Library {
    folder: PathBuf,
    keys: BTreeMap<String, (Key, Span)>,
}

fn fingerprint(bytes: &[u8]) -> String {
    digest::digest(&digest::SHA256, bytes)
        .as_ref()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

impl Library {
    pub fn open(folder: &Path, keys: &Path, expected: &str) -> Result<Self> {
        Self::load(folder, keys, Some(expected))
    }

    fn load(folder: &Path, keys: &Path, expected: Option<&str>) -> Result<Self> {
        ensure!(
            folder.symlink_metadata()?.is_dir() && keys.symlink_metadata()?.is_dir(),
            "Invalid pack directory"
        );
        let path = keys.join("soma.key");
        let metadata = path.symlink_metadata()?;
        ensure!(
            metadata.is_file() && metadata.len() <= 64 * 1024,
            "Invalid key archive"
        );
        let mut data = Zeroizing::new(Vec::with_capacity(metadata.len() as usize));
        File::open(path)?
            .take(64 * 1024 + 1)
            .read_to_end(&mut data)?;
        ensure!(
            data.len() as u64 == metadata.len(),
            "Invalid key archive size"
        );
        if let Some(expected) = expected {
            ensure!(fingerprint(&data) == expected, "Unrecognized key archive");
        }
        let mut archive = tar::Archive::new(&data[..]);
        let mut entries = BTreeMap::new();
        for entry in archive.entries()? {
            let entry = entry?;
            ensure!(
                entry.header().entry_type().is_file() && (33..=256).contains(&entry.size()),
                "Invalid key entry"
            );
            let name = entry
                .path()?
                .to_str()
                .and_then(|s| s.strip_suffix(".key"))
                .context("Invalid key name")?
                .to_owned();
            check_name(&name)?;
            let (key, index) = Key::load(entry)?;
            ensure!(
                index.number == 0 && entries.insert(name, (key, index)).is_none(),
                "Invalid model index"
            );
        }
        ensure!(!entries.is_empty(), "Empty key archive");
        Ok(Self {
            folder: folder.to_owned(),
            keys: entries,
        })
    }

    #[cfg(feature = "cli")]
    pub(crate) fn for_cli(folder: &Path, keys: &Path) -> Result<Self> {
        if keys.join("soma.key").try_exists()? {
            return Self::load(folder, keys, None);
        }
        let mut entries = BTreeMap::new();
        for entry in std::fs::read_dir(keys)? {
            let path = entry?.path();
            if path.extension().is_some_and(|ext| ext == "key")
                && path.symlink_metadata()?.is_file()
            {
                let name = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .context("Invalid key name")?;
                check_name(name)?;
                let (key, index) = Key::load(File::open(&path)?)?;
                ensure!(index.number == 0, "Invalid model index");
                entries.insert(name.to_owned(), (key, index));
            }
        }
        ensure!(!entries.is_empty(), "No model keys found");
        Ok(Self {
            folder: folder.to_owned(),
            keys: entries,
        })
    }

    pub fn models(&self) -> impl Iterator<Item = &str> {
        self.keys.keys().map(String::as_str)
    }

    pub(crate) fn credentials(&self, model: &str) -> Result<(&Path, &Key, Span)> {
        let (key, location) = self.keys.get(model).context("Unknown model")?;
        Ok((&self.folder, key, *location))
    }
}

#[cfg(feature = "cli")]
pub(crate) fn write_archive<'a>(
    path: &Path,
    entries: impl Iterator<Item = (&'a str, &'a Key, Span)>,
) -> Result<String> {
    let mut data = Zeroizing::new(Vec::new());
    let mut archive = tar::Builder::new(&mut *data);
    for (name, key, index) in entries {
        let bytes = key.encode(index)?;
        let mut header = tar::Header::new_ustar();
        header.set_size(bytes.len() as u64);
        header.set_mode(0o600);
        archive.append_data(&mut header, format!("{name}.key"), &bytes[..])?;
    }
    archive.into_inner()?;
    ensure!(data.len() <= 64 * 1024, "Key archive too large");
    let mut output = tempfile::NamedTempFile::new_in(path)?;
    std::io::Write::write_all(&mut output, &data)?;
    output.as_file().sync_all()?;
    output.persist_noclobber(path.join("soma.key"))?;
    Ok(fingerprint(&data))
}
