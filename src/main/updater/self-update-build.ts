/** Orca Custom merges unreleased PRs locally; an official release would overwrite it, so it never self-updates. */
export function isSelfUpdatingBuild(): boolean {
  return false
}
