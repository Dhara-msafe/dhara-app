/** Opens the blank official form that ships with the app, fills it on this
 *  device and saves it. Nothing goes to a server. */
import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import { fillForm } from './fill';
import type { Answers, FormKind } from './questions';

const BLANK = {
  6: require('../../assets/forms/eci-form-6.pdf'),
  8: require('../../assets/forms/eci-form-8.pdf'),
} as const;

export type FilledForm = { uri: string; name: string };

export async function makeForm(kind: FormKind, answers: Answers): Promise<FilledForm> {
  const no = kind === 'new' ? 6 : 8;
  const name = `Form-${no}-filled.pdf`; // no personal name in the file name
  const asset = Asset.fromModule(BLANK[no]);
  if (Platform.OS === 'web') {
    const res = await fetch(asset.uri);
    if (!res.ok) throw new Error(`blank form ${res.status}`);
    const pdf = await fillForm(kind, await res.arrayBuffer(), answers);
    return { uri: URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/pdf' })), name };
  }
  const { File, Paths } = await import('expo-file-system');
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('blank form missing');
  const pdf = await fillForm(kind, await new File(asset.localUri).bytes(), answers);
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(pdf);
  return { uri: file.uri, name };
}

/** Web: downloads it. Phone: the share sheet, which can save, print or send. */
export async function saveForm(form: FilledForm): Promise<void> {
  if (Platform.OS === 'web') {
    const a = document.createElement('a');
    a.href = form.uri;
    a.download = form.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  const Sharing = await import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing not available');
  await Sharing.shareAsync(form.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: form.name });
}

/** The filled form holds personal details: it does not stay in the app. */
export async function forgetForm(form: FilledForm): Promise<void> {
  if (Platform.OS === 'web') { URL.revokeObjectURL(form.uri); return; }
  try {
    const { File } = await import('expo-file-system');
    const file = new File(form.uri);
    if (file.exists) file.delete();
  } catch {}
}
