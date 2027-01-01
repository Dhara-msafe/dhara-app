/** RN glue around src/permissions/core.ts. Every permission is asked by the feature that needs it. */
import { Alert, Linking } from 'react-native';

/**
 * Explain a permission Android will no longer prompt for, with a button that
 * opens this app's page in phone Settings. Use wherever a feature finds its
 * permission permanently denied ("Don't allow" twice).
 */
export function alertPermissionBlocked(title: string, message: string): void {
  Alert.alert(title, message, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open settings', onPress: () => { void Linking.openSettings().catch(() => {}); } },
  ]);
}
