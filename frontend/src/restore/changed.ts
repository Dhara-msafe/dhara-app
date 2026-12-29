/** Tiny signal hub for the account copy, with no imports so any store can use it. */
type Fn = () => void;
const hub = () => {
  const fns = new Set<Fn>();
  return {
    on: (fn: Fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    emit: () => { [...fns].forEach((fn) => { try { fn(); } catch { /* one listener never stops the others */ } }); },
  };
};
const saved = hub(); const restored = hub(); const circle = hub();

/** Something that belongs in the account copy was saved on this phone. */
export const noteSaved = saved.emit;
export const onSaved = saved.on;
/** The account copy put something back on this phone: read it again. */
export const noteRestored = restored.emit;
export const onRestored = restored.on;
/** The phone's Trusted circle list, or its loading state, changed. */
export const noteCircle = circle.emit;
export const onCircle = circle.on;
