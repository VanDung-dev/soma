use super::{CatalogData, Structure, parse_metadata};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelLoadPlan<'a> {
    pub bundle: Option<ModelBundlePlan<'a>>,
    pub requested_count: usize,
    pub loaded_count: usize,
    pub explosion_groups: Vec<&'a [String]>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelBundlePlan<'a> {
    pub path: &'a str,
    pub sha256: &'a str,
    pub metadata_path: String,
    pub root_ids: Vec<&'a str>,
}

#[derive(Deserialize)]
struct ModelBundle<'a> {
    manifest: Manifest,
    #[serde(borrow)]
    metadata: RootMetadata<'a>,
}

type RootMetadata<'a> = HashMap<String, &'a RawValue>;

#[derive(Deserialize)]
struct MetadataFile<'a> {
    #[serde(borrow)]
    metadata: Option<RootMetadata<'a>>,
}

#[derive(Deserialize)]
struct Manifest {
    models: Vec<ManifestModel>,
}

#[derive(Deserialize)]
struct ManifestModel {
    #[serde(default)]
    root_id: Option<String>,
    #[serde(default)]
    file: Option<String>,
    source_ids: Vec<String>,
}

pub struct PreparedModelMetadata {
    ids: Vec<String>,
    parts: Vec<Structure>,
    archive_members: Vec<(String, Vec<String>)>,
}

impl PreparedModelMetadata {
    pub fn archive_members(&self) -> &[(String, Vec<String>)] {
        &self.archive_members
    }

    pub fn geometry_ids(&self) -> (&[String], Vec<&str>) {
        (
            &self.ids,
            self.parts
                .iter()
                .map(|part| part.source_id.as_str())
                .collect(),
        )
    }
}

impl CatalogData {
    pub fn model_metadata_paths(&self) -> Result<Vec<String>, String> {
        let mut seen = HashSet::new();
        let mut paths = Vec::new();
        for (_, model) in self.hierarchy.model_roots() {
            let path = metadata_path(&model.path)?;
            if seen.insert(path.clone()) {
                paths.push(path);
            }
        }
        Ok(paths)
    }

    pub fn ingest_model_metadata_files(
        &mut self,
        files: &HashMap<String, String>,
    ) -> Result<(), String> {
        let files: HashMap<_, _> = files
            .iter()
            .map(|(path, json)| {
                let file: MetadataFile<'_> =
                    serde_json::from_str(json).map_err(|_| "Metadata không hợp lệ")?;
                Ok::<_, &str>((path.as_str(), (json.as_str(), file.metadata)))
            })
            .collect::<Result<_, _>>()?;
        let mut parts = Vec::new();
        for (root, model) in self.hierarchy.model_roots() {
            let path = metadata_path(&model.path)?;
            let (json, metadata) = files
                .get(path.as_str())
                .ok_or("Missing model metadata file")?;
            let json = match metadata {
                Some(metadata) => system_metadata(metadata, root)?,
                None => *json,
            };
            parts.extend(parse_metadata(json, &model.structure_ids)?);
        }
        self.ingest_model_parts(parts);
        Ok(())
    }

    pub fn model_load_plan(
        &self,
        requested: Option<&[String]>,
        loaded: &[String],
    ) -> Result<ModelLoadPlan<'_>, String> {
        let requested_ids =
            requested.map(|ids| ids.iter().map(String::as_str).collect::<HashSet<_>>());
        let loaded_ids: HashSet<_> = loaded.iter().map(String::as_str).collect();
        let mut requested_count = 0;
        let mut loaded_count = 0;
        let mut missing = Vec::new();
        let mut explosion_groups = Vec::new();
        for (id, model) in self.hierarchy.model_roots() {
            let requested = requested_ids.as_ref().is_none_or(|ids| ids.contains(id));
            let loaded = loaded_ids.contains(id);
            if requested {
                requested_count += 1;
                if loaded {
                    loaded_count += 1;
                } else {
                    missing.push((id, model));
                }
            }
            if requested || loaded {
                explosion_groups.push(model.structure_ids.as_slice());
            }
        }
        if requested.is_some_and(|ids| ids.len() != requested_count) {
            return Err("Unknown or duplicate model root".into());
        }
        let bundle = if let Some((_, model)) = missing.first() {
            if missing
                .iter()
                .any(|(_, other)| other.path != model.path || other.sha256 != model.sha256)
            {
                return Err("Model roots must share one bundle".into());
            }
            Some(ModelBundlePlan {
                path: &model.path,
                sha256: &model.sha256,
                metadata_path: metadata_path(&model.path)?,
                root_ids: missing.iter().map(|(id, _)| *id).collect(),
            })
        } else {
            explosion_groups.clear();
            None
        };
        Ok(ModelLoadPlan {
            bundle,
            requested_count,
            loaded_count,
            explosion_groups,
        })
    }

    pub fn prepare_model_metadata(
        &self,
        root_ids: &[String],
        json: &str,
    ) -> Result<PreparedModelMetadata, String> {
        let bundle: ModelBundle<'_> =
            serde_json::from_str(json).map_err(|_| "Invalid model bundle metadata")?;
        let mut parts = Vec::new();
        let mut archive_members = Vec::new();
        for root in root_ids {
            let model = self.hierarchy.model(root)?;
            let parsed = parse_metadata(
                system_metadata(&bundle.metadata, root)?,
                &model.structure_ids,
            )?;
            if model.path.ends_with(".tar.br") {
                let mut matching = bundle
                    .manifest
                    .models
                    .iter()
                    .filter(|entry| entry.root_id.as_ref() == Some(root));
                let entry = matching.next().ok_or("Missing model archive system")?;
                let file = entry
                    .file
                    .as_deref()
                    .filter(|file| {
                        file.ends_with(".glb") && crate::model_archive::is_member_name(file)
                    })
                    .ok_or("Invalid model archive member")?;
                let ids: HashSet<_> = entry.source_ids.iter().map(String::as_str).collect();
                if matching.next().is_some()
                    || ids.len() != entry.source_ids.len()
                    || ids.len() != parsed.len()
                    || parsed
                        .iter()
                        .any(|part| !ids.contains(part.source_id.as_str()))
                {
                    return Err(
                        "Model archive geometry and metadata structure IDs do not match".into(),
                    );
                }
                archive_members.push((file.to_owned(), entry.source_ids.clone()));
            }
            parts.extend(parsed);
        }
        let ids = bundle
            .manifest
            .models
            .into_iter()
            .flat_map(|model| model.source_ids)
            .collect();
        Ok(PreparedModelMetadata {
            ids,
            parts,
            archive_members,
        })
    }

    pub fn ingest_model_metadata(&mut self, prepared: PreparedModelMetadata) {
        self.ingest_model_parts(prepared.parts);
    }
}

fn metadata_path(path: &str) -> Result<String, &'static str> {
    let path = path.strip_suffix(".br").unwrap_or(path);
    let stem = path
        .strip_suffix(".glb")
        .or_else(|| path.strip_suffix(".tar"))
        .ok_or("Invalid model bundle path")?;
    Ok(format!("{stem}.json"))
}

fn system_metadata<'a>(metadata: &RootMetadata<'a>, root: &str) -> Result<&'a str, &'static str> {
    metadata
        .get(root)
        .map(|json| json.get())
        .ok_or("Missing system metadata")
}
