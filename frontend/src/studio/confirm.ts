import { crossAlert } from '@/src/utils/crossAlert';

/** Ask before something that cannot be undone. */
export function confirm(title: string, message: string, action: string, go: () => void) {
  crossAlert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: action, style: 'destructive', onPress: go }]);
}
