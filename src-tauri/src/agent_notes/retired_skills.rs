//! Removes the Claude Code / Codex skills older versions placed in the user's
//! skill folders, where they showed up in every session. Agents DevDeck starts
//! are pointed at the `AGENTS.md` guide and at `review-guide.md` instead.

use std::fs;
use std::path::{Path, PathBuf};

use super::review_guide;
use crate::error::Result;

const SKILL_FILE: &str = "SKILL.md";
/// Skills DevDeck wrote and refreshed itself.
const MANAGED_SKILLS: [&str; 2] = ["devdeck-notes", "devdeck-result-html"];
/// Marks a skill file DevDeck wrote; one without it is the user's and is left alone.
const MANAGED: &str =
    "<!-- devdeck:managed (DevDeck が起動時に上書きします。編集しないでください) -->";
/// The review criteria, which the user could edit; its text moves to the guide.
const REVIEW_SKILL: &str = "devdeck-pr-review";
/// Marks the copy of the review skill DevDeck kept for Codex.
const MIRROR_MARK: &str = "<!-- devdeck:mirror";

/// Places the review guide (keeping the user's edits to the retired skill) and
/// removes the retired skills. Best effort: it must not block starting the app.
pub(crate) fn prepare_review_guide(notes_root: &Path) {
    if let Err(err) = migrate(&skill_dirs(notes_root), notes_root) {
        tracing::warn!(error = %err, "could not place the PR review guide or remove retired skills");
    }
}

/// The folders older versions wrote skills to: the Claude Code and Codex ones,
/// and the notes root, used when Claude Code was not installed.
fn skill_dirs(notes_root: &Path) -> Vec<PathBuf> {
    // Tests must never touch the skill folders of whoever runs them.
    if cfg!(test) {
        return Vec::new();
    }
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from);
    let config = |var: &str, default: &str| {
        std::env::var_os(var)
            .map(PathBuf::from)
            .or_else(|| home.as_ref().map(|home| home.join(default)))
    };
    [
        config("CLAUDE_CONFIG_DIR", ".claude"),
        config("CODEX_HOME", ".codex"),
        Some(notes_root.to_path_buf()),
    ]
    .into_iter()
    .flatten()
    .map(|dir| dir.join("skills"))
    .collect()
}

pub(super) fn migrate(skills_dirs: &[PathBuf], notes_root: &Path) -> Result<()> {
    let mut review_skills = Vec::new();
    for dir in skills_dirs {
        for name in MANAGED_SKILLS {
            if read_skill(dir, name)?.is_some_and(|text| text.contains(MANAGED)) {
                remove_skill(dir, name)?;
            }
        }
        if let Some(text) = read_skill(dir, REVIEW_SKILL)? {
            review_skills.push((dir, text));
        }
    }

    let carried_over = review_skills
        .iter()
        .find(|(_, text)| !text.contains(MIRROR_MARK))
        .map(|(_, text)| skill_body(text));
    review_guide::place(notes_root, carried_over.as_deref())?;

    // A review skill goes only once its text is safe in the guide (or was
    // never the user's); one that says something else stays.
    let guide = skill_body(&fs::read_to_string(review_guide::guide_path(notes_root))?);
    let default = skill_body(review_guide::DEFAULT);
    for (dir, text) in review_skills {
        let body = skill_body(&text);
        if text.contains(MIRROR_MARK) || body == guide || body == default {
            remove_skill(dir, REVIEW_SKILL)?;
        } else {
            tracing::warn!(dir = %dir.display(), "kept a devdeck-pr-review skill that differs from the review guide");
        }
    }
    Ok(())
}

fn read_skill(skills_dir: &Path, name: &str) -> Result<Option<String>> {
    match fs::read_to_string(skills_dir.join(name).join(SKILL_FILE)) {
        Ok(text) => Ok(Some(text)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.into()),
    }
}

fn remove_skill(skills_dir: &Path, name: &str) -> Result<()> {
    let dir = skills_dir.join(name);
    fs::remove_file(dir.join(SKILL_FILE))?;
    // Only an empty folder goes; anything else the user put there stays.
    let _ = fs::remove_dir(&dir);
    Ok(())
}

/// The text without the skill front matter, with line endings normalized.
fn skill_body(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    match text
        .strip_prefix("---\n")
        .and_then(|rest| rest.split_once("\n---\n"))
    {
        Some((_, body)) => body.trim_start().to_string(),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture {
        _temp: tempfile::TempDir,
        claude: PathBuf,
        codex: PathBuf,
        notes: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let dir = |name: &str| temp.path().join(name);
            Self {
                claude: dir("claude"),
                codex: dir("codex"),
                notes: dir("agent-notes"),
                _temp: temp,
            }
        }

        fn run(&self) {
            migrate(&[self.claude.clone(), self.codex.clone()], &self.notes).unwrap();
        }

        fn guide(&self) -> String {
            fs::read_to_string(review_guide::guide_path(&self.notes)).unwrap()
        }
    }

    fn put(dir: &Path, name: &str, text: &str) -> PathBuf {
        let folder = dir.join(name);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join(SKILL_FILE), text).unwrap();
        folder
    }

    fn review_skill(body: &str) -> String {
        format!("---\nname: {REVIEW_SKILL}\n---\n\n{body}")
    }

    #[test]
    fn without_skills_the_default_guide_is_written_once() {
        let f = Fixture::new();
        f.run();
        assert!(f.guide().contains("data-ado-comment"));
        assert!(!f.guide().starts_with("---"));
        fs::write(review_guide::guide_path(&f.notes), "my own").unwrap();
        f.run();
        assert_eq!(f.guide(), "my own");
        assert!(!f.claude.exists() && !f.codex.exists());
    }

    #[test]
    fn managed_skills_go_and_user_written_ones_stay() {
        let f = Fixture::new();
        for name in MANAGED_SKILLS {
            let managed = put(&f.claude, name, &format!("{MANAGED}\nold"));
            let own = put(&f.codex, name, "user skill");
            f.run();
            assert!(!managed.exists());
            assert!(own.join(SKILL_FILE).exists());
        }
    }

    #[test]
    fn edits_to_the_review_skill_move_to_the_guide() {
        let f = Fixture::new();
        let claude = put(
            &f.claude,
            REVIEW_SKILL,
            &review_skill("my rules\n").replace('\n', "\r\n"),
        );
        let mirror = format!("---\nname: x\n---\n{MIRROR_MARK} (old) -->\nstale");
        let codex = put(&f.codex, REVIEW_SKILL, &mirror);
        f.run();
        assert_eq!(f.guide(), "my rules\n");
        assert!(!claude.exists() && !codex.exists());
    }

    #[test]
    fn a_review_skill_that_differs_from_an_existing_guide_stays() {
        let f = Fixture::new();
        f.run();
        // An older DevDeck run afterwards writes the default back.
        let default = put(
            &f.claude,
            REVIEW_SKILL,
            &review_skill(review_guide::DEFAULT),
        );
        let own = put(&f.codex, REVIEW_SKILL, &review_skill("my rules"));
        fs::write(review_guide::guide_path(&f.notes), "edited guide").unwrap();
        f.run();
        assert!(!default.exists());
        assert!(own.join(SKILL_FILE).exists());
        assert_eq!(f.guide(), "edited guide");
    }
}
