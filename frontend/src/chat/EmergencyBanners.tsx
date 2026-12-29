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

// ── Call card ───────────────────────────────────────────────────────────────
// One calm white card with two call buttons, for both cases below. It stays
// until it is closed or a new chat starts.
type CallButton = { number: string; label: string; look: 'red' | 'navy' | 'redLine' | 'navyLine'; wide?: boolean };

function CallCard({ testID, dismissTestID, icon, danger, title, buttons, onDismiss }: {
  testID: string; dismissTestID: string; icon: 'heart' | 'warning'; danger?: boolean; title: string;
  buttons: CallButton[]; onDismiss: () => void;
}) {
  const c = theme.colors;
  return (
    <View testID={testID} style={{
      marginHorizontal: theme.spacing.lg, marginVertical: theme.spacing.sm, padding: 14, gap: 12,
      backgroundColor: c.surface, borderRadius: theme.radius.cardLg,
      borderWidth: 1, borderColor: c.border,
      shadowColor: theme.dhara.navy, shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{
          width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: danger ? '#FFF0F0' : c.goldMuted,
        }}>
          <Ionicons name={icon} size={19} color={danger ? c.emergencyRed : c.goldText} />
        </View>
        <Text accessibilityRole="header" style={{ flex: 1, color: theme.dhara.navy, fontFamily: 'InterBold', fontSize: 17, lineHeight: 23 }}>
          {title}
        </Text>
        <Pressable
          testID={dismissTestID}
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
        {buttons.map(({ number, label, look, wide }) => {
          const filled = look === 'red' || look === 'navy';
          const tone = look === 'red' || look === 'redLine' ? c.emergencyRed : theme.dhara.navy;
          return (
            <Pressable
              key={number}
              testID={`sos-call-${number}`}
              onPress={() => openExternal(`tel:${number}`)}
              accessibilityRole="button"
              accessibilityLabel={`Call ${number} — ${label}`}
              style={({ pressed }) => ({
                flex: wide ? 3 : 2, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64,
                borderRadius: theme.radius.md, paddingHorizontal: 14, paddingVertical: 10,
                backgroundColor: filled ? tone : c.surface, borderWidth: 1.5, borderColor: tone,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Ionicons name="call" size={20} color={look === 'navy' ? theme.dhara.gold : filled ? '#FFFFFF' : tone} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: 'InterExtraBold', fontSize: 19, lineHeight: 24, color: filled ? '#FFFFFF' : tone }}>{number}</Text>
                <Text style={{ fontFamily: 'InterMedium', fontSize: 12, lineHeight: 16, color: filled ? '#FFFFFF' : theme.dhara.navy }}>{label}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// Someone is in danger now (c1_sos SSE flag). A bare "help me" does not get it.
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
    <CallCard
      testID="sos-emergency-banner" dismissTestID="sos-banner-dismiss" icon="warning" danger title={headline} onDismiss={onDismiss}
      buttons={[
        { number: '112', label: 'Police / Emergency', look: 'red' },
        { number: '181', label: 'Women Helpline', look: 'navyLine' },
      ]}
    />
  );
}

// After a self-harm message (crisis SSE flag). Tele-MANAS, the government's
// free mental health helpline, comes first and 112 stands beside it.
export function CrisisSupportCard({ onDismiss }: { onDismiss: () => void }) {
  return (
    <CallCard
      testID="crisis-support-card" dismissTestID="crisis-card-dismiss" icon="heart" title="Talk to someone free" onDismiss={onDismiss}
      buttons={[
        { number: '14416', label: 'Tele-MANAS Mental Health', look: 'navy', wide: true },
        { number: '112', label: 'Emergency', look: 'redLine' },
      ]}
    />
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
