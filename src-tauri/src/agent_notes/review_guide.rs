//! `review-guide.md`: the PR review criteria and result HTML layout, as a file
//! the user edits. DevDeck writes the default once and never overwrites it. It
//! lives in the notes root, which every launched agent can read, and prompts
//! name it by its absolute path. It used to be the `devdeck-pr-review` skill;
//! see [`super::retired_skills`] for the move.

use std::fs;
use std::path::{Path, PathBuf};

use crate::error::Result;

/// Not `pr-…`: that prefix names the folders holding a pull request's notes.
const FILE: &str = "review-guide.md";
pub(super) const DEFAULT: &str = include_str!("review_guide.md");

/// The editable guide file.
pub(crate) fn guide_path(notes_root: &Path) -> PathBuf {
    notes_root.join(FILE)
}

/// Writes the guide only when there is none: `carried_over` (the user's copy
/// from the retired skill) if given, else the default.
pub(super) fn place(notes_root: &Path, carried_over: Option<&str>) -> Result<()> {
    let path = guide_path(notes_root);
    if path.try_exists()? {
        return Ok(());
    }
    fs::create_dir_all(notes_root)?;
    fs::write(path, carried_over.unwrap_or(DEFAULT))?;
    Ok(())
}
