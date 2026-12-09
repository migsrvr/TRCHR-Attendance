/**
 * Drops async results that finish after a reset. Each wrapped callback
 * remembers the round it was made in; `reset` starts a new round, so
 * callbacks from an older round do nothing.
 *
 * Used for the wall-poster photo: a capture from the last scan must not
 * land on the next one.
 */
export interface LatestOnly {
  reset(): void;
  wrap<T>(callback: (value: T) => void): (value: T) => void;
}

export function createLatestOnly(): LatestOnly {
  let round = 0;
  return {
    reset() {
      round += 1;
    },
    wrap(callback) {
      const madeIn = round;
      return (value) => {
        if (madeIn === round) callback(value);
      };
    },
  };
}
