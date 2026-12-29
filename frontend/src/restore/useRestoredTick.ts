import { useEffect, useState } from 'react';
import { onRestored } from './changed';

/** Goes up each time the account copy put something back; use it as an effect dependency. */
export function useRestoredTick(): number {
  const [n, setN] = useState(0);
  useEffect(() => onRestored(() => setN((v) => v + 1)), []);
  return n;
}
