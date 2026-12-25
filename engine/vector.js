"use strict";
globalThis.PetArt = {
  models: Object.create(null),
  specials: Object.create(null),
  // Only the far ear folds into the skull as the view becomes edge-on.
  // Use the head bearing so looking aside works even on a stationary body.
  earExposure(sign, turn) {
    const t = Math.min(1, Math.max(0, (0.993 - sign * turn) / 0.145));
    return t * t * (3 - 2 * t);
  },
  // Emphasise only the active forepaw, returning to the exact rest
  // silhouette at both ends of the clip.
  strike(pose, limb) {
    if (limb !== "fl" && limb !== "fr") return 0;
    if (
      pose.clip !== "pawBoth" &&
      pose.clip !== (limb === "fl" ? "pawLeft" : "pawRight")
    )
      return 0;
    const t = pose.progress;
    return Math.max(0, Math.min(1, t / 0.16, (1 - t) / 0.35));
  },
  draw(ctx, id, pose) {
    this.specials[id].draw(ctx, pose);
  },
};
