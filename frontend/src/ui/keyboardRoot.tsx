/**
 * Holds the app's root view so keyboard-aware screens can measure where the
 * bottom of the app really is on this phone (see src/ui/keyboardLift.ts).
 */
import { createContext, useContext, type RefObject } from 'react';

/** Anything that can tell where it sits in the window (a native view). */
export type Measurable = {
  measureInWindow(cb: (x: number, y: number, width: number, height: number) => void): void;
};

export const KeyboardRootContext = createContext<RefObject<Measurable | null> | null>(null);

export function useKeyboardRoot(): RefObject<Measurable | null> | null {
  return useContext(KeyboardRootContext);
}
