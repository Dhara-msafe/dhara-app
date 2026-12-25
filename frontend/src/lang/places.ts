/**
 * District names for the court search. They are kept apart from the word lists
 * because many are also people's names (Anand, Hassan, Salem), and a name typed
 * by a person must stay as they wrote it.
 */
import districts from './words/districts.json';
import { translate } from './translate';

const DISTRICTS: Record<string, Record<string, string>> = districts;

/** A state or district in the language `code`, or `name` itself. */
export function placeName(name: string, code: string): string {
  return DISTRICTS[code]?.[name] ?? translate(name, code);
}
