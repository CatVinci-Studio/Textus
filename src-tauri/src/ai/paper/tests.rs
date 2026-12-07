use super::budget::BudgetKind;
use super::*;
use crate::ai::web::{WebPlan, WEB_FETCH_TOOL};
use serde_json::json;
use std::sync::{Arc, Mutex};

pub(super) fn paper() -> Paper {
    Paper {
        id: "abc123".into(),
        topic: "城市热岛效应".into(),
        genre: Genre::Paper,
        language: "zh".into(),
        target_chars: 8000,
        budget: ResearchBudget::for_paper(),
        stage: PaperStage::Researching,
        sub_helpers: false,
    }
}

fn outline() -> Outline {
    Outline {
        thesis: "Green roofs cool cities measurably.".into(),
        sections: vec![OutlineSection {
            title: "Mechanism".into(),
            key_points: vec!["Albedo".into(), "Evapotranspiration".into()],
            evidence: vec!["n1".into()],
            target_words: 1200,
            figures: vec![FigurePlan {
                kind: FigureKind::Chart,
                spec: "Surface temperature by roof type, from n1".into(),
            }],
        }],
    }
}

fn dossier() -> Dossier {
    Dossier {
        notes: vec![Note {
            id: "n1".into(),
            question: "How much do green roofs cool?".into(),
            claim: "Green roofs lower surface temperature by up to 30 °C.".into(),
            evidence: "Measured on 12 roofs over two summers.".into(),
            quote: Some("up to 30 °C cooler".into()),
            sources: vec![3, 7],
            leads: vec![Lead {
                kind: LeadKind::Data,
                description: "Table 2: temperatures per roof".into(),
                url: Some("https://example.org/study".into()),
            }],
            ..Default::default()
        }],
        sources: Vec::new(),
    }
}

#[test]
fn the_shapes_serialize_in_camel_case_for_the_frontend() {
    let value = serde_json::to_value(outline()).unwrap();
    let section = &value["sections"][0];
    assert_eq!(
        section["keyPoints"],
        json!(["Albedo", "Evapotranspiration"])
    );
    assert_eq!(section["targetWords"], json!(1200));
    assert_eq!(section["figures"][0]["kind"], json!("chart"));
    let paper = serde_json::to_value(paper()).unwrap();
    assert_eq!(paper["targetChars"], json!(8000));
    assert_eq!(paper["budget"]["limits"]["paperLookups"], json!(30));
    let event = serde_json::to_value(PaperEvent::Section {
        index: 2,
        status: SectionStatus::Drafted,
    })
    .unwrap();
    assert_eq!(
        event,
        json!({"type": "section", "index": 2, "status": "drafted"})
    );
    let phase = serde_json::to_value(PaperEvent::Phase {
        phase: PaperPhase::AwaitingOutline,
    })
    .unwrap();
    assert_eq!(phase, json!({"type": "phase", "phase": "awaitingOutline"}));
}

#[test]
fn a_note_without_a_quote_still_reads() {
    let note: Note = serde_json::from_value(json!({
        "id": "n2", "question": "q", "claim": "c", "evidence": "e",
        "sources": [], "leads": []
    }))
    .unwrap();
    assert_eq!(note.quote, None);
}

#[test]
fn a_saved_paper_loads_back_whole() {
    let root = tempfile::tempdir().unwrap();
    let files = PaperFiles {
        paper: paper(),
        dossier: dossier(),
        outline: Some(outline()),
    };
    save(root.path(), &files).unwrap();
    let dir = root.path().join("papers/abc123");
    for name in ["paper.json", "dossier.json", "outline.json"] {
        assert!(dir.join(name).is_file(), "{name}");
    }
    assert_eq!(load(root.path(), "abc123").unwrap(), files);
}

#[test]
fn a_paper_not_yet_researched_or_outlined_loads_empty() {
    let root = tempfile::tempdir().unwrap();
    let files = PaperFiles {
        paper: paper(),
        dossier: Dossier::default(),
        outline: None,
    };
    save(root.path(), &files).unwrap();
    assert!(!root.path().join("papers/abc123/outline.json").exists());
    assert_eq!(load(root.path(), "abc123").unwrap(), files);
}

#[test]
fn a_missing_or_unsafe_paper_id_is_an_error() {
    let root = tempfile::tempdir().unwrap();
    assert!(load(root.path(), "nothere").is_err());
    for id in ["../x", "", "A1", "a/b"] {
        assert!(load(root.path(), id).is_err(), "{id}");
    }
    let mut bad = paper();
    bad.id = "../../escape".into();
    let files = PaperFiles {
        paper: bad,
        dossier: Dossier::default(),
        outline: None,
    };
    assert!(save(root.path(), &files).is_err());
    assert!(!root.path().join("papers").exists());
}

#[test]
fn a_paper_without_a_project_is_kept_in_the_scratch_folder() {
    let scratch = tempfile::tempdir().unwrap();
    let root = store::root_in(scratch.path(), None, Some("abc123")).unwrap();
    assert_eq!(root, scratch.path());
}

#[test]
fn a_scratch_paper_moves_into_the_project_once_there_is_one() {
    let scratch = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let files = PaperFiles {
        paper: paper(),
        dossier: dossier(),
        outline: Some(outline()),
    };
    save(scratch.path(), &files).unwrap();
    store::save_section(scratch.path(), "abc123", 0, "# One").unwrap();
    let root = store::root_in(
        scratch.path(),
        Some(project.path().to_path_buf()),
        Some("abc123"),
    )
    .unwrap();
    assert_eq!(root, project.path());
    assert_eq!(load(&root, "abc123").unwrap(), files);
    assert_eq!(
        load_section(&root, "abc123", 0).unwrap().as_deref(),
        Some("# One")
    );
    assert!(!scratch.path().join("papers/abc123").exists());
}

#[test]
fn a_paper_already_in_the_project_is_not_replaced_by_a_scratch_one() {
    let scratch = tempfile::tempdir().unwrap();
    let project = tempfile::tempdir().unwrap();
    let mut kept = PaperFiles {
        paper: paper(),
        dossier: dossier(),
        outline: None,
    };
    save(project.path(), &kept).unwrap();
    kept.paper.topic = "Scratch".into();
    save(scratch.path(), &kept).unwrap();
    let root = store::root_in(
        scratch.path(),
        Some(project.path().to_path_buf()),
        Some("abc123"),
    )
    .unwrap();
    assert_eq!(load(&root, "abc123").unwrap().paper, paper());
}

#[test]
fn new_ids_are_valid_and_differ() {
    let a = new_id();
    std::thread::sleep(std::time::Duration::from_millis(1));
    let b = new_id();
    assert_ne!(a, b);
    assert!(store::paper_dir(std::path::Path::new("/p"), &a).is_ok());
}

#[test]
fn the_budget_refuses_once_a_kind_is_spent_and_leaves_the_others() {
    let mut budget = ResearchBudget::new(BudgetCounts {
        searches: 2,
        fetches: 1,
        paper_lookups: 0,
        images: 1,
        model_steps: 0,
    });
    assert!(budget.take(BudgetKind::Search));
    assert!(budget.take(BudgetKind::Search));
    assert!(!budget.take(BudgetKind::Search));
    assert!(!budget.take(BudgetKind::PaperLookup));
    assert_eq!(
        budget.remaining(),
        BudgetCounts {
            searches: 0,
            fetches: 1,
            paper_lookups: 0,
            images: 1,
            model_steps: 0,
        }
    );
    assert_eq!(budget.used.searches, 2);
}

#[tokio::test]
async fn web_plans_sharing_a_budget_spend_it_together() {
    let shared = Arc::new(SharedBudget::new(ResearchBudget::new(BudgetCounts {
        fetches: 3,
        ..BudgetCounts::default()
    })));
    let helpers: Vec<WebPlan> = (0..2)
        .map(|_| WebPlan::new(true, None, None, &[]).with_budget(shared.clone()))
        .collect();
    // This computer is refused at once, and the read still counts.
    let fetch = r#"{"url":"http://127.0.0.1:8080/"}"#;
    for web in [&helpers[0], &helpers[1], &helpers[0]] {
        let out = web.execute(WEB_FETCH_TOOL, fetch, "").await;
        assert!(out.contains("private network"), "{out}");
    }
    let out = helpers[1].execute(WEB_FETCH_TOOL, fetch, "").await;
    assert!(out.contains("That's the 3 pages"), "{out}");
    assert_eq!(shared.snapshot().remaining().fetches, 0);
}

#[test]
fn questions_are_read_from_the_answer_each_once() {
    assert_eq!(
        research::parse_questions(&serde_json::json!({
            "questions": ["What is it?", "What is it?", " Who uses it? ", 3]
        })),
        ["What is it?", "Who uses it?"]
    );
    assert!(research::parse_questions(&serde_json::Value::Null).is_empty());
}

/// A model that plans two questions, and as each question's helper keeps
/// one good note, tries two bad ones, then stops.
struct Scripted;

impl crate::ai::agent::Model for Scripted {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let step = if tools.iter().any(|t| t.name == "plan_research") {
            StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                call_id: "plan".into(),
                name: "plan_research".into(),
                arguments: json!({"questions": ["How do green roofs cool a street?", "What do city measurements show?"]}).to_string(),
                reasoning: None,
            }])
        } else if turns.len() == 1 {
            let AgentTurn::User { text, .. } = &turns[0] else {
                panic!()
            };
            let call = |id: &str, args: serde_json::Value| AgentTurn::ToolCall {
                call_id: format!("{id}-{}", text.len()),
                name: notes::ADD_NOTE_TOOL.into(),
                arguments: args.to_string(),
                reasoning: None,
            };
            StepResult::ToolCalls(vec![
                call(
                    "good",
                    json!({"claim": text, "evidence": "2 °C cooler at noon.", "sources": ["https://example.org/study"], "leads": [{"kind": "data", "description": "hourly table"}]}),
                ),
                call(
                    "unknown",
                    json!({"claim": "x", "evidence": "y", "sources": ["7"]}),
                ),
                call(
                    "bare",
                    json!({"claim": "x", "evidence": "y", "sources": []}),
                ),
            ])
        } else {
            StepResult::Done("Covered.".into())
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn research_plans_questions_and_keeps_each_helper_s_sourced_notes() {
    let budget = Arc::new(SharedBudget::new(ResearchBudget::for_paper()));
    let web = WebPlan::new(true, None, None, &[]).with_budget(budget.clone());
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: PaperEvent| events.lock().unwrap().push(e);
    let (tools, ctx) = research_tests::kit(None, None, Vec::new());
    let kit = research::Kit {
        tools: &tools,
        ctx: &ctx,
    };
    let dossier = research::research(
        &Scripted,
        &paper(),
        &web,
        &budget,
        &send,
        &kit,
        research::Progress::none(),
    )
    .await
    .unwrap();

    // One note per question kept; the unknown number and the unsourced one
    // were refused.
    assert_eq!(dossier.notes.len(), 2);
    assert_eq!(dossier.notes[0].id, "n1");
    assert_eq!(dossier.notes[1].id, "n2");
    assert_eq!(
        dossier.notes[0].question,
        "How do green roofs cool a street?"
    );
    assert!(dossier.notes[0]
        .claim
        .contains("How do green roofs cool a street?"));
    assert_eq!(dossier.notes[0].leads[0].kind, LeadKind::Data);
    // Both helpers cited the same page: one number for the whole paper.
    assert_eq!(dossier.notes[0].sources, vec![1]);
    assert_eq!(dossier.notes[1].sources, vec![1]);
    assert_eq!(dossier.sources.len(), 1);
    assert_eq!(dossier.sources[0].url, "https://example.org/study");

    let events = events.into_inner().unwrap();
    assert_eq!(
        events[0],
        PaperEvent::Phase {
            phase: PaperPhase::Planning
        }
    );
    // The questions are shown before the helpers start on them.
    assert_eq!(
        events[1],
        PaperEvent::Questions {
            questions: vec![
                "How do green roofs cool a street?".into(),
                "What do city measurements show?".into(),
            ]
        }
    );
    assert_eq!(
        events[2],
        PaperEvent::Phase {
            phase: PaperPhase::Researching
        }
    );
    let budgets = events
        .iter()
        .filter(|e| matches!(e, PaperEvent::Budget { .. }))
        .count();
    assert_eq!(budgets, 2);
    // Each kept note is told as it is kept; the refused ones aren't.
    let mut kept: Vec<(u32, String)> = events
        .iter()
        .filter_map(|e| match e {
            PaperEvent::Activity {
                question,
                tool,
                arguments,
            } if tool == notes::ADD_NOTE_TOOL => Some((*question, arguments.clone())),
            _ => None,
        })
        .collect();
    kept.sort();
    assert_eq!(kept.len(), 2);
    assert_eq!(kept[0].0, 0);
    assert!(kept[0].1.contains("green roofs"), "{}", kept[0].1);
    let mut done: Vec<_> = events
        .iter()
        .filter(|e| matches!(e, PaperEvent::QuestionDone { .. }))
        .collect();
    done.sort_by_key(|e| match e {
        PaperEvent::QuestionDone { question, .. } => *question,
        _ => 0,
    });
    assert_eq!(
        done,
        [
            &PaperEvent::QuestionDone {
                question: 0,
                notes: 1,
                failed: false
            },
            &PaperEvent::QuestionDone {
                question: 1,
                notes: 1,
                failed: false
            },
        ]
    );
}

#[test]
fn a_note_s_claim_is_told_in_one_line() {
    let long = "城".repeat(300);
    let clipped = model::clip(&long);
    assert_eq!(clipped.chars().count(), 120);
    assert!(clipped.ends_with('…'));
}

#[test]
fn the_planner_s_stream_is_sent_as_its_tail_a_few_times_a_second() {
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: PaperEvent| events.lock().unwrap().push(e);
    let tail = stream::ThinkingTail::new(&send);
    tail.push("First   the\nbackground. ");
    // Straight after: held back, but gathered.
    tail.push(&"x".repeat(2000));
    let events = events.into_inner().unwrap();
    assert_eq!(
        events,
        [PaperEvent::Thinking {
            text: "First the background.".into()
        }]
    );
    assert_eq!(stream::tail("abcdef", 3), "def");
    assert_eq!(stream::tail("绿化城市", 2), "城市");
    assert_eq!(stream::tail("ab", 5), "ab");
}

#[tokio::test]
async fn a_note_s_sources_must_be_known_numbers_or_addresses() {
    let web = WebPlan::new(true, None, None, &[]);
    assert_eq!(web.source_number("https://a.example/"), Some(1));
    assert_eq!(web.source_number("[1]"), Some(1));
    assert_eq!(web.source_number(" 1 "), Some(1));
    assert_eq!(web.source_number("2"), None);
    assert_eq!(web.source_number("a.example"), None);
}

/// Plans two questions; its helpers keep nothing.
struct Empty;

impl crate::ai::agent::Model for Empty {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        _turns: &'a [aicompat::agent::AgentTurn],
        tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        let reply = if tools.iter().any(|t| t.name == "plan_research") {
            r#"{"questions": ["First question here?", "Second question here?"]}"#
        } else {
            "Nothing found."
        };
        Box::pin(async move { Ok(aicompat::agent::StepResult::Done(reply.into())) })
    }
}

#[tokio::test]
async fn research_that_keeps_nothing_fails_with_a_reason() {
    let budget = SharedBudget::new(ResearchBudget::for_paper());
    let web = WebPlan::new(true, None, None, &[]);
    let (tools, ctx) = research_tests::kit(None, None, Vec::new());
    let kit = research::Kit {
        tools: &tools,
        ctx: &ctx,
    };
    let err = research::research(
        &Empty,
        &paper(),
        &web,
        &budget,
        &|_| {},
        &kit,
        research::Progress::none(),
    )
    .await
    .unwrap_err();
    assert!(err.contains("found nothing to write from"), "{err}");
}

/// `outline()` with `n` copies of its section, each `words` long.
pub(super) fn outline_of(n: usize, words: u32) -> Outline {
    let mut o = outline();
    let section = OutlineSection {
        target_words: words,
        ..o.sections[0].clone()
    };
    o.sections = vec![section; n];
    o
}

#[test]
fn an_outline_is_checked_for_everything_at_once() {
    let d = dossier();
    assert_eq!(
        outline::problems(
            &outline_of(4, 2000),
            &d,
            8000,
            &outline::Shape::new(3200, 6)
        ),
        Vec::<String>::new()
    );

    let mut bad = outline_of(4, 2000);
    bad.thesis = " ".into();
    bad.sections[1].evidence = vec!["n9".into()];
    bad.sections[2].key_points = vec![" ".into()];
    for s in &mut bad.sections {
        s.figures.clear();
    }
    bad.sections[0].figures = vec![
        FigurePlan {
            kind: FigureKind::Generated,
            spec: "a".into(),
        },
        FigurePlan {
            kind: FigureKind::Generated,
            spec: "b".into(),
        },
    ];
    let found = outline::problems(&bad, &d, 8000, &outline::Shape::new(3200, 1)).join("\n");
    assert!(found.contains("`thesis` is empty"), "{found}");
    assert!(
        found.contains("notes that don't exist: [\"n9\"]"),
        "{found}"
    );
    assert!(
        found.contains("Section 3 (\"Mechanism\") has no key points"),
        "{found}"
    );
    assert!(
        found.contains("2 generated pictures, but only 1"),
        "{found}"
    );
    // Two figures for four sections is enough; lengths add to 8000.
    assert!(!found.contains("figures for"), "{found}");

    let found =
        outline::problems(&outline_of(2, 100), &d, 8000, &outline::Shape::new(3200, 6)).join("\n");
    assert!(found.contains("2 sections"), "{found}");
    assert!(found.contains("add up to 200"), "{found}");
}

#[test]
fn english_lengths_are_in_words_and_chinese_in_characters() {
    assert_eq!(outline::target_units(&paper()), 8000);
    let english = Paper {
        language: "en-GB".into(),
        ..paper()
    };
    assert_eq!(outline::target_units(&english), 1333);
}

/// Sends a wrong outline, then the right one.
struct Outliner(std::sync::atomic::AtomicUsize);

impl crate::ai::agent::Model for Outliner {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let n = self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let AgentTurn::User { text, .. } = &turns[0] else {
            panic!()
        };
        assert!(
            text.contains("n1 - Green roofs lower surface temperature"),
            "{text}"
        );
        let submit = |o: &Outline| {
            StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                call_id: format!("c{n}"),
                name: outline::SUBMIT_OUTLINE_TOOL.into(),
                arguments: serde_json::to_string(o).unwrap(),
                reasoning: None,
            }])
        };
        let step = match n {
            0 => submit(&outline_of(1, 8000)),
            1 => {
                let AgentTurn::ToolResult { output, .. } = turns.last().unwrap() else {
                    panic!()
                };
                assert!(output.contains("Not kept"), "{output}");
                submit(&outline_of(9, 900))
            }
            _ => StepResult::Done("Outlined.".into()),
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn the_outline_is_sent_back_until_it_holds() {
    let model = Outliner(Default::default());
    let made = outline::make_outline(&model, &paper(), &dossier(), &|_| {})
        .await
        .unwrap();
    assert_eq!(made.sections.len(), 9);
}

#[test]
fn an_edited_outline_drops_what_it_can_t_use_and_needs_titles() {
    let d = dossier();
    let mut edited = outline_of(2, 500);
    edited.sections[0].evidence = vec!["n1".into(), "n42".into()];
    edited.sections[0].key_points = vec!["Albedo".into(), "  ".into()];
    edited.sections[1].figures[0].spec = " ".into();
    let kept = outline::as_edited(edited, &d).unwrap();
    assert_eq!(kept.sections[0].evidence, ["n1"]);
    assert_eq!(kept.sections[0].key_points, ["Albedo"]);
    assert!(kept.sections[1].figures.is_empty());

    let mut untitled = outline_of(1, 500);
    untitled.sections[0].title = " ".into();
    assert!(outline::as_edited(untitled, &d).is_err());
    assert!(outline::as_edited(Outline::default(), &d).is_err());
}

pub(super) fn drafting_dossier() -> Dossier {
    Dossier {
        sources: vec![aicompat::agent::Source {
            n: 3,
            url: "https://example.org/study".into(),
            title: "Study".into(),
        }],
        ..dossier()
    }
}

/// A section of `n` words citing source 3, with `extra` after it.
pub(super) fn section_text(n: usize, extra: &str) -> String {
    format!(
        "{} roofs cool [3](https://example.org/study).\n\n{extra}",
        "Green ".repeat(n)
    )
}

#[test]
fn a_section_is_checked_for_length_citations_and_figures() {
    let mut section = outline().sections.remove(0);
    section.target_words = 100;
    section.figures = vec![
        FigurePlan {
            kind: FigureKind::Mermaid,
            spec: "flow".into(),
        },
        FigurePlan {
            kind: FigureKind::Chart,
            spec: "temps".into(),
        },
    ];
    let sources = vec![(3, "https://example.org/study".to_string())];
    let chart =
        "```chart\n{\"type\": \"bar\", \"labels\": [\"a\"], \"series\": [{\"data\": [12]}]}\n```";
    let good = section_text(
        97,
        &format!("```mermaid\nflowchart LR\n  A --> B\n```\n\n{chart}"),
    );
    assert_eq!(
        checks::problems(&good, &section, &sources, "en"),
        Vec::<checks::Problem>::new()
    );

    let bad = format!(
        "{} cool [3](https://wrong.example/) and [4](https://x.example/) and [3] alone.\n\n```chart\n{{\"type\": \"radar\", \"series\": []}}\n```",
        "Green ".repeat(20)
    );
    // A source's number is the citation: its address is the source's,
    // however it was written, and alone it is linked too.
    let bad = checks::linked(&bad, &sources);
    assert!(
        bad.contains("cool [3](https://example.org/study) and [4](https://x.example/) and [3](https://example.org/study) alone."),
        "{bad}"
    );
    let found = checks::problems(&bad, &section, &sources, "en").join("\n");
    assert!(
        found.contains("Far too short: 24 against about 100"),
        "{found}"
    );
    assert!(
        found.contains("[4] isn't one of this section's sources"),
        "{found}"
    );
    assert!(found.contains("Chart 1: \"type\" \"radar\""), "{found}");
    assert!(
        found.contains("1 planned diagram(s), 0 ```mermaid"),
        "{found}"
    );
    let uncited = format!("{} cool.", "Green ".repeat(97));
    let found = checks::problems(&uncited, &section, &sources, "en").join("\n");
    assert!(found.contains("Nothing is cited"), "{found}");
    let alone = checks::linked("Cool [9] and [3].", &sources);
    assert_eq!(alone, "Cool [9] and [3](https://example.org/study).");
    let found = checks::problems(&alone, &section, &sources, "en").join("\n");
    assert!(
        found.contains("[9] isn't one of this section's sources"),
        "{found}"
    );
}

#[test]
fn chinese_sections_count_characters_and_skip_figures() {
    assert_eq!(checks::length("屋顶 绿化\n降温", "zh-CN"), 6);
    assert_eq!(checks::length("Green roofs cool", "en"), 3);
}

/// Writes every section, the second only on its second try.
struct Writer(std::sync::atomic::AtomicUsize);

impl crate::ai::agent::Model for Writer {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let AgentTurn::User { text, .. } = &turns[0] else {
            panic!()
        };
        assert!(text.contains("[3](https://example.org/study)"), "{text}");
        let second = text.contains("\"Second\"");
        let step = match turns.last() {
            Some(AgentTurn::User { .. }) => {
                let words = if second { 10 } else { 97 };
                let body = section_text(words, "```chart\n{\"series\": [{\"data\": [1]}]}\n```");
                StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                    call_id: format!("first-{second}"),
                    name: draft::SUBMIT_SECTION_TOOL.into(),
                    arguments: json!({ "markdown": body }).to_string(),
                    reasoning: None,
                }])
            }
            Some(AgentTurn::ToolResult { output, .. }) if output.contains("Not kept") => {
                self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                let body = section_text(97, "```chart\n{\"series\": [{\"data\": [1]}]}\n```");
                StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                    call_id: "again".into(),
                    name: draft::SUBMIT_SECTION_TOOL.into(),
                    arguments: json!({ "markdown": body }).to_string(),
                    reasoning: None,
                }])
            }
            _ => StepResult::Done("Written.".into()),
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn sections_are_handed_on_in_order_under_their_headings() {
    let mut plan = outline_of(3, 100);
    plan.sections[1].title = "Second".into();
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let writer = Writer(Default::default());
    let started = std::sync::Mutex::new(Vec::new());
    let mut handed = Vec::new();
    draft::draft(
        &writer,
        &english,
        &plan,
        &drafting_dossier(),
        &[],
        &|i| started.lock().unwrap().push(i),
        &mut |i, md: &str| {
            handed.push((i, md.lines().next().unwrap().to_string()));
            Ok(())
        },
        &|_| {},
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        handed,
        [
            (0, "## Mechanism".to_string()),
            (1, "## Second".to_string()),
            (2, "## Mechanism".to_string())
        ]
    );
    assert_eq!(writer.0.load(std::sync::atomic::Ordering::SeqCst), 1);
    let mut started = started.into_inner().unwrap();
    started.sort();
    assert_eq!(started, [0, 1, 2]);
}

#[test]
fn a_section_draft_is_kept_beside_its_paper() {
    let root = tempfile::tempdir().unwrap();
    save_section(root.path(), "abc123", 1, "## Two\n\nText.").unwrap();
    assert_eq!(
        load_section(root.path(), "abc123", 1).unwrap().as_deref(),
        Some("## Two\n\nText.")
    );
    assert_eq!(load_section(root.path(), "abc123", 0).unwrap(), None);
    assert!(save_section(root.path(), "../x", 0, "").is_err());
}

#[test]
fn a_review_report_is_read_in_order_and_capped_per_section() {
    let issue = |n: u32, p: &str| json!({"section": n, "problem": p, "fix": "fix it"});
    let args = json!({"issues": [
        issue(2, "a"), issue(2, "b"), issue(1, "c"), issue(2, "d"), issue(2, "e"), issue(1, " ")
    ]})
    .to_string();
    let issues = review::read_issues(&args, 2).unwrap();
    let got: Vec<(usize, &str)> = issues
        .iter()
        .map(|i| (i.section, i.problem.as_str()))
        .collect();
    assert_eq!(got, [(1, "a"), (1, "b"), (0, "c"), (1, "d")]);
    assert!(
        review::read_issues(&json!({"issues": [issue(3, "x")]}).to_string(), 2)
            .unwrap_err()
            .contains("no section 3")
    );
    assert_eq!(review::read_issues(r#"{"issues": []}"#, 2).unwrap(), vec![]);
    assert!(review::read_issues("{}", 2).is_err());
}

/// Reviews by faulting sections 1 and 2; revises section 1 well and
/// section 2 never in a form that holds.
struct Reviser;

impl crate::ai::agent::Model for Reviser {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let AgentTurn::User { text, .. } = &turns[0] else {
            panic!()
        };
        let call = |name: &str, args: serde_json::Value| {
            StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                call_id: format!("c{}", turns.len()),
                name: name.into(),
                arguments: args.to_string(),
                reasoning: None,
            }])
        };
        let done = matches!(turns.last(), Some(AgentTurn::ToolResult { output, .. }) if output.starts_with("Kept") || output.starts_with("Reported"));
        let step = if done || turns.len() > 6 {
            StepResult::Done("Done.".into())
        } else if tools[0].name == review::REPORT_ISSUES_TOOL {
            assert!(text.contains("<section number=\"2\">"), "{text}");
            call(
                review::REPORT_ISSUES_TOOL,
                json!({"issues": [
                    {"section": 1, "problem": "Repeats section 2", "fix": "Cut the overlap"},
                    {"section": 2, "problem": "Figure never mentioned", "fix": "Refer to it"}
                ]}),
            )
        } else {
            assert!(
                text.contains("A reviewer who read the whole paper"),
                "{text}"
            );
            // Section 2's revision cites nothing: a hard problem, never kept.
            let markdown = if text.contains("Cut the overlap") {
                section_text(97, "```chart\n{\"series\": [{\"data\": [1]}]}\n```")
            } else {
                "Roofs cool.".to_string()
            };
            call(draft::SUBMIT_SECTION_TOOL, json!({ "markdown": markdown }))
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn faulted_sections_are_revised_once_and_a_failed_revision_keeps_the_draft() {
    let plan = outline_of(2, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let mut sections = vec![
        "## Mechanism\n\nFirst draft.".to_string(),
        "## Mechanism\n\nSecond draft.".to_string(),
    ];
    let issues = review::review(&Reviser, &english, &plan, &sections)
        .await
        .unwrap();
    assert_eq!(issues.len(), 2);
    let revising = std::sync::Mutex::new(Vec::new());
    let changed = review::revise(
        &Reviser,
        &english,
        &plan,
        &drafting_dossier(),
        &mut sections,
        &issues,
        &|i| revising.lock().unwrap().push(i),
        &|_| {},
        None,
    )
    .await;
    assert_eq!(changed, [0]);
    assert!(
        sections[0].starts_with("## Mechanism\n\nGreen Green"),
        "{}",
        sections[0]
    );
    assert_eq!(sections[1], "## Mechanism\n\nSecond draft.");
    let mut revising = revising.into_inner().unwrap();
    revising.sort();
    assert_eq!(revising, [0, 1]);
}

#[test]
fn a_chart_s_categories_labels_and_source_are_checked() {
    let mut section = outline().sections.remove(0);
    section.target_words = 100;
    section.figures = vec![FigurePlan {
        kind: FigureKind::Chart,
        spec: "votes".into(),
    }];
    let found = |chart: &str| {
        checks::problems(
            &section_text(97, &format!("```chart\n{chart}\n```")),
            &section,
            &[(3, "https://example.org/study".to_string())],
            "en",
        )
        .join("\n")
    };
    assert!(
        found(r#"{"x": ["Mayor", "President"], "series": [{"data": [57, 50]}]}"#)
            .contains("the categories go in \"labels\"")
    );
    assert!(found(r#"{"labels": ["a"], "series": [{"data": [1, 2]}]}"#)
        .contains("1 \"labels\" for 2 data points"));
    assert!(
        found(r#"{"labels": ["a"], "series": [{"data": [1]}], "source": "n28、n9"}"#)
            .contains("by their numbers")
    );
    assert_eq!(
        found(r#"{"labels": ["a"], "series": [{"data": [1]}], "source": "Election commission"}"#),
        ""
    );
}

#[test]
fn figures_are_numbered_through_the_paper_and_captioned_by_what_they_show() {
    let mut sections = vec![
        "## One\n\nText.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```rust\nfn main() {}\n```".to_string(),
        "## Two\n\n```chart\n{\"title\": \"Temperatures\", \"caption\": \"Roof surfaces at noon\", \"series\": [{\"data\": [1]}]}\n```\n\n![A green roof in Basel](textus-picture:16:9 a roof)\n\n<!-- textus-figure web: satellite heat map -->".to_string(),
    ];
    assert_eq!(finish::number_figures(&mut sections, "zh-CN"), 4);
    assert!(
        sections[0].contains("```\n\n*图 1*\n\n```rust"),
        "{}",
        sections[0]
    );
    assert!(!sections[0].contains("图 2"), "a code block is no figure");
    assert!(
        sections[1].contains("```\n\n*图 2　Roof surfaces at noon*"),
        "{}",
        sections[1]
    );
    // Said once, under the chart, not drawn in it as well.
    assert!(!sections[1].contains("\"caption\""), "{}", sections[1]);
    assert!(
        sections[1].contains("\"title\":\"Temperatures\""),
        "{}",
        sections[1]
    );
    assert!(
        sections[1].contains("(textus-picture:16:9 a roof)\n\n*图 3　A green roof in Basel*"),
        "{}",
        sections[1]
    );
    assert!(
        sections[1].ends_with("-->\n\n*图 4　satellite heat map*"),
        "{}",
        sections[1]
    );

    let mut english = vec!["```chart\n{\"title\": \"Temps\", \"series\": []}\n```".to_string()];
    finish::number_figures(&mut english, "en");
    assert!(english[0].ends_with("*Figure 1. Temps*"), "{}", english[0]);
}

#[test]
fn the_references_list_only_what_the_text_cites_in_number_order() {
    let mut d = drafting_dossier();
    d.sources.push(aicompat::agent::Source {
        n: 1,
        url: "https://a.example/".into(),
        title: String::new(),
    });
    d.sources.push(aicompat::agent::Source {
        n: 9,
        url: "https://unused.example/".into(),
        title: "Unused".into(),
    });
    let sections = vec![
        "Cool [3](https://example.org/study).".to_string(),
        "Again [3](https://example.org/study) and [1](https://a.example/).".to_string(),
    ];
    assert_eq!(
        finish::references(
            &sections,
            &d,
            finish::references_heading("zh", Genre::Paper)
        )
        .unwrap(),
        "## 参考文献\n\n\\[1\\] <https://a.example/>\n\n\\[3\\] Study. <https://example.org/study>"
    );
    assert!(finish::references(
        &sections,
        &d,
        finish::references_heading("zh-Hant", Genre::Paper)
    )
    .unwrap()
    .starts_with("## 參考文獻"));
    assert!(finish::references(
        &sections,
        &d,
        finish::references_heading("en-US", Genre::Paper)
    )
    .unwrap()
    .starts_with("## References"));
    assert_eq!(
        finish::references(
            &["No citations.".to_string()],
            &d,
            finish::references_heading("en", Genre::Paper)
        ),
        None
    );
}

/// Answers the opening step with `reply`.
struct Opener(&'static str);

impl crate::ai::agent::Model for Opener {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        _turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        let reply = self.0.to_string();
        Box::pin(async move { Ok(aicompat::agent::StepResult::Done(reply)) })
    }
}

#[tokio::test]
async fn the_opening_is_a_title_and_an_abstract_or_the_topic_alone() {
    let made = finish::opening(
        &Opener("Here: {\"title\": \"屋顶绿化如何为城市降温\", \"abstract\": \"本文综述……\"}"),
        &paper(),
        &outline(),
        &[],
    )
    .await;
    assert_eq!(made, "# 屋顶绿化如何为城市降温\n\n**摘要**：本文综述……");
    let english = Paper {
        language: "en".into(),
        topic: "Green roofs".into(),
        ..paper()
    };
    let made = finish::opening(
        &Opener("{\"title\": \"Cooler roofs\", \"abstract\": \"We review…\"}"),
        &english,
        &outline(),
        &[],
    )
    .await;
    assert_eq!(made, "# Cooler roofs\n\n**Abstract:** We review…");
    let fallback = finish::opening(&Opener("Sorry."), &english, &outline(), &[]).await;
    assert_eq!(fallback, "# Green roofs");
}

#[tokio::test]
async fn picture_lines_are_begun_up_to_the_limit_and_the_rest_left_out() {
    let run = crate::ai::images::ImageRun::offline(2);
    let text = "Intro.\n\n![Roof](textus-picture:16:9 a green roof)\n\nMid.\n\n![Map](textus-picture:4:3 a heat map)\n\n![Third](textus-picture:1:1 one too many)\n\nEnd.";
    let (placed, unmade) = crate::ai::images::place_pictures(&run, text);
    assert_eq!(placed.matches("](textus-generated:").count(), 2, "{placed}");
    assert!(placed.contains("![Roof](textus-generated:"), "{placed}");
    assert!(!placed.contains("textus-picture:"), "{placed}");
    assert!(!placed.contains("\n\n\n"), "{placed}");
    assert_eq!(unmade.len(), 1);
    assert!(placed.ends_with("End."));
    assert_eq!(finish::without_pictures(text), "Intro.\n\nMid.\n\nEnd.");
}

#[test]
fn a_citation_in_a_chart_stays_valid_json() {
    let section = "See [3](https://a.example/x).\n\n```chart\n{\"type\": \"bar\", \"x\": [\"a\"], \"series\": [{\"name\": \"n\", \"data\": [1]}], \"source\": \"Survey [3](https://a.example/x)\"}\n```\n\nAfter [3](https://a.example/x).";
    let plain = finish::plain_citations(section);
    assert!(plain.starts_with("See [\\[3\\]](#ref-3)."), "{plain}");
    assert!(plain.ends_with("After [\\[3\\]](#ref-3)."), "{plain}");
    let body = plain
        .split("```chart\n")
        .nth(1)
        .unwrap()
        .split("\n```")
        .next()
        .unwrap();
    let spec: serde_json::Value = serde_json::from_str(body).expect(body);
    assert_eq!(spec["source"], "Survey [3]");
}

#[test]
fn the_paper_is_assembled_with_its_own_citation_numbers() {
    let section = "Cooler [3](https://example.org/study), as [12](https://b.example/x?y=1) found.";
    assert_eq!(
        finish::plain_citations(section),
        "Cooler [\\[3\\]](#ref-3), as [\\[12\\]](#ref-12) found."
    );
    assert_eq!(
        finish::assemble(
            "# Title",
            &["## One\n\nA.\n".into(), "## Two\n\nB.".into()],
            Some("## References\n\nR.")
        ),
        "# Title\n\n## One\n\nA.\n\n## Two\n\nB.\n\n## References\n\nR."
    );
    assert_eq!(finish::assemble("# Title", &[], None), "# Title");
}

#[test]
fn a_paper_card_s_turns_are_not_sent_to_the_model() {
    use aicompat::agent::AgentTurn;
    let card = AgentTurn::ToolCall {
        call_id: "paper-1".into(),
        name: crate::ai::agent::PAPER_TURN.into(),
        arguments: "{}".into(),
        reasoning: None,
    };
    let result = AgentTurn::ToolResult {
        call_id: "paper-1".into(),
        output: "{}".into(),
        refused: None,
        images: Vec::new(),
    };
    let kept = crate::ai::agent::without_memory_turns(vec![
        AgentTurn::user("Write a paper"),
        card,
        result,
        AgentTurn::assistant("Written."),
    ]);
    assert_eq!(kept.len(), 2);
}

#[test]
fn a_reference_file_s_address_has_no_spaces_and_reads_back() {
    let address = sources::reference_address("references/Tides 2024/潮汐.md");
    assert!(!address.contains(' '), "{address}");
    assert!(address.starts_with("references/Tides%202024/"), "{address}");
    assert_eq!(
        sources::reference_path(&address).as_deref(),
        Some("references/Tides 2024/潮汐.md")
    );
    assert_eq!(sources::reference_path("https://a.example/"), None);
}

/// Searches the library, keeps a note citing the file, and tries to read
/// outside the project folder.
struct Librarian;

impl crate::ai::agent::Model for Librarian {
    fn step<'a>(
        &'a self,
        instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let call = |id: &str, name: &str, args: serde_json::Value| AgentTurn::ToolCall {
            call_id: id.into(),
            name: name.into(),
            arguments: args.to_string(),
            reasoning: None,
        };
        let step = if tools.iter().any(|t| t.name == "plan_research") {
            StepResult::Done(
                r#"{"questions": ["How do tidal barrages store energy?", "Second question about it?"]}"#.into(),
            )
        } else if turns.len() == 1 {
            assert!(instructions.contains("reference library"), "{instructions}");
            StepResult::ToolCalls(vec![
                call(
                    "s",
                    crate::ai::tools::SEARCH_REFERENCES_TOOL_NAME,
                    json!({"query": "tidal barrages"}),
                ),
                call(
                    "r",
                    crate::ai::tools::READ_FILE_TOOL_NAME,
                    json!({"path": "../secret.md"}),
                ),
            ])
        } else if !turns
            .iter()
            .any(|t| matches!(t, AgentTurn::ToolCall { name, .. } if name == notes::ADD_NOTE_TOOL))
        {
            let results: Vec<&str> = turns
                .iter()
                .filter_map(|t| match t {
                    AgentTurn::ToolResult { output, .. } => Some(output.as_str()),
                    _ => None,
                })
                .collect();
            assert!(
                results[0].contains("references/Tides 2024/a.md:1-1"),
                "{}",
                results[0]
            );
            assert!(
                results[1].contains("outside the project folder"),
                "{}",
                results[1]
            );
            StepResult::ToolCalls(vec![call(
                "n",
                notes::ADD_NOTE_TOOL,
                json!({"claim": "Barrages store energy at high tide.", "evidence": "As the notes say.", "sources": ["references/Tides 2024/a.md"]}),
            )])
        } else {
            StepResult::Done("Covered.".into())
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn helpers_search_the_user_s_library_and_cite_its_files() {
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret.md"), "Not for the paper.").unwrap();
    let root = outside.path().join("project");
    let file = root.join("references/Tides 2024/a.md");
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "Tidal barrages store energy at high tide.\n").unwrap();
    let budget = Arc::new(SharedBudget::new(ResearchBudget::for_paper()));
    let web = WebPlan::new(true, None, None, &[]).with_budget(budget.clone());
    let (tools, ctx) = research_tests::kit(Some(&root), None, Vec::new());
    let kit = research::Kit {
        tools: &tools,
        ctx: &ctx,
    };
    let dossier = research::research(
        &Librarian,
        &paper(),
        &web,
        &budget,
        &|_| {},
        &kit,
        research::Progress::none(),
    )
    .await
    .unwrap();
    assert_eq!(dossier.notes.len(), 2);
    assert_eq!(dossier.notes[0].sources, vec![1]);
    assert_eq!(dossier.notes[1].sources, vec![1]);
    assert_eq!(dossier.sources.len(), 1);
    assert_eq!(dossier.sources[0].url, "references/Tides%202024/a.md");
    assert_eq!(dossier.sources[0].title, "a.md");

    // Written and listed like any source.
    let mut section = outline().sections.remove(0);
    section.target_words = 10;
    section.figures.clear();
    let cited = format!(
        "Barrages store energy at high tide, by the notes [1]({}).",
        dossier.sources[0].url
    );
    let sources = vec![(1, dossier.sources[0].url.clone())];
    assert_eq!(
        checks::problems(&cited, &section, &sources, "en"),
        Vec::<checks::Problem>::new()
    );
    let listed = finish::references(
        std::slice::from_ref(&cited),
        &dossier,
        finish::references_heading("en", Genre::Paper),
    )
    .unwrap();
    assert!(
        listed.ends_with("\\[1\\] a.md. `references/Tides 2024/a.md`"),
        "{listed}"
    );
    assert_eq!(
        finish::plain_citations(&cited),
        "Barrages store energy at high tide, by the notes [\\[1\\]](#ref-1)."
    );
}

#[test]
fn a_web_picture_mark_gives_its_caption_and_search_words() {
    assert_eq!(
        web_figures::read_mark("<!-- textus-figure web: 苏黎世的屋顶绿化 | green roof Zurich -->"),
        Some((
            "苏黎世的屋顶绿化".to_string(),
            "green roof Zurich".to_string()
        ))
    );
    assert_eq!(
        web_figures::read_mark("  <!-- textus-figure web: Basel rooftops -->"),
        Some(("Basel rooftops".to_string(), "Basel rooftops".to_string()))
    );
    assert_eq!(web_figures::read_mark("<!-- textus-figure web:  -->"), None);
    assert_eq!(web_figures::read_mark("Plain text."), None);
}

#[tokio::test]
async fn web_picture_marks_become_kept_pictures_with_credits_or_generated_ones() {
    let section = "Intro.\n\n<!-- textus-figure web: A roof in Basel | green roof Basel -->\n\nMid.\n\n<!-- textus-figure web: Nothing | no such picture -->\n\nEnd.";
    let find = |words: String| async move {
        if words == "green roof Basel" {
            Ok((
                aicompat::images::GeneratedImage { bytes: vec![1, 2, 3], mime: "image/jpeg", ext: "jpg", width: 4, height: 3 },
                "Ann · CC BY 4.0 · [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:R.jpg)".to_string(),
            ))
        } else {
            Err("nothing".to_string())
        }
    };
    let resolved = web_figures::resolve(&[section.to_string()], find)
        .await
        .remove(0);
    let lines: Vec<&str> = resolved.split("\n\n").collect();
    assert_eq!(lines[0], "Intro.");
    let id = lines[1]
        .strip_prefix("![A roof in Basel](textus-generated:")
        .and_then(|rest| rest.strip_suffix(')'))
        .unwrap_or_else(|| panic!("{resolved}"));
    assert_eq!(
        lines[2],
        "*Ann · CC BY 4.0 · [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:R.jpg)*"
    );
    // Commons has nothing: a picture for the image model to make instead.
    assert_eq!(
        &lines[3..],
        [
            "Mid.",
            "![Nothing](textus-picture:16:9 Nothing (no such picture))",
            "End."
        ]
    );
    assert_eq!(
        crate::ai::images::ready_bytes(id),
        Some((vec![1, 2, 3], "jpg"))
    );

    // Numbered like any picture, the credit after its caption.
    let mut sections = vec![resolved];
    finish::number_figures(&mut sections, "en");
    assert!(
        sections[0].contains(")\n\n*Figure 1. A roof in Basel*\n\n*Ann · CC BY 4.0"),
        "{}",
        sections[0]
    );
}

#[test]
fn an_outline_s_shape_follows_the_paper_s_length() {
    let short = outline::Shape::new(5000, 2);
    assert_eq!((short.min_sections, short.max_sections), (4, 6));
    assert_eq!((short.max_figures, short.max_web), (7, 2));
    let long = outline::Shape::new(10000, 0);
    assert_eq!((long.min_sections, long.max_sections), (10, 12));
    assert_eq!(outline::Shape::new(1000, 0).max_sections, 3);

    // Twelve sections and seven web pictures for 5,000 characters, as the
    // first real run planned, is sent back.
    let mut crowded = outline_of(12, 400);
    for s in crowded.sections.iter_mut().take(7) {
        s.figures = vec![FigurePlan {
            kind: FigureKind::Web,
            spec: "roof".into(),
        }];
    }
    let found = outline::problems(&crowded, &dossier(), 5000, &short).join("\n");
    assert!(
        found.contains("12 sections: a paper this long has 4-6"),
        "{found}"
    );
    assert!(found.contains("12 figures: at most 7"), "{found}");
    assert!(found.contains("7 web pictures: at most 2"), "{found}");
}

#[test]
fn each_question_gets_an_even_share_of_the_research() {
    let share = research::Share::of(
        BudgetCounts {
            searches: 40,
            fetches: 60,
            paper_lookups: 30,
            images: 0,
            model_steps: 0,
        },
        7,
    );
    let mut spent = [0usize; 3];
    for _ in 0..5 {
        assert_eq!(
            share.spend(crate::ai::web::SEARCH_PAPERS_TOOL, &mut spent),
            None
        );
    }
    let refused = share
        .spend(crate::ai::web::SEARCH_PAPERS_TOOL, &mut spent)
        .unwrap();
    assert!(refused.contains("share of paper searches (5)"), "{refused}");
    assert_eq!(
        share.spend(crate::ai::web::WEB_FETCH_TOOL, &mut spent),
        None
    );
    assert_eq!(share.spend(notes::ADD_NOTE_TOOL, &mut spent), None);
    assert_eq!(spent, [0, 1, 5]);
}

#[test]
fn only_length_and_missing_figures_are_soft() {
    let mut section = outline().sections.remove(0);
    section.target_words = 100;
    let sources = vec![(3, "https://example.org/study".to_string())];
    let found = |text: &str| checks::problems(text, &section, &sources, "en");
    // Too long, a planned figure missing: soft, whatever the wording.
    let long = found(&section_text(127, ""));
    assert!(!long.is_empty() && checks::all_soft(&long), "{long:?}");
    // A source that isn't the section's, nothing cited: never soft.
    let wrong = found(&section_text(100, "").replace("[3]", "[4]"));
    assert!(!checks::all_soft(&wrong), "{wrong:?}");
    assert!(checks::all_soft(&[]));
}

/// Always hands over a section three times too long, citing its source.
struct Verbose(usize);

impl crate::ai::agent::Model for Verbose {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let step = StepResult::ToolCalls(vec![AgentTurn::ToolCall {
            call_id: format!("c{}", turns.len()),
            name: draft::SUBMIT_SECTION_TOOL.into(),
            arguments: json!({"markdown": section_text(self.0, "```chart\n{\"series\": [{\"data\": [1]}]}\n```")}).to_string(),
            reasoning: None,
        }]);
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn a_section_whose_only_problem_is_its_length_is_kept_after_the_tries() {
    let plan = outline_of(1, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let written = draft::write_section(
        &Verbose(127),
        &english,
        &plan,
        0,
        &drafting_dossier(),
        None,
        &|_| {},
        None,
    )
    .await
    .unwrap();
    assert!(
        written.starts_with("## Mechanism\n\nGreen Green"),
        "{written}"
    );
}

/// Writes the section as its reply, never calling submit_section.
struct Replier;

impl crate::ai::agent::Model for Replier {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        _turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        let reply = format!(
            "## Mechanism\n\n{}",
            section_text(97, "```chart\n{\"series\": [{\"data\": [1]}]}\n```")
        );
        Box::pin(async move { Ok(aicompat::agent::StepResult::Done(reply)) })
    }
}

#[tokio::test]
async fn a_section_written_as_the_reply_is_checked_and_kept() {
    let plan = outline_of(1, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let written = draft::write_section(
        &Replier,
        &english,
        &plan,
        0,
        &drafting_dossier(),
        None,
        &|_| {},
        None,
    )
    .await
    .unwrap();
    // Its own heading is dropped; the outline's goes on.
    assert!(
        written.starts_with("## Mechanism\n\nGreen Green"),
        "{written}"
    );
    assert_eq!(written.matches("## Mechanism").count(), 1);
}

#[test]
fn a_section_s_length_holds_is_soft_or_is_sent_back() {
    let mut section = outline().sections.remove(0);
    section.target_words = 100;
    section.figures.clear();
    let sources = vec![(3, "https://example.org/study".to_string())];
    let problems =
        |words: usize| checks::problems(&section_text(words, ""), &section, &sources, "en");
    let found = |words: usize| problems(words).join(" ");
    assert_eq!(found(107), "");
    assert!(
        found(127).starts_with("It is 130 long; the section is to be about 100 (at most 120)"),
        "{}",
        found(127)
    );
    assert!(checks::all_soft(&problems(127)));
    assert!(
        found(147).starts_with("Far too long: 150 against about 100 - cut it to at most 120"),
        "{}",
        found(147)
    );
    assert!(!checks::all_soft(&problems(147)));
    assert!(found(57).starts_with("It is 60 long"), "{}", found(57));
    assert!(found(37).starts_with("Far too short"), "{}", found(37));
    assert_eq!(super::checks::most(900), 1080);
}

#[tokio::test]
async fn a_section_far_too_long_is_kept_only_as_the_last_resort() {
    let plan = outline_of(1, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let kept = draft::write_section(
        &Verbose(300),
        &english,
        &plan,
        0,
        &drafting_dossier(),
        None,
        &|_| {},
        None,
    )
    .await
    // Every try was sent back: the last is kept, so the paper goes on.
    .unwrap();
    assert!(kept.starts_with("## Mechanism\n\n"), "{kept}");
}

#[test]
fn an_untitled_source_is_listed_by_its_address_once() {
    let mut d = drafting_dossier();
    d.sources = vec![
        aicompat::agent::Source {
            n: 3,
            url: "https://doi.org/10.1/x".into(),
            title: String::new(),
        },
        aicompat::agent::Source {
            n: 4,
            url: "https://b.example/".into(),
            title: "https://b.example/".into(),
        },
    ];
    let listed = finish::references(
        &["A [3](https://doi.org/10.1/x) and [4](https://b.example/).".to_string()],
        &d,
        finish::references_heading("en", Genre::Paper),
    )
    .unwrap();
    assert_eq!(
        listed,
        "## References\n\n\\[3\\] <https://doi.org/10.1/x>\n\n\\[4\\] <https://b.example/>"
    );
}

#[test]
fn an_address_with_parentheses_is_cited_whole() {
    let doi = "https://doi.org/10.1061/40927(243)238";
    let safe = sources::link_safe(doi);
    assert_eq!(safe, "https://doi.org/10.1061/40927%28243%29238");
    assert_eq!(
        sources::link_safe("https://a.example/%E4%B8%AD"),
        "https://a.example/%E4%B8%AD"
    );
    assert_eq!(
        sources::link_safe("references/Tides%202024/a.md"),
        "references/Tides%202024/a.md"
    );
    let mut section = outline().sections.remove(0);
    section.target_words = 10;
    section.figures.clear();
    let cited = format!("Green roofs cool the roof surface by day, as measured [66]({safe}).");
    // Either way of writing it is the same source.
    assert_eq!(
        checks::problems(&cited, &section, &[(66, safe.clone())], "en"),
        Vec::<checks::Problem>::new()
    );
    assert_eq!(
        checks::problems(&cited, &section, &[(66, doi.to_string())], "en"),
        Vec::<checks::Problem>::new()
    );
}

#[test]
fn search_pages_and_search_apis_are_not_sources() {
    for page in [
        "https://html.duckduckgo.com/html/?q=green+roof",
        "https://lite.duckduckgo.com/lite/?q=green+roof",
        "https://www.google.com/search?q=green+roof",
        "https://www.bing.com/search?q=green+roof",
        "https://www.baidu.com/s?wd=屋顶绿化",
        "https://api.crossref.org/works?query.bibliographic=green+roof",
        "https://api.openalex.org/works?search=green+roof",
        "https://export.arxiv.org/api/query?search_query=all:roof",
        "https://commons.wikimedia.org/w/api.php?action=query",
    ] {
        assert!(research::is_search_page(page), "{page}");
    }
    for source in [
        "https://www.epa.gov/heatislands/using-green-roofs-reduce-heat-islands",
        "https://doi.org/10.3390/su9081451",
        "https://en.wikipedia.org/wiki/Green_roof",
        "https://www.google.com/about/",
        "https://arxiv.org/abs/2607.15677v1",
    ] {
        assert!(!research::is_search_page(source), "{source}");
    }
}

/// Keeps one note citing a search page by address, one by its number.
struct SearchCiter;

impl crate::ai::agent::Model for SearchCiter {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let note = |id: &str, source: &str| AgentTurn::ToolCall {
            call_id: format!("{id}{}", turns.len()),
            name: notes::ADD_NOTE_TOOL.into(),
            arguments: json!({"claim": "c", "evidence": "e", "sources": [source]}).to_string(),
            reasoning: None,
        };
        let step = if tools.iter().any(|t| t.name == "plan_research") {
            StepResult::Done(
                r#"{"questions": ["First question here?", "Second question here?"]}"#.into(),
            )
        } else if turns.len() == 1 {
            StepResult::ToolCalls(vec![
                note("a", "https://lite.duckduckgo.com/lite/?q=green+roof"),
                note("b", "https://www.epa.gov/heatislands/"),
            ])
        } else if turns.len() == 5 {
            let refused = turns.iter().any(|t| matches!(t, AgentTurn::ToolResult { output, .. } if output.contains("is a search page")));
            assert!(refused, "the search page was taken as a source");
            StepResult::ToolCalls(vec![note("c", "1")])
        } else {
            StepResult::Done("Covered.".into())
        };
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn a_note_can_t_rest_on_a_search_page_by_address_or_number() {
    let budget = SharedBudget::new(ResearchBudget::for_paper());
    let web = WebPlan::new(true, None, None, &[]);
    // Number 1 is the search page, as a helper's earlier read left it.
    assert_eq!(
        web.source_number("https://lite.duckduckgo.com/lite/?q=green+roof"),
        Some(1)
    );
    let (tools, ctx) = research_tests::kit(None, None, Vec::new());
    let kit = research::Kit {
        tools: &tools,
        ctx: &ctx,
    };
    let dossier = research::research(
        &SearchCiter,
        &paper(),
        &web,
        &budget,
        &|_| {},
        &kit,
        research::Progress::none(),
    )
    .await
    .unwrap();
    assert!(
        dossier.notes.iter().all(|n| n.sources == vec![2]),
        "{:?}",
        dossier.notes
    );
    assert!(dossier
        .sources
        .iter()
        .all(|s| !research::is_search_page(&s.url)));
}

#[test]
fn a_figure_named_by_number_is_sent_back_and_a_slash_doesn_t_matter() {
    let mut section = outline().sections.remove(0);
    section.target_words = 10;
    section.figures.clear();
    let sources = vec![(3, "https://example.org/study".to_string())];
    let numbered =
        "Roofs cool by day, as 图1 shows, and so on here [3](https://example.org/study/).";
    let wrong = checks::problems(numbered, &section, &sources, "en");
    let found = wrong.join(" ");
    assert!(
        found.contains("\"图1\" names a figure by a number"),
        "{found}"
    );
    assert!(!checks::all_soft(&wrong));
    let fine =
        "Roofs cool by day, as the chart below shows and more [3](https://example.org/study/).";
    assert_eq!(
        checks::problems(fine, &section, &sources, "en"),
        Vec::<checks::Problem>::new()
    );
}

/// A fragment of a tool call's arguments, as a provider streams it.
fn tool_args(delta: &str) -> aicompat::agent::ProviderEvent<'_> {
    aicompat::agent::ProviderEvent::ToolArgs {
        call_id: "c",
        delta,
    }
}

#[test]
fn the_outline_is_told_as_its_arguments_stream() {
    use aicompat::agent::ProviderEvent;
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: PaperEvent| events.lock().unwrap().push(e);
    let watch = outline::OutlineWatch::new(&send);
    watch.push(ProviderEvent::ToolStart {
        call_id: "c",
        name: "submit",
    });
    // Fragments cut anywhere: inside a key, inside a value, inside an escape.
    for part in [
        r#"{"the"#,
        r##"sis": "Green \"cools\"""##,
        r#", "sec"#,
        r#"tions": [{"tit"#,
        r#"le": "一、背"#,
        r#"景", "targetWords": 700, "figures": [{"kind": "chart", "spec": "title"}]}"#,
    ] {
        watch.push(tool_args(part));
    }
    let first = events.lock().unwrap().clone();
    assert_eq!(
        first,
        [PaperEvent::OutlineDraft {
            attempt: 1,
            thesis: Some("Green \"cools\"".into()),
            titles: vec![]
        }]
    );
    // Held back while too soon after the last; the next try starts over.
    watch.push(ProviderEvent::ToolStart {
        call_id: "c",
        name: "submit",
    });
    watch.push(tool_args(r#"{"sections": [{"title": "A"}, {"title": 3}, "#));
    std::thread::sleep(std::time::Duration::from_millis(260));
    watch.push(tool_args(r#"{"title": "B"}"#));
    let events = events.into_inner().unwrap();
    assert_eq!(
        events.last(),
        Some(&PaperEvent::OutlineDraft {
            attempt: 2,
            thesis: None,
            titles: vec!["A".into(), "B".into()]
        })
    );
}

#[test]
fn a_section_is_shown_as_its_writer_streams_it() {
    use aicompat::agent::ProviderEvent;
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: PaperEvent| events.lock().unwrap().push(e);
    let watch = draft::SectionWatch::new(2, &send);
    watch.push(ProviderEvent::Thinking("not shown"));
    watch.push(ProviderEvent::ToolStart {
        call_id: "c",
        name: "submit",
    });
    // A value that spells the key is not the key.
    watch.push(tool_args(
        r#"{"format": "markdown", "markdown": "Green roofs"#,
    ));
    // Too soon after the last: held back.
    watch.push(tool_args(" cool"));
    assert_eq!(
        events.lock().unwrap().clone(),
        [PaperEvent::SectionText {
            index: 2,
            text: "Green roofs".into()
        }]
    );
    // A long section comes whole, for the document to show.
    let long = "长".repeat(5000);
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: PaperEvent| events.lock().unwrap().push(e);
    let watch = draft::SectionWatch::new(0, &send);
    watch.push(ProviderEvent::Text(&long));
    assert_eq!(
        events.lock().unwrap().clone(),
        [PaperEvent::SectionText {
            index: 0,
            text: long.clone()
        }]
    );
}

#[tokio::test]
async fn a_draft_goes_on_from_the_sections_already_written() {
    let mut plan = outline_of(3, 100);
    plan.sections[1].title = "Second".into();
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let started = std::sync::Mutex::new(Vec::new());
    let mut handed = Vec::new();
    draft::draft(
        &Writer(Default::default()),
        &english,
        &plan,
        &drafting_dossier(),
        &[Some("## Kept\n\nAs it was.".into()), None],
        &|i| started.lock().unwrap().push(i),
        &mut |i, md: &str| {
            handed.push((i, md.lines().next().unwrap().to_string()));
            Ok(())
        },
        &|_| {},
        None,
    )
    .await
    .unwrap();
    assert_eq!(handed[0], (0, "## Kept".to_string()));
    assert_eq!(handed.len(), 3);
    let mut started = started.into_inner().unwrap();
    started.sort();
    assert_eq!(started, [1, 2], "the kept section isn't written again");
}

#[test]
fn a_kept_paper_says_how_far_it_came_and_a_new_outline_drops_old_sections() {
    let root = tempfile::tempdir().unwrap();
    let mut files = PaperFiles {
        paper: paper(),
        dossier: drafting_dossier(),
        outline: Some(outline_of(3, 100)),
    };
    files.paper.stage = PaperStage::Drafting;
    save(root.path(), &files).unwrap();
    save_section(root.path(), "abc123", 0, "## One").unwrap();
    save_section(root.path(), "abc123", 2, "## Three").unwrap();
    let progress = super::progress(root.path(), "abc123").unwrap();
    assert_eq!(progress.drafted, 2);
    assert_eq!(progress.paper.stage, PaperStage::Drafting);
    assert_eq!(progress.outline.unwrap().sections.len(), 3);

    clear_sections(root.path(), "abc123").unwrap();
    assert_eq!(super::progress(root.path(), "abc123").unwrap().drafted, 0);
    assert!(
        load(root.path(), "abc123").is_ok(),
        "the paper itself stays"
    );
    // A paper kept before it had a stage reads as begun.
    let old: Paper = serde_json::from_value(json!({
        "id": "abc123", "topic": "t", "language": "en", "targetChars": 1000,
        "budget": ResearchBudget::for_paper()
    }))
    .unwrap();
    assert_eq!(old.stage, PaperStage::Researching);
}

#[test]
fn a_section_that_never_holds_is_repaired_to_keep() {
    let sources = vec![(3, "https://example.org/study".to_string())];
    let text = "Cool [3](https://wrong.example/) and [7](https://other.example/), as [3] said.\n\n```chart\n{\"type\": \"bar\", \"series\": []}\n```\n\n```chart\n{\"series\": [{\"data\": [1]}]}\n```\n\nEnd.";
    assert_eq!(
        draft::repaired(text, &sources),
        "Cool [3](https://example.org/study) and , as [3](https://example.org/study) said.\n\n```chart\n{\"series\": [{\"data\": [1]}]}\n```\n\nEnd."
    );
}

/// Hands its section over citing its source by number, the address
/// mistyped once and left off once, as writers do; counts its hand-overs.
#[derive(Default)]
struct Mistypes(std::sync::atomic::AtomicUsize);

impl crate::ai::agent::Model for Mistypes {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        if matches!(turns.last(), Some(AgentTurn::ToolResult { output, .. }) if output.starts_with("Kept"))
        {
            return Box::pin(async { Ok(StepResult::Done("Done.".into())) });
        }
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let body = format!(
            "{} roofs cool [3](https://example.org/study/), as [3] found.\n\n```chart\n{{\"series\": [{{\"data\": [1]}}]}}\n```",
            "Green ".repeat(95)
        );
        let step = StepResult::ToolCalls(vec![AgentTurn::ToolCall {
            call_id: format!("c{}", turns.len()),
            name: draft::SUBMIT_SECTION_TOOL.into(),
            arguments: json!({ "markdown": body }).to_string(),
            reasoning: None,
        }]);
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn a_citation_holds_by_its_number_whatever_address_was_written() {
    let plan = outline_of(1, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let writer = Mistypes::default();
    let mut handed = Vec::new();
    draft::draft(
        &writer,
        &english,
        &plan,
        &drafting_dossier(),
        &[],
        &|_| {},
        &mut |_, md: &str| {
            handed.push(md.to_string());
            Ok(())
        },
        &|_| {},
        None,
    )
    .await
    .unwrap();
    // Kept on the first hand-over, not sent back for its addresses.
    assert_eq!(writer.0.load(std::sync::atomic::Ordering::SeqCst), 1);
    assert!(
        handed[0].contains(
            "cool [3](https://example.org/study), as [3](https://example.org/study) found."
        ),
        "{}",
        handed[0]
    );
}

/// Hands its section over with a citation of no source, every try.
struct Miscites;

impl crate::ai::agent::Model for Miscites {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let body = section_text(
            97,
            "Also [9](https://nowhere.example/).\n\n```chart\n{\"series\": [{\"data\": [1]}]}\n```",
        );
        let step = StepResult::ToolCalls(vec![AgentTurn::ToolCall {
            call_id: format!("c{}", turns.len()),
            name: draft::SUBMIT_SECTION_TOOL.into(),
            arguments: json!({ "markdown": body }).to_string(),
            reasoning: None,
        }]);
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn a_section_that_never_holds_is_kept_repaired_and_the_paper_goes_on() {
    let plan = outline_of(2, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let mut handed = Vec::new();
    draft::draft(
        &Miscites,
        &english,
        &plan,
        &drafting_dossier(),
        &[],
        &|_| {},
        &mut |i, md: &str| {
            handed.push((i, md.to_string()));
            Ok(())
        },
        &|_| {},
        None,
    )
    .await
    .unwrap();
    assert_eq!(handed.len(), 2);
    assert!(!handed[0].1.contains("nowhere.example"), "{}", handed[0].1);
    assert!(
        handed[0].1.contains("[3](https://example.org/study)"),
        "{}",
        handed[0].1
    );
}

#[test]
fn citations_are_numbered_in_the_order_the_paper_first_cites_them() {
    let mut d = drafting_dossier();
    for (n, url) in [
        (93, "https://a.example/"),
        (248, "https://b.example/"),
        (500, "https://unused.example/"),
    ] {
        d.sources.push(aicompat::agent::Source {
            n,
            url: url.into(),
            title: format!("Source {n}"),
        });
    }
    let mut sections = vec![
        "Old [93](https://a.example/)[248](https://b.example/).".to_string(),
        "Again [248](https://b.example/), [3](https://example.org/study) and [93](https://a.example/).\n\n```chart\n{\"source\": \"[248](https://b.example/)\"}\n```".to_string(),
    ];
    let numbered = finish::number_citations(&mut sections, &d);
    assert_eq!(
        sections[0],
        "Old [1](https://a.example/)[2](https://b.example/)."
    );
    assert!(sections[1].starts_with("Again [2](https://b.example/), [3](https://example.org/study) and [1](https://a.example/)."), "{}", sections[1]);
    assert!(
        sections[1].contains("\"[2](https://b.example/)\""),
        "{}",
        sections[1]
    );
    let numbers: Vec<(u32, &str)> = numbered
        .sources
        .iter()
        .map(|s| (s.n, s.url.as_str()))
        .collect();
    assert_eq!(
        numbers,
        vec![
            (1, "https://a.example/"),
            (2, "https://b.example/"),
            (3, "https://example.org/study")
        ]
    );
    let listed = finish::references(
        &sections,
        &numbered,
        finish::references_heading("en", Genre::Paper),
    )
    .unwrap();
    assert!(
        listed.starts_with(
            "## References\n\n\\[1\\] Source 93. <https://a.example/>\n\n\\[2\\] Source 248."
        ),
        "{listed}"
    );
    assert!(!listed.contains("unused"), "{listed}");
    assert_eq!(
        finish::plain_citations(&sections[0]),
        "Old [\\[1\\]](#ref-1)[\\[2\\]](#ref-2)."
    );
}

#[test]
fn a_long_timeline_is_drawn_as_a_top_down_flowchart_and_a_short_one_left_across() {
    let periods: String = (1..=6)
        .map(|i| format!("        P{i} : event {i}\n"))
        .collect();
    let long = format!(
        "Text.\n\n```mermaid\ntimeline\n    title A history: told\n    section One\n{periods}```\n\nMore."
    );
    let upright = timeline::upright_timelines(&long);
    assert!(
        upright.starts_with(
            "Text.\n\n```mermaid\n---\ntitle: \"A history: told\"\n---\nflowchart TB\n    subgraph s1[\"One\"]\n        p1[\"<b>P1</b><br>event 1\"]"
        ),
        "{upright}"
    );
    assert!(
        upright.ends_with("    end\n    p1 --> p2 --> p3 --> p4 --> p5 --> p6\n```\n\nMore."),
        "{upright}"
    );

    let short = "```mermaid\ntimeline\n    A : a\n    B : b\n```";
    assert_eq!(timeline::upright_timelines(short), short);
    // Laid out across by its writer, or another diagram: left as it is.
    let across = long.replace("timeline\n", "timeline LR\n");
    assert_eq!(timeline::upright_timelines(&across), across);
    let flow = "```mermaid\nflowchart LR\n  A : 1 --> B\n```";
    assert_eq!(timeline::upright_timelines(flow), flow);
}

#[test]
fn a_timeline_written_top_down_keeps_each_periods_events_together() {
    // As a writer put it: `timeline TD`, a second event on a line of its
    // own without its colon, and a quote in a label.
    let written = "```mermaid\ntimeline TD\n    section Fish\n        2021-09 : Edited \"sea bream\" filed\n            Edible part 1.2x\n        2021-10 : Puffer approved : a second event\n```";
    assert_eq!(
        timeline::upright_timelines(written),
        "```mermaid\nflowchart TB\n    subgraph s1[\"Fish\"]\n        p1[\"<b>2021-09</b><br>Edited #quot;sea bream#quot; filed<br>Edible part 1.2x\"]\n        p2[\"<b>2021-10</b><br>Puffer approved<br>a second event\"]\n    end\n    p1 --> p2\n```"
    );
}

#[tokio::test]
async fn a_paper_stops_to_ask_once_its_model_calls_are_spent() {
    let budget = SharedBudget::new(ResearchBudget::new(BudgetCounts {
        model_steps: 1,
        ..Default::default()
    }));
    let metered = model::Metered {
        inner: &Scripted,
        budget: &budget,
    };
    use crate::ai::agent::Model as _;
    assert!(metered.step("", &[], &[]).await.is_ok());
    assert!(metered.spent());
    assert_eq!(
        metered.step("", &[], &[]).await.err().as_deref(),
        Some(budget::STEPS_SPENT)
    );
}

#[test]
fn a_paper_has_no_model_call_limit_even_one_kept_with_the_old_one() {
    assert_eq!(ResearchBudget::for_paper().limits.model_steps, u32::MAX);
    let mut old = ResearchBudget::for_paper();
    old.limits.model_steps = 120;
    old.used.model_steps = 120;
    let renewed = old.renewed();
    assert_eq!(renewed.limits.model_steps, u32::MAX);
    assert_eq!(renewed.used, old.used);
}

#[test]
fn a_paper_kept_before_genres_reads_as_a_paper() {
    let mut kept = serde_json::to_value(paper()).unwrap();
    kept.as_object_mut().unwrap().remove("genre");
    let read: Paper = serde_json::from_value(kept).unwrap();
    assert_eq!(read.genre, Genre::Paper);
    assert_eq!(serde_json::to_value(Genre::Paper).unwrap(), json!("paper"));
}

#[tokio::test]
async fn a_report_opens_on_a_headline_and_a_standfirst_and_lists_its_sources() {
    let report = Paper {
        genre: Genre::Report,
        ..paper()
    };
    let made = finish::opening(
        &Opener("{\"title\": \"城市正在变热\", \"abstract\": \"屋顶上的草能让街道凉下来。\"}"),
        &report,
        &outline(),
        &[],
    )
    .await;
    assert_eq!(made, "# 城市正在变热\n\n**屋顶上的草能让街道凉下来。**");
    assert_eq!(finish::references_heading("zh", Genre::Report), "资料来源");
    assert_eq!(finish::references_heading("en", Genre::Report), "Sources");
    assert_eq!(finish::references_heading("en", Genre::Paper), "References");
}

#[test]
fn the_chosen_genre_is_read_from_the_reply_and_fitted_to_its_lengths() {
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"report\", \"chars\": 6000}"),
            Some(8000)
        ),
        (Genre::Report, 6000)
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("Sure: {\"genre\": \"report\", \"chars\": 99000}"),
            Some(8000)
        ),
        (Genre::Report, 10000)
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"paper\"}"),
            Some(8000)
        ),
        (Genre::Paper, 8000)
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("I can't tell."),
            Some(3000)
        ),
        (Genre::Paper, 5000)
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"poem\", \"chars\": 300}"),
            Some(8000)
        ),
        (Genre::Paper, 8000)
    );
}

#[tokio::test]
async fn the_choosing_step_is_told_every_genre_and_the_length_picked() {
    struct Told(std::sync::Mutex<String>);
    impl crate::ai::agent::Model for Told {
        fn step<'a>(
            &'a self,
            instructions: &'a str,
            _turns: &'a [aicompat::agent::AgentTurn],
            _tools: &'a [aicompat::agent::ToolSpec],
        ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>>
        {
            *self.0.lock().unwrap() = instructions.to_string();
            Box::pin(async {
                Ok(aicompat::agent::StepResult::Done(
                    "{\"genre\": \"report\", \"chars\": 5000}".into(),
                ))
            })
        }
    }
    let told = Told(Default::default());
    let chosen = choose::choose(&told, "台北为什么这么热", Some(8000)).await;
    assert_eq!(chosen, (Genre::Report, 5000));
    let instructions = told.0.lock().unwrap().clone();
    for genre in Genre::ALL {
        assert!(instructions.contains(&format!("\"{}\"", genre.profile().name)));
    }
    assert!(
        instructions.contains("about 8000 characters"),
        "{instructions}"
    );
}

#[test]
fn shorter_genres_research_less_and_have_fewer_sections_and_figures() {
    let article = outline::Shape::of(&Genre::Article.profile().scale, 3000, 3);
    assert_eq!((article.min_sections, article.max_sections), (3, 5));
    assert_eq!(article.figure_every, Some(3));
    let thread = outline::Shape::of(&Genre::Thread.profile().scale, 1500, 6);
    assert_eq!((thread.min_sections, thread.max_sections), (1, 1));
    assert_eq!(
        (thread.max_figures, thread.max_web, thread.images),
        (0, 0, 0)
    );
    assert_eq!(
        outline::Shape::new(5000, 2),
        outline::Shape::of(&Genre::Report.profile().scale, 5000, 2)
    );
    assert!(
        ResearchBudget::for_genre(Genre::Thread).limits.searches
            < ResearchBudget::for_paper().limits.searches
    );
    for genre in Genre::ALL {
        let (least, most) = genre.profile().chars;
        assert_eq!(genre.fit(0), least);
        assert_eq!(genre.fit(u32::MAX), most);
    }
}

#[test]
fn a_thread_post_too_long_for_one_post_is_sent_back_softly() {
    let thread = Paper {
        genre: Genre::Thread,
        language: "en".into(),
        ..paper()
    };
    let long = "x".repeat(300);
    let posts = format!(
        "1/ Short [3](https://example.org/a-very-long-address-that-is-not-read)\n---\n2/ {long}"
    );
    let found = draft::long_posts(&posts, &thread);
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(found[0].text.contains("post 2"), "{found:?}");
    assert!(checks::all_soft(&found));
    // An English post has the whole 280 characters.
    assert!(draft::long_posts(&"x".repeat(200), &thread).is_empty());
    let chinese = Paper {
        genre: Genre::Thread,
        ..paper()
    };
    assert_eq!(draft::long_posts(&"字".repeat(150), &chinese).len(), 1);
    assert!(draft::long_posts(&"x".repeat(300), &paper()).is_empty());
}

#[tokio::test]
async fn a_thread_opens_on_its_headline_alone() {
    let thread = Paper {
        genre: Genre::Thread,
        ..paper()
    };
    let made = finish::opening(
        &Opener("{\"title\": \"屋顶能降温吗\", \"abstract\": \"不该有\"}"),
        &thread,
        &outline(),
        &[],
    )
    .await;
    assert_eq!(made, "# 屋顶能降温吗");
    assert_eq!(finish::references_heading("en", Genre::Thread), "Sources");
}

#[test]
fn a_brief_is_short_researched_lightly_and_written_straight_on() {
    let brief = Genre::Brief.profile();
    assert!(brief.chars.1 <= 1500);
    assert_eq!(brief.scale.questions.0, 1);
    assert!(!Genre::Brief.form().checkpoint);
    assert!(!Genre::Brief.form().headings);
    let shape = outline::Shape::of(&brief.scale, 600, 6);
    assert_eq!((shape.max_sections, shape.max_figures), (1, 0));
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"brief\", \"chars\": 5000}"),
            Some(8000)
        ),
        (Genre::Brief, 1500)
    );
}

#[tokio::test]
async fn the_choosing_step_keeps_threads_for_social_posts_and_news_for_briefs() {
    struct Told(std::sync::Mutex<String>);
    impl crate::ai::agent::Model for Told {
        fn step<'a>(
            &'a self,
            instructions: &'a str,
            _turns: &'a [aicompat::agent::AgentTurn],
            _tools: &'a [aicompat::agent::ToolSpec],
        ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>>
        {
            *self.0.lock().unwrap() = instructions.to_string();
            Box::pin(async { Ok(aicompat::agent::StepResult::Done(String::new())) })
        }
    }
    let told = Told(Default::default());
    choose::choose(&told, "请帮我写一个 今天的新闻简报", None).await;
    let instructions = told.0.lock().unwrap().clone();
    let line = |name: &str| {
        instructions
            .lines()
            .find(|l| l.starts_with(&format!("- \"{name}\"")))
            .unwrap_or_default()
            .to_string()
    };
    assert!(line("thread").contains("only when"), "{instructions}");
    for word in ["新闻稿", "简报", "快讯"] {
        assert!(line("brief").contains(word), "{instructions}");
        assert!(!line("thread").contains(word), "{instructions}");
    }
    assert!(
        instructions.contains("A thread is only for"),
        "{instructions}"
    );
}

#[tokio::test]
async fn a_review_is_researched_in_the_literature_and_framed_as_a_paper() {
    let review = Genre::Review.profile();
    let paper_budget = ResearchBudget::for_paper().limits;
    let review_budget = ResearchBudget::for_genre(Genre::Review).limits;
    assert!(review_budget.paper_lookups > paper_budget.paper_lookups);
    assert_eq!(review.scale.figure_every, Some(3));
    assert!(Genre::Review.form().checkpoint && Genre::Review.form().headings);
    let made = finish::opening(
        &Opener("{\"title\": \"屋顶绿化降温研究综述\", \"abstract\": \"三类研究。\"}"),
        &Paper {
            genre: Genre::Review,
            ..paper()
        },
        &outline(),
        &[],
    )
    .await;
    assert_eq!(made, "# 屋顶绿化降温研究综述\n\n**摘要**：三类研究。");
    assert_eq!(finish::references_heading("zh", Genre::Review), "参考文献");
}

#[tokio::test]
async fn an_analysis_opens_on_an_executive_summary_and_lists_its_sources() {
    assert!(Genre::Analysis.form().checkpoint && Genre::Analysis.form().headings);
    let analysis = |language: &str| Paper {
        genre: Genre::Analysis,
        language: language.into(),
        ..paper()
    };
    let opener =
        Opener("{\"title\": \"储能需求三年翻倍\", \"abstract\": \"建议先布局工商业储能。\"}");
    assert_eq!(
        finish::opening(&opener, &analysis("zh"), &outline(), &[]).await,
        "# 储能需求三年翻倍\n\n**执行摘要**：建议先布局工商业储能。"
    );
    assert_eq!(
        finish::opening(&opener, &analysis("en"), &outline(), &[]).await,
        "# 储能需求三年翻倍\n\n**Executive summary:** 建议先布局工商业储能。"
    );
    assert_eq!(
        finish::references_heading("zh", Genre::Analysis),
        "资料来源"
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"analysis\", \"chars\": 7000}"),
            None
        ),
        (Genre::Analysis, 7000)
    );
    assert_eq!(
        choose::read(
            &crate::ai::structured::from_text("{\"genre\": \"review\"}"),
            None
        ),
        (Genre::Review, 7500)
    );
}

#[tokio::test]
async fn the_choosing_step_sends_literature_reviews_and_analyses_to_their_genres() {
    struct Told(std::sync::Mutex<String>);
    impl crate::ai::agent::Model for Told {
        fn step<'a>(
            &'a self,
            instructions: &'a str,
            _turns: &'a [aicompat::agent::AgentTurn],
            _tools: &'a [aicompat::agent::ToolSpec],
        ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>>
        {
            *self.0.lock().unwrap() = instructions.to_string();
            Box::pin(async { Ok(aicompat::agent::StepResult::Done(String::new())) })
        }
    }
    let told = Told(Default::default());
    choose::choose(&told, "写一份储能行业调研报告", None).await;
    let instructions = told.0.lock().unwrap().clone();
    let line = |name: &str| {
        instructions
            .lines()
            .find(|l| l.starts_with(&format!("- \"{name}\"")))
            .unwrap_or_default()
            .to_string()
    };
    assert!(
        !line("paper").contains("literature review"),
        "{instructions}"
    );
    assert!(line("review").contains("文献综述"), "{instructions}");
    assert!(line("analysis").contains("调研报告"), "{instructions}");
    assert!(!line("report").contains("调研报告"), "{instructions}");
}

/// Every stage's prompt fills in for every genre and language: the
/// prompt files and the code agree on what goes in them.
#[test]
fn every_prompt_fills_in_for_every_genre() {
    let unfilled = |text: &str| assert!(!text.contains("{{"), "{text}");
    for asked in [None, Some(3000)] {
        unfilled(&choose::instructions(asked));
    }
    for genre in Genre::ALL {
        for language in ["en", "zh"] {
            let paper = Paper {
                genre,
                language: language.into(),
                ..paper()
            };
            unfilled(&finish::opening_instructions(&paper));
            unfilled(&research::plan_instructions(&paper));
            unfilled(&helper::helper_instructions(
                &paper,
                &research::material_prompt(&["notes.md".into()], true),
                true,
            ));
            for images in [0, 3] {
                let shape = outline::Shape::of(&genre.profile().scale, paper.target_chars, images);
                unfilled(&outline::instructions(&paper, &shape));
            }
            unfilled(&brief::writer_instructions(&paper));
            unfilled(&brief::revision_message(
                &paper,
                &outline(),
                0,
                &dossier(),
                "Earlier.",
                &["Shorter.".into()],
            ));
            unfilled(&review::instructions(&paper));
        }
    }
    unfilled(&review::message(&outline(), &["One.".into()]));
}

/// Each genre's profile is its own, read whole from its file.
#[test]
fn every_genre_s_profile_is_read_from_its_file() {
    for genre in Genre::ALL {
        let p = genre.profile();
        assert_eq!(
            serde_json::to_value(genre).unwrap(),
            json!(p.name),
            "{genre:?}"
        );
        for part in [
            p.when,
            p.research_angles,
            p.research_sources,
            p.thesis,
            p.outline_order,
            p.voice,
            p.cite,
            p.review_for,
            p.opening,
        ] {
            assert!(
                !part.is_empty() && !part.contains("{{"),
                "{genre:?}: {part}"
            );
        }
    }
    // A part one genre takes from another, and a rule taken from shared.md.
    assert_eq!(Genre::Review.profile().cite, Genre::Paper.profile().cite);
    assert!(Genre::Report
        .profile()
        .voice
        .contains("no 此外, 综上所述 or 值得注意的是, and dates"));
}

/// Hands over a section whose diagram doesn't draw, then - told so - one
/// whose diagram does; keeps what it was told.
struct Redrawing(Mutex<Vec<String>>);

impl crate::ai::agent::Model for Redrawing {
    fn step<'a>(
        &'a self,
        _instructions: &'a str,
        turns: &'a [aicompat::agent::AgentTurn],
        _tools: &'a [aicompat::agent::ToolSpec],
    ) -> futures_util::future::BoxFuture<'a, Result<aicompat::agent::StepResult, String>> {
        use aicompat::agent::{AgentTurn, StepResult};
        let told: Vec<String> = turns
            .iter()
            .filter_map(|t| match t {
                AgentTurn::ToolResult { output, .. } => Some(output.clone()),
                _ => None,
            })
            .collect();
        let step = if told.iter().any(|t| t.starts_with("Kept.")) {
            StepResult::Done("Done.".into())
        } else {
            let diagram = if told.is_empty() { "A[bad" } else { "A --> B" };
            StepResult::ToolCalls(vec![AgentTurn::ToolCall {
                call_id: format!("c{}", turns.len()),
                name: draft::SUBMIT_SECTION_TOOL.into(),
                arguments: json!({"markdown": section_text(97, &format!(
                    "```mermaid\nflowchart TB\n  {diagram}\n```\n\n```chart\n{{\"series\": [{{\"data\": [1]}}]}}\n```"
                ))})
                .to_string(),
                reasoning: None,
            }])
        };
        *self.0.lock().unwrap() = told;
        Box::pin(async move { Ok(step) })
    }
}

#[tokio::test]
async fn a_diagram_the_window_can_t_draw_is_sent_back_with_the_renderer_s_words() {
    let plan = outline_of(1, 100);
    let english = Paper {
        language: "en".into(),
        ..paper()
    };
    let drawn = Mutex::new(Vec::new());
    let draw = |blocks: Vec<figures::FigureBlock>| {
        drawn.lock().unwrap().push(blocks.len());
        let errors: Vec<Option<String>> = blocks
            .iter()
            .map(|b| {
                b.code
                    .contains("A[bad")
                    .then(|| "Parse error on line 2".to_string())
            })
            .collect();
        Box::pin(async move { Some(errors) }) as futures_util::future::BoxFuture<'static, _>
    };
    let model = Redrawing(Mutex::new(Vec::new()));
    let written = draft::write_section(
        &model,
        &english,
        &plan,
        0,
        &drafting_dossier(),
        None,
        &|_| {},
        Some(&draw),
    )
    .await
    .unwrap();
    assert!(written.contains("A --> B"), "{written}");
    let told = model.0.into_inner().unwrap();
    assert!(
        told[0].contains("Diagram 1 doesn't draw (Parse error on line 2)"),
        "{}",
        told[0]
    );
    // The diagram and the chart, each time.
    assert_eq!(drawn.into_inner().unwrap(), [2, 2]);
}

#[test]
fn a_web_picture_search_widens_by_dropping_its_last_words() {
    assert_eq!(
        web_figures::fewer_words("green roof Zurich city"),
        ["green roof Zurich city", "green roof Zurich", "green roof"]
    );
    assert_eq!(
        web_figures::fewer_words("green roof Zurich"),
        ["green roof Zurich", "green roof"]
    );
    assert_eq!(
        web_figures::fewer_words("Basel rooftops"),
        ["Basel rooftops"]
    );
}
