/**
 * A record the global search or a scanned code found: what it is (`kind`, which picks its icon
 * and its page), its id and its two lines.
 */
export type SearchHit = {
  readonly kind: string;
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
};
