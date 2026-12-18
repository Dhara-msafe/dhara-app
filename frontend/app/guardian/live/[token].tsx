/**
 * 18 Dec 2026 (Callistus): the "View live journey" button in WhatsApp opens
 * the DHARA app when it is installed (Android App Link, app.config.js), and
 * lands here: the same live page (map, moving dot, route, ETA, status) shown
 * inside the app. No sign-in needed: the link itself is the pass, exactly
 * like in the browser. Without the app the link opens in the browser as before.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Platform, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE } from '@/src/auth';
import { AppHeader } from '@/src/ui/kit';
import { theme } from '@/src/theme';
import { liveJourneyUrl } from '@/src/guardianLiveLink';

export default function GuardianLiveInApp() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const url = liveJourneyUrl(API_BASE, typeof token === 'string' ? token : '');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // Web app: just show the live page itself.
  useEffect(() => {
    if (Platform.OS === 'web' && url && typeof window !== 'undefined') window.location.replace(url);
  }, [url]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'));

  if (!url) {
    return (
      <View style={s.wrap} testID="guardian-live-bad">
        <AppHeader title="Live journey" onBack={back} />
        <Text style={s.msg}>This link is not complete. Open it again from the WhatsApp message.</Text>
      </View>
    );
  }
  if (Platform.OS === 'web') return <View style={s.wrap} />;

  // Loaded lazily so the web bundle never pulls in the native WebView.
  const { WebView } = require('react-native-webview');
  return (
    <View style={s.wrap} testID="guardian-live-screen">
      <AppHeader title="Live journey" onBack={back} />
      <View style={{ flex: 1 }}>
        {!failed && (
          <WebView
            source={{ uri: url }}
            style={{ flex: 1, backgroundColor: theme.colors.background }}
            onLoadEnd={() => setLoading(false)}
            onError={() => { setLoading(false); setFailed(true); }}
            geolocationEnabled={false}
            // 18 Dec 2026: the page beeps when help is asked / they may be off route.
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            setSupportMultipleWindows={false}
            // Stay on DHARA's own live page; anything else (e.g. Call) opens outside.
            originWhitelist={['https://*', 'tel:*']}
          />
        )}
        {loading && !failed && (
          <View style={s.loading} pointerEvents="none">
            <ActivityIndicator color={theme.colors.brand} />
            <Text style={s.loadingTxt}>Opening the live journey…</Text>
          </View>
        )}
        {failed && (
          <View style={s.center}>
            <Ionicons name="cloud-offline-outline" size={28} color={theme.colors.onSurfaceSecondary} />
            <Text style={s.msg}>Couldn't load the live journey. Check your internet and try again.</Text>
            <Pressable onPress={() => { setFailed(false); setLoading(true); }} style={s.btn} accessibilityRole="button">
              <Text style={s.btnTxt}>Try again</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: theme.colors.background },
  loading: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: theme.colors.background },
  loadingTxt: { fontFamily: 'Inter', fontSize: 13, color: theme.colors.onSurfaceSecondary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  msg: { fontFamily: 'Inter', fontSize: 14, color: theme.colors.onSurface, textAlign: 'center', padding: 20 },
  btn: { backgroundColor: theme.colors.brand, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 11 },
  btnTxt: { color: '#fff', fontFamily: 'InterSemiBold', fontSize: 14 },
});
