/**
 * Saves one of the person's own files to their device.
 *
 * Web: the browser downloads it. Phone: the phone's own save sheet opens,
 * where they pick Files, Drive or another app. Nothing is sent by us.
 */
import { Platform } from 'react-native';

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
  'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
};

/** A name every phone and computer accepts, always with an ending. */
export function safeFileName(name: string, type = ''): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').replace(/^[.\s_]+/, '').trim().slice(-80) || 'file';
  const ext = EXT[type.split(';')[0]];
  return /\.[a-z0-9]{2,5}$/i.test(clean) || !ext ? clean : `${clean}.${ext}`;
}

type Remote = { url: string; token: string; name: string; type?: string };

export async function fetchBlobUrl(url: string, token: string): Promise<string> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

function downloadOnWeb(href: string, name: string) {
  const a = document.createElement('a');
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  if (href.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(href), 60000);
}

async function saveSheet(uri: string, type?: string) {
  const Sharing = await import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot save files.');
  await Sharing.shareAsync(uri, { mimeType: type, dialogTitle: 'Save to device' });
}

/** A file kept on the server (proof, a photo, the letter as PDF). */
export async function saveRemoteFile({ url, token, name, type }: Remote): Promise<void> {
  const fileName = safeFileName(name, type);
  if (Platform.OS === 'web') { downloadOnWeb(await fetchBlobUrl(url, token), fileName); return; }
  const fs = await import('expo-file-system/legacy');
  const got = await fs.downloadAsync(url, `${fs.cacheDirectory}${encodeURIComponent(fileName)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (got.status !== 200) {
    await fs.deleteAsync(got.uri, { idempotent: true }).catch(() => {});
    throw new Error(`HTTP ${got.status}`);
  }
  await saveSheet(got.uri, type);
}

/** A picture the server sends as base64 text (saved scans). */
export async function saveBase64Image(base64: string, name: string): Promise<void> {
  const fileName = safeFileName(name, 'image/jpeg');
  if (Platform.OS === 'web') { downloadOnWeb(`data:image/jpeg;base64,${base64}`, fileName); return; }
  const fs = await import('expo-file-system/legacy');
  const uri = `${fs.cacheDirectory}${encodeURIComponent(fileName)}`;
  await fs.writeAsStringAsync(uri, base64, { encoding: fs.EncodingType.Base64 });
  await saveSheet(uri, 'image/jpeg');
}
