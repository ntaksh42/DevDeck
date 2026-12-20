/**
 * Canonical display format for Pull Request numbers across DevDeck.
 * Uses `!` so PRs stay visually distinct from Work Items (`#123`) everywhere.
 */
export function formatPrNumber(id: number): string {
  return `!${id}`;
}
