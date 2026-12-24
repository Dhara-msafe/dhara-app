/**
 * Missing Person: photos, and the papers to carry.
 * With ?for=fir it takes one photo of the FIR instead, kept apart from the
 * complaint's photos.
 */
import { useCallback, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { PAPERS, papersList, togglePaper } from '@/src/missing/model';
import { firBundle, type MissingPhoto, photoRequest } from '@/src/missing/support';
import { PrivatePhoto } from '@/src/missing/PrivatePhoto';
import { Body, Btn, Card, Gate, H1, H2, Notice, Page, Progress, Tick, ui } from '@/src/missing/ui';
import { useMissing } from '@/src/missing/useMissing';

export default function MissingAttachments() {
  const params = useLocalSearchParams<{ for?: string; from?: string }>();
  const forFir = params.for === 'fir';
  const editing = params.from === 'check' || forFir;
  const router = useRouter();
  const { user, token, answers, support, say, patch, patchSupport, loading: reading } = useMissing();
  const [photos, setPhotos] = useState<MissingPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoConsent, setPhotoConsent] = useState(false);
  const draftId = support?.draftId;
  const bundle = draftId && (forFir ? firBundle(draftId) : draftId);
  const max = forFir ? 1 : 3;

  const load = useCallback(async () => {
    if (!user || !token) { setLoading(false); return; }
    if (!bundle) return;
    setLoading(true); setError('');
    try {
      const files: MissingPhoto[] = await (await photoRequest(bundle, token)).json();
      setPhotos(files);
      if (files.length) { setPhotoConsent(true); patchSupport(forFir ? { firPhoto: true } : { photosAttached: true }); }
    } catch { setError('Your photos could not be loaded. You can go on without them, or try again.'); }
    finally { setLoading(false); }
  }, [user, token, bundle, forFir, patchSupport]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function pickPhoto(camera: boolean) {
    if (!support || !token || !user || !photoConsent || busy) return;
    setBusy(true); setError('');
    try {
      if (camera && Platform.OS !== 'web') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('The camera is not allowed. You can choose a photo instead.');
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, base64: false, exif: false };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      if ((asset.fileSize || 0) > 5 * 1024 * 1024) throw new Error('Choose a photo smaller than 5 MB.');
      const form = new FormData();
      if (Platform.OS === 'web') form.append('file', await (await fetch(asset.uri)).blob(), asset.fileName || 'photo.jpg');
      else form.append('file', { uri: asset.uri, name: asset.fileName || 'photo.jpg', type: asset.mimeType || 'image/jpeg' } as any);
      // Marked before the upload, so a photo that did reach the server is
      // never left out of the letter or of "delete the photos".
      patchSupport(forFir ? { firPhoto: true } : { photosAttached: true });
      const saved: MissingPhoto = await (await photoRequest(bundle!, token, undefined, { method: 'POST', body: form })).json();
      setPhotos((prev) => [...prev, saved]);
    } catch (e: any) { setError(e.message || 'The photo could not be added. Please try again.'); }
    finally { setBusy(false); }
  }

  async function removePhoto(id: string) {
    if (!bundle || !token || busy) return;
    setBusy(true); setError('');
    try { await photoRequest(bundle, token, id, { method: 'DELETE' }); setPhotos((prev) => prev.filter((p) => p.file_id !== id)); }
    catch { setError('The photo could not be removed. Please try again.'); }
    finally { setBusy(false); }
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace('/missing'));
  const blocked = !photoConsent || busy || !support || photos.length >= max;
  return (
    <Page testID="missing-attachments-screen" title={say(forFir ? 'FIR photo' : 'More details')} onBack={back} backTestID="missing-attachments-back"
      footer={!!token && (editing
        ? <Btn testID="missing-attachments-done" label={say('Done')} onPress={back} disabled={busy} grow />
        : <>
          <Btn testID="missing-step-back" kind="light" icon="chevron-back" label={say('Back')} onPress={back} disabled={busy} />
          <Btn testID="missing-attachments-done" label={say('Make my complaint now')} onPress={() => router.push('/missing/station')} disabled={busy} grow />
        </>)}>
      <Gate loading={reading} signedIn={!!token} say={say}>
        {!editing && <Progress part={1} text={say('Extra {a} of {b}', { a: 5, b: 5 })} />}
        <View><H1 testID="missing-attachments-title">{say(forFir ? 'Photo of the FIR' : 'Add photos and papers')}</H1>
          <Body>{say(forFir ? 'Keep a clear photo of the FIR copy here.' : 'A clear photo of the face helps the most.')}</Body></View>
        {!!error && <Notice testID="missing-attachments-error">{say(error)}</Notice>}
        <Card>
          <H2>{forFir ? say('FIR photo') : say('Recent photos, up to 3')}</H2>
          <Tick testID="missing-photo-consent" label={say(forFir ? 'I agree to store this photo privately for this report.' : 'I agree to store these photos privately for this complaint.')}
            on={photoConsent} onPress={() => setPhotoConsent((v) => !v)} disabled={busy} />
          <View style={ui.row}>
            <Btn testID="missing-take-photo" kind="light" icon="camera-outline" label={say('Camera')} onPress={() => pickPhoto(true)} disabled={blocked} grow />
            <Btn testID="missing-pick-photo" kind="light" icon="images-outline" label={say('Gallery')} onPress={() => pickPhoto(false)} disabled={blocked} grow />
          </View>
          {(busy || (loading && !!token)) && <Body testID="missing-attachments-busy">{say('Please wait')}</Body>}
          {photos.map((photo) => (
            <View key={photo.file_id} testID={`missing-attachment-${photo.file_id}`} style={s.photo}>
              <PrivatePhoto draftId={bundle!} id={photo.file_id} token={token!} />
              <Btn testID={`missing-remove-photo-${photo.file_id}`} kind="light" icon="trash-outline" label={say('Remove this photo')} onPress={() => removePhoto(photo.file_id)} disabled={busy} />
            </View>
          ))}
        </Card>
        {!forFir && (
          <Card>
            <H2>{say('Papers to carry')}</H2>
            <Body>{say('Tick what you have. We list them in the letter.')}</Body>
            {PAPERS.map((p, i) => <Tick key={p} testID={`missing-paper-${i}`} label={say(p)} on={papersList(answers).includes(p)} onPress={() => patch({ papers: togglePaper(answers, p) })} />)}
          </Card>
        )}
      </Gate>
    </Page>
  );
}
const s = StyleSheet.create({ photo: { gap: 8 } });
