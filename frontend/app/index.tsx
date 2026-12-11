import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import IntroAnimation from '@/src/ui/IntroAnimation';

// App start: the opening animation (logo settles in, mic sound rings, wordmark)
// plays once per launch, then we go on to Home / language / sign in. We wait
// for both the animation and the saved sign-in check, whichever is slower.
export default function Index() {
  const { token, loading } = useAuth();
  const router = useRouter();
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    if (loading || !introDone) return;
    (async () => {
      if (token) {
        router.replace('/(tabs)/home');
        return;
      }
      // First launch → user picks a language before login
      const savedLang = await AsyncStorage.getItem('gk_lang');
      router.replace(savedLang ? '/login' : '/language');
    })();
  }, [token, loading, introDone, router]);

  return (
    <View style={styles.c} testID="splash-screen">
      <IntroAnimation onDone={() => setIntroDone(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  c: { flex: 1, backgroundColor: theme.colors.brand },
});
