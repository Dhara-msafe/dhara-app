/**
 * The helper screen read aloud. The clips are in the app because this screen
 * comes before sign-in, when the server's voice can't be used. Made with the
 * app's own Google voice; languages it does not speak have no Listen button.
 *
 * The clip says "the button shown in the picture" and not the button's name,
 * because that name depends on the phone's language. If the words on the
 * screen change, make the clips again.
 */
export const BATTERY_CLIPS: Record<string, number> = {
  en: require('../../assets/audio/battery/en.mp3'),
  hi: require('../../assets/audio/battery/hi.mp3'),
  te: require('../../assets/audio/battery/te.mp3'),
  ta: require('../../assets/audio/battery/ta.mp3'),
  kn: require('../../assets/audio/battery/kn.mp3'),
  ml: require('../../assets/audio/battery/ml.mp3'),
  mr: require('../../assets/audio/battery/mr.mp3'),
  bn: require('../../assets/audio/battery/bn.mp3'),
  gu: require('../../assets/audio/battery/gu.mp3'),
  pa: require('../../assets/audio/battery/pa.mp3'),
  ur: require('../../assets/audio/battery/ur.mp3'),
};
