use super::*;

#[test]
fn tampered_blocks_and_wrong_model_are_rejected() -> Result<()> {
    let key = Key::generate()?;
    let data = b"geometry";
    let mut bytes = key.seal("female", 1, data)?;
    let span = Span {
        shard: 0,
        offset: 0,
        size: bytes.len(),
        plain: data.len(),
        number: 1,
    };
    assert_eq!(&*key.open("female", span, bytes.clone())?, data);
    assert!(key.open("male", span, bytes.clone()).is_err());
    assert!(
        Key::generate()?
            .open("female", span, bytes.clone())
            .is_err()
    );
    assert!(
        key.open("female", Span { number: 2, ..span }, bytes.clone())
            .is_err()
    );
    bytes[0] ^= 1;
    assert!(key.open("female", span, bytes).is_err());
    Ok(())
}

#[test]
fn legacy_index_defaults_to_40_shards() -> Result<()> {
    let index: Index = serde_json::from_str(
        r#"{"model":"sample","source_sha256":"","systems":{},"metadata":{}}"#,
    )?;
    assert_eq!(index.shard_count, 40);
    Ok(())
}
