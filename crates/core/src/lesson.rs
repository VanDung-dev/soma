use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};

mod camera;
mod content;
mod display;
mod fields;
mod validate;
pub use camera::{CameraPose, SceneView};
use content::html_content;
pub use content::image_path;
pub use display::{
    QuestionDisplay, SectionDisplay, question_display, section_display, section_mode,
    section_reference,
};
use validate::error;
pub use validate::{ValidationError, questions, scene, validate};
pub mod draft;
pub mod editing;
pub mod progress;

pub const ARCHIVE_LIMIT: usize = 64 * 1024 * 1024;
pub const JSON_LIMIT: usize = 2 * 1024 * 1024;
pub const LESSON_LIMIT: usize = ARCHIVE_LIMIT;
pub const IMAGE_LIMIT: usize = 10 * 1024 * 1024;
pub const IMAGE_COUNT_LIMIT: usize = 128;
pub const IMAGE_FIELDS: [&str; 2] = ["cover", "schoolLogo"];

pub fn parse(json: &str, draft: bool) -> Result<Value, ValidationError> {
    if json.len() > LESSON_LIMIT {
        return Err(error("details", 0, "Lesson data exceeds 64 MiB"));
    }
    let lesson =
        serde_json::from_str(json).map_err(|cause| error("details", 0, cause.to_string()))?;
    validate(&lesson, draft)?;
    Ok(lesson)
}

fn has_scene_ref(step: &Value) -> bool {
    step["sceneRef"].as_str().is_some_and(section_reference)
}

fn has_empty_model_selection(step: &Value) -> bool {
    step["kind"] == "observe" && step["modelIds"].as_array().is_some_and(Vec::is_empty)
}

pub fn validate_targets(
    lesson: &Value,
    ids: &[String],
    members: &HashMap<String, Vec<String>>,
) -> Result<(), ValidationError> {
    let model: HashSet<_> = ids.iter().collect();
    let empty = Vec::new();
    for (index, step) in lesson["steps"].as_array().into_iter().flatten().enumerate() {
        if step["kind"] == "text"
            || step["showModel"] == false
            || has_empty_model_selection(step)
            || has_scene_ref(step)
        {
            continue;
        }
        let target = members
            .get(step["targetId"].as_str().unwrap_or_default())
            .unwrap_or(&empty);
        let scene: Vec<_> = step["visibleIds"]
            .as_array()
            .map(|ids| {
                ids.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_else(|| target.clone());
        let assigned = step
            .get("modelIds")
            .and_then(Value::as_array)
            .map(|models| {
                models
                    .iter()
                    .filter_map(Value::as_str)
                    .flat_map(|id| members.get(id).unwrap_or(&empty))
                    .collect::<HashSet<_>>()
            });
        let available = assigned.as_ref().unwrap_or(&model);
        if target.is_empty()
            || !target.iter().all(|id| available.contains(id))
            || scene.is_empty()
            || !scene.iter().all(|id| available.contains(id))
        {
            return Err(error(
                "scope",
                index + 1,
                format!("Step {}: unavailable structure.", index + 1),
            ));
        }
    }
    Ok(())
}

pub fn preview_issues(
    lesson: &Value,
    ids: &[String],
    members: &HashMap<String, Vec<String>>,
) -> Vec<(String, ValidationError)> {
    let mut section = lesson.clone();
    lesson["steps"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, step)| {
            section["steps"] = serde_json::json!([step]);
            let mut cause = validate(&section, false)
                .and_then(|()| validate_targets(&section, ids, members))
                .err()?;
            if cause.step != 0 {
                cause.step = index + 1;
            }
            Some((step["id"].as_str().unwrap_or_default().to_owned(), cause))
        })
        .collect()
}

pub fn scene_index(lesson: &Value, index: usize) -> Option<usize> {
    let steps = lesson["steps"].as_array()?;
    if steps.get(index).is_some_and(|step| {
        step["showModel"] == false || has_empty_model_selection(step) || has_scene_ref(step)
    }) {
        return None;
    }
    let scene = |(_, step): &(usize, &Value)| {
        step["kind"] != "text" && !has_empty_model_selection(step) && !has_scene_ref(step)
    };
    steps
        .iter()
        .enumerate()
        .take(index.saturating_add(1))
        .rfind(scene)
        .map(|(index, _)| index)
        .or_else(|| steps.iter().enumerate().find(scene).map(|(index, _)| index))
}

pub fn image_paths(lesson: &Value) -> BTreeSet<String> {
    let mut texts = vec![&lesson["title"], &lesson["summary"]];
    for step in lesson["steps"].as_array().into_iter().flatten() {
        texts.extend([&step["title"], &step["instruction"]]);
        for question in step["questions"].as_array().into_iter().flatten() {
            texts.extend([&question["prompt"], &question["explanation"]]);
            for choice in question["choices"].as_array().into_iter().flatten() {
                texts.push(&choice["text"]);
            }
        }
    }
    let mut paths = BTreeSet::new();
    paths.extend(
        IMAGE_FIELDS
            .into_iter()
            .filter_map(|field| lesson[field].as_str().filter(|path| image_path(path)))
            .map(str::to_owned),
    );
    for text in texts {
        for locale in text["html"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            paths.extend(html_content(text[locale].as_str().unwrap_or_default()).into_images());
        }
    }
    paths
}
