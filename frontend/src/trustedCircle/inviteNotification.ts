/**
 * Trusted Circle invite with Accept / Decline right on the notification
 * (22 Dec 2026, Callistus: "someone invited you, accept or reject ... rather
 * than going into the app all the time").
 *
 * The server sends the invite push with `categoryId: "dhara-invite"` and
 * `invite_link_id` in its data (backend push.py sends such pushes data-only,
 * so the phone draws them itself with these buttons). A button tap answers
 * the invite with the same call as the invite screen, without opening the
 * app; tapping the text still opens the invite screen as before.
 * Android only (iOS push is not wired).
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { storage } from '../utils/storage';
import { API_BASE } from '../apiBase';
import { outsideWords } from '../lang/outside';

import { INVITE_CATEGORY, ACT_INVITE_ACCEPT, ACT_INVITE_DECLINE, inviteAnswer, inviteResultText } from './inviteButtons';
export { INVITE_CATEGORY, ACT_INVITE_ACCEPT, ACT_INVITE_DECLINE, inviteAnswer, inviteResultText };
const AUTH_TOKEN_KEY = 'gk_token';
const K_DONE = 'dhara_invite_actions_done_v1';

/** The language the buttons were last written in. */
let setupLang: string | null = null;
/** Registers the two buttons. Safe to call many times. */
export async function ensureInviteCategory(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const { lang, say } = await outsideWords();
  if (setupLang === lang) return;
  try {
    await Notifications.setNotificationCategoryAsync(INVITE_CATEGORY, [
      { identifier: ACT_INVITE_ACCEPT, buttonTitle: say('Accept'), options: { opensAppToForeground: false } },
      { identifier: ACT_INVITE_DECLINE, buttonTitle: say('Decline'), options: { opensAppToForeground: false } },
    ]);
    setupLang = lang;
  } catch { /* try again next time */ }
}

async function firstTime(key: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(K_DONE);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (list.includes(key)) return false;
    await AsyncStorage.setItem(K_DONE, JSON.stringify([...list, key].slice(-30)));
  } catch { /* handle it */ }
  return true;
}

/** Handles an Accept / Decline tap. Returns true when it was one. */
export async function handleInviteResponse(resp: Notifications.NotificationResponse | null | undefined): Promise<boolean> {
  if (!resp) return false;
  const answer = inviteAnswer(resp.actionIdentifier);
  if (!answer) return false;
  const data = (resp.notification?.request?.content?.data ?? {}) as Record<string, unknown>;
  const linkId = typeof data.invite_link_id === 'string' ? data.invite_link_id : null;
  if (!linkId) return false;
  const id = resp.notification.request.identifier;
  if (!(await firstTime(`${linkId}:${answer}`))) return true;
  try { await Notifications.dismissNotificationAsync(id); } catch { /* ignore */ }
  let ok = false;
  try {
    const auth = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
    if (auth) {
      const r = await fetch(`${API_BASE}/api/trusted-circle/invitations/${encodeURIComponent(linkId)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify({ action: answer }),
      });
      // 400 "Already accepted/declined": answered before, nothing to fix.
      ok = r.ok || r.status === 400;
    }
  } catch { /* ok stays false */ }
  const owner = typeof data.owner_name === 'string' ? data.owner_name : null;
  const note = inviteResultText(answer, ok, owner);
  const { say } = await outsideWords();
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: say(note.title), body: say(note.body), sound: false,
        data: ok ? { action_url: answer === 'accept' ? '/notifications' : null } : { action_url: `/invite/${linkId}` },
      },
      trigger: null,
    });
  } catch { /* ignore */ }
  return true;
}
