use std::{
    collections::HashSet,
    io::{self, Read},
};

const MAX_EXPANDED_BYTES: u64 = 256 * 1024 * 1024;
const METADATA: &str = "z-anatomy.json";
const SYSTEM_COUNT: usize = 9;
pub const MEMBER_COUNT: usize = SYSTEM_COUNT + 1;

pub fn is_member_name(name: &str) -> bool {
    name == METADATA
        || name.strip_suffix(".glb").is_some_and(|stem| {
            !stem.is_empty()
                && stem
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
        })
}

pub fn unpack(
    input: impl Read,
    mut write_member: impl FnMut(&str, &mut dyn Read) -> io::Result<()>,
) -> io::Result<()> {
    let invalid = || io::Error::new(io::ErrorKind::InvalidData, "Invalid Z-Anatomy archive");
    let decoded = brotli::Decompressor::new(input, 32 * 1024).take(MAX_EXPANDED_BYTES + 1);
    let mut archive = tar::Archive::new(decoded);
    let mut names = HashSet::new();
    for entry in archive.entries()?.raw(true) {
        let mut entry = entry?;
        let path = entry.path_bytes();
        let name = std::str::from_utf8(&path)
            .ok()
            .and_then(|path| path.strip_prefix("z-anatomy/"))
            .filter(|name| is_member_name(name))
            .ok_or_else(invalid)?
            .to_owned();
        if !entry.header().entry_type().is_file()
            || entry.size() == 0
            || entry.size() > MAX_EXPANDED_BYTES
            || names.len() >= MEMBER_COUNT
            || !names.insert(name.clone())
        {
            return Err(invalid());
        }
        let size = entry.size();
        let mut bytes = (&mut entry).take(size);
        write_member(&name, &mut bytes)?;
        if bytes.limit() != 0 {
            return Err(invalid());
        }
    }
    let mut decoded = archive.into_inner();
    io::copy(&mut decoded, &mut io::sink())?;
    if decoded.limit() == 0 || names.len() != MEMBER_COUNT || !names.contains(METADATA) {
        return Err(invalid());
    }
    Ok(())
}
