/** Pages that stay open when the person said they are under 18 (no AI, no account needed). */
const OPEN = new Set([
  'under-18', 'emergency', 'consent', 'language', 'how-it-helps', 'children',
  // Links sent to somebody else's phone, and the public account deletion page.
  'guardian', 'family-ok', 'missing-alert', 'delete-account',
]);

export function openToUnder18(firstSegment: string | undefined): boolean {
  return !firstSegment || OPEN.has(firstSegment);
}
