use super::*;

const SEALED: &[u8] = include_bytes!("server.sealed");
const EXPIRES: u64 = 2_000_000_000;

fn open(sealed: &[u8], token: &str, release: &str, now: u64) -> Result<Sealed> {
    unseal(Path::new("pack"), sealed, token, release, now)
}

#[test]
fn a_key_sealed_by_the_server_opens_only_for_its_session_release_and_lease() {
    let sealed = open(SEALED, "TOKEN-ONE", "pack-a1B2c3", EXPIRES - 1).unwrap();
    assert_eq!(sealed.expires_at, EXPIRES);
    assert_eq!(sealed.library.models().collect::<Vec<_>>(), ["male"]);

    assert!(open(SEALED, "TOKEN-TWO", "pack-a1B2c3", 0).is_err());
    assert!(open(SEALED, "TOKEN-ONE", "pack-other", 0).is_err());
    assert!(open(SEALED, "TOKEN-ONE", "pack-a1B2c3", EXPIRES).is_err());

    let digit = String::from_utf8_lossy(&SEALED[..SEALED.len().min(80)])
        .find("2000000000")
        .unwrap();
    let mut altered = SEALED.to_vec();
    altered[digit] = b'9';
    assert!(open(&altered, "TOKEN-ONE", "pack-a1B2c3", 0).is_err());
    assert!(open(b"{}\nshort", "TOKEN-ONE", "pack-a1B2c3", 0).is_err());
}
