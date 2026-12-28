use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::LazyLock};

#[derive(Clone, Deserialize, Serialize)]
pub struct Names {
    pub vi: String,
    pub en: String,
}

#[derive(Deserialize)]
struct Terminology {
    terms: HashMap<String, Names>,
}

#[derive(Deserialize)]
struct References {
    articles: HashMap<String, serde_json::Value>,
}

static REFERENCES: LazyLock<Result<References, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../content/wikipedia-references.json"))
        .map_err(|e| format!("References: {e}"))
});

#[derive(Deserialize, Serialize)]
pub struct OpenStaxReference {
    #[serde(skip_serializing)]
    sources: Vec<String>,
    pub url: String,
    pub names: Names,
}

static OPENSTAX: LazyLock<Result<Vec<OpenStaxReference>, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../content/openstax-references.json"))
        .map_err(|e| format!("OpenStax references: {e}"))
});

pub fn reference(source: &str) -> Result<Option<&'static serde_json::Value>, String> {
    Ok(REFERENCES
        .as_ref()
        .map_err(Clone::clone)?
        .articles
        .get(source))
}

static TERMS: LazyLock<Result<Terminology, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../content/anatomy-terminology.json"))
        .map_err(|e| format!("Terminology: {e}"))
});

pub fn names(source: &str) -> Names {
    TERMS
        .as_ref()
        .ok()
        .and_then(|terms| terms.terms.get(source))
        .cloned()
        .unwrap_or_else(|| Names {
            vi: source.into(),
            en: source.into(),
        })
}

pub(crate) fn structure_names(source: &str, laterality: &str) -> Names {
    let mut result = names(source);
    let side = match laterality {
        "left" => Some(("trái", "left")),
        "right" => Some(("phải", "right")),
        _ => None,
    };
    if let Some((vi, en)) = side {
        result.vi += &format!(" · {vi}");
        result.en += &format!(" · {en}");
    }
    result
}

pub(crate) fn target_names(source: &str, title: &str) -> Names {
    let mut result = names(source);
    if title != source {
        result.vi = title.into();
    }
    result
}

pub(crate) fn validate_sources() -> Result<(), String> {
    TERMS.as_ref().map_err(Clone::clone)?;
    OPENSTAX.as_ref().map_err(Clone::clone)?;
    Ok(())
}

pub(crate) fn openstax_reference(sources: &[&str]) -> Option<&'static OpenStaxReference> {
    OPENSTAX.as_ref().ok()?.iter().find(|reference| {
        reference
            .sources
            .iter()
            .any(|source| sources.contains(&source.as_str()))
    })
}
