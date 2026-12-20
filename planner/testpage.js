// The redesigned planner first runs as a test page beside the live one, on the same site, so both share the
// browser's data (workspace, images, settings). While TEST_PAGE is true this copy:
// - shows a "Test version" tag in the top bar,
// - does not write plannerSeenVersion (that belongs to the live planner's "what is new"),
// - keeps its offline copy in caches named plannernext-*, which the live planner's service worker leaves alone.
// It is false here: this is the live planner. A new test copy (planner-next/) sets it to true.
export const TEST_PAGE = false;
