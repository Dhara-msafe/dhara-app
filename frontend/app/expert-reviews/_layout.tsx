import { Stack } from 'expo-router';
import { SignedIn } from '@/src/expertReview/kit';
import { theme } from '@/src/theme';

export default function ExpertReviewsLayout() {
  return (
    <SignedIn>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.background } }} />
    </SignedIn>
  );
}
