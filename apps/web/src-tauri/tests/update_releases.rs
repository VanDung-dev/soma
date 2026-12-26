#[path = "../src/update_releases.rs"]
mod update_releases;

use semver::Version;
use serde_json::{Value, json};
use update_releases::{Availability, availability, latest_release, localized_notes};

const LOCALIZED_NOTES: &str = r#"# English

<!-- soma:locale en -->

## Radiology

- Explore CT anatomy.

<!-- /soma:locale -->

---

# Tiếng Việt

<!-- soma:locale vi -->

## Chẩn đoán hình ảnh

- Khám phá giải phẫu CT.

<!-- /soma:locale -->

---

**Full Changelog**: https://example.com/changelog"#;

#[test]
fn selects_only_notes_for_requested_locale() {
    assert_eq!(
        localized_notes(Some(LOCALIZED_NOTES), "en").as_deref(),
        Some("## Radiology\n\n- Explore CT anatomy.")
    );
    assert_eq!(
        localized_notes(Some(LOCALIZED_NOTES), "vi").as_deref(),
        Some("## Chẩn đoán hình ảnh\n\n- Khám phá giải phẫu CT.")
    );
}

#[test]
fn localized_notes_falls_back_to_english_and_requires_markers() {
    let english_only = "<!-- soma:locale en -->\nNotes\n<!-- /soma:locale -->";
    assert_eq!(
        localized_notes(Some(english_only), "vi").as_deref(),
        Some("Notes")
    );
    assert_eq!(localized_notes(Some("Unmarked notes"), "en"), None);
    assert_eq!(localized_notes(None, "en"), None);
}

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
