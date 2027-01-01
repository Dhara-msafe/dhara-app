import { StyleSheet } from 'react-native';
import { theme } from './theme';
import { createScaledStyles } from './fontScaling';
// NF-UI-REV-12 (Group J, DHARA UI Revision v2.2.1): presentation-only
// rollback flag. No consent-logic changes.
import { UI_REVISION_V1 } from './designRevision';
import { v22SectionLabel } from './v22SectionLabel';

// Small grey text on this page needs 4.5:1 on cream, on the soft boxes and on
// the grey button. The theme's grey (#64788A) gives 4.40 or less there; this one 5.1 or more.
const GREY = theme.colors.disabledFg;
const colors = { ...theme.colors, muted: GREY, onSurfaceSecondary: GREY, onSurfaceTertiary: GREY };
const baseConsentStyles = {
  // ── Layout ─────────────────────────────────────────────────────────────────
  safe: { flex: 1, backgroundColor: colors.cream },
  scroll: { flex: 1, minHeight: 0 },
  content: { padding: 16, paddingBottom: 32, width: '100%', maxWidth: 680, alignSelf: 'center' },

  // ── Title area ─────────────────────────────────────────────────────────────
  // 11 Dec (Callistus): first-run screens looked zoomed in on the phone, so
  // titles, text, rows and the button are a step smaller here.
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 },
  backBtn: { width: 48, height: 48, marginLeft: -12, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  logoBox: { width: 40, height: 40 },
  stepEyebrow: v22SectionLabel({
    fontSize: 12,
    fontFamily: 'InterBold',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
    marginBottom: 4,
  }),
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    color: colors.navy,
    marginBottom: 6,
  },
  intro: { fontFamily: 'Inter', fontSize: 12.5, color: colors.muted, lineHeight: 18, marginBottom: 12 },

  // ── Section labels (eyebrow style) ────────────────────────────────────────
  sectionLabel: v22SectionLabel({
    fontSize: 12,
    fontFamily: 'InterBold',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.muted,
    marginBottom: 10,
  }),
  sectionHeading: { fontSize: 14, fontFamily: 'InterBold', color: colors.navy, marginTop: 14, marginBottom: 8 },

  // ── Checkbox-style rows (required items) ──────────────────────────────────
  // Visually: white card, full-width tap target, border highlights when checked
  checkCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: '#C9BFA6',
    borderRadius: 12,
    padding: 11,
    minHeight: 46,
    marginBottom: 8,
  },
  checkCardSelected: {
    borderColor: colors.verifiedGreen,
    backgroundColor: '#F1F8F4',
  },
  checkBoxIcon: {
    width: 24,
    height: 24,
    borderRadius: 6,
    flexShrink: 0,
    marginTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCardBody: { flex: 1 },
  checkCardTitle: {
    fontFamily: theme.fonts.bodySemiBold,
    fontSize: 12.5,
    color: colors.navy,
    lineHeight: 17,
  },
  checkCardSub: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    color: colors.muted,
    lineHeight: 16,
    marginTop: 2,
  },

  // ── Legacy radio / check styles kept for compatibility ────────────────────
  bodyText: { fontFamily: 'Inter', fontSize: 12.5, color: colors.onSurfaceSecondary, lineHeight: 18 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 7 },
  bulletText: { flex: 1, fontFamily: 'Inter', fontSize: 12.5, color: colors.onSurfaceSecondary, lineHeight: 18 },
  infoBox: { backgroundColor: colors.surfaceSecondary, borderRadius: 10, borderWidth: 1, borderColor: colors.divider, padding: 11, marginTop: 12 },
  infoText: { fontFamily: 'Inter', fontSize: 12, color: colors.onSurfaceSecondary, lineHeight: 17 },
  radioGroup: { gap: 8 },
  radioBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44 },
  radioSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceSecondary },
  radioLabel: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.onSurface, fontFamily: 'InterSemiBold'},
  divider: { height: 1, backgroundColor: colors.divider, marginVertical: 14 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 44, paddingVertical: 8 },
  checkLabel: { flex: 1, fontFamily: 'Inter', fontSize: 12.5, color: colors.onSurfaceSecondary, lineHeight: 18 },
  termsLink: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 8 },
  linkText: { flexShrink: 1, fontSize: 12.5, lineHeight: 18, fontFamily: 'InterBold', color: colors.primary, textDecorationLine: 'underline' },

  // ── Optional section ──────────────────────────────────────────────────────
  optionalHeading: v22SectionLabel({
    fontSize: 12,
    fontFamily: 'InterBold',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: colors.muted,
    marginBottom: 10,
  }),
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingVertical: 8, gap: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  toggleLabel: { flex: 1, fontFamily: 'Inter', fontSize: 12.5, lineHeight: 18, color: colors.onSurfaceSecondary },

  // ── "You get a record" card ───────────────────────────────────────────────
  recordCard: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.lines,
    borderRadius: 14,
    padding: 14,
    marginTop: 20,
  },
  recordCardText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: colors.ink,
    lineHeight: 19,
  },
  recordCardBold: {
    fontFamily: theme.fonts.bodyBold,
    color: colors.navy,
  },

  // ── Footer ────────────────────────────────────────────────────────────────
  footer: { flexShrink: 0, paddingHorizontal: 16, paddingVertical: 10, gap: 6, borderTopWidth: 1, borderColor: colors.divider, backgroundColor: colors.cream },
  guidance: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: colors.onSurfaceSecondary, textAlign: 'center' },
  nothingSavedNote: {
    textAlign: 'center',
    fontFamily: 'Inter', fontSize: 12,
    color: colors.muted,
    lineHeight: 16,
  },
  error: { fontFamily: 'Inter', fontSize: 13, lineHeight: 18, color: colors.error },
  continueBtn: { backgroundColor: colors.navy, borderRadius: 14, minHeight: 46, padding: 11, alignItems: 'center', justifyContent: 'center' },
  continueDisabled: { backgroundColor: '#E3DDCD' },
  continueText: { color: '#fff', fontFamily: theme.fonts.bodyBold, fontSize: 14 },
  disabledText: {
    // NF-UI-REV-12: onSurfaceTertiary on the disabled button's 'divider'
    // background measured ~3.79:1 — under 4.5:1. onSurfaceSecondary clears ~5.7:1.
    color: UI_REVISION_V1 ? colors.onSurfaceSecondary : colors.onSurfaceTertiary,
  },
  note: { fontFamily: 'Inter', fontSize: 12, lineHeight: 18, color: colors.onSurfaceTertiary, marginTop: 16 },
  pressed: { opacity: 0.75 },

  // ── Short notice (30 Dec 2026): main points and rows that open ─────────────
  points: { gap: 11, marginTop: 2, marginBottom: 14 },
  pointRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  pointText: { flex: 1, fontFamily: 'Inter', fontSize: 13, lineHeight: 19, color: colors.navy },
  noticeCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.lines, borderRadius: 12, overflow: 'hidden' },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 10, minHeight: 48 },
  noticeRowBorder: { borderTopWidth: 1, borderTopColor: colors.lines },
  noticeRowText: { flex: 1 },
  noticeHeading: { fontFamily: 'InterBold', fontSize: 14, lineHeight: 20, color: colors.navy },
  noticeSub: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: colors.onSurfaceSecondary },
  noticeBody: { paddingHorizontal: 13, paddingTop: 6, paddingBottom: 13, gap: 9 },
  noticeItemLabel: { fontFamily: 'InterBold', fontSize: 12.5, lineHeight: 18, color: colors.navy },
  noticeLinks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, marginTop: 4 },
  noticeLink: { minHeight: 44, justifyContent: 'center' },
  radioPair: { flexDirection: 'row', alignItems: 'stretch', marginBottom: 6 },
  radioHalf: { flex: 1, paddingHorizontal: 10, gap: 8 },
  smallPrint: { gap: 4, marginTop: 14 },
  smallPrintText: { fontFamily: 'Inter', fontSize: 12, lineHeight: 17, color: colors.onSurfaceSecondary },
  helpButtons: { gap: 8, marginTop: 12 },
  helpButton: { minHeight: 44, justifyContent: 'center' },
};

/** Consent styles with text scaled by the phone's font size (use with useFontScale()). */
export function getConsentStyles(fontScale: number) {
  return StyleSheet.create(createScaledStyles(baseConsentStyles, fontScale) as any);
}

/** Unscaled consent styles (existing screens). */
export const consentStyles = StyleSheet.create(baseConsentStyles as any);