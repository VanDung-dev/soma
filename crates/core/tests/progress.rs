use catalog::lesson::progress::{Action, AnswerIds, Progress, Step};
use serde_json::{Value, json};
use std::collections::HashSet;

fn steps() -> Vec<Step> {
    serde_json::from_value(json!([
        {"id":"intro","questions":[]},
        {"id":"quiz","questions":[{"id":"q","answerId":"correct"}]},
        {"id":"end","mode":"content","questions":[{"id":"ignored","answerId":"x"}]}
    ]))
    .unwrap()
}

fn playback_json(
    progress: &Progress,
    steps: &[Step],
    issues: &HashSet<String>,
    preview: bool,
) -> Value {
    serde_json::to_value(progress.playback(steps, issues, preview)).unwrap()
}

#[test]
fn locks_ahead_of_reading_or_answers_and_resumes_at_the_boundary() {
    let steps = steps();
    let progress = Progress::from_storage(Some(
        r#"{"position":"removed","read":["intro","quiz","end"]}"#,
    ));
    let state = playback_json(&progress, &steps, &HashSet::new(), false);
    assert_eq!(state["index"], 1);
    assert_eq!(state["awaitingAnswers"], true);
    assert_eq!(state["nextLocked"], true);
    assert_eq!(state["rows"][2]["locked"], true);

    let progress = progress
        .update(
            None,
            Action::Answer {
                step_id: "quiz".into(),
                question_id: "q".into(),
                answer_ids: AnswerIds::Single("correct".into()),
                choice_ids: AnswerIds::Single("correct".into()),
            },
        )
        .unwrap();
    let state = playback_json(&progress, &steps, &HashSet::new(), false);
    assert_eq!(state["awaitingAnswers"], false);
    assert_eq!(state["nextLocked"], false);
    assert_eq!(state["correctQuestions"], json!(["q"]));

    let progress = progress.update(None, Action::Finish).unwrap();
    let state = playback_json(&progress, &steps, &HashSet::new(), false);
    assert_eq!(state["complete"], true);
    assert_eq!(state["index"], 2);
}

#[test]
fn unfinished_sections_must_be_opened_but_never_block_the_lesson() {
    let steps = steps();
    let issues = HashSet::from(["quiz".into()]);
    let progress = Progress::from_storage(Some(r#"{"position":"quiz","read":["intro"]}"#));
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["index"], 1);
    assert_eq!(state["nextLocked"], false);
    assert_eq!(state["rows"][2]["locked"], true);

    let progress =
        Progress::from_storage(Some(r#"{"position":null,"read":["intro","quiz","end"]}"#));
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["complete"], true);
}

#[test]
fn advances_and_marks_each_reading_section_without_waiting() {
    let steps = serde_json::from_value::<Vec<Step>>(json!([
        {"id":"intro","mode":"content","questions":[]},
        {"id":"end","mode":"content","questions":[]}
    ]))
    .unwrap();
    let issues = HashSet::new();
    let progress = Progress::default();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["nextLocked"], false);
    assert_eq!(state["rows"][0]["read"], false);
    assert_eq!(state["rows"][1]["locked"], true);
    let progress = progress
        .update(
            None,
            Action::Advance {
                step_id: "intro".into(),
                next_step_id: Some("end".into()),
            },
        )
        .unwrap();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["index"], 1);
    assert_eq!(state["rows"][0]["read"], true);
    assert_eq!(state["nextLocked"], false);
    let progress = progress
        .update(
            None,
            Action::Advance {
                step_id: "end".into(),
                next_step_id: None,
            },
        )
        .unwrap();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["complete"], true);
    assert_eq!(state["rows"][1]["read"], true);
}

#[test]
fn merges_read_and_answer_records_and_keeps_missing_position_distinct_from_completion() {
    let current = Progress::from_storage(Some(
        r#"{"read":["quiz",3],"answers":{"quiz/q":"stale","invalid":false}}"#,
    ));
    let saved = Progress::from_storage(Some(
        r#"{"position":null,"read":["intro","quiz"],"answers":{"quiz/q":"correct"}}"#,
    ));
    let progress = current
        .update(
            Some(saved),
            Action::Read {
                step_id: "end".into(),
            },
        )
        .unwrap();
    assert_eq!(
        serde_json::to_value(progress).unwrap(),
        json!({"position":"end","read":["intro","quiz","end"],"answers":{"quiz/q":"correct"}})
    );
    assert_eq!(
        serde_json::to_value(Progress::from_storage(Some(r#"{"position":null}"#))).unwrap()["position"],
        Value::Null
    );
    assert!(
        serde_json::to_value(Progress::from_storage(Some("invalid")))
            .unwrap()
            .get("position")
            .is_none()
    );
}

#[test]
fn preview_keeps_read_markers_without_persisted_answers_or_navigation_locks() {
    let steps = steps();
    let progress =
        Progress::from_storage(Some(r#"{"read":["intro"],"answers":{"quiz/q":"correct"}}"#))
            .preview(Some("quiz".into()));
    let state = playback_json(&progress, &steps, &HashSet::from(["quiz".into()]), true);
    assert_eq!(state["index"], 1);
    assert_eq!(state["rows"][0]["read"], true);
    assert_eq!(state["rows"][2]["locked"], false);
    assert_eq!(state["correctQuestions"], json!([]));
    assert!(
        progress
            .update(
                None,
                Action::Answer {
                    step_id: "quiz".into(),
                    question_id: "q".into(),
                    answer_ids: AnswerIds::Single("correct".into()),
                    choice_ids: AnswerIds::Single("incorrect".into()),
                }
            )
            .is_none()
    );
}

#[test]
fn multiple_answers_require_an_exact_set_and_survive_reload() {
    let steps: Vec<Step> = serde_json::from_value(json!([
        {"id":"quiz","questions":[{"id":"q","answerIds":["a","c"]}]}
    ]))
    .unwrap();
    let saved = r#"{"position":"quiz","read":["quiz"],"answers":{"quiz/q":"a"}}"#;
    let submit = |selected: &[&str]| {
        let action = serde_json::from_value(json!({
            "kind":"answer", "stepId":"quiz", "questionId":"q", "answerIds":["a","c"], "choiceIds": selected
        }))
        .unwrap();
        Progress::from_storage(Some(saved)).update(None, action)
    };
    assert_eq!(
        playback_json(
            &Progress::from_storage(Some(saved)),
            &steps,
            &HashSet::new(),
            false
        )["nextLocked"],
        true
    );
    for selected in [&["a"][..], &["a", "b"], &["a", "a"], &["a", "b", "c"]] {
        assert!(submit(selected).is_none());
    }
    let encoded = serde_json::to_string(&submit(&["c", "a"]).unwrap()).unwrap();
    let state = playback_json(
        &Progress::from_storage(Some(&encoded)),
        &steps,
        &HashSet::new(),
        false,
    );
    assert_eq!(state["correctQuestions"], json!(["q"]));
    assert_eq!(state["nextLocked"], false);
}

#[test]
fn checking_a_section_adds_correct_answers_and_never_takes_them_back() {
    let steps: Vec<Step> = serde_json::from_value(json!([
        {"id":"intro","questions":[{"id":"q1","answerIds":["first"]}]},
        {"id":"quiz","questions":[{"id":"q1","answerIds":["a"]},{"id":"q2","answerIds":["b","c"]}]},
        {"id":"end","questions":[]}
    ]))
    .unwrap();
    let saved = r#"{"position":"quiz","read":["intro","quiz"],"answers":{"intro/q1":"first"}}"#;
    let check = |choice_ids: &[&str]| {
        serde_json::from_value(json!({
            "kind":"check_answers", "stepId":"quiz", "answers":[
                {"questionId":"q1", "answerIds":["a"], "choiceIds":["a"]},
                {"questionId":"q2", "answerIds":["b","c"], "choiceIds":choice_ids}
            ]
        }))
        .unwrap()
    };
    let issues = HashSet::new();
    let progress = Progress::from_storage(Some(saved))
        .update(None, check(&[]))
        .unwrap();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["correctQuestions"], json!(["q1"]));
    assert_eq!(state["nextLocked"], true);

    let progress = progress.update(None, check(&["b", "c"])).unwrap();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["correctQuestions"], json!(["q1", "q2"]));
    assert_eq!(state["nextLocked"], false);

    let progress = progress.update(None, check(&["b"])).unwrap();
    let state = playback_json(&progress, &steps, &issues, false);
    assert_eq!(state["correctQuestions"], json!(["q1", "q2"]));
    assert_eq!(state["nextLocked"], false);
    assert_eq!(
        serde_json::to_value(progress).unwrap()["answers"],
        json!({"intro/q1":"first","quiz/q1":"a","quiz/q2":["b","c"]})
    );
}
