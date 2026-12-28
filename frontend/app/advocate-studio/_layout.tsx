import { Stack } from 'expo-router';
import { AdvocateOnly } from '@/src/studio/ui';
import { theme } from '@/src/theme';

/** Every Advocate Studio screen sits behind the same gate: the feature is in
 *  this build, and the signed-in person has an advocate profile. */
export default function AdvocateStudioLayout() {
  return (
    <AdvocateOnly>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background } }} />
    </AdvocateOnly>
  );
}
