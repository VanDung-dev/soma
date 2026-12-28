use renderer::{
    AxialFrame, AxialProjection, AxialSurface, Bounds, ImagingTechnique, Scene, SlicePlane,
    TissueKind,
};
use std::{env, fs};

fn main() -> Result<(), String> {
    let args: Vec<_> = env::args().skip(1).collect();
    if args.len() != 3 {
        return Err("Expected model GLB, structure IDs JSON and output PGM paths".into());
    }
    let model = fs::read(&args[0]).map_err(|e| e.to_string())?;
    let ids: Vec<String> = serde_json::from_slice(&fs::read(&args[1]).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let document = renderer::read_glb(&model)?;
    let all_ids: Vec<String> = document
        .nodes()
        .filter_map(|node| node.extras().as_ref())
        .filter_map(|extras| serde_json::from_str::<serde_json::Value>(extras.get()).ok())
        .filter_map(|value| value["source_id"].as_str().map(str::to_owned))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    let scene = Scene::from_gltf(&document, &all_ids)?;
    let mut surfaces = Vec::new();
    let mut bounds: Option<Bounds> = None;
    for id in &ids {
        let mut surface = AxialSurface {
            tone: 0,
            tissue: TissueKind::Vascular,
            triangles: Vec::new(),
            lumen: Vec::new(),
        };
        for part in scene.parts.iter().filter(|part| &part.source_id == id) {
            surface.append_indexed(&part.vertices, &part.indices, 0)?;
            bounds = Some(bounds.map_or(part.bounds, |b| b.union(part.bounds)));
        }
        if surface.triangles.is_empty() {
            return Err(format!("Missing structure {id}"));
        }
        surfaces.push(surface);
    }
    let frame = AxialFrame::for_plane(bounds.ok_or("Empty heart")?, SlicePlane::Coronal);
    let size = 640;
    let image = AxialProjection::new(size, frame, &surfaces).render(
        ImagingTechnique::Angiography,
        &surfaces,
        None,
    );
    let mut output = format!("P5\n{size} {size}\n255\n").into_bytes();
    output.extend_from_slice(image.tones().ok_or("Missing projection")?);
    fs::write(&args[2], output).map_err(|e| e.to_string())
}
