import { Stack } from 'expo-router';
import { theme } from '@/src/theme';
import { ScreenHeader } from '@/src/components/dhara/ScreenHeader';

export default function VisitorLayout() {
  return (
    // Each screen sets its own title, in the visitor's language.
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.primary },
        headerTintColor: '#fff',
        headerTitleStyle: { fontFamily: 'InterBold'},
        headerBackTitle: 'Back',
        // Redesign v3: the same navy header as the rest of the app (back,
        // title, SOS 112) instead of the platform's default bar.
        header: ({ options }) => <ScreenHeader title={typeof options.title === 'string' ? options.title : 'Visitor help'} />,
      }}
    />
  );
}
