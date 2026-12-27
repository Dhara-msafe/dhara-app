/** The line on every letter the app writes. It says "until signed", so a letter
 *  that the person has checked and signed is their own letter, not a draft. */
export const DRAFT_LINE = 'DRAFT until the sender checks and signs it. Not a government document.';

/** For Copy and Send, where the letter leaves the app as plain text. */
export const withDraftLine = (letter: string) => `${DRAFT_LINE}\n\n${letter.trim()}`;
