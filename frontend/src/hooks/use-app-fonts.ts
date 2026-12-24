// DHARA fonts. Redesign v3 (26 Nov 2026): Inter is the app's text face for
// titles and body; Fraunces is kept only for the "DHARA" wordmark. Hind stays
// bundled for screens that still name it. Inter has no Indian-script glyphs;
// the languages the whole app is in have their own faces (src/lang/letters.ts),
// the others fall back to the phone's own Noto fonts.
// Bundled locally so app boot never depends on a network fetch.
// Usage: const [loaded] = useAppFonts();
import { useFonts } from "expo-font";

export const useAppFonts = (): readonly [boolean, Error | null] =>
  useFonts({
    Fraunces: require("../../assets/fonts/Fraunces-Regular.ttf"),
    FrauncesSemiBold: require("../../assets/fonts/Fraunces-SemiBold.ttf"),
    FrauncesBold: require("../../assets/fonts/Fraunces-Bold.ttf"),
    FrauncesBlack: require("../../assets/fonts/Fraunces-Black.ttf"),
    HindLight: require("../../assets/fonts/Hind-Light.ttf"),
    Hind: require("../../assets/fonts/Hind-Regular.ttf"),
    HindMedium: require("../../assets/fonts/Hind-Medium.ttf"),
    HindSemiBold: require("../../assets/fonts/Hind-SemiBold.ttf"),
    HindBold: require("../../assets/fonts/Hind-Bold.ttf"),
    HindGuntur: require("../../assets/fonts/HindGuntur-Regular.ttf"),
    HindGunturMedium: require("../../assets/fonts/HindGuntur-Medium.ttf"),
    HindGunturSemiBold: require("../../assets/fonts/HindGuntur-SemiBold.ttf"),
    HindGunturBold: require("../../assets/fonts/HindGuntur-Bold.ttf"),
    HindMadurai: require("../../assets/fonts/HindMadurai-Regular.ttf"),
    HindMaduraiMedium: require("../../assets/fonts/HindMadurai-Medium.ttf"),
    HindMaduraiSemiBold: require("../../assets/fonts/HindMadurai-SemiBold.ttf"),
    HindMaduraiBold: require("../../assets/fonts/HindMadurai-Bold.ttf"),
    AnekKannada: require("../../assets/fonts/AnekKannada-Regular.ttf"),
    AnekKannadaMedium: require("../../assets/fonts/AnekKannada-Medium.ttf"),
    AnekKannadaSemiBold: require("../../assets/fonts/AnekKannada-SemiBold.ttf"),
    AnekKannadaBold: require("../../assets/fonts/AnekKannada-Bold.ttf"),
    AnekMalayalam: require("../../assets/fonts/AnekMalayalam-Regular.ttf"),
    AnekMalayalamMedium: require("../../assets/fonts/AnekMalayalam-Medium.ttf"),
    AnekMalayalamSemiBold: require("../../assets/fonts/AnekMalayalam-SemiBold.ttf"),
    AnekMalayalamBold: require("../../assets/fonts/AnekMalayalam-Bold.ttf"),
    HindSiliguri: require("../../assets/fonts/HindSiliguri-Regular.ttf"),
    HindSiliguriMedium: require("../../assets/fonts/HindSiliguri-Medium.ttf"),
    HindSiliguriSemiBold: require("../../assets/fonts/HindSiliguri-SemiBold.ttf"),
    HindSiliguriBold: require("../../assets/fonts/HindSiliguri-Bold.ttf"),
    HindVadodara: require("../../assets/fonts/HindVadodara-Regular.ttf"),
    HindVadodaraMedium: require("../../assets/fonts/HindVadodara-Medium.ttf"),
    HindVadodaraSemiBold: require("../../assets/fonts/HindVadodara-SemiBold.ttf"),
    HindVadodaraBold: require("../../assets/fonts/HindVadodara-Bold.ttf"),
    AnekGurmukhi: require("../../assets/fonts/AnekGurmukhi-Regular.ttf"),
    AnekGurmukhiMedium: require("../../assets/fonts/AnekGurmukhi-Medium.ttf"),
    AnekGurmukhiSemiBold: require("../../assets/fonts/AnekGurmukhi-SemiBold.ttf"),
    AnekGurmukhiBold: require("../../assets/fonts/AnekGurmukhi-Bold.ttf"),
    AnekOdia: require("../../assets/fonts/AnekOdia-Regular.ttf"),
    AnekOdiaMedium: require("../../assets/fonts/AnekOdia-Medium.ttf"),
    AnekOdiaSemiBold: require("../../assets/fonts/AnekOdia-SemiBold.ttf"),
    AnekOdiaBold: require("../../assets/fonts/AnekOdia-Bold.ttf"),
    Inter: require("../../assets/fonts/Inter_400Regular.ttf"),
    InterMedium: require("../../assets/fonts/Inter_500Medium.ttf"),
    InterSemiBold: require("../../assets/fonts/Inter_600SemiBold.ttf"),
    InterBold: require("../../assets/fonts/Inter_700Bold.ttf"),
    InterExtraBold: require("../../assets/fonts/Inter_800ExtraBold.ttf"),
  });
