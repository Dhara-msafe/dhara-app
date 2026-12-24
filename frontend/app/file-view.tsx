/**
 * One of the person's own files, opened from My files: proof added to a
 * complaint, or a missing person photo. Shows it, saves it, deletes it.
 *
 * Route: /file-view?kind=proof&sessionId=…&fileId=…
 *        /file-view?kind=missing&draftId=…&fileId=…
 * Only ids are in the address, never a name or a caption.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { focusRingStyle } from '@/src/a11yFocus';
import { API_BASE, useAuth } from '@/src/auth';
import { complaintTitle, isDraftReady, type Complaint, type EvidenceFile } from '@/src/home/complaints';
import { photosGone } from '@/src/home/missingFiles';
import { deleteMissingPhoto, deleteProof, proofUrl } from '@/src/home/myFilesApi';
import { fetchBlobUrl, saveRemoteFile } from '@/src/home/savedFile';
import { photoRequest, photoUrl, type MissingPhoto } from '@/src/missing/support';
import { openExternal } from '@/src/outbound';
import { theme } from '@/src/theme';
import { GlassFill } from '@/src/ui/GlassFill';
import { PageTitleRow } from '@/src/ui/PageTitleRow';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { crossAlert } from '@/src/utils/crossAlert';

const c = theme.colors;
type Shown = { name: string; from: string; type: string; url: string; complaint?: Complaint };

const isMedia = (type: string) => type.startsWith('video/') || type.startsWith('audio/');

function Player({ uri, token }: { uri: string; token: string }) {
  const player = useVideoPlayer(Platform.OS === 'web' ? uri : { uri, headers: { Authorization: `Bearer ${token}` } });
  // The View keeps the player in front of the card's glass on web.
  return <View testID="file-view-player"><VideoView player={player} style={s.media} nativeControls contentFit="contain" /></View>;
}

export default function FileView() {
  const router = useRouter();
  const { token, user } = useAuth();
  const { kind, sessionId = '', draftId = '', fileId = '' } =
    useLocalSearchParams<{ kind?: string; sessionId?: string; draftId?: string; fileId?: string }>();
  const missing = kind === 'missing';
  const [file, setFile] = useState<Shown | null>(null);
  const [uri, setUri] = useState('');
  const [failed, setFailed] = useState(false);
  const [noPreview, setNoPreview] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'delete'>('');
  const [attempt, setAttempt] = useState(0);

  const back = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/myfiles' as never)), [router]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    let blobUrl = '';
    (async () => {
      setFailed(false); setNoPreview(false); setFile(null); setUri('');
      let next: Shown;
      if (missing) {
        const isFir = draftId.endsWith('-fir');
        next = { name: isFir ? 'Photo of the FIR' : 'Photo of the missing person', from: 'Missing person', type: 'image/jpeg', url: photoUrl(draftId, fileId) };
      } else {
        const res = await fetch(`${API_BASE}/api/fir/session/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error();
        const complaint: Complaint = await res.json();
        const found: EvidenceFile | undefined = complaint.evidence_files?.find((f) => f.file_id === fileId);
        if (!found) throw new Error();
        next = { name: found.caption || found.filename, from: complaintTitle(complaint), type: found.content_type || '', url: proofUrl(sessionId, fileId), complaint };
      }
      if (!active) return;
      setFile(next);
      if (Platform.OS !== 'web') { setUri(next.url); return; }
      blobUrl = await fetchBlobUrl(next.url, token);
      if (active) setUri(blobUrl); else URL.revokeObjectURL(blobUrl);
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [missing, sessionId, draftId, fileId, token, attempt]);

  const save = async () => {
    if (!file || !token || busy) return;
    setBusy('save');
    try { await saveRemoteFile({ url: file.url, token, name: file.name, type: file.type }); }
    catch { crossAlert('Could not save the file', 'Please check your connection and try again.'); }
    finally { setBusy(''); }
  };

  const remove = async () => {
    if (!token || busy) return;
    setBusy('delete');
    try {
      if (missing) {
        await deleteMissingPhoto(draftId, fileId, token);
        const left: MissingPhoto[] = await photoRequest(draftId, token).then((r) => r.json()).catch(() => [{}]);
        if (user?.id && !left.length) await photosGone(user.id, draftId);
      } else await deleteProof(sessionId, fileId, token);
      back();
    } catch { crossAlert('Could not delete the file', 'Nothing was deleted. Please try again.'); setBusy(''); }
  };
  const askDelete = () => crossAlert('Delete permanently?',
    missing ? 'This cannot be undone. The photo is also removed from the missing person report.' : 'This cannot be undone. The file is also removed from the complaint.',
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void remove(); } }]);

  const openComplaint = () => {
    if (!file?.complaint) return;
    router.push((isDraftReady(file.complaint)
      ? { pathname: '/fir-draft/result', params: { sessionId } }
      : { pathname: '/fir-draft', params: { resumeId: sessionId } }) as never);
  };

  const image = !!file && file.type.startsWith('image/') && !noPreview;
  return (
    <SafeAreaView style={s.safe} edges={['bottom']} testID="file-view-screen">
      <PageTitleRow title={file?.name || 'File'} subtitle={file?.from} onBack={back} backTestID="file-view-back" testID="file-view-title" />
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.column}>
          <View style={s.frame}>
            <GlassFill radius={20} />
            {failed ? (
              <View style={s.note}>
                <Text style={s.noteTxt}>We couldn{'\u2019'}t open this file. Please check your connection.</Text>
                <Pressable testID="file-view-retry" style={(st) => [s.btn, focusRingStyle(st)]} onPress={() => setAttempt((v) => v + 1)} accessibilityRole="button">
                  <Text style={s.btnTxt}>Try again</Text>
                </Pressable>
              </View>
            ) : !file || !uri ? <ActivityIndicator color={c.navy} style={s.note} testID="file-view-loading" />
              : image ? (
                <Image testID="file-view-image" source={{ uri, headers: { Authorization: `Bearer ${token}` } }} style={s.media} resizeMode="contain" onError={() => setNoPreview(true)} accessibilityLabel={file.name} />
              ) : isMedia(file.type) ? <Player uri={uri} token={token || ''} />
                : (
                  <View style={s.note}>
                    <Ionicons name="document-text-outline" size={40} color={c.navy} />
                    <Text style={s.noteTxt}>
                      {Platform.OS === 'web' ? 'This file opens in a new tab.' : 'To read this file, tap Save to device and choose an app.'}
                    </Text>
                    {Platform.OS === 'web' && (
                      <Pressable testID="file-view-open" style={(st) => [s.btn, focusRingStyle(st)]} onPress={() => { void openExternal(uri); }} accessibilityRole="button">
                        <Text style={s.btnTxt}>Open file</Text>
                      </Pressable>
                    )}
                  </View>
                )}
          </View>

          {file && !failed && (
            <>
              <Action id="save" icon="download-outline" label="Save to device" gold busy={busy === 'save'} disabled={!!busy} onPress={save} />
              {file.complaint && <Action id="complaint" icon="document-text-outline" label="Open complaint" disabled={!!busy} onPress={openComplaint} />}
              <Action id="delete" icon="trash-outline" label="Delete permanently" color="#C73236" busy={busy === 'delete'} disabled={!!busy} onPress={askDelete} />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Action({ id, icon, label, onPress, gold, color = c.navy, busy, disabled }: {
  id: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; gold?: boolean; color?: string; busy?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable testID={`file-view-${id}`} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={(st) => [s.action, gold && s.actionGold, focusRingStyle(st)]}>
      <GlassFill radius={14} tone={gold ? 'gold' : 'clear'} />
      {busy ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={18} color={color} />}
      <Text style={[s.actionTxt, { color }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.background },
  scroll: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
  column: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 12 },
  frame: { minHeight: 200, borderRadius: 20, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface, padding: 10, justifyContent: 'center' },
  media: { width: '100%', height: 380, borderRadius: 14 },
  note: { alignItems: 'center', gap: 12, padding: 20 },
  noteTxt: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: c.ink, textAlign: 'center' },
  btn: { minHeight: 48, borderRadius: 14, paddingHorizontal: 24, justifyContent: 'center', backgroundColor: c.navy },
  btnTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: '#fff' },
  action: { minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  actionGold: { backgroundColor: c.gold, borderColor: c.gold },
  actionTxt: { fontFamily: theme.fonts.bodyBold, fontSize: 14 },
});
