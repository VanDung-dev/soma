use super::PlasticModel;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlasticScan<'a> {
    source_ids: Vec<&'a str>,
    tissues: Tissues<'a>,
}

#[derive(Default, Serialize)]
struct Tissues<'a> {
    bone: Vec<&'a str>,
    vascular: Vec<&'a str>,
    lung: Vec<&'a str>,
    fluid: Vec<&'a str>,
}

impl PlasticModel {
    pub fn radiology(&self) -> Result<PlasticScan<'_>, String> {
        if self.layers.show_layers() {
            return Err("Radiology requires a whole-body model".into());
        }
        let mut source_ids = Vec::with_capacity(self.layers.objects.len());
        let mut tissues = Tissues::default();
        for object in &self.layers.objects {
            let id = object.object_id.as_str();
            source_ids.push(id);
            let system = object
                .layers
                .first()
                .and_then(|&index| self.layers.layers.get(index))
                .ok_or("Invalid plastic layer index")?;
            match system.system.as_str() {
                "Skeletal" => tissues.bone.push(id),
                "Arterial" | "Venous" => tissues.vascular.push(id),
                "Respiratory"
                    if object.full_name.contains("Lobe of ")
                        && object.full_name.ends_with(" Lung") =>
                {
                    tissues.lung.push(id);
                }
                "Nervous"
                    if object.full_name.starts_with("Central Canal of Spinal Cord")
                        || object.full_name.starts_with("Aqueduct of Midbrain")
                        || object.full_name.starts_with("Third Ventricle")
                        || object.full_name.starts_with("Fourth Ventricle")
                        || (object.full_name.contains("Lateral Ventricle")
                            && !object.full_name.starts_with("Choroid Plexus")) =>
                {
                    tissues.fluid.push(id);
                }
                _ => {}
            }
        }
        Ok(PlasticScan {
            source_ids,
            tissues,
        })
    }
}
