import { Redirect } from 'expo-router';

/** The old web chat (/web) was replaced by the app itself. Old links open Ask. */
export default function OldWebChat() {
  return <Redirect href="/(tabs)" />;
}
