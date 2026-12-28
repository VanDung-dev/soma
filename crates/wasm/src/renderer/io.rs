use ::renderer::{Camera, PackedScene, Scene, glb_bytes};
use js_sys::{Float32Array, Function, Uint8Array, Uint16Array, Uint32Array};
use std::borrow::Cow;
use wasm_bindgen::prelude::*;

use super::util::js_error;

pub(crate) fn prepared_buffers(
    prepared: js_sys::Array,
) -> Result<(PackedScene, Float32Array, Uint32Array, Option<Uint16Array>), JsValue> {
    if !matches!(prepared.length(), 3 | 4)
        || !prepared.get(0).is_instance_of::<Float32Array>()
        || !prepared.get(1).is_instance_of::<Uint32Array>()
    {
        return Err(js_error("Invalid prepared geometry buffers"));
    }
    let descriptor = prepared
        .get(2)
        .as_string()
        .ok_or_else(|| js_error("Missing scene descriptor"))?;
    let packed: PackedScene = serde_json::from_str(&descriptor).map_err(js_error)?;
    let vertices: Float32Array = prepared.get(0).unchecked_into();
    let indices: Uint32Array = prepared.get(1).unchecked_into();
    packed
        .validate(vertices.length() as usize, indices.length() as usize)
        .map_err(js_error)?;
    let colors = if prepared.length() == 4 {
        let colors = prepared
            .get(3)
            .dyn_into::<Uint16Array>()
            .map_err(|_| js_error("Invalid vertex colors"))?;
        if colors.length() as usize != packed.vertex_count * 4 {
            return Err(js_error("Vertex color count differs"));
        }
        Some(colors)
    } else {
        None
    };
    Ok((packed, vertices, indices, colors))
}

pub(crate) fn load_packages(packages: js_sys::Array, ids_json: &str) -> Result<Scene, JsValue> {
    let ids: Vec<Vec<String>> = serde_json::from_str(ids_json).map_err(js_error)?;
    if packages.length() as usize != ids.len() {
        return Err(js_error("Package and metadata counts differ"));
    }
    let mut scenes = Vec::new();
    for (package, expected) in packages.iter().zip(ids) {
        let bytes = package
            .dyn_into::<js_sys::Uint8Array>()
            .map_err(|_| js_error("Invalid GLB package"))?;
        scenes.push(Scene::from_glb(&bytes.to_vec(), &expected).map_err(js_error)?);
    }
    Scene::merge(scenes).map_err(js_error)
}

#[wasm_bindgen]
pub fn prepare_packages(
    packages: js_sys::Array,
    ids_json: &str,
    overview: Option<bool>,
) -> Result<js_sys::Array, JsValue> {
    pack(
        load_packages(packages, ids_json)?,
        overview.unwrap_or(false),
    )
}

#[wasm_bindgen]
pub fn prepare_plastic_system(bytes: &[u8]) -> Result<js_sys::Array, JsValue> {
    let (scene, colors) = Scene::from_plastic_system(bytes).map_err(js_error)?;
    let prepared = pack(scene, false)?;
    prepared.push(&Uint16Array::from(colors.as_slice()));
    Ok(prepared)
}

#[wasm_bindgen]
pub fn prepare_model(
    bytes: Uint8Array,
    ids: JsValue,
    selected: JsValue,
    overview: Option<bool>,
    cache_decoded: Option<Function>,
) -> Result<js_sys::Array, JsValue> {
    let expected: Vec<String> = serde_wasm_bindgen::from_value(ids).map_err(js_error)?;
    let selected: Vec<String> = serde_wasm_bindgen::from_value(selected).map_err(js_error)?;
    let glb = glb_bytes(Cow::Owned(bytes.to_vec())).map_err(js_error)?;
    let mut scene = Scene::from_glb(&glb, &expected).map_err(js_error)?;
    scene.subset(&selected).map_err(js_error)?;
    scene.parts.retain(|part| part.active);
    if let Some(save) = cache_decoded {
        let decoded = Uint8Array::from(glb.as_ref());
        let _ = save.call1(&JsValue::UNDEFINED, decoded.as_ref());
    }
    drop(glb);
    pack(
        Scene::merge(vec![scene]).map_err(js_error)?,
        overview.unwrap_or(false),
    )
}

fn pack(scene: Scene, overview: bool) -> Result<js_sys::Array, JsValue> {
    let framing = overview
        .then(|| Camera::new(scene.bounds).overview_framing(&scene.parts))
        .flatten();
    let (mut packed, vertices, indices) = PackedScene::from_scene(scene).map_err(js_error)?;
    packed.overview_framing = framing;
    let result = js_sys::Array::new();
    result.push(&Float32Array::from(vertices.as_slice()));
    result.push(&Uint32Array::from(indices.as_slice()));
    result.push(&JsValue::from_str(
        &serde_json::to_string(&packed).map_err(js_error)?,
    ));
    Ok(result)
}
