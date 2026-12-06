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
    let items = list_dir_now(dir.path(), true).unwrap();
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
    list_dirs(vec![path("a"), path("b"), path("gone")], false, channel)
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

/// A tree five folders deep with a `.gitignore` at its top, its deepest
/// folder holding `files` files; that folder's path.
fn deep_tree(root: &Path, files: usize) -> std::path::PathBuf {
    let mut deep = root.to_path_buf();
    for level in 1..=5 {
        deep = deep.join(format!("l{level}"));
    }
    std::fs::create_dir_all(&deep).unwrap();
    std::fs::write(root.join(".gitignore"), "*.log\n").unwrap();
    for i in 0..files {
        std::fs::write(deep.join(format!("f{i}.md")), "x").unwrap();
    }
    deep
}

#[test]
fn a_listing_reads_its_folder_once_and_stats_no_entry_unless_asked_for_times() {
    use crate::walk::io::{counted, one_at_a_time, Counts};
    let _alone = one_at_a_time();
    let dir = tempfile::tempdir().unwrap();
    let deep = deep_tree(dir.path(), 200);
    let first = counted(dir.path(), || {
        list_dir_now(&deep, false).unwrap();
    });
    // One read of the folder; the folders above looked at once each for
    // what they hold (.ignore, .gitignore, .git), the .gitignore read.
    assert_eq!(
        first,
        Counts {
            dir_reads: 1,
            stats: 5 * 3 + 1,
            opens: 1
        }
    );
    // Again: the folder read, nothing else.
    let again = counted(dir.path(), || {
        list_dir_now(&deep, false).unwrap();
    });
    assert_eq!(
        again,
        Counts {
            dir_reads: 1,
            stats: 0,
            opens: 0
        }
    );
    // Sorted by date: a stat per entry, outside Windows.
    let times = counted(dir.path(), || {
        let items = list_dir_now(&deep, true).unwrap();
        assert!(items.iter().all(|i| i.modified_ms.is_some()));
    });
    let per_entry = if cfg!(windows) { 0 } else { 200 };
    assert_eq!(times.dir_reads, 1);
    assert_eq!(times.stats, per_entry);
}

#[test]
fn twelve_open_folders_four_deep_cost_twelve_folder_reads() {
    use crate::walk::io::{counted, one_at_a_time};
    let _alone = one_at_a_time();
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("root");
    let mut open = vec![root.clone()];
    for a in 0..3 {
        let pa = root.join(format!("a{a}"));
        open.push(pa.clone());
        open.push(pa.join("b"));
        open.push(pa.join("b/c"));
    }
    open.truncate(12);
    open.push(root.join("a0/b/c/d"));
    open.push(root.join("a1/b/c/d"));
    for d in &open {
        std::fs::create_dir_all(d).unwrap();
        for i in 0..10 {
            std::fs::write(d.join(format!("n{i}.md")), "x").unwrap();
        }
    }
    std::fs::write(root.join(".gitignore"), "*.log\n").unwrap();
    open.truncate(12);
    let reopen = || {
        for d in &open {
            list_dir_now(d, false).unwrap();
        }
    };
    counted(dir.path(), reopen);
    let again = counted(dir.path(), reopen);
    assert_eq!((again.dir_reads, again.stats, again.opens), (12, 1, 0));
}

/// A read given up on tells of its answer when it comes, however close
/// to the limit: the same read is awaited, nothing kept by name.
#[tokio::test(start_paused = true)]
async fn a_listing_given_up_on_tells_the_windows_once_when_it_comes_back() {
    let (told, heard) = std::sync::mpsc::channel();
    let slow = async {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        "listed"
    };
    let tell = told.clone();
    let answer = within(Duration::from_secs(1), slow, move || {
        tell.send(()).unwrap();
    })
    .await;
    assert_eq!(answer, None);
    assert!(heard.try_recv().is_err());
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert!(heard.try_recv().is_ok());
    // Within the limit: the answer, and nothing told later.
    let quick = async { "listed" };
    let answer = within(Duration::from_secs(1), quick, move || {
        told.send(()).unwrap();
    })
    .await;
    assert_eq!(answer, Some("listed"));
    tokio::time::sleep(Duration::from_secs(2)).await;
    assert!(heard.try_recv().is_err());
}

#[tokio::test]
async fn a_folder_gone_says_why_from_the_same_read() {
    let dir = tempfile::tempdir().unwrap();
    crate::disk::volumes::read_from(dir.path());
    let gone = dir.path().join("gone").to_string_lossy().to_string();
    let read = list_soon(gone, false).await;
    let Err((_, why)) = read else {
        panic!("a folder gone was read")
    };
    assert_eq!(why, Some(crate::disk::volumes::Unreadable::FolderGone));
}
