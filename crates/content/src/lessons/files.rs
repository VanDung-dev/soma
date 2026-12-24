use catalog::lesson;
use serde_json::Value;
use std::collections::HashSet;

pub(super) fn validate_resources(lesson: &Value, paths: &HashSet<String>) -> Result<(), String> {
    for path in lesson::image_paths(lesson) {
        if !paths.contains(&path) {
            return Err(format!("Missing lesson image: {path}"));
        }
    }
    Ok(())
}

pub const LESSON_EXTENSION: &str = "somalesson";
pub const QUIZ_EXTENSION: &str = "somaquiz";

pub(super) fn file_extension(lesson: &Value) -> &'static str {
    if lesson["kind"] == "quiz" {
        QUIZ_EXTENSION
    } else {
        LESSON_EXTENSION
    }
}

pub fn filename(lesson: &Value, language: &str) -> String {
    let primary = if language == "en" { "en" } else { "vi" };
    let secondary = if primary == "vi" { "en" } else { "vi" };
    let title = [primary, secondary]
        .into_iter()
        .filter_map(|locale| lesson["title"][locale].as_str())
        .map(str::trim)
        .find(|value| !value.is_empty())
        .unwrap_or(match (file_extension(lesson), primary) {
            (QUIZ_EXTENSION, "vi") => "Bộ đề chưa đặt tên",
            (QUIZ_EXTENSION, _) => "Untitled quiz",
            (_, "vi") => "Bài học chưa đặt tên",
            _ => "Untitled lesson",
        });
    let mut name = String::new();
    for ch in title.chars() {
        let ch = if ch.is_control()
            || "<>:\"/\\|?*".contains(ch)
            || matches!(ch, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        {
            '-'
        } else {
            ch
        };
        if name.len() + ch.len_utf8() > 180 {
            break;
        }
        name.push(ch);
    }
    let mut name = name.trim_matches([' ', '.']).to_owned();
    if name.is_empty() {
        name = if file_extension(lesson) == QUIZ_EXTENSION {
            "Quiz"
        } else {
            "Lesson"
        }
        .into();
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|n| n.len() == 1 && matches!(n.as_bytes()[0], b'1'..=b'9'))
        })
    {
        name.insert(0, '_');
    }
    format!("{name}.{}", file_extension(lesson))
}
