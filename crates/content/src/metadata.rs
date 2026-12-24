use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Deserialize, Serialize)]
pub struct Structure {
    pub source_id: String,
    pub source_name: String,
    pub source_object: String,
    pub latin: String,
    pub laterality: String,
    pub collections: Vec<String>,
    #[serde(flatten)]
    pub extra: HashMap<String, serde_json::Value>,
}

#[derive(Deserialize)]
struct Metadata {
    structures: Vec<Structure>,
}

pub fn parse_metadata(json: &str, expected: &[String]) -> Result<Vec<Structure>, String> {
    let metadata: Metadata = serde_json::from_str(json).map_err(|_| "Metadata không hợp lệ")?;
    let ids: HashSet<_> = metadata
        .structures
        .iter()
        .map(|part| &part.source_id)
        .collect();
    if metadata.structures.is_empty()
        || ids.len() != metadata.structures.len()
        || metadata.structures.iter().any(|part| {
            part.source_id.is_empty()
                || part.source_name.is_empty()
                || !["", "left", "right"].contains(&part.laterality.as_str())
        })
    {
        return Err("Metadata không hợp lệ".into());
    }
    let expected_ids: HashSet<_> = expected.iter().collect();
    if expected_ids.len() != expected.len() || ids != expected_ids {
        return Err("Metadata không khớp catalog".into());
    }
    Ok(metadata.structures)
}
