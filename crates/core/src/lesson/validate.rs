use super::camera::SceneView;
use super::content::{Localized, image_path};
use super::display::{
    authored_question, effective_section_mode, filled_choice_ids, question_answer_ids,
    section_reference, valid_answer_count,
};
use super::fields::{Object, present, read, unique};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize)]
pub struct ValidationError {
    pub reason: &'static str,
    pub step: usize,
    pub message: String,
}

impl std::fmt::Display for ValidationError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

pub(super) fn error(
    reason: &'static str,
    step: usize,
    message: impl Into<String>,
) -> ValidationError {
    ValidationError {
        reason,
        step,
        message: message.into(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Details<'a> {
    id: &'a str,
    version: u64,
    #[serde(default, deserialize_with = "present")]
    created_at: Option<u64>,
    #[serde(default, deserialize_with = "present")]
    updated_at: Option<u64>,
    #[serde(borrow)]
    title: Object<Localized<'a>>,
    #[serde(borrow, rename = "summary")]
    _summary: Object<Localized<'a>>,
    #[serde(default, deserialize_with = "present", rename = "author")]
    _author: Option<&'a str>,
    #[serde(default, deserialize_with = "present", rename = "schoolName")]
    _school_name: Option<&'a str>,
    #[serde(default, deserialize_with = "present")]
    cover: Option<&'a str>,
    #[serde(default, deserialize_with = "present")]
    school_logo: Option<&'a str>,
    #[serde(default, deserialize_with = "present")]
    school_logo_crop: Option<Object<Crop>>,
    model_id: &'a str,
    #[serde(borrow, default, deserialize_with = "unique")]
    model_ids: Option<Vec<&'a str>>,
    #[serde(
        borrow,
        default,
        deserialize_with = "unique",
        rename = "preloadModelIds"
    )]
    _preload_model_ids: Option<Vec<&'a str>>,
    #[serde(borrow, default, deserialize_with = "present")]
    scene: Option<Object<Scene<'a>>>,
    #[serde(default, deserialize_with = "present")]
    scene_ref: Option<&'a str>,
}

#[derive(Deserialize)]
struct Crop {
    zoom: f64,
    #[serde(rename = "x")]
    _x: f64,
    #[serde(rename = "y")]
    _y: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scene<'a> {
    target_id: &'a str,
    #[serde(borrow, default, deserialize_with = "unique")]
    model_ids: Option<Vec<&'a str>>,
    #[serde(borrow, default, deserialize_with = "unique", rename = "visibleIds")]
    _visible_ids: Option<Vec<&'a str>>,
    #[serde(default, deserialize_with = "present")]
    view: Option<SceneView>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Step<'a> {
    id: &'a str,
    kind: &'a str,
    #[serde(borrow)]
    title: Object<Localized<'a>>,
    #[serde(borrow)]
    instruction: Object<Localized<'a>>,
    #[serde(default, deserialize_with = "present")]
    mode: Option<&'a str>,
    #[serde(default, deserialize_with = "present")]
    show_model: Option<bool>,
    #[serde(default, deserialize_with = "present", rename = "singleQuestion")]
    _single_question: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    scene_ref: Option<&'a str>,
    #[serde(default, deserialize_with = "present")]
    question_ref: Option<&'a str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StepTags<'a> {
    #[serde(borrow, default, deserialize_with = "present")]
    model_tags: Option<Vec<Object<ModelTag<'a>>>>,
    #[serde(borrow, default, deserialize_with = "unique")]
    label_ids: Option<Vec<&'a str>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelTag<'a> {
    structure_id: &'a str,
    #[serde(borrow)]
    text: Object<Localized<'a>>,
    #[serde(default, deserialize_with = "present")]
    position: Option<Object<Position>>,
}

#[derive(Deserialize)]
struct Position {
    x: f64,
    y: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Question<'a> {
    id: &'a str,
    #[serde(borrow)]
    prompt: Object<Localized<'a>>,
    #[serde(borrow, rename = "explanation")]
    _explanation: Object<Localized<'a>>,
    #[serde(borrow)]
    choices: Vec<Object<Choice<'a>>>,
    #[serde(default, deserialize_with = "present")]
    answer_id: Option<&'a str>,
    #[serde(borrow, default, deserialize_with = "unique")]
    answer_ids: Option<Vec<&'a str>>,
    #[serde(default, deserialize_with = "present")]
    view: Option<SceneView>,
    #[serde(borrow, default, deserialize_with = "present")]
    notes: Option<Vec<Object<ModelTag<'a>>>>,
    #[serde(default, deserialize_with = "present", rename = "notesAfterCheck")]
    _notes_after_check: Option<bool>,
}

#[derive(Deserialize)]
struct Choice<'a> {
    id: &'a str,
    #[serde(borrow, rename = "text")]
    _text: Object<Localized<'a>>,
}

fn slug(text: &str) -> bool {
    text.split('-').all(|part| {
        !part.is_empty()
            && part
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    })
}

fn valid_view(view: &Option<SceneView>) -> bool {
    view.as_ref().is_none_or(|view| view.validate().is_ok())
}

pub fn scene(value: &Value) -> bool {
    read::<Scene>(value).is_some_and(|scene| valid_view(&scene.view))
}

fn valid_tags(tags: &Option<Vec<Object<ModelTag>>>) -> bool {
    let mut anchors = HashSet::new();
    tags.iter().flatten().all(|Object(tag)| {
        !tag.structure_id.trim().is_empty()
            && anchors.insert(tag.structure_id)
            && tag.text.0.html.is_none()
            && tag.position.as_ref().is_none_or(|Object(position)| {
                [position.x, position.y]
                    .iter()
                    .all(|axis| (0.0..=1.0).contains(axis))
            })
    })
}

impl Question<'_> {
    fn is_valid(&self) -> bool {
        let mut choices = HashSet::new();
        slug(self.id)
            && valid_view(&self.view)
            && valid_tags(&self.notes)
            && self
                .choices
                .iter()
                .all(|Object(choice)| !choice.id.is_empty() && choices.insert(choice.id))
            && match (&self.answer_ids, self.answer_id) {
                (Some(answers), None) => {
                    choices.len() >= 3
                        && answers.len() >= 2
                        && answers.iter().all(|id| choices.contains(id))
                }
                (None, Some(_)) => true,
                _ => false,
            }
    }
}

fn answerable(question: &Value) -> bool {
    let filled: HashSet<_> = filled_choice_ids(question).collect();
    let answers = question_answer_ids(question).filter(|id| filled.contains(id));
    valid_answer_count(filled.len(), answers.count())
}

pub fn questions(value: &Value, required: bool) -> bool {
    let Some(questions) = value.as_array() else {
        return false;
    };
    let mut ids = HashSet::new();
    let mut has_question = false;
    questions.iter().all(|value| {
        let required = required && authored_question(value);
        has_question |= required;
        read::<Question>(value).is_some_and(|question| {
            question.is_valid()
                && ids.insert(question.id)
                && (!required || question.prompt.0.is_filled() && answerable(value))
        })
    }) && (!required || has_question)
}

impl Details<'_> {
    fn is_valid(&self, draft: bool) -> bool {
        slug(self.id)
            && (1..=9_007_199_254_740_991).contains(&self.version)
            && [self.created_at, self.updated_at]
                .into_iter()
                .flatten()
                .all(|time| time <= 8_640_000_000_000_000)
            && (draft || self.title.0.is_filled())
            && [self.cover, self.school_logo]
                .into_iter()
                .flatten()
                .all(image_path)
            && self
                .school_logo_crop
                .as_ref()
                .is_none_or(|Object(crop)| (1.0..=3.0).contains(&crop.zoom))
            && self
                .scene
                .as_ref()
                .is_none_or(|Object(scene)| valid_view(&scene.view))
            && self.scene_ref.is_none_or(section_reference)
    }

    fn has_models(&self) -> bool {
        !self.model_id.is_empty() || self.model_ids.as_ref().is_some_and(|ids| !ids.is_empty())
    }
}

impl Step<'_> {
    fn is_valid(&self, draft: bool, mode: &str) -> bool {
        slug(self.id)
            && matches!(self.kind, "text" | "observe")
            && (draft || self.title.0.is_filled())
            && (draft || mode == "questions" || self.instruction.0.is_filled())
            && self
                .mode
                .is_none_or(|mode| matches!(mode, "content" | "questions"))
            && self.scene_ref.is_none_or(section_reference)
            && self.question_ref.is_none_or(section_reference)
    }

    fn has_target(&self, value: &Value, draft: bool, details: &Details) -> bool {
        self.kind == "text"
            || read::<Scene>(value).is_some_and(|scene| {
                valid_view(&scene.view)
                    && (draft
                        || self.scene_ref.is_some()
                        || self.show_model == Some(false)
                        || match &scene.model_ids {
                            Some(ids) => ids.is_empty() || !scene.target_id.is_empty(),
                            None => !scene.target_id.is_empty() && details.has_models(),
                        })
            })
    }
}

fn step_tags(value: &Value) -> bool {
    read::<StepTags>(value).is_some_and(|tags| {
        valid_tags(&tags.model_tags) && !tags.label_ids.iter().flatten().any(|id| id.is_empty())
    })
}

pub fn validate(lesson: &Value, draft: bool) -> Result<(), ValidationError> {
    let details = read::<Details>(lesson).filter(|details| details.is_valid(draft));
    let steps = lesson["steps"]
        .as_array()
        .filter(|steps| draft || !steps.is_empty());
    let (Some(details), Some(steps)) = (details, steps) else {
        return Err(error(
            "details",
            0,
            "A lesson needs a title and at least one step.",
        ));
    };
    let mut ids = HashSet::new();
    for (index, value) in steps.iter().enumerate() {
        let number = index + 1;
        let mode = effective_section_mode(value);
        let Some(step) =
            read::<Step>(value).filter(|step| step.is_valid(draft, mode) && ids.insert(step.id))
        else {
            return Err(error(
                "stepText",
                number,
                format!("Step {number} needs a title and instructions."),
            ));
        };
        let requires_questions = !draft && mode == "questions";
        let has_questions = match value.get("questions") {
            Some(value) => questions(value, requires_questions),
            None => !requires_questions || step.question_ref.is_some(),
        };
        if !has_questions {
            return Err(error(
                "choices",
                number,
                format!("Step {number} needs complete questions, choices and correct answers."),
            ));
        }
        if !step_tags(value) || !step.has_target(value, draft, &details) {
            return Err(error(
                "target",
                number,
                format!("Step {number} needs a model and a structure."),
            ));
        }
    }
    Ok(())
}
