use super::*;

#[test]
fn a_listing_puts_folders_first_and_marks_what_git_leaves_out() {
    let dir = tempfile::tempdir().unwrap();
    for f in ["b.md", "A.md", "build.log", ".env"] {
        std::fs::write(dir.path().join(f), "x").unwrap();
    }
    for d in ["zeta", "node_modules"] {
        std::fs::create_dir(dir.path().join(d)).unwrap();
    }
    std::fs::write(dir.path().join(".gitignore"), "*.log\n").unwrap();
    let items = list_dir_now(dir.path()).unwrap();
    let names: Vec<_> = items.iter().map(|i| i.name.as_str()).collect();
    assert_eq!(
        names,
        [
            "node_modules",
            "zeta",
            ".env",
            ".gitignore",
            "A.md",
            "b.md",
            "build.log"
        ]
    );
    let ignored: Vec<_> = items
        .iter()
        .filter(|i| i.ignored)
        .map(|i| i.name.as_str())
        .collect();
    assert_eq!(ignored, ["node_modules", "build.log"]);
    assert!(items.iter().find(|i| i.name == ".env").unwrap().hidden);
}

#[tokio::test]
async fn several_folders_are_listed_in_one_call_each_answer_on_its_own() {
    let dir = tempfile::tempdir().unwrap();
    for d in ["a", "b"] {
        std::fs::create_dir(dir.path().join(d)).unwrap();
        std::fs::write(dir.path().join(d).join(format!("{d}.md")), "x").unwrap();
    }
    let got = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let sink = got.clone();
    let channel = Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(json) = body {
            sink.lock().unwrap().push(json);
        }
        Ok(())
    });
    let path = |d: &str| dir.path().join(d).to_string_lossy().to_string();
    list_dirs(vec![path("a"), path("b"), path("gone")], channel)
        .await
        .unwrap();
    let mut got: Vec<serde_json::Value> = got
        .lock()
        .unwrap()
        .iter()
        .map(|j| serde_json::from_str(j).unwrap())
        .collect();
    got.sort_by_key(|v| v["path"].as_str().unwrap().to_string());
    assert_eq!(got.len(), 3);
    assert_eq!(got[0]["entries"][0]["name"], "a.md");
    assert_eq!(got[1]["entries"][0]["name"], "b.md");
    assert!(got[2]["entries"].is_null());
    assert!(got[2]["error"].is_string());
}
