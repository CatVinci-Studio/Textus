//! Which entries of a folder the tree shows as ignored, without reading the
//! folder twice. The walk's own matcher (`ignore::WalkBuilder`) reads the
//! folder again and every `.gitignore`, `.ignore` and `.git` above it, each a
//! round trip on a network drive, for every folder listed. Here each folder's
//! rules are built once and kept: a folder being listed shows from its own
//! entries which ignore files it has, so only those are looked at (one stat
//! each, to see whether they changed); a folder above it is looked at again
//! only once its rules are `STALE_AFTER` old, or when the tree reads every
//! folder again (`recheck_above`). The answers are the walk's: the
//! nearest folder's rules first, `.ignore` over `.gitignore` over
//! `.git/info/exclude` over the global excludes, each applying from every
//! folder above (the walk runs with `require_git(false)`).

use ignore::gitignore::{Gitignore, GitignoreBuilder};
use std::collections::HashMap;
use std::io::BufRead;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use super::io;

/// How long a folder's rules, or the global excludes, are trusted before
/// being looked at again when that folder isn't the one listed.
const STALE_AFTER: Duration = Duration::from_secs(30);
/// Folders whose rules are kept; past it the cache starts over.
const KEPT: usize = 4096;

/// What a folder holds that bears on ignoring, as its listing shows it.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub(crate) struct Found {
    pub ignore: bool,
    pub gitignore: bool,
    /// `.git`, and whether it is a file (a worktree's pointer).
    pub git: Option<bool>,
}

impl Found {
    /// What an entry named `name` adds; `is_file` as its listing says.
    pub(crate) fn note(&mut self, name: &str, is_file: bool) {
        match name {
            ".ignore" => self.ignore = true,
            ".gitignore" => self.gitignore = true,
            ".git" => self.git = Some(is_file),
            _ => {}
        }
    }
}

/// When a file was last changed and how long it is: whether it changed.
type Stamp = Option<(SystemTime, u64)>;

struct Rules {
    ignore: Gitignore,
    gitignore: Gitignore,
    exclude: Gitignore,
    found: Found,
    stamps: Vec<(PathBuf, Stamp)>,
    checked: Instant,
}

type Cache = Mutex<HashMap<PathBuf, Arc<Rules>>>;

static CACHE: std::sync::LazyLock<Cache> = std::sync::LazyLock::new(Cache::default);
static GLOBAL: Mutex<Option<(Instant, Arc<Gitignore>)>> = Mutex::new(None);

fn stamp(path: &Path) -> Stamp {
    let meta = io::metadata(path).ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

/// A matcher for `files` (those there) as the walk builds one: lines read as
/// `GitignoreBuilder::add` reads them, a file that can't be read left out.
fn matcher(root: &Path, files: &[PathBuf]) -> Gitignore {
    let mut builder = GitignoreBuilder::new(root);
    for file in files {
        let Ok(bytes) = io::read(file) else { continue };
        for (i, line) in bytes.lines().enumerate() {
            let Ok(line) = line else { break };
            let line = if i == 0 {
                line.trim_start_matches('\u{feff}')
            } else {
                &line
            };
            let _ = builder.add_line(Some(file.clone()), line);
        }
    }
    builder
        .build()
        .unwrap_or_else(|_| GitignoreBuilder::new(root).build().unwrap())
}

/// Where a `.git` keeps `info/exclude`: itself, or for a worktree's `.git`
/// file, the common folder it names (as `ignore` resolves it).
fn git_common_dir(dir: &Path, is_file: bool) -> Option<PathBuf> {
    let git = dir.join(".git");
    if !is_file {
        return Some(git);
    }
    let text = String::from_utf8(io::read(&git).ok()?).ok()?;
    let real = PathBuf::from(text.lines().next()?.strip_prefix("gitdir: ")?);
    let common = String::from_utf8(io::read(&real.join("commondir")).ok()?).ok()?;
    let common = common.lines().next()?;
    Some(if common.starts_with('.') {
        real.join(common)
    } else {
        PathBuf::from(common)
    })
}

/// The files `found` in `dir` that hold rules, in the order they apply.
fn rule_files(dir: &Path, found: Found) -> [Option<PathBuf>; 3] {
    let exclude = found
        .git
        .and_then(|is_file| git_common_dir(dir, is_file))
        .map(|git| git.join("info/exclude"));
    [
        found.ignore.then(|| dir.join(".ignore")),
        found.gitignore.then(|| dir.join(".gitignore")),
        exclude,
    ]
}

/// `f` of each of `items`, all at once: each a round trip on a network drive.
fn at_once<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    if items.len() < 2 {
        return items.iter().map(&f).collect();
    }
    let f = &f;
    std::thread::scope(|scope| {
        let all: Vec<_> = items
            .iter()
            .map(|item| scope.spawn(move || f(item)))
            .collect();
        all.into_iter()
            .map(|one| one.join().expect("an ignore file's read"))
            .collect()
    })
}

fn build(dir: &Path, found: Found) -> Rules {
    let files = rule_files(dir, found);
    let there: Vec<PathBuf> = files.iter().flatten().cloned().collect();
    let stamps = there
        .iter()
        .cloned()
        .zip(at_once(&there, |f| stamp(f)))
        .collect();
    let [ignore, gitignore, exclude] = at_once(&files, |file| matcher(dir, file.as_slice()))
        .try_into()
        .unwrap_or_else(|_| unreachable!("three ignore files"));
    Rules {
        ignore,
        gitignore,
        exclude,
        found,
        stamps,
        checked: Instant::now(),
    }
}

/// What `dir` holds, looked at name by name, the three at once: for a
/// folder above the one listed, whose entries aren't at hand.
fn probe(dir: &Path) -> Found {
    let there = |name: &'static str| move || io::metadata(&dir.join(name)).ok();
    let (ignore, gitignore, git) = std::thread::scope(|scope| {
        let ignore = scope.spawn(there(".ignore"));
        let gitignore = scope.spawn(there(".gitignore"));
        let git = there(".git")();
        (
            ignore.join().ok().flatten(),
            gitignore.join().ok().flatten(),
            git,
        )
    });
    Found {
        ignore: ignore.is_some(),
        gitignore: gitignore.is_some(),
        git: git.map(|meta| meta.is_file()),
    }
}

fn store(dir: &Path, rules: Rules) -> Arc<Rules> {
    let rules = Arc::new(rules);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if cache.len() >= KEPT {
        cache.clear();
    }
    cache.insert(dir.to_path_buf(), rules.clone());
    rules
}

fn cached(dir: &Path) -> Option<Arc<Rules>> {
    let cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    cache.get(dir).cloned()
}

/// The rules of `dir`, which is being listed and holds `found`: kept while
/// the same files are there unchanged.
fn listed_rules(dir: &Path, found: Found) -> Arc<Rules> {
    if let Some(rules) = cached(dir) {
        let same = rules.found == found
            && at_once(&rules.stamps, |(file, was)| stamp(file) == *was)
                .into_iter()
                .all(|same| same);
        if same {
            return rules;
        }
    }
    store(dir, build(dir, found))
}

/// Held while folders above the ones listed are looked at: the folders of
/// one tree listed together share them, and each is looked at once.
static PROBING: Mutex<()> = Mutex::new(());

/// Rules looked at before this are looked at again: the tree read its
/// folders again on coming to the front, and an ignore file above them
/// may have changed meanwhile.
static RECHECK_FROM: Mutex<Option<Instant>> = Mutex::new(None);

/// The folders above the ones listed are looked at again on the next
/// listing, whatever their age.
pub(crate) fn recheck_above() {
    *RECHECK_FROM.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
}

fn fresh(dir: &Path) -> Option<Arc<Rules>> {
    let from = *RECHECK_FROM.lock().unwrap_or_else(|e| e.into_inner());
    cached(dir).filter(|rules| {
        rules.checked.elapsed() < STALE_AFTER && from.is_none_or(|from| rules.checked > from)
    })
}

/// The rules of each of `dirs`, folders above the one listed: those not
/// known lately looked at all at once, a round trip for the lot rather than
/// three per folder one after another.
fn rules_above(dirs: &[&Path]) -> Vec<Arc<Rules>> {
    if let Some(all) = dirs.iter().map(|dir| fresh(dir)).collect() {
        return all;
    }
    let _probing = PROBING.lock().unwrap_or_else(|e| e.into_inner());
    std::thread::scope(|scope| {
        let probes: Vec<_> = dirs
            .iter()
            .map(|&dir| match fresh(dir) {
                Some(rules) => Ok(rules),
                None => Err((dir, scope.spawn(move || build(dir, probe(dir))))),
            })
            .collect();
        probes
            .into_iter()
            .map(|probe| match probe {
                Ok(rules) => rules,
                Err((dir, probe)) => {
                    let rules = probe
                        .join()
                        .unwrap_or_else(|_| build(dir, Found::default()));
                    store(dir, rules)
                }
            })
            .collect()
    })
}

fn global() -> Arc<Gitignore> {
    // Held while built: the folders listed together build it once.
    let mut global = GLOBAL.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, rules)) = global.as_ref() {
        if at.elapsed() < STALE_AFTER {
            return rules.clone();
        }
    }
    let cwd = std::env::current_dir().unwrap_or_default();
    let rules = Arc::new(GitignoreBuilder::new(cwd).build_global().0);
    *global = Some((Instant::now(), rules.clone()));
    rules
}

/// Whether an entry of `dir` (which holds `found`) is ignored, by the rules
/// of `dir` and every folder above it, as the walk decides.
pub(crate) fn ignored_by_rules(dir: &Path, found: Found) -> impl Fn(&Path, bool) -> bool {
    let above: Vec<&Path> = dir.ancestors().skip(1).collect();
    let chain: Vec<Arc<Rules>> = std::iter::once(listed_rules(dir, found))
        .chain(rules_above(&above))
        .collect();
    let global = global();
    move |path, is_dir| {
        let first = |pick: fn(&Rules) -> &Gitignore| {
            chain
                .iter()
                .map(|rules| pick(rules).matched(path, is_dir))
                .find(|m| !m.is_none())
                .unwrap_or(ignore::Match::None)
        };
        first(|r| &r.ignore)
            .or(first(|r| &r.gitignore))
            .or(first(|r| &r.exclude))
            .or(global.matched(path, is_dir))
            .is_ignore()
    }
}

#[cfg(test)]
mod tests;
