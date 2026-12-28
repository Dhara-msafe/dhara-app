/** Build flag. Off unless EXPO_PUBLIC_EXPERT_REVIEWS=true; the server has its own switch, FEATURE_EXPERT_REVIEWS. */
export const EXPERT_REVIEWS_ENABLED = process.env.EXPO_PUBLIC_EXPERT_REVIEWS === 'true';
