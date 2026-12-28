use catalog::lesson::validate;
use serde_json::{Value, json};

fn lesson() -> Value {
    let text = json!({"vi": "Tên", "en": ""});
    json!({
        "id": "lesson", "version": 1, "title": text, "summary": text, "modelId": "bones",
        "steps": [{
            "id": "step", "kind": "observe", "title": text, "instruction": text,
            "targetId": "jaw", "modelTags": [{"structureId": "jaw", "text": text}],
            "questions": [{
                "id": "question", "prompt": text, "explanation": text, "answerId": "a",
                "choices": [{"id": "a", "text": text}, {"id": "b", "text": text}]
            }]
        }]
    })
}

#[test]
fn validation_names_the_part_with_the_wrong_shape() {
    let reason = |path: &str, value: Value| {
        let mut lesson = lesson();
        let (parent, field) = path.rsplit_once('/').unwrap();
        lesson.pointer_mut(parent).unwrap()[field] = value;
        validate(&lesson, true).err().map(|error| error.reason)
    };
    assert_eq!(reason("/unknown", json!(null)), None);
    for (path, value, expected) in [
        ("/version", json!(1.5), "details"),
        ("/author", json!(null), "details"),
        ("/title", json!(["Tên", ""]), "details"),
        ("/modelIds", json!(["bones", "bones"]), "details"),
        ("/steps/0/kind", json!("video"), "stepText"),
        ("/steps/0/showModel", json!(null), "stepText"),
        ("/steps/0/title/html", json!(["fr"]), "stepText"),
        (
            "/steps/0/questions/0/answerIds",
            json!(["a", "b"]),
            "choices",
        ),
        ("/steps/0/questions/0/choices/1/id", json!("a"), "choices"),
        (
            "/steps/0/questions/0/choices/1/text",
            json!(["Tên", ""]),
            "choices",
        ),
        ("/steps/0/targetId", json!(null), "target"),
        ("/steps/0/modelTags/0/position", json!([0.5, 0.5]), "target"),
        ("/steps/0/labelIds", json!([""]), "target"),
    ] {
        assert_eq!(reason(path, value), Some(expected), "{path}");
    }
}
