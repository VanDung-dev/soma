use super::{Files, check_image_collection, externalize_lesson_content, externalize_lesson_tables};
use catalog::lesson::{self, ARCHIVE_LIMIT, JSON_LIMIT};
use serde_json::Value;
use std::collections::HashSet;

pub struct DraftFiles {
    pub metadata: String,
    pub tables: Files,
    pub retained: Files,
    pub content: Files,
}

pub fn prepare_draft(
    mut lesson: Value,
    mut previous: Option<Value>,
    images: Vec<(String, usize)>,
) -> Result<DraftFiles, String> {
    let referenced = lesson::image_paths(&lesson);
    let images: Vec<_> = images
        .into_iter()
        .filter(|(path, _)| referenced.contains(path))
        .collect();
    check_image_collection(&images)?;
    let available: HashSet<_> = images.iter().map(|(path, _)| path.as_str()).collect();
    super::validate_resources(&referenced, |path| available.contains(path))?;
    let image_bytes = images.iter().map(|(_, size)| size).sum::<usize>();
    let (tables, retained) = externalize_lesson_tables(&mut lesson, previous.as_mut())?;
    let content = externalize_lesson_content(&mut lesson)?;
    if content
        .values()
        .chain(tables.values())
        .try_fold(image_bytes, |total, bytes| total.checked_add(bytes.len()))
        .is_none_or(|total| total > ARCHIVE_LIMIT - 4 * 1024 * 1024)
    {
        return Err("Lesson resources exceed 60 MiB".into());
    }
    let metadata = serde_json::to_string(&lesson).map_err(|cause| cause.to_string())?;
    if metadata.len() > JSON_LIMIT {
        return Err("Lesson metadata exceeds 2 MiB".into());
    }
    Ok(DraftFiles {
        metadata,
        tables,
        retained,
        content,
    })
}
