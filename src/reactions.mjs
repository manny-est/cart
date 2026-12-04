export const REACTION_LIFETIME_MS = 4000;
// Timestamp-based particles stay synchronized, including late/reconnecting viewers.
export function reactionAnimation(id, ageMs, reduced = false) {
  const progress = Math.max(0, Math.min(1, ageMs / REACTION_LIFETIME_MS));
  const seed = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  return {
    expired: ageMs >= REACTION_LIFETIME_MS,
    offsetX: reduced ? 0 : (seed % 49) - 24,
    rise: reduced ? 0 : 90 * progress,
    scale: reduced ? 1 : 1 + 0.25 * progress,
    opacity: 1 - progress,
  };
}
