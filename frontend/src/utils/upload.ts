/**
 * Cross-platform multipart upload helper.
 *
 * Web: read the picked file into a Blob and append it.
 * Native (iOS/Android): append an expo-file-system `File` (see nativeFilePart).
 */
import { Platform } from 'react-native';
import { File as FsFile } from 'expo-file-system';

/**
 * A FormData part for a local file on Android / iOS.
 *
 * Since Expo SDK 52+ the global fetch on native is expo/fetch. Its multipart
 * encoder accepts only a Blob or an object with `bytes()`:
 *  - `new Blob([arrayBuffer])` fails: React Native's Blob says "Creating blobs
 *    from 'ArrayBuffer' and 'ArrayBufferView' are not supported" (APK test,
 *    9 Dec 2026: profile photo upload failed with exactly this).
 *  - a `{ uri, name, type }` descriptor fails with "Unsupported FormDataPart
 *    implementation".
 * An expo-file-system `File` has `bytes()`, `name` and `type`, so expo/fetch
 * reads it straight from disk.
 */
export function nativeFilePart(uri: string): FsFile {
  return new FsFile(uri);
}

export async function uploadForm(
  url: string,
  file: { uri: string; name: string; type: string },
  opts: { fieldName?: string; fields?: Record<string, string>; headers?: Record<string, string>; method?: string } = {}
): Promise<Response> {
  const { fieldName = 'file', fields = {}, headers = {}, method = 'POST' } = opts;
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));

  if (Platform.OS === 'web') {
    // Web: standard fetch + .blob() is safe
    const blob = await (await fetch(file.uri)).blob();
    form.append(fieldName, blob, file.name);
  } else {
    form.append(fieldName, nativeFilePart(file.uri) as any, file.name);
  }
  // Never set Content-Type manually — fetch sets the multipart boundary itself.
  return fetch(url, { method, body: form, headers });
}
