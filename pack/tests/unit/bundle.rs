use super::*;
use std::{collections::BTreeMap, io::Read};

#[test]
fn zip_holds_the_manifest_key_and_every_shard() -> Result<()> {
    let folder = tempfile::tempdir()?;
    fs::create_dir(folder.path().join("pack"))?;
    fs::create_dir(folder.path().join("keys"))?;
    fs::write(folder.path().join("keys/soma.key"), b"key")?;
    fs::write(folder.path().join("pack/00.bin"), b"first")?;
    fs::write(folder.path().join("pack/01.bin"), b"other")?;
    let build = Build {
        shards: 2,
        shard_bytes: 5,
        block_target_bytes: 1024,
        key_sha256: "abc".into(),
        models: BTreeMap::from([("male".into(), "def".into())]),
    };
    let manifest = Manifest {
        format: 1,
        release: "pack-a1B2c3",
        built_at: 1,
        tool_version: "0",
        build: &build,
    };
    let output = folder.path().join("pack-a1B2c3.zip");
    write_zip(folder.path(), &manifest, &output)?;
    assert!(write_zip(folder.path(), &manifest, &output).is_err());

    let mut zip = zip::ZipArchive::new(File::open(&output)?)?;
    let mut read = |name: &str| -> Result<Vec<u8>> {
        let mut bytes = Vec::new();
        zip.by_name(name)?.read_to_end(&mut bytes)?;
        Ok(bytes)
    };
    assert_eq!(read("keys/soma.key")?, b"key");
    assert_eq!(read("pack/00.bin")?, b"first");
    assert_eq!(read("pack/01.bin")?, b"other");
    let json: serde_json::Value = serde_json::from_slice(&read("build.json")?)?;
    assert_eq!(json["release"], "pack-a1B2c3");
    assert_eq!(json["shards"], 2);
    assert_eq!(json["models"]["male"], "def");
    assert_eq!(zip.len(), 4);
    Ok(())
}
