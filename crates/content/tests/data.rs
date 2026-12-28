use catalog::Catalog;
use content::data::{
    CatalogData, LessonModelSelection, LessonSceneSelection, LessonSceneVisibilityEdit,
    PlasticModel, normalize, parse_metadata,
};
use serde_json::json;
use std::collections::{HashMap, HashSet};

const SOURCE: &str = include_str!("../../../content/catalog.json");
fn source_catalog() -> &'static Catalog {
    static SOURCE_CATALOG: std::sync::OnceLock<Catalog> = std::sync::OnceLock::new();
    SOURCE_CATALOG.get_or_init(|| Catalog::from_json(SOURCE).unwrap())
}
fn archive_path() -> &'static str {
    &source_catalog()
        .targets
        .iter()
        .find_map(|target| target.model.as_ref())
        .unwrap()
        .path
}
fn bundle() -> &'static serde_json::Value {
    static BUNDLE: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    BUNDLE.get_or_init(|| {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../apps/web/public")
            .join(archive_path());
        let mut metadata = Vec::new();
        content::model_archive::unpack(std::fs::File::open(path).unwrap(), |name, reader| {
            if name == "z-anatomy.json" {
                reader.read_to_end(&mut metadata)?;
            } else {
                std::io::copy(reader, &mut std::io::sink())?;
            }
            Ok(())
        })
        .unwrap();
        serde_json::from_slice(&metadata).unwrap()
    })
}

fn metadata() -> &'static str {
    static METADATA: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    METADATA.get_or_init(|| {
        let model = bundle()["manifest"]["models"]
            .as_array()
            .unwrap()
            .iter()
            .find(|model| model["file"] == "skeletal-system.glb")
            .unwrap();
        bundle()["metadata"][model["root_id"].as_str().unwrap()].to_string()
    })
}

fn ingest(data: &mut CatalogData, root: &str, json: &str) -> Result<(), String> {
    let manifest = json!({"models": [
        {"root_id": root, "file": "system.glb", "source_ids": data.members(root)}
    ]});
    let bundle = format!(r#"{{"manifest":{manifest},"metadata":{{"{root}":{json}}}}}"#);
    let prepared = data.prepare_model_metadata(&[root.into()], &bundle)?;
    data.ingest_model_metadata(prepared);
    Ok(())
}

#[test]
fn model_load_plan_preserves_source_order_and_skips_loaded_geometry() {
    let data = CatalogData::from_json(SOURCE).unwrap();
    let ids: Vec<_> = data
        .roots()
        .iter()
        .take(3)
        .map(|root| root.id.to_owned())
        .collect();
    let requested = [ids[1].clone(), ids[0].clone()];
    let initial = data.model_load_plan(Some(&requested), &[]).unwrap();
    let bundle = initial.bundle.unwrap();
    assert_eq!(bundle.root_ids, [ids[0].as_str(), ids[1].as_str()]);
    let path = archive_path();
    assert_eq!(bundle.metadata_path, path.replace(".tar.br", ".json"));
    assert_eq!(bundle.path, path);
    assert_eq!(initial.requested_count, 2);
    assert_eq!(initial.loaded_count, 0);

    let incremental = data.model_load_plan(Some(&requested), &ids[1..]).unwrap();
    assert_eq!(incremental.bundle.unwrap().root_ids, [ids[0].as_str()]);
    assert_eq!(incremental.loaded_count, 1);
    assert_eq!(
        incremental.explosion_groups,
        ids.iter()
            .map(|id| data.members(id).unwrap())
            .collect::<Vec<_>>(),
    );
    let cached = data.model_load_plan(Some(&requested), &ids).unwrap();
    assert!(cached.bundle.is_none());
    assert_eq!(cached.loaded_count, cached.requested_count);
    assert!(
        data.model_load_plan(Some(&[]), &ids)
            .unwrap()
            .bundle
            .is_none()
    );
    assert_eq!(
        data.model_load_plan(None, &[]).unwrap().requested_count,
        data.roots().len()
    );
    assert!(
        data.model_load_plan(Some(&["missing".into()]), &[])
            .is_err()
    );
    assert!(
        data.model_load_plan(Some(&[ids[0].clone(), ids[0].clone()]), &[])
            .is_err()
    );

    let mut source = Catalog::from_json(SOURCE).unwrap();
    let model = source
        .targets
        .iter_mut()
        .find(|root| root.id == ids[1])
        .unwrap()
        .model
        .as_mut()
        .unwrap();
    model.path = "models/z-anatomy/other.glb.br".into();
    model.sha256 = "f".repeat(64);
    let data = CatalogData::from_json(&serde_json::to_string(&source).unwrap()).unwrap();
    assert_eq!(
        data.model_load_plan(Some(&requested), &[]).unwrap_err(),
        "Model roots must share one bundle"
    );
}

#[test]
fn prepared_model_metadata_leaves_the_catalog_untouched_until_commit() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let roots: Vec<_> = data
        .roots()
        .iter()
        .take(2)
        .map(|root| root.id.to_owned())
        .collect();
    let expected: Vec<_> = roots
        .iter()
        .flat_map(|root| {
            bundle()["metadata"][root]["structures"]
                .as_array()
                .unwrap()
                .iter()
                .map(|part| part["source_id"].as_str().unwrap())
        })
        .collect();
    let json = bundle().to_string();
    let staged = data.prepare_model_metadata(&roots, &json).unwrap();
    let (ids, selected) = staged.geometry_ids();
    let manifest_count: usize = bundle()["manifest"]["models"]
        .as_array()
        .unwrap()
        .iter()
        .map(|model| model["source_ids"].as_array().unwrap().len())
        .sum();
    assert_eq!(ids.len(), manifest_count);
    assert_eq!(selected, expected);
    assert!(data.detail(selected[0]).is_none());
    assert!(
        data.prepare_model_metadata(&roots, r#"{"manifest":{"models":[]},"metadata":{}}"#)
            .is_err()
    );
    assert!(data.detail(selected[0]).is_none());
    data.ingest_model_metadata(staged);
    assert!(data.detail(expected[0]).is_some());
    assert!(data.detail(expected[expected.len() - 1]).is_some());
}

#[test]
fn editor_metadata_ingest_requires_valid_metadata_for_every_planned_system() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let bundled_path = archive_path().replace(".tar.br", ".json");
    assert_eq!(
        data.model_metadata_paths().unwrap().as_slice(),
        std::slice::from_ref(&bundled_path)
    );
    let roots: Vec<_> = data.roots().iter().map(|root| root.id.to_owned()).collect();
    let first_part = bundle()["metadata"][&roots[0]]["structures"][0]["source_id"]
        .as_str()
        .unwrap();

    let mut bundled_metadata = bundle()["metadata"].clone();
    let last_root = roots.last().unwrap();
    let last_metadata = bundled_metadata
        .as_object_mut()
        .unwrap()
        .remove(last_root)
        .unwrap();
    let mut files = HashMap::from([(
        bundled_path.clone(),
        json!({ "metadata": bundled_metadata }).to_string(),
    )]);
    assert_eq!(
        data.ingest_model_metadata_files(&files).unwrap_err(),
        "Missing system metadata"
    );
    assert!(data.detail(first_part).is_none());

    let legacy_path = "models/z-anatomy/legacy.json".to_owned();
    let mut source = Catalog::from_json(SOURCE).unwrap();
    source
        .targets
        .iter_mut()
        .find(|target| &target.id == last_root)
        .unwrap()
        .model
        .as_mut()
        .unwrap()
        .path = "models/z-anatomy/legacy.glb".into();
    let mut data = CatalogData::from_json(&serde_json::to_string(&source).unwrap()).unwrap();
    assert_eq!(
        data.model_metadata_paths().unwrap(),
        [bundled_path, legacy_path.clone()]
    );
    assert_eq!(
        data.ingest_model_metadata_files(&files).unwrap_err(),
        "Missing model metadata file"
    );
    files.insert(legacy_path, last_metadata.to_string());
    data.ingest_model_metadata_files(&files).unwrap();
    assert!(data.detail(first_part).is_some());
    let last_part = last_metadata["structures"][0]["source_id"]
        .as_str()
        .unwrap();
    assert!(data.detail(last_part).is_some());
}

#[test]
fn skull_search_returns_the_linked_group_without_midword_noise() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let packages: Vec<_> = source_catalog()
        .targets
        .iter()
        .filter_map(|target| {
            target
                .model
                .as_ref()
                .map(|model| (target.id.clone(), model.path.clone()))
        })
        .collect();
    for (id, _) in packages {
        ingest(&mut data, &id, &bundle()["metadata"][&id].to_string()).unwrap();
    }
    data.finish("en-US").unwrap();
    let skull = source_catalog()
        .targets
        .iter()
        .find(|target| target.source_name == "Cranium")
        .unwrap();
    let target = data.target(&skull.id).unwrap();
    assert_eq!(target.names.vi, "Sọ");
    assert_eq!(target.count, 54);
    assert_eq!(data.members(target.id).unwrap(), skull.structure_ids);
    let path = data.reveal(&skull.id);
    assert_eq!(path[0].0, skull.id);
    assert_eq!(&path[1].0, skull.parent_id.as_ref().unwrap());
    for query in ["sọ", "SỌ", "SO\u{323}", " so ", "Cranium"] {
        let tree = data.search_tree(query, "vi").unwrap();
        assert_eq!(tree.best_id.as_deref(), Some(skull.id.as_str()));
        assert!(tree.folders.contains(&skull.id));
        let ancestors: Vec<_> = path.iter().skip(1).map(|(id, _)| id.clone()).collect();
        assert_eq!(tree.initial_open, ancestors);
        assert!(!tree.structures.contains_key("za:a250b6a53af7f133"));
    }
    let tree = data.search_tree("sọ", "vi").unwrap();
    assert_eq!(tree.highlights["Sọ"], [0, 2]);
    assert_eq!(tree.highlights["Cân trên sọ · trái"], [9, 11]);
    for (query, end) in [("N", 1), ("n", 1), ("Ne", 2)] {
        let tree = data.search_tree(query, "vi").unwrap();
        assert!(tree.best_id.is_some());
        assert_eq!(tree.highlights["Nervus opticus (II)"], [0, end]);
    }
    let tree = data.search_tree("so", "vi").unwrap();
    assert!(!tree.highlights.contains_key("Các sợi vòng mi · phải"));
    assert!(data.search_tree("---", "vi").is_none());
    data.clear_metadata();
    let tree = data.search_tree("sọ", "vi").unwrap();
    assert!(tree.best_id.is_none() && tree.structures.is_empty() && tree.folders.is_empty());
}

#[test]
fn tree_search_ranks_all_catalog_matches_without_the_editor_candidate_limit() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let mut metadata: serde_json::Value = serde_json::from_str(metadata()).unwrap();
    let parts = metadata["structures"].as_array_mut().unwrap();
    for part in &mut parts[..120] {
        part["source_name"] = "Tree search sample".into();
        part["laterality"] = "".into();
    }
    parts[120]["source_name"] = "Tree search".into();
    parts[120]["laterality"] = "".into();
    let exact_id = parts[120]["source_id"].as_str().unwrap().to_owned();
    ingest(
        &mut data,
        "collection:baf3076d0495a617",
        &metadata.to_string(),
    )
    .unwrap();
    data.finish("en").unwrap();

    let tree = data.search_tree("tree search", "en").unwrap();
    assert_eq!(tree.best_id.as_deref(), Some(exact_id.as_str()));
    assert_eq!(tree.structures.len(), 121);
    assert_eq!(tree.structures[&exact_id], data.reveal(&exact_id)[0].0);
    assert_eq!(tree.highlights["Tree search sample"], [0, 11]);
}

#[test]
fn normalization_preserves_bilingual_search_rules() {
    assert_eq!(normalize("  XƯƠNG ĐÙI · trái! "), "xuong dui trai");
    assert_eq!(normalize("ĐỘNG MẠCH"), "dong mach");
    assert_eq!(normalize("e\u{301} A–Z 🦴 123"), "e a z 123");
    assert_eq!(normalize("---"), "");
    assert_eq!(normalize("İstanbul"), "istanbul");
}

#[test]
fn openstax_related_readings_prefer_specific_collections_and_inherit_group_context() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let root = data
        .roots()
        .into_iter()
        .find(|root| root.source_name == "1: Skeletal system")
        .unwrap()
        .id
        .to_owned();
    ingest(&mut data, &root, metadata()).unwrap();
    data.finish("en-US").unwrap();
    let parts: serde_json::Value = serde_json::from_str(metadata()).unwrap();
    for (name, section) in [
        ("Parietal bone", "7-2-the-skull"),
        ("Femur", "8-4-bones-of-the-lower-limb"),
    ] {
        let part = parts["structures"]
            .as_array()
            .unwrap()
            .iter()
            .find(|part| part["source_name"] == name)
            .unwrap();
        let reference = data
            .openstax_reference(part["source_id"].as_str().unwrap())
            .unwrap();
        assert!(reference.url.ends_with(section));
    }
    for (name, section) in [
        ("1: Skeletal system", "7-1-divisions-of-the-skeletal-system"),
        ("Cranium", "7-2-the-skull"),
        ("Vertebral body", "7-3-the-vertebral-column"),
    ] {
        let target = source_catalog()
            .targets
            .iter()
            .find(|target| target.source_name == name)
            .unwrap();
        assert!(
            data.openstax_reference(&target.id)
                .unwrap()
                .url
                .ends_with(section)
        );
    }
    assert!(data.openstax_reference("unknown").is_none());
    let mut unknown: serde_json::Value = serde_json::from_str(SOURCE).unwrap();
    let id = unknown["targets"][0]["id"].as_str().unwrap().to_owned();
    unknown["targets"][0]["source_name"] = "Unmapped topic".into();
    assert!(
        CatalogData::from_json(&unknown.to_string())
            .unwrap()
            .openstax_reference(&id)
            .is_none()
    );
}

#[test]
fn source_ties_follow_host_collation_and_invalid_locale_keeps_index() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let root = source_catalog()
        .targets
        .iter()
        .find(|t| t.source_name == "1: Skeletal system")
        .unwrap()
        .id
        .clone();
    let mut metadata: serde_json::Value = serde_json::from_str(metadata()).unwrap();
    for (i, object) in ["ä", "z"].iter().enumerate() {
        metadata["structures"][i]["source_name"] = "Collation test".into();
        metadata["structures"][i]["laterality"] = "".into();
        metadata["structures"][i]["source_object"] = (*object).into();
    }
    let ids: Vec<_> = metadata["structures"].as_array().unwrap()[..2]
        .iter()
        .map(|p| p["source_id"].as_str().unwrap().to_owned())
        .collect();
    ingest(&mut data, &root, &metadata.to_string()).unwrap();
    for (locale, expected) in [("de", [0, 1]), ("sv", [1, 0])] {
        data.finish(locale).unwrap();
        let order: Vec<_> = data
            .identities()
            .into_iter()
            .filter(|id| ids.iter().any(|expected| expected == id))
            .collect();
        assert_eq!(order, expected.map(|i| ids[i].as_str()));
    }
    let before: Vec<_> = data.identities().into_iter().map(str::to_owned).collect();
    assert!(data.finish("invalid_locale!").is_err());
    assert_eq!(data.identities(), before);
}

#[test]
fn metadata_validation_preserves_all_source_fields_and_is_atomic() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let root = source_catalog()
        .targets
        .iter()
        .find(|t| t.source_name == "1: Skeletal system")
        .unwrap()
        .id
        .clone();
    let expected = data.members(&root).unwrap().to_vec();
    let parts = parse_metadata(metadata(), &expected).unwrap();
    let original: serde_json::Value = serde_json::from_str(metadata()).unwrap();
    assert_eq!(
        serde_json::to_value(&parts).unwrap(),
        original["structures"]
    );
    ingest(&mut data, &root, metadata()).unwrap();
    data.finish("en-US").unwrap();
    let before = data.identities();
    assert_eq!(before.len(), expected.len());
    let before = before.into_iter().map(str::to_owned).collect::<Vec<_>>();
    for invalid in ["null", "{}", "{", r#"{"structures":[]}"#] {
        assert!(ingest(&mut data, &root, invalid).is_err());
        assert_eq!(data.identities(), before);
    }
    let reversed: Vec<_> = expected.iter().rev().cloned().collect();
    assert_eq!(
        serde_json::to_value(parse_metadata(metadata(), &reversed).unwrap()).unwrap(),
        original["structures"]
    );
    let mut other = expected.clone();
    other[0] = "missing".into();
    let mut repeated = expected.clone();
    repeated[0] = repeated[1].clone();
    for ids in [&expected[1..], &other, &repeated] {
        let error = parse_metadata(metadata(), ids).err().unwrap();
        assert!(error.contains("Metadata không khớp catalog"), "{error}");
    }
    let mut wrong_type = original["structures"][0].clone();
    wrong_type["collections"] = json!([123]);
    for structures in [
        json!([null]),
        json!([original["structures"][0], original["structures"][0]]),
        json!([wrong_type]),
    ] {
        let invalid = json!({"structures": structures}).to_string();
        let error = parse_metadata(&invalid, &expected).err().unwrap();
        assert!(error.contains("Metadata không hợp lệ"), "{error}");
    }
    let mut duplicate = original;
    duplicate["structures"][1] = duplicate["structures"][0].clone();
    assert!(ingest(&mut data, &root, &duplicate.to_string()).is_err());
    assert_eq!(data.identities(), before);
    let femur = data.search_tree("xuong dui trai", "vi").unwrap().best_id;
    let femur = data.detail(&femur.unwrap()).unwrap();
    assert!(femur.names.vi.starts_with("Xương đùi · trái"));
    data.clear_metadata();
    assert!(data.identities().is_empty());
    assert!(data.detail(&expected[0]).is_none());
}

#[test]
fn tree_snapshots_keep_display_membership_and_bound_direct_rows() {
    let mut data = CatalogData::from_json(SOURCE).unwrap();
    let root = source_catalog()
        .targets
        .iter()
        .find(|t| t.source_name == "1: Skeletal system")
        .unwrap()
        .id
        .clone();
    let ids = data.members(&root).unwrap().to_vec();
    ingest(&mut data, &root, metadata()).unwrap();
    data.finish("en-US").unwrap();
    let visible: HashSet<_> = ids.iter().cloned().collect();
    let closed = data.tree(&HashSet::new(), &HashMap::new(), &visible);
    assert_eq!(closed.len(), 9);
    for folder in &closed {
        let expected = data.members(folder.target.id).unwrap();
        assert_eq!(folder.target.count, expected.len());
        assert_eq!(
            folder.visible,
            expected.iter().filter(|id| visible.contains(*id)).count()
        );
        assert!(folder.structures.is_empty() && folder.children.is_empty());
    }
    let open = HashSet::from([root.clone()]);
    let opened = data.tree(&open, &HashMap::new(), &visible);
    let folder = opened.iter().find(|f| f.target.id == root).unwrap();
    assert!(folder.structures.len() <= 40);
    assert!(!folder.children.is_empty());
    let first = data.identities()[0];
    let path = data.reveal(first);
    assert!(!path.is_empty());
    assert_eq!(path.last().unwrap().0, root);
    assert!(data.reveal("unknown").is_empty());
}

#[test]
fn lesson_targets_keep_the_catalog_tree_order_for_each_requested_root() {
    let data = CatalogData::from_json(SOURCE).unwrap();
    let roots: Vec<_> = data
        .roots()
        .into_iter()
        .rev()
        .map(|root| root.id.to_owned())
        .collect();
    let open: HashSet<_> = source_catalog()
        .targets
        .iter()
        .map(|target| target.id.clone())
        .collect();
    let folders = data.tree(&open, &HashMap::new(), &HashSet::new());
    let mut expected = Vec::new();
    for id in &roots {
        let root = folders
            .iter()
            .find(|folder| folder.target.id == id.as_str())
            .unwrap();
        let mut breadth_first = std::collections::VecDeque::from([root]);
        while let Some(folder) = breadth_first.pop_front() {
            if folder.target.count > 0 {
                expected.push(folder.target.id);
            }
            breadth_first.extend(&folder.children);
        }
    }
    let actual: Vec<_> = data
        .lesson_targets(&roots)
        .into_iter()
        .map(|target| target.id)
        .collect();
    assert_eq!(actual, expected);
    let child = folders
        .iter()
        .find_map(|folder| folder.children.first())
        .unwrap();
    assert!(
        data.lesson_targets(&[child.target.id.to_owned(), "missing".into()])
            .is_empty()
    );
}

#[test]
fn lesson_model_selection_preserves_explicit_lists_and_preload_order() {
    let data = CatalogData::from_json(SOURCE).unwrap();
    let roots = data.roots();
    let first = roots[0].id;
    let second = roots[1].id;
    let third = roots[2].id;
    let lesson: LessonModelSelection = serde_json::from_value(json!({
        "modelId": first,
        "preloadModelIds": [second, first],
        "scene": { "targetId": third, "modelIds": [] },
        "steps": [
            { "kind": "text", "targetId": third, "visibleIds": 3, "modelIds": [third] },
            { "kind": "observe", "targetId": second, "modelIds": [second] },
        ],
    }))
    .unwrap();
    assert_eq!(data.lesson_models(&lesson), [second, first]);

    let scene: LessonSceneSelection = serde_json::from_value(json!({ "targetId": first })).unwrap();
    assert_eq!(data.lesson_scene_models("", &[], Some(&scene)), [first]);
    assert_eq!(
        data.lesson_scene_visible_ids(Some(&scene)),
        data.members(first).unwrap()
    );

    let empty: LessonSceneSelection =
        serde_json::from_value(json!({ "targetId": first, "visibleIds": [] })).unwrap();
    assert!(data.lesson_scene_visible_ids(Some(&empty)).is_empty());
    assert!(data.lesson_scene_models("", &[], Some(&empty)).is_empty());
}

#[test]
fn lesson_scene_visibility_edits_preserve_order_and_update_root_selection() {
    let data = CatalogData::from_json(SOURCE).unwrap();
    let roots = data.roots();
    let first = roots[0].id;
    let second = roots[1].id;
    let parts = data.members(first).unwrap();
    let edit = serde_json::from_value(json!({
        "kind": "toggle",
        "ids": [parts[0], parts[1]],
        "shown": true,
        "target": first,
    }))
    .unwrap();
    let (models, target, visible) = data.edit_lesson_scene_visibility(
        vec![second.into()],
        first,
        vec![parts[1].clone(), parts[1].clone()],
        edit,
    );
    assert_eq!(models, [second, first]);
    assert_eq!(target, first);
    assert_eq!(visible, [parts[1].clone(), parts[0].clone()]);

    let (models, target, visible) = data.edit_lesson_scene_visibility(
        models,
        &target,
        visible,
        LessonSceneVisibilityEdit::Toggle {
            ids: parts.to_vec(),
            shown: false,
            target: Some(first.into()),
        },
    );
    assert_eq!(models, [second]);
    assert_eq!(target, second);
    assert!(visible.is_empty());

    let (_, _, visible) = data.edit_lesson_scene_visibility(
        vec![first.into()],
        first,
        vec![parts[1].clone(), parts[0].clone(), parts[1].clone()],
        LessonSceneVisibilityEdit::Hide {
            ids: vec![parts[0].clone()],
        },
    );
    assert_eq!(visible, [parts[1].clone(), parts[1].clone()]);

    let (_, _, visible) = data.edit_lesson_scene_visibility(
        vec![first.into()],
        first,
        visible,
        LessonSceneVisibilityEdit::Focus {
            ids: Vec::new(),
            target: Some(first.into()),
        },
    );
    assert_eq!(visible.as_slice(), parts);

    let (models, target, visible) = data.edit_lesson_scene_visibility(
        vec![],
        first,
        vec![],
        serde_json::from_value(json!({ "kind": "showAll" })).unwrap(),
    );
    let mut seen = HashSet::new();
    let expected: Vec<_> = roots
        .iter()
        .flat_map(|root| data.members(root.id).unwrap())
        .filter(|id| seen.insert(*id))
        .cloned()
        .collect();
    assert_eq!(visible, expected);
    let (_, _, visible) = data.edit_lesson_scene_visibility(
        models,
        &target,
        visible,
        LessonSceneVisibilityEdit::HideAll,
    );
    assert!(visible.is_empty());
}

#[test]
fn plastic_metadata_preserves_layer_order_and_resolves_shared_descriptions() {
    let mut info = json!({
        "model": "male",
        "systems": ["Arterial", "Nervous"],
        "metadata": {
            "layers.json": {
                "model": "male",
                "layers": [
                    {"id": "l1", "name": "Layer 1", "system_id": "n", "system": "Nervous"},
                    {"id": "l2", "name": "Layer 1", "system_id": "a", "system": "Arterial"}
                ],
                "objects": [
                    {"object_id": "one", "cid": 10, "full_name": "First", "layers": [0, 1]},
                    {"object_id": "two", "cid": 10, "full_name": "Second", "layers": [1]}
                ]
            },
            "descriptions.jsonl": [
                {"cid": 10, "language": "en", "sections": [{"name": "Detail", "text": "Shared"}]}
            ]
        }
    });
    let model = PlasticModel::from_bytes(&serde_json::to_vec(&info).unwrap()).unwrap();
    assert_eq!(model.systems(), ["Nervous", "Arterial"]);
    assert_eq!(model.flat_root(), None);
    for id in ["one", "two"] {
        let description = serde_json::to_value(model.description(id)).unwrap();
        assert_eq!(description["sections"][0]["text"], "Shared");
    }
    let catalog = model.catalog("").unwrap();
    let scan = serde_json::to_value(model.radiology().unwrap()).unwrap();
    assert_eq!(scan["sourceIds"], json!(["one", "two"]));
    assert_eq!(scan["tissues"]["vascular"], json!(["two"]));
    assert_eq!(
        catalog.plastic_explosion_groups(),
        [vec!["one"], vec!["two"]]
    );
    assert_eq!(
        model.catalog("Arterial").unwrap().members("a").unwrap(),
        ["two"]
    );

    info["systems"] = json!(["Arterial", "Unknown"]);
    assert!(PlasticModel::from_bytes(&serde_json::to_vec(&info).unwrap()).is_err());
}

#[test]
fn plastic_names_stay_as_written_and_structures_are_sorted_by_name() {
    let model = |name: &str, objects: serde_json::Value, layers: usize| {
        let layers: Vec<_> = (0..layers)
            .map(|i| {
                json!({"id": format!("l{i}"), "name": format!("Layer {i}"),
                       "system_id": "s", "system": "Skeletal"})
            })
            .collect();
        let info = json!({
            "model": name,
            "systems": ["Skeletal"],
            "metadata": {
                "layers.json": {"model": name, "layers": layers, "objects": objects},
                "descriptions.jsonl": []
            }
        });
        PlasticModel::from_bytes(&serde_json::to_vec(&info).unwrap()).unwrap()
    };
    let objects = json!([
        {"object_id": "unknown", "cid": 1, "full_name": "Unmapped Bone (Left)", "layers": [0]},
        {"object_id": "right", "cid": 2, "full_name": "Femur (Right)", "layers": [0]},
        {"object_id": "left", "cid": 3, "full_name": "FEMUR (Left)", "layers": [0]}
    ]);
    let body = model("male", objects, 1);
    let catalog = body.catalog("").unwrap();
    assert_eq!(catalog.members("s").unwrap(), ["left", "right", "unknown"]);
    let same = |name: &str| json!({"vi": name, "en": name});
    let names = |id: &str| serde_json::to_value(catalog.detail(id)).unwrap()["names"].clone();
    assert_eq!(
        serde_json::to_value(&catalog.roots()[0].names).unwrap(),
        same("Skeletal")
    );
    assert_eq!(names("right"), same("Femur (Right)"));
    assert!(body.cutaway_ids().is_empty());

    let sample = json!([
        {"object_id": "outer", "cid": 1, "full_name": "Outer", "layers": [5]},
        {"object_id": "middle", "cid": 2, "full_name": "Middle", "layers": [4, 5]},
        {"object_id": "inner", "cid": 3, "full_name": "Inner", "layers": [3, 4, 5]}
    ]);
    assert_eq!(
        model("sample", sample, 6).cutaway_ids(),
        ["outer", "middle"]
    );
}

#[test]
fn whole_body_muscles_are_grouped_by_region_without_losing_unlisted_ones() {
    let info = json!({
        "model": "male",
        "systems": ["Muscular", "Skeletal"],
        "metadata": {
            "layers.json": {
                "model": "male",
                "layers": [
                    {"id": "l1", "name": "Layer 1", "system_id": "m", "system": "Muscular"},
                    {"id": "l2", "name": "Layer 1", "system_id": "s", "system": "Skeletal"}
                ],
                "objects": [
                    {"object_id": "new", "cid": 1, "full_name": "Other Muscle", "layers": [0]},
                    {"object_id": "back", "cid": 2, "full_name": "Back Muscle (Left)", "layers": [0]},
                    {"object_id": "arm", "cid": 3, "full_name": "Arm Muscle (Right)", "layers": [0]},
                    {"object_id": "bone", "cid": 4, "full_name": "Arm Muscle", "layers": [1]}
                ]
            },
            "descriptions.jsonl": [],
            "soma.json": {"muscle_regions": [
                {"name": "Muscles of head", "structures": ["Head Muscle"]},
                {"name": "Muscles of back", "structures": ["Back Muscle"]},
                {"name": "Muscles of upper limb", "structures": ["Arm Muscle"]}
            ]}
        }
    });
    let model = PlasticModel::from_bytes(&serde_json::to_vec(&info).unwrap()).unwrap();
    let catalog = model.catalog("").unwrap();
    assert_eq!(catalog.members("m").unwrap(), ["arm", "back", "new"]);
    assert_eq!(catalog.members("s").unwrap(), ["bone"]);
    assert_eq!(catalog.members("m:Muscles of back").unwrap(), ["back"]);
    assert_eq!(catalog.members("m:Muscles of upper limb").unwrap(), ["arm"]);
    assert!(catalog.target("m:Muscles of head").is_none());
    let names = serde_json::to_value(catalog.target("m:Muscles of back").unwrap()).unwrap();
    assert_eq!(names["names"]["vi"], "Muscles of back");
}

#[test]
fn plastic_radiology_prefers_tissues_named_by_the_pack_over_the_body_system() {
    let object = |id: &str, name: &str, layer: usize| json!({"object_id": id, "cid": 1, "full_name": name, "layers": [layer]});
    let scan = |notes: Option<serde_json::Value>| {
        let systems = ["Skeletal", "Arterial", "Digestive", "Muscular"];
        let layers = systems.map(|system| json!({"id": format!("l-{system}"), "name": "Layer", "system_id": system, "system": system}));
        let mut info = json!({
            "model": "male",
            "systems": systems,
            "metadata": {
                "layers.json": {
                    "model": "male",
                    "layers": layers,
                    "objects": [
                        object("bone", "Bone", 0),
                        object("wall", "Vessel (Left)", 1),
                        object("vessel", "Branch of Vessel", 1),
                        object("organ", "Organ", 2),
                        object("lining", "Organ Lining", 2),
                        object("muscle", "Muscle", 3)
                    ]
                },
                "descriptions.jsonl": []
            }
        });
        if let Some(notes) = notes {
            info["metadata"]["soma.json"] = notes;
        }
        let model = PlasticModel::from_bytes(&serde_json::to_vec(&info).unwrap())?;
        Ok::<_, String>(serde_json::to_value(model.radiology().unwrap()).unwrap())
    };
    let named = scan(Some(json!({"tissues": {
        "bloodWall": ["Vessel"], "airway": ["Organ Lining", "Renamed Lining"]
    }})))
    .unwrap();
    assert_eq!(named["missing"], json!(["Renamed Lining"]));
    for (tissue, ids) in [
        ("bone", json!(["bone"])),
        ("bloodWall", json!(["wall"])),
        ("vascular", json!(["vessel"])),
        ("organ", json!(["organ"])),
        ("airway", json!(["lining"])),
        ("brain", json!([])),
    ] {
        assert_eq!(named["tissues"][tissue], ids, "{tissue}");
    }
    let plain = scan(None).unwrap();
    assert_eq!(plain["missing"], json!(["soma.json"]));
    assert_eq!(plain["tissues"]["vascular"], json!(["wall", "vessel"]));
    assert!(scan(Some(json!({"tissues": {"unknown": []}}))).is_err());
}
