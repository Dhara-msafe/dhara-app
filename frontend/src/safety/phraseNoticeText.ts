/** What the safety phrase does, in the order the person needs it. Must match phraseTrigger.ts and handsFreeListener.ts. */
export type NoticePoint = { icon: string; title: string; text: string };

export function phraseNotice(isGuest: boolean): NoticePoint[] {
  return [
    { icon: 'mic-outline', title: 'When the microphone listens',
      text: 'Only while DHARA is open on your screen and this is turned on. It stops when you close DHARA, switch to another app or lock the phone.' },
    { icon: 'cloud-outline', title: 'Who hears the sound',
      text: "Your phone's own speech service turns sound into words. If your phone can do this by itself, the sound stays on the phone. If it cannot, the phone's speech service, such as Google, may receive what is said near the phone over the internet." },
    { icon: 'document-text-outline', title: 'What DHARA does with the words',
      text: 'DHARA only compares them with your phrase. Until the phrase is heard, DHARA does not save them or send them to its servers.' },
    { icon: 'radio-button-on-outline', title: 'When it hears your phrase',
      text: isGuest
        ? 'A sound recording starts on this phone at once. You are using DHARA as a guest, so nobody is alerted. To alert trusted contacts, create an account and add them first.'
        : 'A sound recording starts on this phone and an alert goes to your trusted circle at once, without asking you again. Your location goes with the alert if you have allowed location. DHARA does not call 112 by itself.' },
    { icon: 'alert-circle-outline', title: 'It can make mistakes',
      text: 'It may miss your phrase, or react when somebody else says it. Do not depend on it alone.' },
    { icon: 'power-outline', title: 'How to turn it off',
      text: "Turn off the same switch on this page at any time. You can also take away the microphone permission in your phone's settings." },
  ];
}
