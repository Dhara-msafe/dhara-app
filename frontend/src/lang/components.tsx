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
  Pressable as RNPressable,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  TouchableOpacity as RNTouchableOpacity,
} from 'react-native';
import type { AlertButton, AlertOptions } from 'react-native';
import { letterFamily, letterStyle } from './letters';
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

function withLanguage(Base: any, name: string, translatesChildren: boolean) {
  function Translated(props: any) {
    const lang = useAppLang();
    const shown = translateProps(props, lang);
    if (translatesChildren && lang !== 'en') {
      const children = translateChildren(props.children, lang);
      if (children) return React.createElement(Base, withLetters(shown, ownWords(children)), ...children);
    }
    if (translatesChildren) return React.createElement(Base, withLetters(shown, ownWords(props.children)));
    if (name === 'TextInput') {
      return React.createElement(Base, withLetters(shown, String(shown.value || shown.placeholder || '')));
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
