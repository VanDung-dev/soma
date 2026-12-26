use semver::Version;
use serde::Deserialize;
use serde_json::Value;
use std::cmp::Ordering;

pub const MANIFEST: &str = "soma-update.json";

#[derive(Deserialize)]
struct Release<'a> {
    tag_name: &'a str,
    prerelease: bool,
    draft: bool,
    assets: Vec<Asset<'a>>,
    body: Option<&'a str>,
}

#[derive(Deserialize)]
struct Asset<'a> {
    name: &'a str,
}

pub struct Candidate {
    pub tag: String,
    pub version: Version,
    pub notes: Option<String>,
}

pub fn localized_notes(notes: Option<&str>, language: &str) -> Option<String> {
    let notes = notes?;
    let mut english = Vec::new();
    let mut vietnamese = Vec::new();
    let mut active_locale = None;
    let mut has_locale_sections = false;

    for line in notes.lines() {
        let marker = line.trim();
        if marker == "<!-- /soma:locale -->" {
            active_locale = None;
            continue;
        }
        if let Some(locale) = marker
            .strip_prefix("<!-- soma:locale ")
            .and_then(|locale| locale.strip_suffix(" -->"))
        {
            active_locale = match locale {
                "en" => Some("en"),
                "vi" => Some("vi"),
                _ => None,
            };
            has_locale_sections |= active_locale.is_some();
            continue;
        }
        match active_locale {
            Some("en") => english.push(line),
            Some("vi") => vietnamese.push(line),
            _ => {}
        }
    }

    if !has_locale_sections {
        return None;
    }
    let english = english.join("\n");
    let vietnamese = vietnamese.join("\n");
    let selected = match language {
        "vi" if !vietnamese.trim().is_empty() => vietnamese,
        _ if !english.trim().is_empty() => english,
        _ => vietnamese,
    };
    (!selected.trim().is_empty()).then(|| selected.trim().to_owned())
}

pub fn latest_release(
    releases: &[Value],
    include_prerelease: bool,
    require_manifest: bool,
) -> Result<Option<Candidate>, serde_json::Error> {
    let mut latest: Option<Candidate> = None;
    for release in releases {
        let release = Release::deserialize(release)?;
        if release.draft
            || (require_manifest && !release.assets.iter().any(|asset| asset.name == MANIFEST))
        {
            continue;
        }
        let Some(version) = release
            .tag_name
            .strip_prefix('v')
            .and_then(|tag| Version::parse(tag).ok())
        else {
            continue;
        };
        if !include_prerelease && (release.prerelease || !version.pre.is_empty()) {
            continue;
        }
        if latest
            .as_ref()
            .is_none_or(|candidate| version.cmp_precedence(&candidate.version).is_gt())
        {
            latest = Some(Candidate {
                tag: release.tag_name.into(),
                version,
                notes: release.body.map(str::to_owned),
            });
        }
    }
    Ok(latest)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Availability {
    Current,
    Ahead,
    Available,
}

pub fn availability(current: &Version, published: &Version) -> Availability {
    match current.cmp_precedence(published) {
        Ordering::Equal => Availability::Current,
        Ordering::Greater => Availability::Ahead,
        Ordering::Less => Availability::Available,
    }
}
