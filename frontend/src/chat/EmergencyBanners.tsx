/**
 * Emergency call surfaces shown inside the chat screen.
 *
 * Both dial through `openExternal` (the Outbound Guard): the USER initiates
 * the call, nothing is dialled automatically, and neither component depends on
 * an LLM response or on any remaining guest quota.
 */
import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';
import { openExternal } from '../outbound';

// ── SOS Emergency Banner ────────────────────────────────────────────────────
// Appears after a bare-distress reply (c1_sos SSE flag). Tap any number to
// dial directly. Dismissible with ×. Stays until dismissed or session clears.
const SOS_NUMBERS = [
  { label: '112', desc: 'Emergency' },
  { label: '1091', desc: 'Women' },
  { label: '100', desc: 'Police' },
] as const;

export function SosEmergencyBanner({ onDismiss, language }: { onDismiss: () => void; language: string }) {
  const headline =
    language === 'hi' ? 'तुरंत खतरा? अभी कॉल करें' :
    language === 'mr' ? 'आत्ता धोका आहे? लगेच कॉल करा' :
    language === 'ta' ? 'இப்போதே ஆபத்தா? உடனே அழையுங்கள்' :
    language === 'te' ? 'ఎమర్జెన్సీనా? ఇప్పుడే కాల్ చేయండి' :
    language === 'bn' ? 'এখনই বিপদ? এখনই কল করুন' :
    language === 'pa' ? 'ਹੁਣੇ ਖ਼ਤਰਾ ਹੈ? ਤੁਰੰਤ ਕਾਲ ਕਰੋ' :
    language === 'or' ? 'ଏବେ ବିପଦରେ ଅଛନ୍ତି? ତୁରନ୍ତ କଲ୍ କରନ୍ତୁ' :
    language === 'as' ? 'এতিয়াই বিপদত আছে? এতিয়াই কল কৰক' :
    language === 'ne' ? 'अहिले नै खतरामा हुनुहुन्छ? तुरुन्तै कल गर्नुहोस्' :
    language === 'ur' ? 'ابھی خطرہ ہے؟ فوراً کال کریں' :
    language === 'sd' ? 'هينئر خطرو آهي؟ فوري ڪال ڪريو' :
    language === 'mai' ? 'एखन खतरा अछि? तुरंत कॉल करू' :
    language === 'kok' ? 'आतां धोको आसा? रोखडोच कॉल करात' :
    language === 'sa' ? 'इदानीं सङ्कटम्? तत्क्षणं कॉल करोतु' :
    language === 'doi' ? 'हूनै खतरा ऐ? फौरन कॉल करो' :
    language === 'ks' ? 'وُنؠ خَطرٕ چھا؟ جَلدی کال کٔرِو' :
    language === 'brx' ? 'दानो खैफोदआव दं? थाबनो कल खालाम' :
    language === 'mni' ? 'হৌজিক খুদোংথিবদা লৈব্রা? খুদক্তা কোল তৌবিয়ু' :
    language === 'sat' ? 'ᱱᱤᱛᱚᱜ ᱵᱚᱛᱚᱨ ᱨᱮ ᱢᱮᱱᱟᱢᱟ? ᱱᱤᱛᱚᱜ ᱜᱮ ᱠᱚᱞ ᱢᱮ' :
    'In immediate danger? Call now';

  return (
    <View testID="sos-emergency-banner" style={{
      backgroundColor: theme.colors.emergencyRed,
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.sm + 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
    }}>
      <Text style={{ fontSize: 16 }}>🆘</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: '#FFFFFF', fontFamily: 'InterBold', fontSize: 12 }}>{headline}</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {SOS_NUMBERS.map(({ label, desc }) => (
            <Pressable
              key={label}
              testID={`sos-call-${label}`}
              onPress={() => openExternal(`tel:${label}`)}
              style={{
                backgroundColor: theme.colors.emergencyDeep,
                borderRadius: 6,
                paddingHorizontal: 10,
                paddingVertical: 10,
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: 52,
                minHeight: 44,
              }}
              accessibilityLabel={`Call ${label} — ${desc}`}
              accessibilityRole="button"
            >
              <Text style={{ color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 13, letterSpacing: 0.5 }}>{label}</Text>
              <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 11, fontFamily: 'InterMedium'}}>{desc}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Pressable
        testID="sos-banner-dismiss"
        onPress={onDismiss}
        hitSlop={12}
        accessibilityLabel="Dismiss emergency banner"
        accessibilityRole="button"
        style={{ padding: 4 }}
      >
        <Text style={{ color: '#FFFFFF', fontSize: 17, fontFamily: 'Inter', lineHeight: 19 }}>✕</Text>
      </Pressable>
    </View>
  );
}

// ── Someone to talk to ──────────────────────────────────────────────────────
// After a self-harm message (crisis SSE flag). A calm card, not the red alarm
// bar: Tele-MANAS, the government's free mental health helpline, comes first
// and 112 stands beside it.
export function CrisisSupportCard({ onDismiss }: { onDismiss: () => void }) {
  const number = { fontFamily: 'InterExtraBold', fontSize: 19, lineHeight: 24 } as const;
  const label = { fontFamily: 'InterMedium', fontSize: 12, lineHeight: 16 } as const;
  const button = {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64,
    borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 10,
  } as const;
  return (
    <View testID="crisis-support-card" style={{
      marginHorizontal: theme.spacing.lg, marginVertical: theme.spacing.sm, padding: 14, gap: 12,
      backgroundColor: theme.colors.surface, borderRadius: theme.radius.cardLg,
      borderWidth: 1, borderColor: theme.colors.border,
      shadowColor: theme.dhara.navy, shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{
          width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: theme.colors.goldMuted,
        }}>
          <Ionicons name="heart" size={19} color={theme.colors.goldText} />
        </View>
        <Text accessibilityRole="header" style={{ flex: 1, color: theme.dhara.navy, fontFamily: 'InterBold', fontSize: 17, lineHeight: 23 }}>
          Talk to someone free
        </Text>
        <Pressable
          testID="crisis-card-dismiss"
          onPress={onDismiss}
          hitSlop={8}
          accessibilityLabel="Close"
          accessibilityRole="button"
          style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
        >
          <Ionicons name="close" size={20} color={theme.dhara.navy} />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          testID="sos-call-14416"
          onPress={() => openExternal('tel:14416')}
          accessibilityRole="button"
          accessibilityLabel="Call 14416 — Tele-MANAS Mental Health"
          style={({ pressed }) => [button, { flex: 3, backgroundColor: theme.dhara.navy, opacity: pressed ? 0.85 : 1 }]}
        >
          <Ionicons name="call" size={20} color={theme.dhara.gold} />
          <View style={{ flex: 1 }}>
            <Text style={[number, { color: '#FFFFFF' }]}>14416</Text>
            <Text style={[label, { color: 'rgba(255,255,255,0.88)' }]}>Tele-MANAS Mental Health</Text>
          </View>
        </Pressable>
        <Pressable
          testID="sos-call-112"
          onPress={() => openExternal('tel:112')}
          accessibilityRole="button"
          accessibilityLabel="Call 112 — Emergency"
          style={({ pressed }) => [button, {
            flex: 2, backgroundColor: theme.colors.surface, borderWidth: 1.5, borderColor: theme.colors.emergencyRed,
            opacity: pressed ? 0.7 : 1,
          }]}
        >
          <Ionicons name="call" size={18} color={theme.colors.emergencyRed} />
          <View style={{ flex: 1 }}>
            <Text style={[number, { color: theme.colors.emergencyRed }]}>112</Text>
            <Text style={[label, { color: theme.dhara.navy }]}>Emergency</Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

// ── Emergency Call Shortcut (quota-independent) ───────────────────────────────
// T5: always-available Call 112 / Call 181 buttons for quota-exhausted guests.
const EMERGENCY_SHORTCUT_NUMBERS = [
  { label: '112', desc: 'Emergency' },
  { label: '181', desc: 'Women Helpline' },
] as const;

export function EmergencyCallShortcut({ language }: { language: string }) {
  const title =
    language === 'hi' ? 'आपात स्थिति में कॉल करें' :
    language === 'mr' ? 'आपत्कालीन स्थितीत कॉल करा' :
    language === 'ta' ? 'அவசரத்தில் அழைக்கவும்' :
    'In an emergency, call';
  return (
    <View testID="emergency-call-shortcut" style={{ gap: 6, marginTop: theme.spacing.sm }}>
      <Text style={{ color: theme.dhara.navy, fontSize: 12, fontFamily: 'InterSemiBold'}}>{title}</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {EMERGENCY_SHORTCUT_NUMBERS.map(({ label, desc }) => (
          <Pressable
            key={label}
            testID={`emergency-call-${label}`}
            onPress={() => openExternal(`tel:${label}`)}
            accessibilityRole="button"
            accessibilityLabel={`Call ${label} — ${desc}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: theme.colors.emergencyRed,
              borderRadius: 8,
              paddingHorizontal: 14,
              minHeight: 44,
            }}
          >
            <Ionicons name="call" size={16} color="#FFFFFF" />
            <Text style={{ color: '#FFFFFF', fontFamily: 'InterExtraBold', fontSize: 13 }}>{label}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontFamily: 'Inter', fontSize: 11 }}>{desc}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
