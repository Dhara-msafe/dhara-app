# Font Scaling Migration Guide

## Overview
This guide explains how to update components to support Android system font size settings.

## Why This Matters
- Users can set custom font sizes in Android Settings → Display → Font Size
- Currently, Dhara app text is hardcoded and ignores these settings
- This fix makes text respect user accessibility preferences

## Implementation Pattern

### Step 1: Use the Hook in Your Component

```typescript
import { useFontScale } from '../hooks/useFontScale';
import { getConsentStyles } from '../consentStyles';

export function MyConsentComponent() {
  const fontScale = useFontScale();
  const styles = getConsentStyles(fontScale);
  
  return (
    <Text style={styles.title}>My Title</Text>
  );
}
```

### Step 2: Update Your Style File

**Before:**
```typescript
export const myStyles = StyleSheet.create({
  title: { fontSize: 28, fontWeight: '800', ... },
  body: { fontSize: 15, lineHeight: 23, ... },
});
```

**After:**
```typescript
import { createScaledStyles } from '../fontScaling';

const baseMyStyles = {
  title: { fontSize: 28, fontWeight: '800', ... },
  body: { fontSize: 15, lineHeight: 23, ... },
};

export function getMyStyles(fontScale: number) {
  const scaledStyles = createScaledStyles(baseMyStyles, fontScale);
  return StyleSheet.create(scaledStyles);
}

// Keep old export for backward compatibility
export const myStyles = StyleSheet.create(baseMyStyles);
```

## Priority Screens for Migration

These high-impact screens should be updated first:
1. ✅ Consent flow (consentStyles.ts) - DONE
2. 🔄 App tab bar (AppTabBar.tsx)
3. 🔄 Screen headers (ScreenHeader.tsx)
4. 🔄 Main tabs (bottom navigation)
5. 🔄 Dialog/modal text
6. 🔄 List items
7. 🔄 Buttons and form controls

## Testing Font Scaling

### On Android Phone:
1. Settings → Display → Font Size
2. Set to "Large" or "Extra Large"
3. Open the app
4. Text should scale proportionally

### Expected Behavior:
- **Normal (1.0x):** No change
- **Large (1.3x):** All text increases by 30%
- **Extra Large (1.5x):** All text increases by 50%

## API Reference

### `useFontScale()` Hook
```typescript
const fontScale = useFontScale();
// Returns: number (1.0, 1.15, 1.3, 1.5, etc.)
```

### `createScaledStyles(baseStyles, fontScale)`
```typescript
const scaledStyles = createScaledStyles(myBaseStyles, fontScale);
// - Scales all fontSize values
// - Scales lineHeight values proportionally
// - Leaves other properties untouched
```

### `scaledFontSize(baseFontSize, systemScale)`
```typescript
const scaledSize = scaledFontSize(16, 1.3);
// Returns: 21 (rounded)
```

## Fallback Behavior

- If font scale cannot be retrieved: defaults to 1 (no scaling)
- On non-Android platforms: defaults to 1
- Errors are logged but won't crash the app

## Rollout Strategy (MVP to Production)

**Week 1:** Update critical consent & tab screens
**Week 2:** Update all remaining text styles
**Week 3:** Test with testers at different font sizes
**Week 4:** Release in production

## Questions?

If a component doesn't use `StyleSheet.create()`, create inline scaled styles:

```typescript
const fontScale = useFontScale();
const fontSize = scaledFontSize(16, fontScale);

<Text style={{ fontSize }}>Dynamic text</Text>
```
