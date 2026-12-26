/// The first line (of a range only) and the last line of a comment. Both come
/// from the shown revision, or both from the one it was written on: after a push
/// the two number the same lines differently.
pub(super) fn line_range(
    current: (Option<i64>, Option<i64>),
    original: (Option<i64>, Option<i64>),
) -> (Option<i64>, Option<i64>) {
    let (start, line) = if current.1.is_some() {
        current
    } else {
        original
    };
    (
        start.filter(|start| line.is_some_and(|line| *start < line)),
        line,
    )
}
