/** Attach a document, photo or other evidence from any step, and read scans. */
import React, { useEffect, useRef, useState } from 'react';
import { Image, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { documentFile, fetchFile, saveFile, uploadDocument, type DocKind, type Matter, type StudioDoc } from './api';
import { DOC_STATUS, KINDS, LANGUAGES, type LangCode, type SectionKey } from './labels';
import type { MatterCtx } from './useMatter';
import { useVoice } from './voice';
import { Btn, Card, Choice, Notice, P, Pill, Row } from './ui';

const KIND_FOR: Partial<Record<SectionKey, DocKind>> = { contracts: 'contract', orders: 'order', judgments: 'judgment', facts: 'evidence' };
type Picked = { uri: string; name: string; type: string };
let scanLang: LangCode = 'en';

/** The server goes by the ending of the name, and phones often leave it out. */
function photoName(a: ImagePicker.ImagePickerAsset, i: number): string {
  const ending = { 'image/png': 'png', 'image/webp': 'webp' }[a.mimeType || ''] ?? 'jpg';
  const base = (a.fileName || `Photo ${new Date().toLocaleDateString('en-IN').replace(/\//g, '-')} ${i + 1}`).replace(/\.[a-z0-9]{2,5}$/i, '');
  return `${base}.${ending}`;
}

/** Reads a scan a few pages at a time, until it is done, refused, or the screen is left. */
export function useScanReader(ctx: MatterCtx) {
  const [reading, setReading] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const read = async (docId: string, first: { lang?: LangCode; again?: boolean } = {}) => {
    setReading(docId);
    let body = first;
    while (alive.current) {
      const m: Matter | null = await ctx.act('POST', `/documents/${docId}/read`, body);
      if (!m?.documents.find((d) => d.id === docId)?.to_scan.length) break;
      body = {};
    }
    if (alive.current) setReading(null);
  };
  return { reading, read };
}

export function ScanProgress({ doc }: { doc: StudioDoc }) {
  const done = doc.pages_total - doc.to_scan.length;
  return <Notice>Reading the scan: {done} of {doc.pages_total} pages. Keep this screen open.</Notice>;
}

export function AttachPanel({ ctx, section, replaces, onDone }: { ctx: MatterCtx; section: SectionKey; replaces?: StudioDoc; onDone?: () => void }) {
  const { matter, run, show, busy, setError } = ctx;
  const scan = useScanReader(ctx);
  const [kind, setKind] = useState<DocKind>(KIND_FOR[section] ?? 'document');
  const [lang, setLang] = useState<LangCode>(scanLang);

  const add = async (files: Picked[]) => {
    const added: string[] = [];
    for (const file of files) {
      const m = await run(async (token, rev) => show(await uploadDocument(token, matter.id, rev, file, { kind, lang, section, ...(replaces ? { replaces: replaces.id } : {}) })));
      if (!m) break; // the reason is on screen; files already added stay
      const doc = replaces ? m.documents.find((d) => d.id === replaces.id) : m.documents[m.documents.length - 1];
      if (!doc) break;
      added.push(doc.id);
      if (doc.to_scan.length) await scan.read(doc.id);
    }
    if (added.length === files.length) onDone?.();
  };
  const files = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: !replaces, copyToCacheDirectory: true });
    if (!r.canceled) await add(r.assets.map((a) => ({ uri: a.uri, name: a.name, type: a.mimeType || 'application/octet-stream' })));
  };
  const photos = async (camera: boolean) => {
    try {
      if (camera && Platform.OS !== 'web' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('The camera is not allowed. Allow it in your settings, or choose a photo.');
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85, exif: false, allowsMultipleSelection: !camera && !replaces };
      const r = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!r.canceled) await add(r.assets.map((a, i) => ({ uri: a.uri, name: photoName(a, i), type: a.mimeType || 'image/jpeg' })));
    } catch { setError('The camera or photos could not be opened. Choose a file instead.'); }
  };
  const current = matter.documents.find((d) => d.id === scan.reading);

  return (
    <>
      {replaces ? null : <Choice label="What is it?" options={KINDS} value={kind} onChange={setKind} />}
      <Choice label="Language on a scan or photo" options={LANGUAGES} value={lang} onChange={(l) => { scanLang = l; setLang(l); }} />
      <Row>
        <Btn title="Choose files" busy={busy} onPress={files} testID="studio-upload" />
        <Btn kind="plain" title="Take a photo" busy={busy} onPress={() => photos(true)} />
        <Btn kind="plain" title="Choose photos" busy={busy} onPress={() => photos(false)} testID="studio-photos" />
      </Row>
      {current ? <ScanProgress doc={current} /> : null}
      <P muted>PDF, Word, text, photo, or a sound or video recording, up to 15 MB each. The original is kept in this matter. Scans and photos are read on DHARA's own server.</P>
    </>
  );
}

/** Chooses the language for the microphones on the screen. */
export function SpeakIn() {
  const voice = useVoice();
  const [open, setOpen] = useState(false);
  if (!voice) return null;
  const now = LANGUAGES.find((l) => l.value === voice.lang)?.label;
  return (
    <>
      <Row><Btn kind="link" title={`Speak in: ${now}`} label={`Speaking language: ${now}. Change`} onPress={() => setOpen(!open)} /></Row>
      {open ? (
        <>
          <Choice label="Which language will you speak?" options={LANGUAGES} value={voice.lang} onChange={(l) => { voice.setLang(l); setOpen(false); }} />
          <P muted>Tap the microphone beside a box and speak. The sound is sent to a speech service outside DHARA to become text, and DHARA does not keep it. Check the words before you save.</P>
        </>
      ) : null}
    </>
  );
}

/** The card shown at the top of every step. */
export function AttachCard({ ctx, section }: { ctx: MatterCtx; section: SectionKey }) {
  const [open, setOpen] = useState(false);
  const here = ctx.matter.documents.filter((d) => d.section === section);
  return (
    <Card testID="studio-attach-card">
      <Row>
        <Btn kind="plain" title={open ? 'Close' : 'Attach a document, photo or evidence'} onPress={() => setOpen(!open)} testID="studio-attach" />
      </Row>
      {open ? <AttachPanel ctx={ctx} section={section} onDone={() => setOpen(false)} /> : null}
      {here.map((d) => (
        <Row key={d.id}><P>{d.label} {d.title}</P><Pill tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Pill></Row>
      ))}
      {here.length ? <P muted>Attached in this step. Open Documents to read, describe or confirm them.</P> : null}
      <SpeakIn />
    </Card>
  );
}

/** The attached file itself: a photo is shown, anything else is saved to the device. */
export function Original({ ctx, doc }: { ctx: MatterCtx; doc: StudioDoc }) {
  const { token, matter, run, busy } = ctx;
  const [uri, setUri] = useState<string | null>(null);
  const [shape, setShape] = useState(1.4);
  useEffect(() => () => { if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri); }, [uri]);
  if (!doc.file) return doc.source === 'file' ? <Notice tone="warn">The original file could not be kept in DHARA. Keep it safe yourself.</Notice> : null;
  const { name, type } = doc.file;
  const path = documentFile(matter.id, doc.id);
  // Browsers cannot show HEIC or TIFF, so those are saved like any other file.
  const picture = /^image\/(jpeg|png|webp)$/.test(type);
  return (
    <>
      <Row>
        {picture ? <Btn kind="plain" title={uri ? 'Hide the photo' : 'See the photo'} busy={busy}
          onPress={() => (uri ? setUri(null) : run(async (t) => setUri(await fetchFile(t, path, type))))} /> : null}
        <Btn kind="link" title="Save the original" label={`Save the original of ${doc.title}`} busy={busy} onPress={() => run((t) => saveFile(t, path, name, type))} />
      </Row>
      {uri ? <Image source={{ uri, headers: Platform.OS === 'web' ? undefined : { Authorization: `Bearer ${token}` } }} accessibilityLabel={`Photo: ${doc.title}`}
        resizeMode="contain" onLoad={(e: any) => { const s = e.nativeEvent?.source; if (s?.width && s?.height) setShape(s.width / s.height); }}
        style={{ width: '100%', maxWidth: 640, aspectRatio: shape }} /> : null}
    </>
  );
}
