/**
 * Text, TextInput, Pressable, TouchableOpacity and Alert that show the app's
 * own words in the chosen language (see ./translate).
 *
 * Screens do not import this file: babel.config.js points their
 * `from 'react-native'` imports of these names here, so new screens follow the
 * language without extra code.
 */
import React from 'react';
import {
  Alert as RNAlert,
  Platform,
  Pressable as RNPressable,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  TouchableOpacity as RNTouchableOpacity,
} from 'react-native';
import type { AlertButton, AlertOptions } from 'react-native';
import { letterFamily, letterStyle } from './letters';
import { ARABIC_LETTERS, isRtlLanguage } from './rtl';
import { getAppLang, useAppLang } from './store';
import { translate, translateLabel } from './translate';

const isPiece = (c: unknown): c is string | number => typeof c === 'string' || typeof c === 'number';
const isBlank = (c: unknown) => c === null || c === undefined || typeof c === 'boolean';

/**
 * JSX splits `Welcome, {name}` into pieces, so neighbouring pieces are joined
 * and looked up as one line. Returns null when nothing changed.
 */
function translateChildren(children: React.ReactNode, lang: string): React.ReactNode[] | null {
  const list = Array.isArray(children) ? children : [children];
  const out: React.ReactNode[] = [];
  let changed = false;
  let run: (string | number)[] = [];
  const flush = () => {
    if (!run.length) return;
    const joined = run.join('');
    const shown = translate(joined, lang);
    if (shown !== joined) {
      changed = true;
      out.push(shown);
    } else {
      out.push(...run);
    }
    run = [];
  };
  for (const child of list) {
    if (isPiece(child)) {
      run.push(child);
    } else if (!isBlank(child)) {
      flush();
      out.push(child);
    }
  }
  flush();
  return changed ? out : null;
}

const LINE_PROPS = ['accessibilityLabel', 'accessibilityHint', 'aria-label', 'placeholder'] as const;

function translateProps(props: any, lang: string): any {
  if (lang === 'en') return props;
  let next = props;
  for (const name of LINE_PROPS) {
    const value = props[name];
    if (typeof value !== 'string') continue;
    const shown = name === 'placeholder' ? translate(value, lang) : translateLabel(value, lang);
    if (shown === value) continue;
    if (next === props) next = { ...props };
    next[name] = shown;
  }
  return next;
}

/** The line's own words, without those of nested <Text>, which style themselves. */
function ownWords(children: React.ReactNode): string {
  const list = Array.isArray(children) ? children : [children];
  return list.filter(isPiece).join('');
}

function withLetters(props: any, words: string): any {
  const family = letterFamily(words);
  if (!family) return props;
  return { ...props, style: [props.style, letterStyle(family, StyleSheet.flatten(props.style) ?? {})] };
}

/** Marks the next letters as right-to-left, even when the line starts with "FIR" or "112". */
const RTL_MARK = '\u200F';

/** An Urdu line reads from the right whatever it starts with; other lines keep to the side of the page. */
function withDirection(props: any, words: string, lang: string): any {
  const arabic = ARABIC_LETTERS.test(words);
  if (Platform.OS !== 'web') return arabic ? { ...props, style: [props.style, { writingDirection: 'rtl' }] } : props;
  if (!arabic && !isRtlLanguage(lang)) return props;
  const align = (StyleSheet.flatten(props.style) as any)?.textAlign;
  // "1. " before a nested line: the number belongs on the right, where the line starts.
  const reversed = arabic || /^\d+\.\s*$/.test(words);
  if (reversed || !/[A-Za-z0-9]/.test(words)) {
    const next = reversed ? { ...props, dir: 'rtl' } : { ...props };
    if (!align) next.style = [props.style, { textAlign: 'start' }];
    return next;
  }
  // A phone number, an email or a name in English letters on a right-to-left page: it reads from
  // the left ("+91 98...", "100%") but sits on the side where the page starts.
  const next = { ...props, dir: 'ltr' };
  if (!align || align === 'start') next.style = [props.style, { textAlign: 'right' }];
  else if (align === 'end') next.style = [props.style, { textAlign: 'left' }];
  return next;
}

function withLanguage(Base: any, name: string, translatesChildren: boolean) {
  function Translated(props: any) {
    const lang = useAppLang();
    const shown = translateProps(props, lang);
    if (translatesChildren && lang !== 'en') {
      const children = translateChildren(props.children, lang);
      if (children) {
        const words = ownWords(children);
        if (Platform.OS !== 'web' && ARABIC_LETTERS.test(words)) children.unshift(RTL_MARK);
        return React.createElement(Base, withLetters(withDirection(shown, words, lang), words), ...children);
      }
    }
    if (translatesChildren || name === 'TextInput') {
      const words = translatesChildren ? ownWords(props.children) : String(shown.value || shown.placeholder || '');
      return React.createElement(Base, withLetters(withDirection(shown, words, lang), words));
    }
    return React.createElement(Base, shown);
  }
  Translated.displayName = name;
  return Translated;
}

export const Text = withLanguage(RNText, 'Text', true) as unknown as typeof RNText;
/** For words that must stay exactly as written, such as a message as it will be sent. */
export const TextAsWritten = RNText;
export const TextInput = withLanguage(RNTextInput, 'TextInput', false) as unknown as typeof RNTextInput;
export const Pressable = withLanguage(RNPressable, 'Pressable', false) as unknown as typeof RNPressable;
export const TouchableOpacity =
  withLanguage(RNTouchableOpacity, 'TouchableOpacity', false) as unknown as typeof RNTouchableOpacity;

export const Alert = {
  ...RNAlert,
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    const lang = getAppLang();
    const line = (s?: string) => (typeof s === 'string' ? translate(s, lang) : s);
    RNAlert.alert(line(title) as string, line(message), buttons?.map((b) => ({ ...b, text: line(b.text) })), options);
  },
} as typeof RNAlert;
