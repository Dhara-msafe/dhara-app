/** Joins the expert review screens to DHARA: its look, its session and its API. LIBRE has its own version of this file. */
import React from 'react';
import { Alert, Platform } from 'react-native';
import { Redirect } from 'expo-router';
import { API_BASE, useAuth } from '@/src/auth';
import { read, reach, saveUrl } from '@/src/studio/api';
import { longDate } from '@/src/studio/dates';
import { Btn, Card, Choice, DateField, Field, LinkRow, Loading, Notice, P, Pill, Row, Screen, Tick } from '@/src/studio/ui';
import { theme } from '@/src/theme';
import { uploadForm } from '@/src/utils/upload';
import { EXPERT_REVIEWS_ENABLED } from './flag';
import type { Review } from './types';

export { theme, Btn, Card, Choice, DateField, Field, LinkRow, Loading, Notice, P, Pill, Row, Tick };

export const routes = { list: '/expert-reviews', profile: '/expert-reviews/expert', review: (id: string) => `/expert-reviews/${id}` };
export const legalRoll: { title: string; note?: string } = { title: 'Advocate', note: 'Your Bar Council number comes from your DHARA advocate profile, once it is verified. Register there first.' };
export const day = (iso: string) => longDate(iso);

/** These screens are in English, like Advocate Studio. */
export const useL = () => ({ fr: false, L: (en: string, _fr: string) => en });

const root = `${API_BASE}/api`;
let token = '';

/** Every review screen sits behind this: the feature is in this build, and someone is signed in. */
export function SignedIn({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (!EXPERT_REVIEWS_ENABLED) return <Redirect href="/(tabs)/home" />;
  if (!auth.token) return auth.loading ? null : <Redirect href="/login" />;
  token = auth.token;
  return <>{children}</>;
}

const headers = (rev?: number): Record<string, string> => ({ Authorization: `Bearer ${token}`, ...(rev ? { 'X-Review-Rev': String(rev) } : {}) });

export const api = async <T,>(method: string, path: string, body?: unknown, rev?: number): Promise<T> => read(await reach(() => fetch(root + path, {
  method, headers: { ...headers(rev), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body),
})));

export const uploadFile = async (path: string, rev: number, file: { uri: string; name: string; mimeType?: string }): Promise<Review> =>
  read(await reach(() => uploadForm(root + path, { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' }, { headers: headers(rev) })));

export const saveFile = (path: string, name: string, type: string) => saveUrl(token, root + path, name, type);

export const errorText = (e: any, _fr: boolean): string => e?.message || 'Something went wrong. Try again.';

export function confirm(text: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(text));
  return new Promise((done) => Alert.alert('', text, [{ text: 'OK', style: 'destructive', onPress: () => done(true) }, { text: 'Cancel', style: 'cancel', onPress: () => done(false) }], { onDismiss: () => done(false) }));
}

export const Page = Screen;
