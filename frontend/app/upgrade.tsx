import { useEffect, useState, useCallback } from 'react';
import { useLightStatusBar, SosPill112 } from '@/src/ui/kit';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Platform,
  Modal,
  TextInput,
} from 'react-native';
import { crossAlert } from '@/src/utils/crossAlert';
// NOTE: must be the keyboard-controller KeyboardAvoidingView, not React Native's.
// This modal renders inside an RN <Modal>, and keyboard-controller forces
// SOFT_INPUT_ADJUST_NOTHING on every modal window it attaches to, so RN's
// KeyboardAvoidingView (which relies on the window resizing) can never work here.
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from '@/src/ui/SafeAreaView';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as Clipboard from 'expo-clipboard';
import { useAuth, API_BASE } from '@/src/auth';
import { theme } from '@/src/theme';
import { goBackOr } from '@/src/goBackOr';
import { trackEvent } from '@/src/analytics';

// Batch FREE-V1-001: Pro upgrade / Stripe / Razorpay payment UI gated off for v1
// (store digital-goods billing policy). Code below stays intact for a later
// release — only this screen-level guard changes.
const PRO_UPGRADE_ENABLED = process.env.EXPO_PUBLIC_PRO_UPGRADE_ENABLED === 'true';

type Pricing = {
  pro_price_inr_paise: number;
  pro_price_label: string;
  pro_price_usd_cents: number;
  pro_price_usd_label: string;
  billing_type: string;
  features: string[];
  providers: {
    stripe: { enabled: boolean; currency: string; amount_label: string; regions: string[] };
    razorpay: {
      enabled: boolean;
      currency: string;
      amount_label: string;
      regions: string[];
      link_url: string;
      handle: string;
    };
  };
};

export default function Upgrade() {
  useLightStatusBar(); // redesign v3: white status-bar icons over the dark header
  const { token, user, refreshUser, language } = useAuth();
  const router = useRouter();

  // Static translations for key upgrade screen strings.
  // Covers the 10 largest Indian languages by speaker count (in addition to English).
  const T: Record<string, {
    headerTitle: string;
    heroTitle: string;
    heroSub: string;
    whatYouGet: string;
    alreadyPro: string;
    disclaimer: string;
  }> = {
    hi: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकील-स्तरीय गहराई',
      heroSub: 'संरचित, कार्रवाई योग्य, ड्राफ़्ट सहित।',
      whatYouGet: 'आपको क्या मिलता है',
      alreadyPro: 'आप पहले से Pro सदस्य हैं',
      disclaimer: 'Pro अधिक विस्तृत AI उत्तर देता है। यह कानूनी सलाह नहीं है और अधिवक्ता-मुवक्किल संबंध नहीं बनाता।',
    },
    ta: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'வக்கீல் சொல்வது போல விரிவான பதில்கள்',
      heroSub: 'என்ன செய்ய வேண்டும் என்று வரிசையாக, டிராஃப்ட்களுடன்.',
      whatYouGet: 'உங்களுக்கு என்ன கிடைக்கும்',
      alreadyPro: 'நீங்கள் ஏற்கனவே Pro-வில் இருக்கிறீர்கள்',
      disclaimer: 'Pro இன்னும் விரிவான AI பதில்களைத் தருகிறது. இது சட்ட ஆலோசனை இல்லை.',
    },
    te: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'లాయర్ ఇచ్చినట్టు వివరమైన సమాధానాలు',
      heroSub: 'ఏం చేయాలో వరుసగా, డ్రాఫ్ట్‌లతో సహా.',
      whatYouGet: 'మీకు ఏం వస్తుంది',
      alreadyPro: 'మీరు ఇప్పటికే Proలో ఉన్నారు',
      disclaimer: 'Pro ఇంకా వివరంగా AI సమాధానాలు ఇస్తుంది. ఇది లీగల్ సలహా కాదు.',
    },
    mr: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकिलांसारखी सविस्तर उत्तरे',
      heroSub: 'काय करायचे ते क्रमाने, ड्राफ्टसह.',
      whatYouGet: 'तुम्हाला काय मिळते',
      alreadyPro: 'तुम्ही आधीपासूनच Pro मध्ये आहात',
      disclaimer: 'Pro अजून सविस्तर AI उत्तरे देते. हा कायदेशीर सल्ला नाही.',
    },
    bn: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'উকিলের মতো বিস্তারিত উত্তর',
      heroSub: 'কী করতে হবে ধাপে ধাপে, ড্রাফট সহ।',
      whatYouGet: 'আপনি কী পাবেন',
      alreadyPro: 'আপনি আগে থেকেই Pro-তে আছেন',
      disclaimer: 'Pro আরও বিস্তারিত AI উত্তর দেয়। এটা আইনি পরামর্শ নয়।',
    },
    gu: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'વકીલ જેવા વિગતવાર જવાબ',
      heroSub: 'શું કરવું તે ક્રમમાં, ડ્રાફ્ટ સાથે.',
      whatYouGet: 'તમને શું મળશે',
      alreadyPro: 'તમે પહેલેથી Pro માં છો',
      disclaimer: 'Pro વધુ વિગતવાર AI જવાબ આપે છે. આ કાનૂની સલાહ નથી.',
    },
    sat: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'ᱩᱠᱤᱞ ᱞᱮᱠᱟ ᱯᱩᱨᱟᱹ ᱛᱮᱞᱟ',
      heroSub: 'ᱪᱮᱫ ᱠᱟᱭ ᱞᱟᱹᱠᱛᱤ, ᱫᱷᱟᱯ ᱫᱷᱟᱯ, ᱰᱨᱟᱯᱷᱴ ᱥᱟᱶ᱾',
      whatYouGet: 'ᱟᱢ ᱪᱮᱫᱮᱢ ᱧᱟᱢᱟ',
      alreadyPro: 'ᱟᱢ ᱞᱟᱦᱟ ᱠᱷᱚᱱ ᱜᱮ Pro ᱨᱮ ᱢᱮᱱᱟᱢᱟ',
      disclaimer: 'Pro ᱟᱨᱦᱚᱸ ᱵᱤᱵᱨᱚᱬ AI ᱛᱮᱞᱟ ᱮ ᱮᱢᱟ᱾ ᱱᱚᱶᱟ ᱟᱹᱱ ᱥᱟᱞᱦᱟ ᱵᱟᱝ ᱠᱟᱱᱟ᱾',
    },
    mni: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'ওকিলগুম্বা অকুপ্পা পাউখুম',
      heroSub: 'করি তৌগদগে, খোঙথাং খোঙথাং, ড্রাফ্তকা লোয়ননা।',
      whatYouGet: 'অদোম্না করি ফংবগে',
      alreadyPro: 'অদোম হান্নদগী Pro দা লৈরে',
      disclaimer: 'Pro না হেন্না অকুপ্পা AI পাউখুম পী। মসি আইনগী পাউতাক নত্তে।',
    },
    brx: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'उकिल बायदि गोलाव फिननाय',
      heroSub: 'मा खालामनांगौ, आगान आगान, ड्राफ्टजों लोगोसे।',
      whatYouGet: 'नोंथाङा मा मोनो',
      alreadyPro: 'नोंथाङा सिगाङावनो Pro आव दं',
      disclaimer: 'Pro या बांसिन बिथां AI फिननाय होयो। बेयो आयेनारि बोसोन नङा।',
    },
    ks: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'وَکیٖلَس ہِوؠ تَفصیٖلی جواب',
      heroSub: 'کیا کَرُن چھُ، قدم قدم، ڈرافٹَس سان۔',
      whatYouGet: 'توہہِ کیا چھُ میلان',
      alreadyPro: 'توٚہؠ چھِو بُرونٛہے Pro منٛز',
      disclaimer: 'Pro چھُ زیٛادٕ تَفصیٖلہٕ سان AI جواب دِوان۔ یہِ چھےٚنہٕ قونوٗنی صلاح۔',
    },
    doi: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकील आंगर पूरे जवाब',
      heroSub: 'केह् करना ऐ, कदम-कदम, ड्राफ्ट कन्नै।',
      whatYouGet: 'तुसेंगी केह् मिलदा ऐ',
      alreadyPro: 'तुस पैह्‌लें गै Pro च ओ',
      disclaimer: 'Pro होर विस्तार कन्नै AI जवाब दिंदी ऐ। एह् कनूनी सलाह नेईं।',
    },
    sa: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'अधिवक्तृवत् विस्तृतानि उत्तराणि',
      heroSub: 'किं करणीयम्, पदशः, ड्राफ्ट-सहितम्।',
      whatYouGet: 'भवान् किं प्राप्नोति',
      alreadyPro: 'भवान् प्रागेव Pro मध्ये अस्ति',
      disclaimer: 'Pro अधिक-विस्तृतानि AI उत्तराणि ददाति। एषः विधिकपरामर्शः न।',
    },
    kok: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकिला सारक्यो सविस्तर जापो',
      heroSub: 'कितें करचें तें पांवड्या पांवड्यान, ड्राफ्टा सयत.',
      whatYouGet: 'तुमकां कितें मेळटा',
      alreadyPro: 'तुमी पयलींच Pro त आसात',
      disclaimer: 'Pro चड सविस्तर AI जापो दिता. हो कायद्याचो सल्लो न्हय.',
    },
    mai: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकील जकाँ विस्तारसँ जवाब',
      heroSub: 'की करबाक अछि, एक-एक कऽ कऽ, ड्राफ्टक संग।',
      whatYouGet: 'अहाँकेँ की भेटत',
      alreadyPro: 'अहाँ पहिनेसँ Pro मे छी',
      disclaimer: 'Pro आर विस्तारसँ AI जवाब दैत अछि। ई कानूनी सलाह नहि अछि।',
    },
    sd: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'وڪيل جهڙا تفصيلي جواب',
      heroSub: 'ڇا ڪرڻو آهي، قدم بقدم، ڊرافٽ سان۔',
      whatYouGet: 'توهان کي ڇا ملي ٿو',
      alreadyPro: 'توهان اڳ ئي Pro ۾ آهيو',
      disclaimer: 'Pro وڌيڪ تفصيل سان AI جواب ڏئي ٿو۔ هي قانوني صلاح ناهي۔',
    },
    ne: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'वकिलजस्तै विस्तृत जवाफ',
      heroSub: 'के गर्ने एक-एक गरी, ड्राफ्टसहित।',
      whatYouGet: 'तपाईंले के पाउनुहुन्छ',
      alreadyPro: 'तपाईं पहिल्यै Pro मा हुनुहुन्छ',
      disclaimer: 'Pro ले अझ विस्तृत AI जवाफ दिन्छ। यो कानुनी सल्लाह होइन।',
    },
    as: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'উকীলৰ দৰে বিতং উত্তৰ',
      heroSub: 'কি কৰিব খোজে খোজে, ড্ৰাফ্টৰ সৈতে।',
      whatYouGet: 'আপুনি কি পাব',
      alreadyPro: 'আপুনি আগৰে পৰা Pro ত আছে',
      disclaimer: 'Proৱে আৰু বিতং AI উত্তৰ দিয়ে। এইটো আইনী পৰামৰ্শ নহয়।',
    },
    kn: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'ವಕೀಲರು ಹೇಳಿದಂತೆ ವಿವರವಾದ ಉತ್ತರಗಳು',
      heroSub: 'ಏನು ಮಾಡಬೇಕು ಎಂದು ಹಂತ ಹಂತವಾಗಿ, ಡ್ರಾಫ್ಟ್‌ಗಳ ಜೊತೆ.',
      whatYouGet: 'ನಿಮಗೆ ಏನು ಸಿಗುತ್ತದೆ',
      alreadyPro: 'ನೀವು ಈಗಾಗಲೇ Proನಲ್ಲಿದ್ದೀರಿ',
      disclaimer: 'Pro ಇನ್ನೂ ವಿವರವಾದ AI ಉತ್ತರ ನೀಡುತ್ತದೆ. ಇದು ಕಾನೂನು ಸಲಹೆ ಅಲ್ಲ.',
    },
    ml: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'വക്കീൽ പറയുന്നതുപോലെ വിശദമായ ഉത്തരങ്ങൾ',
      heroSub: 'എന്തു ചെയ്യണമെന്ന് ഘട്ടം ഘട്ടമായി, ഡ്രാഫ്റ്റുകളോടൊപ്പം.',
      whatYouGet: 'നിങ്ങൾക്ക് എന്തു കിട്ടും',
      alreadyPro: 'നിങ്ങൾ ഇപ്പോൾ തന്നെ Proയിലാണ്',
      disclaimer: 'Pro കൂടുതൽ വിശദമായ AI ഉത്തരങ്ങൾ നൽകുന്നു. ഇത് നിയമോപദേശമല്ല.',
    },
    pa: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'ਵਕੀਲ ਵਰਗੇ ਵੇਰਵੇ ਵਾਲੇ ਜਵਾਬ',
      heroSub: 'ਕੀ ਕਰਨਾ ਹੈ ਕਦਮ-ਕਦਮ, ਡਰਾਫ਼ਟ ਸਮੇਤ।',
      whatYouGet: 'ਤੁਹਾਨੂੰ ਕੀ ਮਿਲਦਾ ਹੈ',
      alreadyPro: 'ਤੁਸੀਂ ਪਹਿਲਾਂ ਹੀ Pro ਵਿੱਚ ਹੋ',
      disclaimer: 'Pro ਹੋਰ ਵੇਰਵੇ ਨਾਲ AI ਜਵਾਬ ਦਿੰਦਾ ਹੈ। ਇਹ ਕਾਨੂੰਨੀ ਸਲਾਹ ਨਹੀਂ ਹੈ।',
    },
    ur: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'وکیل جیسے تفصیلی جواب',
      heroSub: 'کیا کرنا ہے، قدم بہ قدم، ڈرافٹ کے ساتھ۔',
      whatYouGet: 'آپ کو کیا ملتا ہے',
      alreadyPro: 'آپ پہلے سے Pro میں ہیں',
      disclaimer: 'Pro زیادہ تفصیل سے AI جواب دیتا ہے۔ یہ قانونی صلاح نہیں ہے۔',
    },
    or: {
      headerTitle: 'Dhara Pro',
      heroTitle: 'ଓକିଲଙ୍କ ଭଳି ବିସ୍ତୃତ ଉତ୍ତର',
      heroSub: 'କ\'ଣ କରିବେ ଧାପେ ଧାପେ, ଡ୍ରାଫ୍ଟ ସହ।',
      whatYouGet: 'ଆପଣଙ୍କୁ କ\'ଣ ମିଳିବ',
      alreadyPro: 'ଆପଣ ଆଗରୁ Proରେ ଅଛନ୍ତି',
      disclaimer: 'Pro ଅଧିକ ବିସ୍ତୃତ AI ଉତ୍ତର ଦିଏ। ଏହା ଆଇନ ପରାମର୍ଶ ନୁହେଁ।',
    },
  };

  // Pick translations for current language, fall back to English strings
  const langCode = language?.code || 'en';
  const t = T[langCode] || null;

  const params = useLocalSearchParams<{ status?: string; session_id?: string; source?: string }>();
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [loadingStripe, setLoadingStripe] = useState(false);
  const [loadingRazor, setLoadingRazor] = useState(false);
  const [checkingReturn, setCheckingReturn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [razorModal, setRazorModal] = useState(false);
  const [razorPaymentId, setRazorPaymentId] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    fetch(`${API_BASE}/api/billing/pricing`)
      .then((r) => r.json())
      .then(setPricing)
      .catch(() => {});
    trackEvent('upgrade_prompt_seen', { source: params.source ?? 'direct' });
  }, []);

  useEffect(() => {
    if (params.status === 'success' && params.session_id && token) {
      setCheckingReturn(true);
      fetch(`${API_BASE}/api/billing/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ session_id: params.session_id }),
      })
        .then((r) => r.json())
        .then(async (d) => {
          if (d.is_pro) await refreshUser();
        })
        .finally(() => setCheckingReturn(false));
    }
  }, [params.status, params.session_id, token, refreshUser]);

  const payStripe = useCallback(async () => {
    trackEvent('upgrade_tap', { source: 'stripe' });
    if (!token) return;
    setErrorMsg(null);
    setLoadingStripe(true);
    try {
      const returnUrl = Linking.createURL('/upgrade');
      const r = await fetch(`${API_BASE}/api/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ return_url: returnUrl }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || `Checkout failed (HTTP ${r.status})`);
      if (data.already_pro) {
        await refreshUser();
        setErrorMsg('You already have Pro access.');
        return;
      }
      if (!data.url) throw new Error('Failed to create checkout session');

      const result = await WebBrowser.openAuthSessionAsync(data.url, returnUrl);
      if (result.type === 'success' && result.url && data.session_id) {
        const v = await fetch(`${API_BASE}/api/billing/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ session_id: data.session_id }),
        }).then((x) => x.json());
        if (v.is_pro) {
          await refreshUser();
          crossAlert('Welcome to Pro', 'Your account is now Pro.');
        }
      }
    } catch (e: any) {
      const msg = e?.message || 'Please try again';
      setErrorMsg(msg);
      if (Platform.OS !== 'web') crossAlert('Stripe checkout failed', msg);
    } finally {
      setLoadingStripe(false);
    }
  }, [token, refreshUser]);

  const payRazorpay = useCallback(async () => {
    if (!pricing?.providers?.razorpay?.link_url) return;
    trackEvent('upgrade_tap', { source: 'razorpay' });
    setErrorMsg(null);
    setLoadingRazor(true);
    try {
      await WebBrowser.openBrowserAsync(pricing.providers.razorpay.link_url, {
        dismissButtonStyle: 'done',
      });
      setRazorModal(true);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Unable to open payment page');
    } finally {
      setLoadingRazor(false);
    }
  }, [pricing]);

  const submitRazorPaymentId = useCallback(async () => {
    if (!token) return;
    const pid = razorPaymentId.trim();
    if (!pid.startsWith('pay_')) {
      crossAlert('Invalid Payment ID', 'The Payment ID from Razorpay must start with "pay_".');
      return;
    }
    setVerifying(true);
    try {
      const r = await fetch(`${API_BASE}/api/billing/razorpay/submit-payment-id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ payment_id: pid }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || 'Verification failed');
      if (data.is_pro) {
        await refreshUser();
        setRazorModal(false);
        setRazorPaymentId('');
        crossAlert(
          'Welcome to Dhara Pro',
          data.trust_based
            ? 'Your Pro access has been activated. We will confirm your payment shortly.'
            : 'Payment received. Your account is now Pro.'
        );
      }
    } catch (e: any) {
      crossAlert('Could not verify', e?.message || 'Please double-check the Payment ID and try again.');
    } finally {
      setVerifying(false);
    }
  }, [token, razorPaymentId, refreshUser]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const txt = await Clipboard.getStringAsync();
      if (txt) setRazorPaymentId(txt.trim());
    } catch {}
  }, []);

  // Batch FREE-V1-001: if this screen is reached directly (deep link, stale
  // bookmark, etc.) while the flag is off, show a simple notice instead of
  // the payment UI below. All hooks above still run unconditionally; no
  // payment code is removed — it's just not rendered.
  if (!PRO_UPGRADE_ENABLED) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']} testID="upgrade-screen-disabled">
        <View style={styles.header}>
          <Pressable onPress={() => goBackOr(router, '/(tabs)/home')} testID="upgrade-back" hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={24} color={theme.colors.onBrandPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Dhara Pro</Text>
          <SosPill112 testID="upgrade-sos" />
        </View>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, gap: 12, backgroundColor: theme.colors.background }}>
          <Ionicons name="time-outline" size={40} color={theme.colors.brand} />
          <Text style={{ fontSize: 14, fontFamily: 'InterBold', color: theme.colors.onSurface, textAlign: 'center' }}>
            Pro isn&apos;t available in this version yet
          </Text>
          <Text style={{ fontFamily: 'Inter', fontSize: 12, color: theme.colors.onSurfaceSecondary, textAlign: 'center', lineHeight: 18 }}>
            Every DHARA feature you can see today is free to use. We&apos;ll let you know here when Pro becomes available.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="upgrade-screen">
      <View style={styles.header}>
        <Pressable onPress={() => goBackOr(router, '/(tabs)/home')} testID="upgrade-back" hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={theme.colors.onBrandPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>{t?.headerTitle || 'Dhara Pro'}</Text>
        <SosPill112 testID="upgrade-sos" />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <View style={styles.crown}>
            <Ionicons name="star" size={32} color={theme.colors.brandSecondary} />
          </View>
          <Text style={styles.heroTitle}>{t?.heroTitle || 'Lawyer-consultation depth'}</Text>
          <Text style={styles.heroSub}>{t?.heroSub || 'Structured, actionable, drafts included.'}</Text>
          {pricing && (
            <View style={styles.priceRow}>
              <Text testID="pro-price" style={styles.price}>
                {pricing.pro_price_label}
              </Text>
              <Text style={styles.priceMeta}>
                {pricing.billing_type === 'one_time' ? 'one-time' : 'per month'} · India
              </Text>
              <Text style={styles.priceAlt}>
                or {pricing.pro_price_usd_label} USD (Canada / International)
              </Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>{t?.whatYouGet || 'What you get'}</Text>
          {/* Show language indicator if translated */}
          {t && (
            <View style={styles.langIndicator}>
              <Ionicons name="language-outline" size={14} color={theme.colors.brand} />
              <Text style={styles.langIndicatorText}>Showing in {language.native}</Text>
            </View>
          )}
          {(pricing?.features || []).map((f, i) => (
            <View key={i} style={styles.feature} testID={`feature-${i}`}>
              <Ionicons name="checkmark-circle" size={20} color={theme.colors.success} />
              <Text style={styles.featureText}>{f}</Text>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>Free vs Pro</Text>
          <CompareRow label="Exact BNS/Constitution citations" free pro />
          <CompareRow label="22 Indian languages + voice" free pro />
          <CompareRow label="Draft complaint / RTI / notice paragraphs" pro />
          <CompareRow label="Step-by-step action plans with jurisdiction" pro />
          <CompareRow label="Counter-arguments & escalation paths" pro />
          <CompareRow label="Priority AI responses" pro />
        </View>

        <View style={styles.disclaimerBox}>
          <Ionicons name="information-circle" size={18} color={theme.colors.warning} />
          <Text style={styles.disclaimerText}>
            {t?.disclaimer ||
              'Pro provides more detailed AI answers. It is NOT legal advice and does NOT create an advocate-client relationship. For actual legal matters consult a Bar Council-registered advocate.'}{' '}
            © Callistus Moses · Msafe.
          </Text>
        </View>

        {user?.is_pro ? (
          <View style={styles.alreadyPro} testID="already-pro">
            <Ionicons name="star" size={22} color={theme.colors.brandSecondary} />
            <Text style={styles.alreadyProText}>{t?.alreadyPro || 'You are already a Pro member'}</Text>
          </View>
        ) : (
          <>
            {!!errorMsg && (
              <View testID="upgrade-error" style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={theme.colors.error} />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            )}

            {/* Razorpay — India */}
            {pricing?.providers?.razorpay?.enabled && (
              <Pressable
                testID="upgrade-razorpay-button"
                style={[styles.cta, styles.ctaRazor, (loadingRazor || checkingReturn) && { opacity: 0.6 }]}
                disabled={loadingRazor || checkingReturn}
                onPress={payRazorpay}
              >
                {loadingRazor ? (
                  <ActivityIndicator color={theme.colors.onBrandPrimary} />
                ) : (
                  <>
                    <Ionicons name="flash" size={18} color={theme.colors.onBrandPrimary} />
                    <View style={{ alignItems: 'flex-start' }}>
                      <Text style={styles.ctaText}>
                        Pay {pricing.providers.razorpay.amount_label} via Razorpay
                      </Text>
                      <Text style={styles.ctaSub}>UPI · Cards · NetBanking · India</Text>
                    </View>
                  </>
                )}
              </Pressable>
            )}

            {/* Already paid Razorpay? */}
            {pricing?.providers?.razorpay?.enabled && (
              <Pressable
                testID="already-paid-razorpay"
                onPress={() => setRazorModal(true)}
                style={styles.alreadyPaidLink}
              >
                <Text style={styles.alreadyPaidText}>
                  Already paid on Razorpay? Enter Payment ID →
                </Text>
              </Pressable>
            )}

            {/* Stripe — International */}
            {pricing?.providers?.stripe?.enabled && (
              <Pressable
                testID="upgrade-stripe-button"
                style={[styles.cta, styles.ctaStripe, (loadingStripe || checkingReturn) && { opacity: 0.6 }]}
                disabled={loadingStripe || checkingReturn}
                onPress={payStripe}
              >
                {loadingStripe || checkingReturn ? (
                  <ActivityIndicator color={theme.colors.onBrandPrimary} />
                ) : (
                  <>
                    <Ionicons name="card" size={18} color={theme.colors.onBrandPrimary} />
                    <View style={{ alignItems: 'flex-start' }}>
                      <Text style={styles.ctaText}>
                        Pay {pricing.providers.stripe.amount_label} USD via Stripe
                      </Text>
                      <Text style={styles.ctaSub}>Cards · Canada · International</Text>
                    </View>
                  </>
                )}
              </Pressable>
            )}
          </>
        )}

        <Text style={styles.footer}>
          Powered by Razorpay (India) & Stripe (Intl) · Secured payments · Refunds at sole discretion of
          Msafe.
        </Text>
      </ScrollView>

      {/* Razorpay Payment ID Modal */}
      <Modal
        visible={razorModal}
        transparent
        animationType="slide"
        onRequestClose={() => setRazorModal(false)}
      >
        <KeyboardAvoidingView behavior="padding" enabled={Platform.OS !== 'android'} style={styles.modalOverlay}>
          <View style={styles.modalCard} testID="razorpay-verify-modal">
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Confirm your Razorpay payment</Text>
              <Pressable onPress={() => setRazorModal(false)} hitSlop={10}>
                <Ionicons name="close" size={24} color={theme.colors.onSurface} />
              </Pressable>
            </View>
            <Text style={styles.modalBody}>
              After paying on the Razorpay page, you will receive a Payment ID (starts with{' '}
              <Text style={styles.mono}>pay_</Text>) via SMS or email. Paste it below to activate Pro.
            </Text>
            <View style={styles.inputRow}>
              <TextInput
                testID="razorpay-payment-id-input"
                value={razorPaymentId}
                onChangeText={setRazorPaymentId}
                placeholder="pay_xxxxxxxxxxxxxx"
                placeholderTextColor={theme.colors.onSurfaceTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
              <Pressable onPress={pasteFromClipboard} style={styles.pasteBtn} testID="paste-btn">
                <Ionicons name="clipboard-outline" size={18} color={theme.colors.brand} />
                <Text style={styles.pasteBtnText}>Paste</Text>
              </Pressable>
            </View>
            <Pressable
              testID="verify-razorpay-btn"
              style={[styles.cta, styles.ctaRazor, (verifying || !razorPaymentId.trim()) && { opacity: 0.6 }]}
              disabled={verifying || !razorPaymentId.trim()}
              onPress={submitRazorPaymentId}
            >
              {verifying ? (
                <ActivityIndicator color={theme.colors.onBrandPrimary} />
              ) : (
                <>
                  <Ionicons name="shield-checkmark" size={18} color={theme.colors.onBrandPrimary} />
                  <Text style={styles.ctaText}>Activate Pro</Text>
                </>
              )}
            </Pressable>
            <Pressable
              onPress={async () => {
                if (pricing?.providers?.razorpay?.link_url) {
                  await WebBrowser.openBrowserAsync(pricing.providers.razorpay.link_url);
                }
              }}
              style={{ marginTop: 12 }}
            >
              <Text style={styles.reopenLink}>Reopen Razorpay page →</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function CompareRow({ label, free, pro }: { label: string; free?: boolean; pro?: boolean }) {
  return (
    <View style={styles.compareRow}>
      <Text style={styles.compareLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 24 }}>
        <Ionicons
          name={free ? 'checkmark-circle' : 'remove-circle-outline'}
          size={20}
          color={free ? theme.colors.success : theme.colors.borderStrong}
        />
        <Ionicons
          name={pro ? 'checkmark-circle' : 'remove-circle-outline'}
          size={20}
          color={pro ? theme.colors.brandSecondary : theme.colors.borderStrong}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.colors.brand },
  // 27 Nov: same layout as the shared navy header — back, title on the
  // left, SOS 112 on the right.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 8,
    paddingRight: 14,
    paddingVertical: 10,
    backgroundColor: theme.colors.brand,
  },
  backBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerTitle: {
    flex: 1,
    color: theme.colors.onBrandPrimary,
    fontFamily: theme.fonts.displayBold,
    fontSize: 17,
  },
  scroll: {
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xxxl,
    backgroundColor: theme.colors.surface,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
    backgroundColor: theme.colors.brand,
    marginHorizontal: -theme.spacing.lg,
    marginTop: -theme.spacing.lg,
    paddingHorizontal: theme.spacing.lg,
  },
  crown: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: theme.spacing.md,
  },
  heroTitle: {
    color: theme.colors.onBrandPrimary,
    fontFamily: theme.fonts.display,
    fontSize: 21,
    fontWeight: '700',
  },
  heroSub: { color: theme.colors.brandSecondary, marginTop: 4 },
  priceRow: { alignItems: 'center', marginTop: theme.spacing.md },
  price: {
    color: theme.colors.onBrandPrimary,
    fontFamily: theme.fonts.display,
    fontSize: 32,
    fontWeight: '700',
  },
  priceMeta: { color: '#E6DFD1', fontFamily: 'Inter', fontSize: 12, marginTop: 2 },
  priceAlt: { color: theme.colors.brandSecondary, fontFamily: 'Inter', fontSize: 12, marginTop: 6 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    marginTop: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  section: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.brand,
    marginBottom: theme.spacing.md,
    fontWeight: '700',
  },
  feature: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  featureText: { flex: 1, color: theme.colors.onSurface, lineHeight: 18 },
  langIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: theme.spacing.sm,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.pill,
    alignSelf: 'flex-start',
  },
  langIndicatorText: { color: theme.colors.brand, fontSize: 12, fontFamily: 'InterSemiBold'},
  compareRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.divider,
  },
  compareLabel: { flex: 1, color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 12 },
  disclaimerBox: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    backgroundColor: '#FFF6E5',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: '#F0D68A',
    marginTop: theme.spacing.lg,
  },
  disclaimerText: { flex: 1, color: '#7A4C00', fontFamily: 'Inter', fontSize: 12, lineHeight: 17 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: theme.radius.md,
    padding: theme.spacing.lg,
    marginTop: theme.spacing.lg,
    minHeight: 62,
  },
  ctaRazor: { backgroundColor: theme.colors.brandSecondary },
  ctaStripe: { backgroundColor: '#635BFF' },
  ctaText: { color: theme.colors.onBrandPrimary, fontFamily: 'InterExtraBold', fontSize: 13 },
  ctaSub: { color: theme.colors.onBrandPrimary, fontFamily: 'Inter', fontSize: 12, opacity: 0.85, marginTop: 2 },
  alreadyPaidLink: { alignItems: 'center', marginTop: 8 },
  alreadyPaidText: { color: theme.colors.brand, fontSize: 12, fontFamily: 'InterSemiBold', textDecorationLine: 'underline' },
  alreadyPro: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    marginTop: theme.spacing.xl,
    borderWidth: 1,
    borderColor: theme.colors.brandSecondary,
  },
  alreadyProText: { color: theme.colors.brand, fontFamily: 'InterBold'},
  footer: {
    textAlign: 'center',
    color: theme.colors.onSurfaceTertiary,
    marginTop: theme.spacing.lg,
    fontFamily: 'Inter', fontSize: 12,
  },
  errorBox: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    padding: theme.spacing.md,
    backgroundColor: '#FFF0F0',
    borderColor: theme.colors.error,
    borderWidth: 1,
    borderRadius: theme.radius.md,
    marginTop: theme.spacing.lg,
  },
  errorText: { flex: 1, color: theme.colors.error, fontSize: 12, fontFamily: 'InterSemiBold'},
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xl,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.brand, fontFamily: theme.fonts.display },
  modalBody: { color: theme.colors.onSurface, fontFamily: 'Inter', fontSize: 12, lineHeight: 17, marginBottom: theme.spacing.md },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }), fontWeight: '700' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    fontSize: 13,
    color: theme.colors.onSurface,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
    backgroundColor: theme.colors.surfaceSecondary,
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  pasteBtnText: { color: theme.colors.brand, fontFamily: 'InterBold', fontSize: 12 },
  reopenLink: { textAlign: 'center', color: theme.colors.brand, textDecorationLine: 'underline', fontFamily: 'Inter', fontSize: 12 },
});
