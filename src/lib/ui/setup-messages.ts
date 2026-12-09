/**
 * Messages for setup problems only IT can fix. Shared by the server (API errors)
 * and the screens, so both say the same thing.
 */

/** A migration was not applied before the code that needs it deployed. */
export const SCHEMA_BEHIND_MESSAGE = "The database needs an update. Tell IT.";

/** QR_SIGNING_KEYS_JSON (or QR_SIGNING_KEY_SECRET) is missing or unusable. */
export const QR_KEYS_NOT_SET_MESSAGE = "QR signing keys are not set up. Tell IT.";
