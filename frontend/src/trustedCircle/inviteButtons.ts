/** Invite notification buttons: ids and texts (pure; see inviteNotification.ts). */
export const INVITE_CATEGORY = 'dhara-invite';
export const ACT_INVITE_ACCEPT = 'invite_accept';
export const ACT_INVITE_DECLINE = 'invite_decline';

/** Which answer a button means, or null for anything else (a plain tap). */
export function inviteAnswer(actionIdentifier: string | null | undefined): 'accept' | 'decline' | null {
  if (actionIdentifier === ACT_INVITE_ACCEPT) return 'accept';
  if (actionIdentifier === ACT_INVITE_DECLINE) return 'decline';
  return null;
}

/** Text of the small note shown after a button tap. */
export function inviteResultText(answer: 'accept' | 'decline', ok: boolean, owner?: string | null): { title: string; body: string } {
  if (!ok) {
    return { title: "Couldn't answer the invitation", body: 'Open DHARA to accept or decline it.' };
  }
  const name = owner && owner.trim() ? owner.trim() : null;
  return answer === 'accept'
    ? { title: 'Invitation accepted ✓', body: name ? `You'll now get ${name}'s safety alerts.` : "You'll now get their safety alerts." }
    : { title: 'Invitation declined', body: "You won't be added to their Trusted Circle." };
}
