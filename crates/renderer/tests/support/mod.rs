pub struct ModelFixture {
    pub gltf: gltf::Gltf,
    pub bundle: serde_json::Value,
}

fn archive() -> &'static std::collections::HashMap<String, Vec<u8>> {
    static ARCHIVE: std::sync::OnceLock<std::collections::HashMap<String, Vec<u8>>> =
        std::sync::OnceLock::new();
    ARCHIVE.get_or_init(|| {
        let catalog: serde_json::Value =
            serde_json::from_str(include_str!("../../../../content/catalog.json")).unwrap();
        let archive = catalog["targets"]
            .as_array()
            .unwrap()
            .iter()
            .find_map(|target| target["model"]["path"].as_str())
            .unwrap();
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../apps/web/public")
            .join(archive);
        let mut members = std::collections::HashMap::new();
        content::model_archive::unpack(std::fs::File::open(path).unwrap(), |name, reader| {
            let mut member = Vec::new();
            reader.read_to_end(&mut member)?;
            members.insert(name.to_owned(), member);
            Ok(())
        })
        .unwrap();
        members
    })
}

impl ModelFixture {
    pub fn new() -> Self {
        let gltf = renderer::read_glb(&archive()["skeletal-system.glb"]).unwrap();
        let bundle = serde_json::from_slice(&archive()["z-anatomy.json"]).unwrap();
        Self { gltf, bundle }
    }

    pub fn metadata(&self, name: &str) -> serde_json::Value {
        let model = self.bundle["manifest"]["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|model| model["file"] == format!("{name}.glb"))
            .unwrap();
        self.bundle["metadata"][model["root_id"].as_str().unwrap()].clone()
    }

    pub fn select(&mut self, name: &str) -> Vec<String> {
        let ids: Vec<String> = self.metadata(name)["structures"]
            .as_array()
            .unwrap()
            .iter()
            .map(|part| part["source_id"].as_str().unwrap().to_owned())
            .collect();
        self.gltf = renderer::read_glb(&archive()[&format!("{name}.glb")]).unwrap();
        ids
    }

    pub fn bytes(&self) -> Vec<u8> {
        let mut json = serde_json::to_vec(self.gltf.document.as_json()).unwrap();
        while !json.len().is_multiple_of(4) {
            json.push(b' ');
        }
        let bin = self.gltf.blob.as_ref().unwrap();
        let mut bytes = b"glTF".to_vec();
        bytes.extend_from_slice(&2u32.to_le_bytes());
        bytes.extend_from_slice(&((28 + json.len() + bin.len()) as u32).to_le_bytes());
        bytes.extend_from_slice(&(json.len() as u32).to_le_bytes());
        bytes.extend_from_slice(b"JSON");
        bytes.extend_from_slice(&json);
        bytes.extend_from_slice(&(bin.len() as u32).to_le_bytes());
        bytes.extend_from_slice(b"BIN\0");
        bytes.extend_from_slice(bin);
        bytes
    }
}
