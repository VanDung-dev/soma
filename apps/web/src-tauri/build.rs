use sha2::{Digest, Sha256};
use std::{fs::File, io, path::Path};

fn main() {
    tauri_build::build();

    let key = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../keys/soma.key");
    println!("cargo:rerun-if-changed={}", key.display());
    let mut file = match File::open(key) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            println!("cargo:rustc-env=SOMA_PLASTIC_KEY_FINGERPRINT=");
            return;
        }
        Err(error) => panic!("Cannot open the plastic-pack reference key: {error}"),
    };
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest).expect("Cannot read the plastic-pack reference key");
    println!(
        "cargo:rustc-env=SOMA_PLASTIC_KEY_FINGERPRINT={:x}",
        digest.finalize()
    );
}
