use super::PlasticModel;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub(super) enum Tissue {
    Bone,
    Vascular,
    BloodWall,
    Lung,
    Fluid,
    Membrane,
    Fat,
    Skin,
    Arachnoid,
    Airway,
    Dura,
    Bronchus,
    Brain,
    Organ,
}

impl Tissue {
    const ALL: [Self; 14] = [
        Self::Bone,
        Self::Vascular,
        Self::BloodWall,
        Self::Lung,
        Self::Fluid,
        Self::Membrane,
        Self::Fat,
        Self::Skin,
        Self::Arachnoid,
        Self::Airway,
        Self::Dura,
        Self::Bronchus,
        Self::Brain,
        Self::Organ,
    ];

    fn of_system(system: &str) -> Option<Self> {
        match system {
            "Skeletal" => Some(Self::Bone),
            "Arterial" | "Venous" => Some(Self::Vascular),
            "Digestive" | "Urogenital" => Some(Self::Organ),
            _ => None,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlasticScan<'a> {
    source_ids: Vec<&'a str>,
    tissues: BTreeMap<Tissue, Vec<&'a str>>,
    missing: Vec<&'a str>,
}

impl PlasticModel {
    pub fn radiology(&self) -> Result<PlasticScan<'_>, String> {
        if self.layers.show_layers() {
            return Err("Radiology requires a whole-body model".into());
        }
        let named: HashMap<_, _> = self
            .notes
            .tissues
            .iter()
            .flat_map(|(&tissue, names)| names.iter().map(move |name| (name.as_str(), tissue)))
            .collect();
        let mut source_ids = Vec::with_capacity(self.layers.objects.len());
        let mut tissues: BTreeMap<_, Vec<_>> =
            Tissue::ALL.map(|tissue| (tissue, Vec::new())).into();
        let mut found = HashSet::new();
        for object in &self.layers.objects {
            let id = object.object_id.as_str();
            source_ids.push(id);
            let layer = object
                .layers
                .first()
                .and_then(|&index| self.layers.layers.get(index))
                .ok_or("Invalid plastic layer index")?;
            let name = object.name_without_side();
            found.insert(name);
            let tissue = named.get(name).copied();
            if let Some(tissue) = tissue.or_else(|| Tissue::of_system(&layer.system)) {
                tissues.entry(tissue).or_default().push(id);
            }
        }
        let missing = if named.is_empty() {
            vec!["soma.json"]
        } else {
            let mut names: Vec<_> = named
                .into_keys()
                .filter(|name| !found.contains(name))
                .collect();
            names.sort_unstable();
            names
        };
        Ok(PlasticScan {
            source_ids,
            tissues,
            missing,
        })
    }
}
