/** Build flag. Off unless EXPO_PUBLIC_EXPERT_REVIEWS=true; the server has its own switch, FEATURE_EXPERT_REVIEWS.
 * Advocates also need EXPO_PUBLIC_ADVOCATE_MODE_V2=true, or they cannot register a Bar Council number. */
export const EXPERT_REVIEWS_ENABLED = process.env.EXPO_PUBLIC_EXPERT_REVIEWS === 'true';
