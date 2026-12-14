# Font Scaling Implementation - Summary

## ✅ What's Been Done

### New Files Created:
1. **`src/fontScaling.ts`** - Core utility module
   - `getSystemFontScale()` - Fetches Android system font scale
   - `scaledFontSize()` - Scales individual font sizes
   - `createScaledStyles()` - Scales entire StyleSheet objects
   - `createScaledFontSizes()` - Scales font size maps

2. **`src/hooks/useFontScale.ts`** - React hook for font scaling
   - Fetches system scale on component mount
   - Caches result to avoid repeated fetches
   - Returns `1` on non-Android platforms

3. **`FONT_SCALING_MIGRATION.md`** - Developer guide
   - Pattern to follow for updating components
   - Testing instructions
   - API reference

### Components Updated (as Examples):

#### 1. **`src/consentStyles.ts`** ✅ DONE
- Extracted base styles from `consentStyles` export
- Created `getConsentStyles(fontScale)` function
- Applies scaling to all 42 style properties with font sizes
- Kept legacy export for backward compatibility

**Usage Pattern:**
```typescript
const fontScale = useFontScale();
const styles = getConsentStyles(fontScale);
```

#### 2. **`src/components/AppTabBar.tsx`** ✅ DONE
- Updated tab label font sizes (11px)
- Updated ask button label (11px)
- Scales with system font preferences
- **Impact:** High - used on every screen via bottom navigation

**Usage Pattern:**
```typescript
const fontScale = useFontScale();
const styles = getAppTabBarStyles(fontScale);
```

#### 3. **`src/components/dhara/ScreenHeader.tsx`** ✅ DONE
- Updated header title (22px) and subtitle (13px)
- Used across all screen navigations
- **Impact:** High - appears on most screen transitions

**Usage Pattern:**
```typescript
const fontScale = useFontScale();
const styles = getScreenHeaderStyles(fontScale);
```

---

## 🎯 Remaining Work (High Priority)

### Phase 1: Critical UI Components (1-2 days)
These are frequently seen and affect UX significantly:

- [ ] `src/components/MarqueeBanner.tsx` - Alert banners
- [ ] `src/components/DisclaimerBanner.tsx` - Disclaimer text
- [ ] `src/components/VoiceNotice.tsx` - Voice notice modal
- [ ] `src/components/PhotoPicker.tsx` - Image picker UI
- [ ] `src/components/ConsentTermsModal.tsx` - Terms modal

**How to Update:**
1. Import `useFontScale` and `createScaledStyles`
2. Extract base styles into `baseXxxStyles` object
3. Create `getXxxStyles(fontScale)` function
4. Use hook in component: `const styles = getXxxStyles(useFontScale())`

---

### Phase 2: Content/Detail Components (2-3 days)
Lower visual impact but important for readability:

- [ ] `src/components/ConsentPublicHelp.tsx` - Help content
- [ ] `src/components/dhara/DesktopFrame.tsx` - Web layout
- [ ] All form components (inputs, buttons, labels)
- [ ] List item components
- [ ] Dialog/modal text content

---

### Phase 3: Data Tables & Special Cases (1-2 days)
For complex layouts with many font sizes:

- [ ] Data tables and grids
- [ ] Custom chart/graph labels
- [ ] Complex layout components

---

## 📋 Migration Checklist Template

For each component update, follow this:

```
[ ] Component: __________
[ ] Import useFontScale and createScaledStyles
[ ] Extract base styles to baseXxxStyles
[ ] Create getXxxStyles(fontScale) function
[ ] Update component to call useFontScale()
[ ] Update component to use getXxxStyles()
[ ] Tested on Android with Large font size
[ ] Tested on Android with Extra Large font size
[ ] Tested on iOS (should show no change)
```

---

## 🧪 Testing Instructions

### On Android Device:

1. Open Settings → Display → Font Size
2. Set to: **Large (1.3x)**
3. Open app, navigate through all screens
4. Text should scale ~30% larger
5. Change to: **Extra Large (1.5x)**
6. Text should scale ~50% larger

### Expected Results:

| Font Size Setting | Scale Factor | Example: 16px becomes |
|---|---|---|
| Small | 0.85x | 14px |
| Normal | 1.0x | 16px |
| Large | 1.3x | 21px |
| Extra Large | 1.5x | 24px |

### Visual Checklist:
- [ ] Text doesn't overflow containers
- [ ] Buttons still clickable
- [ ] Modals fit on screen
- [ ] No layout breaks
- [ ] Line heights scale proportionally

---

## 🚀 Rollout Strategy (MVP to Production)

### Week 1: Foundation
- ✅ Utilities created
- ✅ Hook implemented
- ✅ 3 key components updated (consent, tab bar, header)
- Task: Update 5 critical components

### Week 2: Expansion
- Task: Update all remaining text-heavy components
- Task: Run full app QA at different font sizes
- Task: Fix any layout issues found

### Week 3: Polish
- Task: Update edge cases (dialogs, modals, overlays)
- Task: Final QA pass
- Task: Prepare release notes

### Week 4: Release
- Release to testers with new font scaling feature
- Gather feedback on any issues
- Release to production

---

## 📝 Notes for the Team

### Why This Matters
- Accessibility requirement: Some users need large text to read comfortably
- User choice: Android gives users system-level font size control
- Professionalism: Respecting system settings shows polish

### Key Principles
1. **Never hardcode font sizes** - Use `useFontScale()` hook
2. **Always scale lineHeight** - Improves readability at larger sizes
3. **Test at all sizes** - Don't assume normal size works for all
4. **Cache the value** - Hook caches to avoid repeated system calls

### Common Mistakes to Avoid
❌ Forgetting to import `useFontScale`
❌ Scaling fontSize but not lineHeight
❌ Calling `useFontScale()` outside of components
❌ Creating new scaled styles on every render (use hook)

---

## 🔧 Technical Details

### How It Works
1. App loads → `useFontScale()` hook runs
2. Hook calls `getSystemFontScale()` on Android
3. `PixelRatio.getFontScale()` returns system scale (e.g., 1.3)
4. Result is cached to avoid repeated calls
5. Components use cached scale to multiply all fontSizes
6. Text renders at user's preferred size

### Why PixelRatio.getFontScale()?
- Native React Native API
- Works with Expo (no native modules needed)
- Respects Android Settings → Display → Font Size
- Returns 1 on iOS (iOS has different font scaling)
- Fallback to 1 if any error occurs

### Performance Impact
- Minimal: One system call on app load
- Cached: Same scale reused for all components
- No runtime overhead: Scaling happens at style creation time

---

## 🆘 Troubleshooting

### Component text not scaling?
1. Check: Did you import `useFontScale`?
2. Check: Did you call `getXxxStyles(fontScale)` in component?
3. Check: Is `fontSize` a number in base styles?

### Font scale always 1?
1. Check: Are you on Android?
2. Check: Check logcat for `fontScaling` warnings
3. Test: Try on physical device (emulator may not expose system settings)

### Layout breaking at large sizes?
1. Use flexbox flex shrink to let text wrap
2. Add `numberOfLines={2}` to truncate at large sizes
3. Increase container minHeight if button is too tall

---

## 📞 Questions?

Refer to:
- `FONT_SCALING_MIGRATION.md` - Detailed developer guide
- `src/fontScaling.ts` - Implementation details
- `src/hooks/useFontScale.ts` - Hook implementation

For specific component questions, see the updated examples:
- `src/consentStyles.ts`
- `src/components/AppTabBar.tsx`
- `src/components/dhara/ScreenHeader.tsx`
