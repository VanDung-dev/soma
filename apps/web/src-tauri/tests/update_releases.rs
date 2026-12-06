#[path = "../src/update_releases.rs"]
mod update_releases;

use semver::Version;
use serde_json::{Value, json};
use update_releases::{Availability, availability, latest_release};

fn release(tag: &str, prerelease: bool, draft: bool, manifest: bool) -> Value {
    json!({
        "tag_name": tag,
        "prerelease": prerelease,
        "draft": draft,
        "assets": if manifest { vec![json!({ "name": "soma-update.json" })] } else { vec![] },
        "body": "Release notes",
    })
}

#[test]
fn stable_channel_skips_prereleases_drafts_and_legacy_installers() {
    let releases = vec![
        release("v0.4.0", false, true, true),
        release("v0.3.0-dev.2", true, false, true),
        release("v0.3.0-dev.1", false, false, true),
        release("v0.2.1", false, false, false),
        release("v0.2.0", false, false, true),
        release("future", false, false, true),
    ];
    let selected = latest_release(&releases, false, true).unwrap().unwrap();
    assert_eq!(selected.tag, "v0.2.0");
    assert_eq!(selected.version, Version::parse("0.2.0").unwrap());
    assert_eq!(selected.notes.as_deref(), Some("Release notes"));
    let published = latest_release(&releases, false, false).unwrap().unwrap();
    assert_eq!(published.tag, "v0.2.1");
}

#[test]
fn preview_channel_selects_highest_semver_across_both_channels() {
    let mut releases = vec![
        release("v0.2.0-dev.10", true, false, true),
        release("v0.2.0-dev.2", true, false, true),
        release("v0.1.0", false, false, true),
    ];
    let selected = latest_release(&releases, true, true).unwrap().unwrap();
    assert_eq!(selected.tag, "v0.2.0-dev.10");

    releases.push(release("v0.2.0", false, false, true));
    let selected = latest_release(&releases, true, true).unwrap().unwrap();
    assert_eq!(selected.tag, "v0.2.0");
}

#[test]
fn reports_no_release_when_no_candidate_matches_the_channel() {
    let releases = [release("v0.2.0-dev.3", true, false, true)];
    assert!(latest_release(&releases, false, true).unwrap().is_none());
}

#[test]
fn refuses_downgrades_or_build_metadata_only_changes() {
    let current = Version::parse("0.2.0-dev.3+local").unwrap();
    let older = Version::parse("0.1.9").unwrap();
    assert_eq!(availability(&current, &older), Availability::Ahead);
    let same = Version::parse("0.2.0-dev.3+ci").unwrap();
    assert_eq!(availability(&current, &same), Availability::Current);
    let published = Version::parse("0.2.0").unwrap();
    assert_eq!(availability(&current, &published), Availability::Available);
}

#[test]
fn fails_on_invalid_release_metadata_instead_of_reporting_no_release() {
    let releases = [json!({ "tag_name": "v0.2.0", "assets": [] })];
    assert!(latest_release(&releases, false, false).is_err());
}
