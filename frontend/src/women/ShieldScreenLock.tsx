/**
 * ShieldScreenLock (30 Dec 2026, QA report on the Me tab).
 *
 * The PIN page used to be drawn over a Shield screen that was already open, so
 * a screen reader could still read the trusted contacts behind it. Now a Shield
 * screen is not opened at all (nothing loaded, nothing drawn) until the PIN
 * page is done. Same rule as ShieldPinGate: shieldNeedsPin.
 *
 * Used as the root Stack's `screenLayout`, so every Shield screen is covered,
 * also ones added later.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { theme } from '@/src/theme';
import { useAuth } from '@/src/auth';
import { isPinKnown, isShieldPinRoute, onShieldLockChange, shieldNeedsPin } from './shieldPin';
import { isShieldHiddenOnHome, onShieldHiddenChange } from './discreetHome';

function LockedUntilPin({ children }: { children: React.ReactNode }) {
  const { user, token, loading } = useAuth();
  const uid = user?.id && !user?.is_guest ? user.id : null;
  const [, force] = useState(0);
  useEffect(() => onShieldLockChange(() => force((n) => n + 1)), []);
  useEffect(() => onShieldHiddenChange(() => force((n) => n + 1)), []);

  // Guests have no PIN, as in ShieldPinGate.
  const locked = loading || (!!uid && !!token
    && shieldNeedsPin({ onShieldScreen: true, discreetOn: isShieldHiddenOnHome(), pinKnown: isPinKnown(uid) }));
  if (locked) return <View style={styles.blank} testID="shield-screen-locked" />;
  return <>{children}</>;
}

export function shieldScreenLayout({ route, children }: { route: { name: string }; children: React.ReactNode }) {
  const path = `/${route.name.replace(/\/index$/, '')}`;
  return isShieldPinRoute(path) ? <LockedUntilPin>{children}</LockedUntilPin> : <>{children}</>;
}

const styles = StyleSheet.create({ blank: { flex: 1, backgroundColor: theme.colors.cream } });
