use catalog::lesson::{self, ARCHIVE_LIMIT, IMAGE_LIMIT, JSON_LIMIT};
use content::lessons::{self, Files, Package, tar};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::Write;

fn draft() -> String {
    serde_json::json!({"id":"stable-lesson-id", "version":1, "title":{"vi":"Học giải phẫu", "en":""},
        "summary":{"vi":"", "en":""}, "modelId":"", "steps":[]}).to_string()
}

#[test]
fn one_archive_extension_preserves_content_and_questions() {
    let mut lesson: Value = serde_json::from_str(&draft()).unwrap();
    let text = json!({"vi":"Học giải phẫu","en":""});
    lesson["steps"] = json!([{
        "id":"questions", "kind":"text", "mode":"questions", "title":text, "instruction":json!({"vi":"","en":""}),
        "questions":[{"id":"part", "prompt":text, "explanation":text, "answerId":"a",
            "choices":[{"id":"a","text":text},{"id":"b","text":text}]}]
    }]);
    assert!(lessons::filename(&lesson, "vi").ends_with(".somastudy"));
    let bytes = Package::new(&lesson.to_string()).unwrap().export().unwrap();
    assert_eq!(
        Package::open("document.SOMASTUDY", &bytes).unwrap().lesson,
        lesson
    );
    assert!(Package::open("document.somalesson", &bytes).is_err());
    assert!(Package::open("document.somaquiz", &bytes).is_err());
    assert!(Package::open("document.lesson.br", &bytes).is_err());
}

#[test]
fn draft_plan_preserves_previous_tables_and_checks_the_combined_budget() {
    let text = json!({"vi":"Bài học","en":""});
    let mut old: Value = serde_json::from_str(&draft()).unwrap();
    old["steps"] =
        json!([{"id":"step","kind":"observe","title":text,"instruction":text,"targetId":"bones"}]);
    let mut next = old.clone();
    next["steps"][0]["targetId"] = json!("jaw");
    let plan = lessons::prepare_draft(next.clone(), Some(old), vec![]).unwrap();
    assert!(plan.tables.contains_key("scenes.jsonl"));
    assert!(plan.retained.contains_key("scenes.jsonl"));
    assert_ne!(plan.tables["scenes.jsonl"], plan.retained["scenes.jsonl"]);
    let images: Vec<_> = (0..6)
        .map(|i| (format!("images/{i:064x}.png"), IMAGE_LIMIT))
        .collect();
    next["summary"] = json!({"html":["vi"],"en":"","vi":images.iter().map(|(path, _)| format!("<img src=\"{path}\">" )).collect::<String>()});
    assert!(lessons::prepare_draft(next.clone(), None, vec![]).is_err());
    assert!(lessons::prepare_draft(next, None, images).is_err());
}

#[test]
fn authored_labels_and_question_annotations_survive_storage_and_sharing() {
    let mut lesson: Value = serde_json::from_str(&draft()).unwrap();
    lesson["modelId"] = json!("bones");
    let title = &lesson["title"];
    let view = json!({
        "camera":{"target":[1,2,3],"yaw":0,"pitch":0,"distance":4,"pan":[0,0]},
        "explosion":30
    });
    lesson["steps"] = json!([
        {"id":"read","kind":"text","title":title,"instruction":title,"labelIds":["jaw"]},
        {"id":"model","kind":"observe","title":title,"instruction":title,"targetId":"jaw",
            "modelTags":[{"structureId":"jaw","text":{"vi":"Ghi chú trên mô hình","en":"Note on the model"},
            "position":{"x":0.25,"y":0.8}}]},
        {"id":"quiz","kind":"observe","title":title,"instruction":title,"targetId":"jaw",
            "singleQuestion":true,"questions":[{"id":"question","prompt":title,"explanation":title,
            "choices":[{"id":"a","text":title},{"id":"b","text":{"vi":"Sai","en":"False"}}],"answerId":"a","view":view,
            "notesAfterCheck":true,"notes":[
                {"structureId":"jaw","text":{"vi":"Ghi chú của tác giả","en":"Author's note"},"position":{"x":1,"y":0}},
                {"structureId":"atlas","text":{"vi":"","en":""}}
            ]}]}
    ]);
    lesson::validate(&lesson, false).unwrap();
    let mut invalid = lesson.clone();
    invalid["steps"][1]["modelTags"][0]["position"]["x"] = json!(1.01);
    assert!(lesson::validate(&invalid, true).is_err());
    let plan = lessons::prepare_draft(lesson.clone(), None, vec![]).unwrap();
    let mut restored: Value = serde_json::from_str(&plan.metadata).unwrap();
    assert!(
        lessons::hydrate_lesson_tables(&mut restored, plan.tables)
            .unwrap()
            .is_empty()
    );
    assert_eq!(restored["steps"], lesson["steps"]);

    let bytes = Package::new(&lesson.to_string()).unwrap().export().unwrap();
    let shared = Package::open("study.somastudy", &bytes).unwrap();
    assert_eq!(shared.lesson["steps"], lesson["steps"]);
}

#[test]
fn imported_images_reuse_existing_assets_and_require_referenced_files() {
    let incoming = format!("images/{}.png", "a".repeat(64));
    let existing = format!("images/{}.webp", "b".repeat(64));
    let lesson = json!({"cover":existing,"summary":{"html":["vi"],"vi":format!("<img src=\"{incoming}\">")}});
    let stored = HashMap::from([(existing, 1)]);
    assert_eq!(
        lessons::imported_image_additions(
            &lesson,
            stored.clone(),
            HashMap::from([(incoming.clone(), 1)])
        )
        .unwrap(),
        [incoming]
    );
    assert!(lessons::imported_image_additions(&lesson, stored, HashMap::new()).is_err());
}

#[test]
fn imported_images_rewrite_rich_text_and_keep_only_new_referenced_files() {
    let png = |color| {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(1, 1, image::Rgba(color)))
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        bytes.into_inner()
    };
    let stored_png = png([255, 0, 0, 255]);
    let new_png = png([0, 0, 255, 255]);
    let path = |digit: &str| format!("images/{}.png", digit.repeat(64));
    let stored = path("a");
    let cover = path("b");
    let new = path("c");
    let duplicate = path("d");
    let encoded_cover = cover.replace('/', "&#47;");
    let original = json!({
        "author": cover,
        "cover": cover,
        "schoolLogo": cover,
        "summary": {
            "vi": format!("<p>{cover}<IMG SRC='{encoded_cover}' alt='{cover}'><a href='{cover}'>Ảnh</a></p><!-- <img src=\"{cover}\"> -->"),
            "en": format!("<img src=\"{cover}\">"),
            "html": ["vi"],
        },
        "steps": [{"questions": [{"choices": [{"text": {
            "vi": "", "en": format!("<img src=\"{duplicate}\">"), "html": ["en"]
        }}]}]}],
        "preloadModelIds": ["bones"],
    });
    let (lesson, additions) = lessons::prepare_image_import(
        original.clone(),
        HashMap::from([(stored.clone(), stored_png.len())]),
        [(stored.clone(), stored_png.as_slice())],
        [
            (cover.clone(), stored_png.as_slice()),
            (new.clone(), new_png.as_slice()),
            (duplicate, new_png.as_slice()),
        ],
    )
    .unwrap();
    assert_eq!(lesson["cover"], stored);
    assert_eq!(lesson["schoolLogo"], stored);
    assert_eq!(lesson["author"], original["author"]);
    assert_eq!(lesson["summary"]["en"], original["summary"]["en"]);
    assert_eq!(
        lesson["summary"]["vi"],
        format!(
            "<p>{cover}<img src=\"{stored}\" alt=\"{cover}\"><a href=\"{cover}\">Ảnh</a></p><!-- <img src=\"{cover}\"> -->"
        )
    );
    assert_eq!(
        lesson["steps"][0]["questions"][0]["choices"][0]["text"]["en"],
        format!("<img src=\"{new}\">")
    );
    assert_eq!(lesson["preloadModelIds"], original["preloadModelIds"]);
    assert_eq!(additions, [new]);
}

fn files() -> Files {
    Files::from([
        (
            "manifest.json".into(),
            br#"{"format":"soma-lesson","version":1}"#.to_vec(),
        ),
        ("lesson.json".into(), draft().into_bytes()),
    ])
}

#[test]
fn school_branding_round_trips_with_its_image() {
    let mut lesson: Value = serde_json::from_str(&draft()).unwrap();
    let logo = include_bytes!("../../../apps/web/public/home/anatomy.png");
    let path = lessons::image_info(logo).unwrap().path;
    lesson["schoolName"] = json!("Trường Soma");
    lesson["schoolLogo"] = json!(path);
    lesson["schoolLogoCrop"] = json!({"zoom":2.0,"x":12.5,"y":-3.0});

    let mut package = Package::new(&lesson.to_string()).unwrap();
    assert!(package.export().is_err());
    package.add_image(path.clone(), logo.to_vec()).unwrap();
    let reopened = Package::open("school.somastudy", &package.export().unwrap()).unwrap();
    assert_eq!(reopened.lesson, lesson);
    assert_eq!(reopened.images[&path].as_slice(), logo.as_slice());

    let mut invalid_crop = lesson.clone();
    invalid_crop["schoolLogoCrop"]["zoom"] = json!(0.5);
    assert!(Package::new(&invalid_crop.to_string()).is_err());
    lesson["schoolLogo"] = json!("https://example.com/logo.png");
    assert!(Package::new(&lesson.to_string()).is_err());
}

fn checksum(bytes: &mut [u8]) {
    bytes[148..156].fill(32);
    let sum: usize = bytes.iter().map(|byte| usize::from(*byte)).sum();
    bytes[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
}

#[test]
fn recovering_lesson_text_reports_only_failed_references() {
    let original = json!([
        {"vi":"<p>Nội dung chung</p>","en":"<p>Nội dung chung</p>","html":["vi","en"]},
        {"vi":"<p>Nội dung bị thiếu</p>","html":["vi"]},
        {"vi":"<p>Nội dung bị lỗi</p>","html":["vi"]}
    ]);
    let mut stored = original.clone();
    let mut files = lessons::externalize_lesson_content(&mut stored).unwrap();
    assert_eq!(files.len(), 3);
    let mut restored = stored.clone();
    assert!(lessons::hydrate_lesson_content_recovering(&mut restored, files.clone()).is_empty());
    assert_eq!(restored, original);

    let missing = lessons::lesson_content_paths(&stored[1])
        .pop_first()
        .unwrap();
    let corrupt = lessons::lesson_content_paths(&stored[2])
        .pop_first()
        .unwrap();
    files.remove(&missing);
    files.insert(corrupt.clone(), b"wrong content".to_vec());
    assert_eq!(
        lessons::hydrate_lesson_content_recovering(&mut stored, files),
        [missing, corrupt]
    );
    assert_eq!(stored[0], original[0]);
    for index in [1, 2] {
        assert_eq!(stored[index]["vi"], "[Missing lesson text content]");
    }
}

#[test]
fn tar_preserves_bytes_and_rejects_unsafe_entries_and_broken_endings() {
    let files = files();
    let bytes = tar::pack(&files).unwrap();
    assert_eq!(tar::unpack(&bytes).unwrap(), files);
    for path in [
        "../lesson.json",
        "/lesson.json",
        "images/../../evil",
        "unknown.txt",
    ] {
        let mut files = files.clone();
        files.insert(path.into(), vec![1]);
        assert!(tar::pack(&files).is_err());
    }
    let mut corrupt = bytes.clone();
    corrupt[20] ^= 1;
    assert!(tar::unpack(&corrupt).is_err());
    let mut link = bytes.clone();
    link[156] = b'2';
    checksum(&mut link[..512]);
    assert!(tar::unpack(&link).is_err());
    let mut duplicate = bytes.clone();
    duplicate[1024..1124].fill(0);
    duplicate[1024..1035].copy_from_slice(b"lesson.json");
    checksum(&mut duplicate[1024..1536]);
    assert!(tar::unpack(&duplicate).is_err());
    let mut trailing = bytes.clone();
    *trailing.last_mut().unwrap() = 1;
    assert!(tar::unpack(&trailing).is_err());
    assert!(tar::unpack(&bytes[..bytes.len() - 512]).is_err());
    assert!(tar::unpack(&bytes[..bytes.len() - 1]).is_err());
}

#[test]
fn tar_and_brotli_enforce_bounds_before_unbounded_expansion() {
    assert!(tar::pack(&Files::new()).is_err());
    let mut files = files();
    files.insert("lesson.json".into(), vec![0; JSON_LIMIT + 1]);
    assert!(tar::pack(&files).is_err());
    files.insert("lesson.json".into(), draft().into_bytes());
    files.insert(
        format!("images/{}.png", "a".repeat(64)),
        vec![0; IMAGE_LIMIT + 1],
    );
    assert!(tar::pack(&files).is_err());
    let bytes = vec![0; ARCHIVE_LIMIT + 1];
    assert!(lessons::compress(&bytes).is_err());
    let mut compressed = Vec::new();
    {
        let mut encoder = brotli::CompressorWriter::new(&mut compressed, 4096, 0, 22);
        encoder.write_all(&bytes).unwrap();
    }
    assert!(lessons::decompress(&compressed).is_err());
    assert!(lessons::decompress(b"not brotli").is_err());
}

#[test]
fn package_round_trip_preserves_identity_and_rejects_unsupported_versions() {
    let pack = Package::new(&draft()).unwrap();
    let bytes = pack.export().unwrap();
    assert_eq!(
        Package::open("Renamed.somastudy", &bytes).unwrap().lesson,
        pack.lesson
    );
    assert!(Package::open("draft.json", draft().as_bytes()).is_err());
    assert!(Package::open("draft.JSON", &bytes).is_err());
    assert!(Package::open("raw.somastudy", draft().as_bytes()).is_err());
    let mut files = tar::unpack(&lessons::decompress(&bytes).unwrap()).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&files["manifest.json"]).unwrap(),
        json!({"format":"soma-lesson","version":1})
    );
    files.insert(
        "manifest.json".into(),
        br#"{"format":"soma-lesson","version":0}"#.to_vec(),
    );
    let unsupported = lessons::compress(&tar::pack(&files).unwrap()).unwrap();
    assert_eq!(
        Package::open("unsupported.somastudy", &unsupported)
            .err()
            .as_deref(),
        Some("Unsupported lesson archive format")
    );
    assert!(Package::open("wrong.br", &bytes).is_err());
    assert_eq!(
        lessons::filename(&pack.lesson, "vi"),
        "Học giải phẫu.somastudy"
    );
}

#[test]
fn package_recovers_each_scene_independently() {
    let view = json!({"camera":{"target":[1,2,3],"yaw":0,"pitch":0,"distance":4,"pan":[0,0]},"explosion":30});
    let mut lesson: Value = serde_json::from_str(&draft()).unwrap();
    lesson["modelId"] = json!("bones");
    lesson["scene"] = json!({"targetId":"overview"});
    lesson["steps"] = json!([
        {"id":"read","kind":"text","title":lesson["title"],"instruction":lesson["summary"]},
        {"id":"a","kind":"observe","title":lesson["title"],"instruction":lesson["summary"],
            "modelIds":["bones"],"targetId":"jaw","visibleIds":["jaw"],"view":view},
        {"id":"b","kind":"observe","title":lesson["title"],"instruction":lesson["summary"],
            "modelIds":["muscles"],"targetId":"head","visibleIds":["masseter"]},
        {"id":"c","kind":"observe","title":lesson["title"],"instruction":lesson["summary"],"showModel":false,
            "modelIds":["bones"],"targetId":"jaw","visibleIds":["jaw"],"view":view}
    ]);
    let bytes = Package::new(&lesson.to_string()).unwrap().export().unwrap();
    let files = tar::unpack(&lessons::decompress(&bytes).unwrap()).unwrap();
    let stored: Value = serde_json::from_slice(&files["lesson.json"]).unwrap();
    assert_eq!(stored["preloadModelIds"], json!(["bones", "muscles"]));
    for field in ["modelIds", "targetId", "visibleIds", "view"] {
        assert!(stored["steps"][1].get(field).is_none());
    }
    let scene_ref = |index: usize| stored["steps"][index]["sceneRef"].as_str().unwrap();
    let table = std::str::from_utf8(&files["scenes.jsonl"]).unwrap();
    let rows: Vec<Value> = table
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(rows.len(), 4);
    assert_eq!(
        rows.iter().find(|row| row["section"] == "a").unwrap()["record"]["view"],
        view
    );
    assert_ne!(scene_ref(1), scene_ref(3));
    assert!(!files.keys().any(|path| path.starts_with("scenes/")));

    let open = |files: &Files| {
        let bytes = lessons::compress(&tar::pack(files).unwrap()).unwrap();
        Package::open("scenes.somastudy", &bytes)
    };
    let opened = open(&files).unwrap();
    assert_eq!(opened.lesson, lesson);
    assert_eq!(opened.preload_model_ids.unwrap(), ["bones", "muscles"]);

    for broken in [b"".as_slice(), b"{broken json\n", b"\xff\n"] {
        let mut damaged = files.clone();
        let reference = scene_ref(2);
        let mut bytes = broken.to_vec();
        for (line, row) in table.lines().zip(&rows) {
            if row["section"] != "b" {
                bytes.extend_from_slice(line.as_bytes());
                bytes.push(b'\n');
            }
        }
        damaged.insert("scenes.jsonl".into(), bytes);
        let opened = open(&damaged).unwrap();
        assert_eq!(opened.preload_model_ids, None);
        assert_eq!(opened.lesson["steps"][2]["sceneRef"], reference);
        assert_eq!(opened.lesson["steps"][2]["targetId"], "");
        assert_eq!(
            opened.lesson["steps"][2]["title"],
            lesson["steps"][2]["title"]
        );
        assert_eq!(opened.lesson["steps"][1], lesson["steps"][1]);
        assert_eq!(opened.lesson["steps"][3], lesson["steps"][3]);
        assert_eq!(lesson::scene_index(&opened.lesson, 2), None);
        assert_eq!(lesson::scene_index(&opened.lesson, 1), Some(1));
        let resaved = Package::open("scenes.somastudy", &opened.export().unwrap()).unwrap();
        assert_eq!(resaved.lesson, opened.lesson);
    }
    let mut invalid_preload = files.clone();
    let mut invalid = stored.clone();
    invalid["preloadModelIds"] = json!(["bones"]);
    invalid_preload.insert("lesson.json".into(), invalid.to_string().into_bytes());
    assert!(open(&invalid_preload).is_err());
}

#[test]
fn images_are_decoded_hashed_and_bounded_in_rust() {
    let png = include_bytes!("../../../apps/web/public/home/anatomy.png");
    let image = lessons::image_info(png).unwrap();
    assert_eq!(image.mime, "image/png");
    assert_eq!((image.width, image.height), (640, 640));
    assert_eq!(
        image.path,
        "images/fcae271e76170fe19550dc70c167cf0d73e7da8f67729c346d2a728ef4440376.png"
    );
    assert!(lessons::image_info(b"<svg/>").is_err());
    assert!(lessons::image_info(&png[..24]).is_err());
    assert!(lessons::check_image_size(IMAGE_LIMIT + 1).is_err());
    let mut corrupted = png.to_vec();
    corrupted[16..20].copy_from_slice(&100_000u32.to_be_bytes());
    assert!(lessons::image_info(&corrupted).is_err());
    assert!(lessons::check_image_collection(&vec![(image.path, 1); 129]).is_err());
}
