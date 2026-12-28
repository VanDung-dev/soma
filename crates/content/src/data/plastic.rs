use super::{CatalogData, CatalogHierarchy, Structure};
use catalog::{Catalog, Group, StudyTarget};
use serde::{Deserialize, Serialize};
use serde_json::{Value, value::RawValue};
use std::collections::{BTreeMap, HashMap, HashSet};

mod radiology;
pub use radiology::PlasticScan;

#[derive(Deserialize)]
struct ModelInfo {
    model: String,
    systems: Vec<String>,
    metadata: BTreeMap<String, Box<RawValue>>,
}

pub struct PlasticModel {
    layers: PlasticLayers,
    systems: Vec<String>,
    descriptions: HashMap<u64, Description>,
    description_ids: HashMap<String, u64>,
    metadata: BTreeMap<String, Box<RawValue>>,
}

#[derive(Deserialize, Serialize)]
pub struct Description {
    cid: u64,
    language: String,
    sections: Vec<Section>,
}

#[derive(Deserialize, Serialize)]
struct Section {
    name: String,
    text: String,
}

#[derive(Deserialize)]
pub struct PlasticLayers {
    model: String,
    objects: Vec<Object>,
    layers: Vec<Layer>,
}

#[derive(Deserialize)]
struct Object {
    object_id: String,
    full_name: String,
    cid: u64,
    layers: Vec<usize>,
}

#[derive(Deserialize)]
struct Layer {
    system: String,
    system_id: String,
    id: String,
    name: String,
    source: Option<LayerSource>,
}

#[derive(Deserialize)]
struct LayerSource {
    cid: Option<u64>,
}

impl PlasticLayers {
    fn show_layers(&self) -> bool {
        !matches!(self.model.as_str(), "male" | "female")
    }
}

impl PlasticModel {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        let info: ModelInfo = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        let raw_layers = info
            .metadata
            .get("layers.json")
            .ok_or("Missing layers.json")?;
        let layers: PlasticLayers =
            serde_json::from_str(raw_layers.get()).map_err(|e| e.to_string())?;
        if layers.model != info.model {
            return Err("Wrong plastic model".into());
        }
        let mut seen = HashSet::new();
        let systems: Vec<_> = layers
            .layers
            .iter()
            .filter(|layer| seen.insert(layer.system.as_str()))
            .map(|layer| layer.system.clone())
            .collect();
        let indexed: HashSet<_> = info.systems.iter().map(String::as_str).collect();
        if systems.is_empty() || seen != indexed || indexed.len() != info.systems.len() {
            return Err("Plastic systems do not match layers".into());
        }
        let raw_descriptions = info
            .metadata
            .get("descriptions.jsonl")
            .ok_or("Missing descriptions.jsonl")?;
        let rows: Vec<Description> =
            serde_json::from_str(raw_descriptions.get()).map_err(|e| e.to_string())?;
        let descriptions = rows.into_iter().map(|row| (row.cid, row)).collect();
        let mut description_ids: HashMap<_, _> = layers
            .objects
            .iter()
            .map(|object| (object.object_id.clone(), object.cid))
            .collect();
        for layer in &layers.layers {
            if let Some(cid) = layer.source.as_ref().and_then(|source| source.cid) {
                description_ids.insert(layer.id.clone(), cid);
            }
        }
        Ok(Self {
            layers,
            systems,
            descriptions,
            description_ids,
            metadata: info.metadata,
        })
    }

    pub fn systems(&self) -> &[String] {
        &self.systems
    }

    pub fn flat_root(&self) -> Option<&str> {
        self.layers
            .layers
            .first()
            .filter(|_| self.layers.show_layers())
            .map(|layer| layer.id.as_str())
    }

    pub fn catalog(&self, system: &str) -> Result<CatalogData, String> {
        CatalogData::from_plastic(&self.layers, system)
    }

    pub fn description(&self, id: &str) -> Option<&Description> {
        self.descriptions.get(self.description_ids.get(id)?)
    }

    pub fn files(&self) -> Vec<String> {
        self.metadata.keys().cloned().collect()
    }

    pub fn metadata_text(&self, file: &str) -> Result<String, String> {
        let value = self
            .metadata
            .get(file)
            .ok_or("Unknown plastic metadata file")?;
        if file.ends_with(".jsonl") {
            let rows: Vec<&RawValue> =
                serde_json::from_str(value.get()).map_err(|e| e.to_string())?;
            return Ok(rows
                .iter()
                .map(|row| row.get())
                .collect::<Vec<_>>()
                .join("\n"));
        }
        let document: Value = serde_json::from_str(value.get()).map_err(|e| e.to_string())?;
        serde_json::to_string_pretty(&document).map_err(|e| e.to_string())
    }
}

fn target(id: &str, name: &str, group: &str, parent_id: Option<String>) -> StudyTarget {
    StudyTarget {
        id: id.into(),
        title: name.into(),
        source_name: name.into(),
        group_id: group.into(),
        parent_id,
        structure_ids: Vec::new(),
        model: None,
    }
}

impl CatalogData {
    pub fn from_plastic(data: &PlasticLayers, system: &str) -> Result<Self, String> {
        let show_layers = data.show_layers();
        let mut catalog = Catalog {
            schema_version: 1,
            groups: Vec::new(),
            targets: Vec::new(),
        };
        let mut roots = HashMap::new();
        let mut layer_targets = Vec::new();
        let mut ids = HashSet::new();
        for layer in &data.layers {
            if !system.is_empty() && layer.system != system {
                layer_targets.push(None);
                continue;
            }
            let group = &layer.system_id;
            if layer.id.is_empty()
                || layer.name.is_empty()
                || group.is_empty()
                || layer.system.is_empty()
                || !ids.insert(layer.id.as_str())
                || (!roots.contains_key(group) && !ids.insert(group.as_str()))
            {
                return Err("Invalid plastic layer".into());
            }
            let root = *roots.entry(group).or_insert_with(|| {
                catalog.groups.push(Group {
                    id: group.clone(),
                    title: layer.system.clone(),
                });
                let index = catalog.targets.len();
                catalog
                    .targets
                    .push(target(group, &layer.system, group, None));
                index
            });
            if catalog.targets[root].source_name != layer.system {
                return Err("Inconsistent plastic system".into());
            }
            let folder = show_layers.then(|| {
                let index = catalog.targets.len();
                catalog
                    .targets
                    .push(target(&layer.id, &layer.name, group, Some(group.clone())));
                index
            });
            layer_targets.push(Some((root, folder)));
        }
        let mut parts = Vec::new();
        let mut objects = HashSet::new();
        for object in &data.objects {
            let primary = *object.layers.first().ok_or("Missing plastic layer")?;
            let Some((primary_root, _)) = *layer_targets
                .get(primary)
                .ok_or("Invalid plastic layer index")?
            else {
                continue;
            };
            if object.object_id.is_empty()
                || object.full_name.is_empty()
                || !objects.insert(object.object_id.clone())
                || ids.contains(object.object_id.as_str())
            {
                return Err("Invalid plastic object".into());
            }
            let mut collections = Vec::new();
            let mut systems = HashSet::new();
            let mut layers = HashSet::new();
            for &index in &object.layers {
                let Some((root, folder)) = *layer_targets
                    .get(index)
                    .ok_or("Invalid plastic layer index")?
                else {
                    continue;
                };
                if !layers.insert(index) {
                    return Err("Duplicate plastic layer membership".into());
                }
                if systems.insert(root) {
                    collections.push(catalog.targets[root].source_name.clone());
                    if show_layers || root == primary_root {
                        catalog.targets[root]
                            .structure_ids
                            .push(object.object_id.clone());
                    }
                }
                if let Some(folder) = folder {
                    catalog.targets[folder]
                        .structure_ids
                        .push(object.object_id.clone());
                }
            }
            parts.push(Structure {
                source_id: object.object_id.clone(),
                source_name: object.full_name.clone(),
                source_object: String::new(),
                latin: String::new(),
                laterality: String::new(),
                collections,
                extra: HashMap::new(),
            });
        }
        if parts.is_empty() {
            return Err("Empty plastic model".into());
        }
        let mut result = Self::new(CatalogHierarchy::from_layers(catalog));
        result.ingest_model_parts(parts);
        Ok(result)
    }

    pub fn plastic_explosion_groups(&self) -> Vec<Vec<String>> {
        let mut assigned = HashSet::new();
        self.roots()
            .iter()
            .map(|root| {
                self.members(root.id)
                    .unwrap_or_default()
                    .iter()
                    .filter(|id| assigned.insert(id.as_str()))
                    .cloned()
                    .collect()
            })
            .collect()
    }
}
