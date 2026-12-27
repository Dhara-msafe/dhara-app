/**
 * Visitor help: what is different for a foreign visitor in each state.
 * Checked on 25-26 Dec 2026, on official pages unless it says otherwise:
 * - permits: Bureau of Immigration, "Entry to Restricted / Protected areas"
 *   (page updated 21 Dec 2026); Andaman: its tourism department's RAP notice of
 *   5 Mar 2026; Lakshadweep: Restriction on Entry and Residence Rules, 1967.
 * - tourist police: Ministry of Tourism, Lok Sabha answer 4890, 23 Mar 2026.
 * - 181 works in every state except West Bengal: PIB release 2203027.
 * - state tourism numbers: each state tourism department's own website.
 * - alcohol: gov.uk travel advice (Bihar, Mizoram, Nagaland, Gujarat), Indian
 *   consulate page on the Gujarat permit. Lakshadweep's 2026 change was only
 *   found in news reports, so the line just says to ask the hotel.
 * A state without an entry has no number that could be confirmed: 1363 covers it.
 */
import type { WordKey } from './words';

const PERMIT: Record<string, WordKey> = {
  AR: 'permAll', MN: 'permAll', MZ: 'permAll', NL: 'permAll', SK: 'permAll',
  HP: 'permPart', JK: 'permPart', LA: 'permPart', RJ: 'permPart', UK: 'permPart',
  AN: 'permAN', LD: 'permLD',
};
const ALCOHOL: Record<string, WordKey> = { BR: 'alcBan', MZ: 'alcBan', NL: 'alcBan', GJ: 'alcGJ', LD: 'alcLD' };
const TOURIST_POLICE = new Set([
  'TS', 'AP', 'DL', 'GA', 'KA', 'KL', 'MH', 'HP', 'JK', 'MP', 'OD', 'PB', 'RJ', 'SK', 'UP',
]);
const TOURISM_NUMBER: Record<string, string> = {
  GA: '1364', GJ: '1800 203 1111', KL: '1800 425 4747', MP: '1800 233 7777', TN: '1800 425 31111', WB: '1800 212 1655',
};

export function stateRules(state: string) {
  const permit: WordKey = PERMIT[state] ?? 'permNone';
  return {
    permit,
    /** The FRRO gives these permits; Lakshadweep's comes from its own office. */
    permitFromFrro: permit === 'permAll' || permit === 'permPart' || permit === 'permAN',
    alcohol: ALCOHOL[state] ?? ('alcOther' as WordKey),
    touristPolice: TOURIST_POLICE.has(state),
    tourismNumber: TOURISM_NUMBER[state],
    womensHelpline: state !== 'WB',
  };
}
