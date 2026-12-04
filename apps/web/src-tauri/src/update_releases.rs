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
    NoRelease,
    Current,
    Ahead,
    Available,
}

pub fn availability(current: &Version, published: Option<&Version>) -> Availability {
    match published.map(|version| current.cmp_precedence(version)) {
        None => Availability::NoRelease,
        Some(Ordering::Equal) => Availability::Current,
        Some(Ordering::Greater) => Availability::Ahead,
        Some(Ordering::Less) => Availability::Available,
    }
}
