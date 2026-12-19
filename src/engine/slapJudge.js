/**
 * Slap & Dodge judging
 * --------------------
 * For each slap turn the server picks a random reaction window W in
 * [400, 600] ms. All times are SERVER timestamps (ms) so a fast or slow
 * device cannot cheat by sending its own clock.
 *
 *   slapAt: when the slapper's "slap" reached the server (null = never slapped)
 *   pullAt: when the dodger's "pull" reached the server  (null = never pulled)
 *
 * Rules:
 *   - Dodger pulls before slap   -> HIT   (flinched; checked first so the Dodger
 *                                          cannot just pull at the start of every turn)
 *   - Slapper never slaps        -> DODGE (dodger scores, slapper chickened out)
 *   - Pull within W after slap   -> DODGE (dodger scores)
 *   - Pull later than W / never  -> HIT   (slapper scores)
 *
 * Complexity: O(1).
 */

const { SLAP_WINDOW_MIN_MS, SLAP_WINDOW_MAX_MS } = require('./constants');

const OUTCOMES = Object.freeze({ HIT: 'HIT', DODGE: 'DODGE' });

/** Random whole number in [min, max] using an injectable random() for tests. */
function randomWindow(random = Math.random, min = SLAP_WINDOW_MIN_MS, max = SLAP_WINDOW_MAX_MS) {
  return min + Math.floor(random() * (max - min + 1));
}

function judgeSlap({ slapAt, pullAt, windowMs }) {
  // Pulled with no slap yet (or before it): a flinch. Checked first so the
  // Dodger cannot just pull at the start of every turn.
  if (pullAt != null && (slapAt == null || pullAt < slapAt)) return { outcome: OUTCOMES.HIT, reason: 'pulled-early' };
  if (slapAt == null) return { outcome: OUTCOMES.DODGE, reason: 'no-slap' };
  if (pullAt != null && pullAt - slapAt <= windowMs) {
    return { outcome: OUTCOMES.DODGE, reason: 'dodged', reactionMs: pullAt - slapAt };
  }
  return {
    outcome: OUTCOMES.HIT,
    reason: pullAt == null ? 'no-pull' : 'too-slow',
    reactionMs: pullAt == null ? null : pullAt - slapAt,
  };
}

module.exports = { judgeSlap, randomWindow, OUTCOMES };
