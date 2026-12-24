import { useFloatingBarSpace } from '@/src/ui/floatingTabBar';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, ScrollView, Pressable, StyleSheet,
  ActivityIndicator, Modal, TouchableOpacity, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '@/src/theme';
import { UI_REVISION_V1 } from '@/src/designRevision';
import { focusRingStyle } from '@/src/a11yFocus';
import { useAuth } from '@/src/auth';
import { tr } from '@/src/ui18n';
import {
  useComplaints, isDraftReady, complaintTitle, complaintProgress,
  type Complaint, type EvidenceFile,
} from '@/src/home/complaints';
import { useScanHistory, type ScanHistoryItem } from '@/src/home/scanHistory';
import { inUse, useFileStates } from '@/src/home/fileStates';
import { isFirPhoto, photosGone, useMissingPhotos, useMissingReport, type SavedMissingPhoto } from '@/src/home/missingFiles';
import {
  deleteComplaint, deleteMissingPhoto, deleteProof, deleteScan, proofUrl, saveComplaintPdf, saveScanPhoto,
} from '@/src/home/myFilesApi';
import { saveRemoteFile } from '@/src/home/savedFile';
import { closeReport, photoUrl } from '@/src/missing/support';
import { langOf, sayer } from '@/src/missing/words';
import { loadHistory, removeFromHistory, type DraftHistoryItem } from '@/src/draftHistory';
import { letterHtml, pdfFileName } from '@/src/letterHtml';
import { saveHtmlAsPdf } from '@/src/letterPdf';
import { crossAlert } from '@/src/utils/crossAlert';
import { FirstTip } from '@/src/guide/FirstTip';
import { GLASS_LITE } from '@/src/ui/glassGate';
import { GlassFill } from '@/src/ui/GlassFill';

const c = theme.colors;

const EVIDENCE_ICON: Record<string, any> = {
  image: 'image-outline', audio: 'mic-outline', video: 'videocam-outline',
  document: 'document-text-outline',
};

/** Items with the same title are stacked when this many exist. */
const STACK_THRESHOLD = 3;

type Filter = 'All' | 'Active' | 'Paused' | 'Archived' | 'Trash';

const FILTERS: Filter[] = ['All', 'Active', 'Paused', 'Archived', 'Trash'];
/** The first tab and this filter were both called "Active"; each now says what it holds. */
const FILTER_LABEL: Record<Filter, string> = {
  All: 'All', Active: 'In progress', Paused: 'Paused', Archived: 'Archived', Trash: 'Trash',
};
const COMPLAINTS_LABEL: Record<string, string> = { hi: 'शिकायतें', mr: 'तक्रारी', ta: 'புகார்கள்' };

/** Dark enough to read on the light chips (4.5:1 or better). */
const ORANGE = '#A84F12';
/** Icons sit on a navy glass tile; the light look keeps the pale tile. */
const ICON = GLASS_LITE ? c.navy : '#FFFFFF';

/** Soft lift under each glass surface. */
const LIFT: any = Platform.select({
  web: { boxShadow: '0 6px 18px rgba(11,29,58,0.10), 0 1px 3px rgba(11,29,58,0.06)' },
  default: { shadowColor: '#0B1D3A', shadowOpacity: 0.1, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
});

const RED = '#C73236';
type IconName = keyof typeof Ionicons.glyphMap;
type MenuAction = { id: string; icon: IconName; label: string; color: string; run: () => void };
type Menu = { title: string; actions: MenuAction[] };
type Proof = EvidenceFile & { session: Complaint };

const shortDate = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : null;
};

export default function MyFiles() {
  const barSpace = useFloatingBarSpace();
  const insets = useSafeAreaInsets();
  const router  = useRouter();
  const { language, user, token } = useAuth();
  const lang = language.code;

  const [tab,            setTab]            = useState('active');
  const [filter,         setFilter]         = useState<Filter>('All');
  const [menu,           setMenu]           = useState<Menu | null>(null);
  const [busyId,         setBusyId]         = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [notices,        setNotices]        = useState<DraftHistoryItem[]>([]);

  // ── Data ─────────────────────────────────────────────────────────────────
  const { items: allCases, setItems: setCases, loading, error, retry } = useComplaints({ all: true });
  const { items: scans, setItems: setScans, loading: scansLoading, error: scansError, retry: retryScans } = useScanHistory();
  const { report, clear: clearReport } = useMissingReport();
  const photos = useMissingPhotos();
  const { states: itemStates, setState: setItemState } = useFileStates(user?.id);
  useFocusEffect(useCallback(() => {
    let active = true;
    loadHistory().then((all) => { if (active) setNotices(all); }).catch(() => {});
    return () => { active = false; };
  }, []));

  const stateOf = useCallback((i: Complaint) => itemStates[i.session_id], [itemStates]);
  const cases = allCases.filter((i) => stateOf(i) !== 'deleted');
  const activeCases = cases.filter((i) => !isDraftReady(i));
  const usedActive  = activeCases.filter((i) => inUse(stateOf(i)));
  const readyCases  = cases.filter((i) => isDraftReady(i) && inUse(stateOf(i)));
  const archived    = cases.filter((i) => stateOf(i) === 'archived').length;
  const trashed     = cases.filter((i) => stateOf(i) === 'trashed').length;
  const evidence: Proof[] = cases.filter((i) => stateOf(i) !== 'trashed').flatMap((s) =>
    (s.evidence_files || []).map((f) => ({ ...f, session: s })),
  );

  // Older versions only hid a complaint after "Delete permanently". The person
  // already confirmed those, so finish the job on the server.
  const finishing = useRef(new Set<string>());
  useEffect(() => {
    if (!token) return;
    allCases.forEach(({ session_id: id }) => {
      if (itemStates[id] !== 'deleted' || finishing.current.has(id)) return;
      finishing.current.add(id);
      deleteComplaint(id, token).catch(() => {}); // still hidden; tried again next time
    });
  }, [allCases, itemStates, token]);

  // ── Filtered cases ────────────────────────────────────────────────────────
  // Archived and Trash hold finished complaints too; the rest is in progress.
  const getFiltered = (): Complaint[] => {
    if (filter === 'Archived') return cases.filter((i) => stateOf(i) === 'archived');
    if (filter === 'Trash')    return cases.filter((i) => stateOf(i) === 'trashed');
    if (filter === 'Active')   return usedActive.filter((i) => i.status !== 'paused');
    if (filter === 'Paused')   return usedActive.filter((i) => i.status === 'paused');
    return usedActive; // 'All'
  };

  // ── Actions ───────────────────────────────────────────────────────────────
  /** Runs one job for one row, and says so plainly if it did not work. */
  const work = async (id: string, job: () => Promise<unknown>, failed: string) => {
    if (busyId) return;
    setBusyId(id);
    try { await job(); }
    catch { crossAlert(failed, 'Please check your connection and try again.'); }
    finally { setBusyId(''); }
  };
  const saveAction = (id: string, job: () => Promise<unknown>): MenuAction => ({
    id: 'save', icon: 'download-outline', label: 'Save to device', color: c.navy,
    run: () => { void work(id, job, 'Could not save the file'); },
  });
  const deleteAction = (id: string, what: string, job: () => Promise<unknown>): MenuAction => ({
    id: 'delete', icon: 'close-circle-outline', label: 'Delete permanently', color: RED,
    run: () => crossAlert('Delete permanently?', `This cannot be undone. ${what}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void work(id, job, 'Could not delete'); } },
    ]),
  });
  const openAction = (run: () => void): MenuAction => ({ id: 'open', icon: 'open-outline', label: 'Open', color: c.navy, run });

  const complaintMenu = (item: Complaint) => {
    const id = item.session_id;
    const state = stateOf(item);
    const actions: MenuAction[] = [];
    if (isDraftReady(item) && state !== 'trashed') actions.push(saveAction(id, () => saveComplaintPdf(id, token!)));
    if (inUse(state)) actions.push({ id: 'archive', icon: 'archive-outline', label: 'Archive', color: c.navy, run: () => setItemState(id, 'archived') });
    else actions.push({ id: 'restore', icon: 'refresh-outline', label: 'Restore to active', color: c.navy, run: () => setItemState(id, 'active') });
    if (state !== 'trashed') actions.push({ id: 'trash', icon: 'trash-outline', label: 'Move to trash', color: ORANGE, run: () => setItemState(id, 'trashed') });
    actions.push(deleteAction(id, 'The complaint and the proof added to it will be deleted from your account.', async () => {
      await deleteComplaint(id, token!);
      setItemState(id, 'deleted'); // keeps it off every other list that is already open
      setCases((all) => all.filter((i) => i.session_id !== id));
    }));
    setMenu({ title: complaintTitle(item), actions });
  };

  const proofMenu = (f: Proof) => setMenu({
    title: f.caption || f.filename,
    actions: [
      openAction(() => openProof(f)),
      saveAction(f.file_id, () => saveRemoteFile({ url: proofUrl(f.session.session_id, f.file_id), token: token!, name: f.filename, type: f.content_type })),
      { id: 'complaint', icon: 'document-text-outline', label: 'Open complaint', color: c.navy, run: () => openCase(f.session) },
      deleteAction(f.file_id, 'The file is also removed from the complaint.', async () => {
        await deleteProof(f.session.session_id, f.file_id, token!);
        setCases((all) => all.map((i) => (i.session_id === f.session.session_id
          ? { ...i, evidence_files: i.evidence_files?.filter((e) => e.file_id !== f.file_id) } : i)));
      }),
    ],
  });

  const photoName = (p: SavedMissingPhoto) => (isFirPhoto(p) ? 'Photo of the FIR' : 'Photo of the missing person');
  const photoMenu = (p: SavedMissingPhoto) => setMenu({
    title: photoName(p),
    actions: [
      openAction(() => openPhoto(p)),
      saveAction(p.file_id, () => saveRemoteFile({ url: photoUrl(p.draft_id, p.file_id), token: token!, name: photoName(p), type: 'image/jpeg' })),
      deleteAction(p.file_id, 'The photo is also removed from the missing person report.', async () => {
        await deleteMissingPhoto(p.draft_id, p.file_id, token!);
        photos.remove(p.file_id);
        const last = !photos.items.some((o) => o.draft_id === p.draft_id && o.file_id !== p.file_id);
        if (last && user?.id) await photosGone(user.id, p.draft_id);
      }),
    ],
  });

  const scanMenu = (item: ScanHistoryItem) => setMenu({
    title: item.summary || 'Scanned document',
    actions: [
      openAction(() => openScan(item)),
      ...(item.has_photo ? [saveAction(item.id, () => saveScanPhoto(item.id, token!))] : []),
      deleteAction(item.id, 'The scan and its photo will be deleted from your account.', async () => {
        await deleteScan(item.id, token!);
        setScans((all) => all.filter((i) => i.id !== item.id));
      }),
    ],
  });

  const noticeMenu = (item: DraftHistoryItem) => setMenu({
    title: item.title,
    actions: [
      openAction(() => openNotice(item)),
      saveAction(item.id, () => saveHtmlAsPdf(letterHtml(item.title, item.text), pdfFileName(item.title))),
      deleteAction(item.id, 'The notice is kept only on this device.', async () => setNotices(await removeFromHistory(item.id))),
    ],
  });

  const reportMenu = () => report && setMenu({
    title: `Missing person · ${report.name}`,
    actions: [
      openAction(() => router.push(report.route as never)),
      deleteAction('missing', 'Your answers on this device and the photos in this report will be deleted.', async () => {
        await closeReport(user!.id, token!);
        clearReport();
        photos.retry();
      }),
    ],
  });

  const runMenu = (action: MenuAction) => {
    setMenu(null);
    // iPhone cannot open a second sheet until this one has closed.
    setTimeout(action.run, Platform.OS === 'ios' ? 450 : 0);
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  const openCase = (item: Complaint) => router.push(
    isDraftReady(item)
      ? ({ pathname: '/fir-draft/result', params: { sessionId: item.session_id } } as any)
      : ({ pathname: '/fir-draft', params: { resumeId: item.session_id } } as any),
  );

  const openProof = (f: Proof) => router.push({ pathname: '/file-view', params: { kind: 'proof', sessionId: f.session.session_id, fileId: f.file_id } } as never);
  const openPhoto = (p: SavedMissingPhoto) => router.push({ pathname: '/file-view', params: { kind: 'missing', draftId: p.draft_id, fileId: p.file_id } } as never);
  const openScan = (item: ScanHistoryItem) => router.push({ pathname: '/scan/[id]', params: { id: item.id } } as never);
  const openNotice = (item: DraftHistoryItem) => router.push({ pathname: '/drafts/history', params: { open: item.id } } as never);

  // ── Stacking ──────────────────────────────────────────────────────────────
  /**
   * Returns display rows: either a single Complaint or a stack group.
   * Stacking is applied only for 'All' and 'Active' filters to avoid
   * confusing grouped display when drilling into Paused/Archived/Trash.
   */
  const buildRows = () => {
    type Row = { type: 'single'; item: Complaint } | { type: 'stack'; title: string; items: Complaint[] };
    const filtered = getFiltered();
    const shouldStack = filter === 'All' || filter === 'Active';

    if (!shouldStack) return filtered.map((item): Row => ({ type: 'single', item }));

    // Group by title
    const groups: Record<string, Complaint[]> = {};
    filtered.forEach((item) => {
      const t = complaintTitle(item);
      if (!groups[t]) groups[t] = [];
      groups[t].push(item);
    });

    const rows: Row[] = [];
    const seen = new Set<string>();
    filtered.forEach((item) => {
      const t = complaintTitle(item);
      if (seen.has(t)) return;
      seen.add(t);
      const g = groups[t];
      if (g.length >= STACK_THRESHOLD) {
        rows.push({ type: 'stack', title: t, items: g });
      } else {
        g.forEach((i) => rows.push({ type: 'single', item: i }));
      }
    });
    return rows;
  };

  const toggleGroup = (title: string) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(title)) { next.delete(title); } else { next.add(title); }
      return next;
    });

  // ── Tabs ──────────────────────────────────────────────────────────────────
  const tabsData: [string, string, number][] = [
    ['active',    COMPLAINTS_LABEL[lang] || 'Complaints', usedActive.length + (report ? 1 : 0)],
    ['evidence',  tr('mf.evidence',  lang), evidence.length + photos.items.length],
    ['documents', tr('mf.documents', lang), readyCases.length + notices.length + scans.length],
  ];

  // ── Renders ───────────────────────────────────────────────────────────────
  const renderCard = (item: Complaint) => {
    const progress = complaintProgress(item);
    const date = shortDate(item.updated_at);
    const paused = item.status === 'paused';
    const state = stateOf(item);
    const putAway = state === 'archived' || state === 'trashed';
    const pill = state === 'trashed' ? 'Trash' : state === 'archived' ? 'Archived'
      : paused ? 'Paused' : tr('mf.ontrack', lang);

    return (
      <View key={item.session_id} style={styles.fileCard}>
        <GlassFill radius={20} />
        <Pressable
          style={(s) => [styles.cardBody, focusRingStyle(s)]}
          onPress={() => openCase(item)}
          testID={`myfiles-active-${item.session_id}`}
          accessibilityRole="button"
          accessibilityLabel={`${complaintTitle(item)}, step ${progress.step} of ${progress.total}`}
        >
          <View style={styles.fileHead}>
            <Text style={styles.fileTitle} numberOfLines={2}>{complaintTitle(item)}</Text>
            <View style={[styles.statusPill, paused && styles.statusPillPaused, putAway && styles.statusPillAway]}>
              <Text style={[styles.statusTxt, paused && styles.statusTxtPaused, putAway && styles.statusTxtAway]}>{pill}</Text>
            </View>
          </View>
          <Text style={styles.fileSub}>
            {progress.label} · {tr('mf.step', lang)} {progress.step} of {progress.total}
            {date ? ` · ${date.replace(' ', '\u00A0')}` : ''}
          </Text>

          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${(progress.step / progress.total) * 100}%` }]} />
          </View>
        </Pressable>

        {/* Action row */}
        <View style={styles.actionRow}>
          <Pressable
            style={(s) => [styles.goldBtn, styles.cardBtn, putAway && styles.restoreBtn, focusRingStyle(s)]}
            onPress={() => (putAway ? setItemState(item.session_id, 'active') : openCase(item))}
            accessibilityRole="button"
          >
            <GlassFill radius={14} tone={putAway ? 'clear' : 'gold'} />
            <Text style={styles.goldBtnTxt}>{putAway ? 'Restore to active' : 'Continue'}</Text>
          </Pressable>
          <Pressable
            style={styles.iconBtn}
            onPress={() => complaintMenu(item)}
            disabled={!!busyId}
            testID={`myfiles-menu-${item.session_id}`}
            accessibilityRole="button"
            accessibilityLabel="More options"
            hitSlop={8}
          >
            <GlassFill radius={14} />
            {busyId === item.session_id ? <ActivityIndicator size="small" color={c.navy} /> : <Ionicons name="ellipsis-horizontal" size={18} color={c.navy} />}
          </Pressable>
        </View>
      </View>
    );
  };

  const renderStack = (title: string, items: Complaint[]) => {
    const isExpanded = expandedGroups.has(title);
    const display = isExpanded ? items : [items[0]];
    const extra   = items.length - 1;

    return (
      <View key={title} style={styles.stackWrap}>
        {display.map((item) => renderCard(item))}

        {/* Card edges peeking out below: there are more like this one */}
        {!isExpanded && <View style={styles.stackEdge} pointerEvents="none" />}
        {!isExpanded && <View style={[styles.stackEdge, styles.stackEdge2]} pointerEvents="none" />}

        {/* Expand / collapse strip */}
        <Pressable
          style={styles.stackToggle}
          onPress={() => toggleGroup(title)}
          accessibilityRole="button"
          accessibilityLabel={isExpanded ? `Collapse ${title}` : `Show ${extra} more ${title}`}
        >
          <Ionicons
            name={isExpanded ? 'chevron-up-circle-outline' : 'chevron-down-circle-outline'}
            size={16}
            color={c.navy}
          />
          <Text style={styles.stackToggleTxt}>
            {isExpanded ? `Collapse ${title}` : `+${extra} more ${title}`}
          </Text>
        </Pressable>
      </View>
    );
  };

  /** One saved file: tap it to open, or use its menu. */
  const renderFile = ({ id, icon, title, sub, onPress, onMenu, testID }: {
    id: string; icon: IconName; title: string; sub: string; onPress: () => void; onMenu: () => void; testID: string;
  }) => (
    <View key={id} style={styles.fileRow}>
      <GlassFill radius={20} />
      <Pressable style={(s) => [styles.fileRowMain, focusRingStyle(s)]} onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={`${title}, ${sub}`}>
        <View style={styles.fileIcon}><GlassFill radius={14} tone="navy" /><Ionicons name={icon} size={20} color={ICON} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.fileName} numberOfLines={2}>{title}</Text>
          <Text style={styles.fileMeta} numberOfLines={1}>{sub}</Text>
        </View>
      </Pressable>
      <Pressable style={styles.iconBtn} onPress={onMenu} disabled={!!busyId} testID={`myfiles-menu-${id}`} accessibilityRole="button" accessibilityLabel={`More options, ${title}`} hitSlop={6}>
        <GlassFill radius={14} />
        {busyId === id ? <ActivityIndicator size="small" color={c.navy} /> : <Ionicons name="ellipsis-horizontal" size={18} color={c.navy} />}
      </Pressable>
    </View>
  );
  const withDate = (text: string, iso?: string) => { const d = shortDate(iso); return d ? `${text} · ${d}` : text; };

  const renderReadyCase = (item: Complaint) => renderFile({
    id: item.session_id, icon: 'document-text-outline', title: complaintTitle(item), sub: withDate('Draft ready', item.updated_at),
    onPress: () => openCase(item), onMenu: () => complaintMenu(item), testID: `myfiles-doc-${item.session_id}`,
  });
  const renderEvidence = (f: Proof) => renderFile({
    id: f.file_id, icon: EVIDENCE_ICON[f.file_type || ''] || 'document-attach-outline', title: f.caption || f.filename, sub: complaintTitle(f.session),
    onPress: () => openProof(f), onMenu: () => proofMenu(f), testID: `myfiles-evidence-${f.file_id}`,
  });
  const renderPhoto = (p: SavedMissingPhoto) => renderFile({
    id: p.file_id, icon: isFirPhoto(p) ? 'document-text-outline' : 'person-outline', title: photoName(p),
    sub: report && report.draftId && p.draft_id.startsWith(report.draftId) ? `Missing person · ${report.name}` : withDate('Missing person', p.added_at),
    onPress: () => openPhoto(p), onMenu: () => photoMenu(p), testID: `myfiles-photo-${p.file_id}`,
  });
  const renderNotice = (item: DraftHistoryItem) => renderFile({
    id: item.id, icon: 'reader-outline', title: item.title, sub: withDate('Legal notice', item.created_at),
    onPress: () => openNotice(item), onMenu: () => noticeMenu(item), testID: `myfiles-notice-${item.id}`,
  });
  const renderScan = (item: ScanHistoryItem) => renderFile({
    id: item.id, icon: 'camera-outline', title: item.summary || item.extracted_text || 'Scanned document', sub: withDate('Scanned', item.created_at),
    onPress: () => openScan(item), onMenu: () => scanMenu(item), testID: `myfiles-scan-${item.id}`,
  });

  /** The missing person report kept on this device. */
  const renderReport = () => report && (
    <View key="missing" style={styles.fileCard}>
      <GlassFill radius={20} />
      <Pressable style={(s) => [styles.cardBody, focusRingStyle(s)]} onPress={() => router.push(report.route as never)} testID="myfiles-missing" accessibilityRole="button">
        <View style={styles.fileHead}>
          <Text style={styles.fileTitle} numberOfLines={2}>Missing person · {report.name}</Text>
          <View style={styles.statusPill}><Text style={styles.statusTxt}>{sayer(langOf(lang), report.name)(report.status)}</Text></View>
        </View>
        <Text style={styles.fileSub}>Saved on this device</Text>
      </Pressable>
      <View style={styles.actionRow}>
        <Pressable style={(s) => [styles.goldBtn, styles.cardBtn, focusRingStyle(s)]} onPress={() => router.push(report.route as never)} accessibilityRole="button" testID="myfiles-missing-continue">
          <GlassFill radius={14} tone="gold" />
          <Text style={styles.goldBtnTxt}>Continue</Text>
        </Pressable>
        <Pressable style={styles.iconBtn} onPress={reportMenu} disabled={!!busyId} accessibilityRole="button" accessibilityLabel="More options" testID="myfiles-menu-missing" hitSlop={8}>
          <GlassFill radius={14} />
          {busyId === 'missing' ? <ActivityIndicator size="small" color={c.navy} /> : <Ionicons name="ellipsis-horizontal" size={18} color={c.navy} />}
        </Pressable>
      </View>
    </View>
  );

  const loadError = (text: string, again: () => void) => (
    <View style={[styles.empty, styles.errorBox]} testID="myfiles-load-error">
      <GlassFill radius={20} />
      <Text style={styles.emptySub}>{text}</Text>
      <Pressable style={(s) => [styles.goldBtn, styles.retryBtn, focusRingStyle(s)]} onPress={again} accessibilityRole="button" testID="myfiles-retry">
        <Text style={[styles.goldBtnTxt, styles.retryTxt]}>Try again</Text>
      </Pressable>
    </View>
  );
  const CASES_ERROR = 'We couldn\u2019t load your cases. Please check your connection.';
  const spinner = <View style={styles.loadingWrap}><ActivityIndicator color={c.navy} /></View>;

  const Empty = ({ icon, title, sub, cta, onPress }: { icon: any; title: string; sub: string; cta?: string; onPress?: () => void }) => (
    <View style={styles.empty}>
      <GlassFill radius={20} />
      <Ionicons name={icon} size={30} color={c.onSurfaceTertiary} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptySub}>{sub}</Text>
      {cta && onPress && (
        <Pressable style={(s) => [styles.goldBtn, focusRingStyle(s)]} onPress={onPress} accessibilityRole="button">
          <GlassFill radius={14} tone="gold" />
          <Text style={styles.goldBtnTxt}>{cta}</Text>
        </Pressable>
      )}
    </View>
  );

  // ── Active tab content ────────────────────────────────────────────────────
  const rows = buildRows();
  const filteredCount = getFiltered().length;

  /** Where the archived and trashed complaints went; tap to see them. */
  const putAwayHint = (archived > 0 || trashed > 0) && (
    <Pressable
      style={styles.hintRow}
      onPress={() => { setTab('active'); setFilter(archived ? 'Archived' : 'Trash'); }}
      accessibilityRole="button"
      testID="myfiles-put-away"
    >
      <Ionicons name="information-circle-outline" size={14} color={c.muted} />
      <Text style={styles.hintTxt}>{[archived > 0 && `${archived} archived`, trashed > 0 && `${trashed} in trash`].filter(Boolean).join(' · ')}</Text>
    </Pressable>
  );

  const renderActiveTab = () => {
    const showReport = !!report && (filter === 'All' || filter === 'Active');
    const emptyLabels: Record<Filter, [string, string]> = {
      All:      ['No cases in progress', 'Start a complaint and DHARA will walk you through it, step by step.'],
      Active:   ['No active cases',      'All your in-progress cases will appear here.'],
      Paused:   ['No paused cases',      'Cases you pause will appear here.'],
      Archived: ['Nothing archived yet', 'Archive completed or old cases to keep things tidy.'],
      Trash:    ['Trash is empty',       'Cases you move to trash will appear here.'],
    };
    const [title, sub] = emptyLabels[filter];
    return (
      <>
        {showReport && renderReport()}
        {loading ? spinner : error ? loadError(CASES_ERROR, retry) : filteredCount ? rows.map((row) =>
          row.type === 'stack' ? renderStack(row.title, row.items) : renderCard(row.item),
        ) : !showReport && (
          <Empty
            icon="folder-open-outline"
            title={title}
            sub={sub}
            cta={filter === 'All' ? 'Start a complaint' : undefined}
            onPress={filter === 'All' ? () => router.push('/engine') : undefined}
          />
        )}
        {filter === 'All' && !loading && !error && putAwayHint}
      </>
    );
  };

  const renderDocuments = () => (
    <>
      {error && loadError(CASES_ERROR, retry)}
      {!error && readyCases.map(renderReadyCase)}
      {notices.map(renderNotice)}
      {scansError ? loadError('We couldn\u2019t load your scanned documents. Please check your connection.', retryScans) : scans.map(renderScan)}
      {(loading || scansLoading) ? spinner : !error && !scansError && !readyCases.length && !notices.length && !scans.length && (
        <Empty icon="document-text-outline" title="No drafts yet" sub="Finished complaint drafts and scanned notices will appear here, ready to review or share." />
      )}
      {!loading && !error && putAwayHint}
    </>
  );

  const renderEvidenceTab = () => (
    <>
      {error ? loadError(CASES_ERROR, retry) : evidence.map(renderEvidence)}
      {photos.error ? loadError('We couldn\u2019t load your missing person photos. Please check your connection.', photos.retry) : photos.items.map(renderPhoto)}
      {loading ? spinner : !error && !photos.error && !evidence.length && !photos.items.length && (
        <Empty icon="images-outline" title="No evidence attached" sub="Photos, audio or documents you add to a complaint will be listed here." />
      )}
    </>
  );

  // ── Root render ───────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 16, paddingHorizontal: 16, paddingBottom: 32 + barSpace }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.headRow}>
          <Text style={styles.title}>{tr('mf.title', lang)}</Text>
          <View style={styles.pin}>
            <Ionicons name="lock-closed-outline" size={15} color={c.darkGold} />
            <Text style={styles.pinTxt}>{tr('mf.pin', lang)}</Text>
          </View>
        </View>
        <FirstTip name="myfiles" text="tipFiles" flush />

        {!!user?.is_guest && (
          <View style={styles.guestNotice}>
            <Ionicons name="information-circle-outline" size={16} color={c.darkGold} />
            <Text style={styles.guestNoticeTxt}>
              Guest drafts are tied to this device — if you clear app data or uninstall the app, you{'\u2019'}ll
              lose access to them. Create a free account to keep them permanently.
            </Text>
          </View>
        )}

        {/* Tabs */}
        <View style={styles.tabs}>
          <GlassFill radius={20} />
          {tabsData.map(([id, label, n]) => (
            <Pressable
              key={id}
              style={(s) => [styles.tab, tab === id && styles.tabActive, focusRingStyle(s)]}
              onPress={() => setTab(id)}
              testID={`myfiles-tab-${id}`}
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${n}`}
              accessibilityState={{ selected: tab === id }}
            >
              {tab === id && <GlassFill radius={15} tone="navy" />}
              <Text style={[styles.tabTxt, tab === id && styles.tabTxtActive]} numberOfLines={1}>{label} {n}</Text>
            </Pressable>
          ))}
        </View>

        {/* Filter bar — active tab only */}
        {tab === 'active' && (cases.length > 0 || !!report) && (
          <View style={styles.filterRow}>
            {FILTERS.map((f) => (
              <Pressable
                key={f}
                style={[styles.filterChip, filter === f && styles.filterChipActive]}
                onPress={() => setFilter(f)}
                accessibilityRole="button"
                accessibilityState={{ selected: filter === f }}
              >
                <GlassFill radius={22} tone={filter === f ? 'gold' : 'clear'} />
                <Text style={[styles.filterTxt, filter === f && styles.filterTxtActive]}>{FILTER_LABEL[f]}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* Tab content */}
        {tab === 'active' ? renderActiveTab() : tab === 'documents' ? renderDocuments() : renderEvidenceTab()}
      </ScrollView>

      {/* ── Action menu bottom sheet ─────────────────────────────────────── */}
      <Modal
        visible={!!menu}
        transparent
        animationType="slide"
        onRequestClose={() => setMenu(null)}
        statusBarTranslucent
      >
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={() => setMenu(null)}
        >
          {/* onStartShouldSetResponder: a tap between the rows must not close the sheet */}
          <View style={[styles.menuSheet, { marginBottom: insets.bottom + 10 }]} onStartShouldSetResponder={() => true}>
            <GlassFill radius={28} />
            <View style={styles.menuHandle} />
            <Text style={styles.menuTitle}>File options</Text>
            {!!menu && <Text style={styles.menuSub} numberOfLines={1}>{menu.title}</Text>}

            {menu?.actions.map((action, i, arr) => (
              <View key={action.id}>
                <Pressable
                  style={styles.menuRow}
                  onPress={() => runMenu(action)}
                  testID={`myfiles-action-${action.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <View style={[styles.menuIcon, { backgroundColor: action.color + '18' }]}>
                    <Ionicons name={action.icon} size={20} color={action.color} />
                  </View>
                  <Text style={[styles.menuLabel, { color: action.color }]}>{action.label}</Text>
                </Pressable>
                {i < arr.length - 1 && <View style={styles.menuDivider} />}
              </View>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:          { flex: 1, backgroundColor: c.background },
  headRow:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 },
  title:         { flexShrink: 1, fontFamily: theme.fonts.displayBold, fontSize: 24, color: c.ink },
  pin:           { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.goldMuted, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  pinTxt:        { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.darkGold },
  guestNotice:   { flexDirection: 'row', gap: 10, backgroundColor: c.goldMuted, borderRadius: 14, padding: 14, marginBottom: 12, alignItems: 'flex-start' },
  guestNoticeTxt:{ flex: 1, fontFamily: theme.fonts.body, fontSize: 13, color: c.ink, lineHeight: 16 },

  // Tabs
  tabs:          { ...LIFT, flexDirection: 'row', gap: 4, marginTop: 4, marginBottom: 14, padding: 4, borderRadius: 20, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface },
  tab:           { flexGrow: 1, flexShrink: 1, minHeight: 44, borderRadius: 15, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  tabActive:     { backgroundColor: c.navy },
  tabTxt:        { fontFamily: theme.fonts.bodySemiBold, fontSize: 13, color: c.ink },
  tabTxtActive:  UI_REVISION_V1 ? { color: '#fff', fontFamily: theme.fonts.bodyBold } : { color: '#fff' },

  // Filter bar
  filterRow:          { flexDirection: 'row', flexWrap: 'wrap', columnGap: 4, rowGap: 6, paddingBottom: 14, alignItems: 'center' },
  filterChip:         { flexDirection: 'row', alignItems: 'center', minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 22, borderWidth: 1, borderColor: c.lines, backgroundColor: c.surface },
  filterChipActive:   { backgroundColor: c.goldMuted, borderColor: c.gold },
  filterTxt:          { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },
  filterTxtActive:    { color: c.navy, fontFamily: theme.fonts.bodySemiBold },

  // Card
  fileCard:      { ...LIFT, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.lines, padding: 16, marginBottom: 12 },
  cardBody:      { flex: 1 },
  fileHead:      { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  fileTitle:     { flex: 1, fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.ink },
  fileSub:       { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 17, color: c.muted, marginTop: 4 },
  statusPill:    { backgroundColor: c.successSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillPaused: { backgroundColor: '#FFF3E8' },
  statusPillAway:   { backgroundColor: c.surfaceTertiary },
  statusTxt:     { fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.verifiedGreen },
  statusTxtPaused:  { color: ORANGE },
  statusTxtAway:    { color: c.ink },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: c.surfaceTertiary, marginTop: 12, overflow: 'hidden' },
  progressFill:  { height: 6, borderRadius: 3, backgroundColor: c.gold },

  // Card action row
  actionRow:     { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  goldBtn:       { backgroundColor: c.gold, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 18 },
  goldBtnTxt:    { fontFamily: theme.fonts.bodyBold, fontSize: 13, color: c.navy },
  cardBtn:       { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  restoreBtn:    { backgroundColor: c.surface, borderWidth: 1, borderColor: c.navy },
  // 27 Nov: Try again is navy on light screens everywhere.
  retryBtn:      { backgroundColor: c.navy, borderRadius: 14, minHeight: 48, justifyContent: 'center', paddingHorizontal: 24 },
  retryTxt:      { color: '#fff', fontSize: 14 },
  iconBtn:       { width: 44, height: 44, borderRadius: 14, backgroundColor: c.surfaceSecondary, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.lines },

  // Stack
  stackWrap:     { marginBottom: 2 },
  stackEdge:     { height: 8, marginTop: -12, marginBottom: 12, marginHorizontal: 14, borderWidth: 1, borderTopWidth: 0, borderColor: c.lines, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: c.surface },
  stackEdge2:    { marginHorizontal: 28 },
  stackToggle:   { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', minHeight: 44, marginBottom: 14, paddingHorizontal: 16, backgroundColor: c.navySoft, borderRadius: 999 },
  stackToggleTxt:{ fontFamily: theme.fonts.bodySemiBold, fontSize: 12, color: c.navy },

  // Hint row
  hintRow:       { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 2, marginBottom: 8 },
  hintTxt:       { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted },

  // Misc
  loadingWrap:   { paddingVertical: 50, alignItems: 'center' },
  empty:         { ...LIFT, alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 16, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.lines },
  emptyTitle:    { fontFamily: theme.fonts.displayBold, fontSize: 15, color: c.ink, textAlign: 'center', marginTop: 4 },
  emptySub:      { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, textAlign: 'center', lineHeight: 17 },
  errorBox:      { marginBottom: 12, paddingVertical: 20 },
  fileRow:       { ...LIFT, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.lines, padding: 14, marginBottom: 12 },
  fileRowMain:   { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 14 },
  fileIcon:      { width: 44, height: 44, borderRadius: 14, backgroundColor: c.navySoft, alignItems: 'center', justifyContent: 'center' },
  fileName:      { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: c.ink },
  fileMeta:      { fontFamily: theme.fonts.body, fontSize: 12, color: c.muted, marginTop: 2 },

  // Action menu sheet
  overlay:       { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  menuSheet:     { ...LIFT, backgroundColor: c.surface, borderRadius: 28, marginHorizontal: 10, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 12 },
  menuHandle:    { width: 40, height: 4, borderRadius: 2, backgroundColor: c.lines, alignSelf: 'center', marginBottom: 18 },
  menuTitle:     { fontFamily: theme.fonts.displayBold, fontSize: 16, color: c.ink },
  menuSub:       { fontFamily: theme.fonts.body, fontSize: 13, color: c.muted, marginTop: 2, marginBottom: 8 },
  menuRow:       { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  menuIcon:      { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  menuLabel:     { flex: 1, fontFamily: theme.fonts.bodySemiBold, fontSize: 14 },
  menuDivider:   { height: 1, backgroundColor: c.lines, marginLeft: 56 },
});
