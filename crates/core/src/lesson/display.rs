use super::content::{filled, localized_content};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;

pub fn section_reference(reference: &str) -> bool {
    reference.len() == 64
        && reference
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

pub(super) fn has_question_ref(value: &Value) -> bool {
    value["questionRef"].as_str().is_some_and(section_reference)
}

pub(super) fn authored_question(question: &Value) -> bool {
    filled(&question["prompt"])
        || filled(&question["explanation"])
        || question["choices"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|choice| filled(&choice["text"]))
}

fn authored_questions(step: &Value) -> impl Iterator<Item = &Value> {
    step["questions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|question| authored_question(question))
}

pub fn section_mode(step: &Value) -> &'static str {
    if has_question_ref(step) || authored_questions(step).next().is_some() {
        "questions"
    } else {
        "content"
    }
}

pub(super) fn effective_section_mode(step: &Value) -> &str {
    step["mode"].as_str().unwrap_or_else(|| section_mode(step))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionDisplay<'a> {
    instruction_language: Option<&'a str>,
    question_ids: Vec<&'a str>,
}

pub fn section_display<'a>(
    step: &'a Value,
    language: &'a str,
    fallback: bool,
) -> SectionDisplay<'a> {
    let instruction = &step["instruction"];
    let mode = effective_section_mode(step);
    let other_language = if language == "vi" { "en" } else { "vi" };
    let instruction_language = if mode == "questions" {
        None
    } else if localized_content(instruction, language) {
        Some(language)
    } else if fallback && localized_content(instruction, other_language) {
        Some(other_language)
    } else {
        None
    };
    let question_ids = if mode == "content" || has_question_ref(step) {
        Vec::new()
    } else {
        authored_questions(step)
            .filter_map(|question| question["id"].as_str())
            .collect()
    };
    SectionDisplay {
        instruction_language,
        question_ids,
    }
}

fn question_choices(question: &Value) -> impl Iterator<Item = (&str, &Value)> {
    question["choices"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|choice| Some((choice["id"].as_str()?, &choice["text"])))
}

pub(super) fn filled_choice_ids(question: &Value) -> impl Iterator<Item = &str> {
    question_choices(question).filter_map(|(id, text)| filled(text).then_some(id))
}

pub(super) fn question_answer_ids(question: &Value) -> impl Iterator<Item = &str> {
    let answers = question["answerIds"].as_array();
    answers
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .chain(
            question["answerId"]
                .as_str()
                .filter(move |id| answers.is_none() && !id.is_empty()),
        )
}

pub(super) fn valid_answer_count(choices: usize, answers: usize) -> bool {
    choices >= 2 && (answers == 1 || choices >= 3 && answers > 1)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionDisplay<'a> {
    choices: Vec<(&'a str, &'a str)>,
    answer_ids: Vec<&'a str>,
    can_submit: bool,
}

pub fn question_display<'a>(
    question: &'a Value,
    language: &'a str,
    fallback: bool,
) -> QuestionDisplay<'a> {
    let other_language = if language == "vi" { "en" } else { "vi" };
    let choices: Vec<_> = question_choices(question)
        .filter_map(|(id, text)| {
            if localized_content(text, language) {
                Some((id, language))
            } else if fallback && localized_content(text, other_language) {
                Some((id, other_language))
            } else {
                None
            }
        })
        .collect();
    let filled: HashSet<_> = filled_choice_ids(question).collect();
    let answer_ids: Vec<_> = question_answer_ids(question)
        .filter(|id| filled.contains(id))
        .collect();
    let can_submit = valid_answer_count(choices.len(), answer_ids.len())
        && answer_ids
            .iter()
            .all(|id| choices.iter().any(|(choice, _)| choice == id));
    QuestionDisplay {
        choices,
        answer_ids,
        can_submit,
    }
}
