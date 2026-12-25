import { getAppLang } from './store';
import { translateLabel } from './translate';

/**
 * The spoken label of something that is not one of our own components, such as
 * a <View>, <Switch> or icon, and the words on a map pin. Screens do not call this: the babel plugin
 * (scripts/babel-app-language.js) puts it around their accessibilityLabel.
 */
export function spoken<T>(label: T): T {
  return typeof label === 'string' ? (translateLabel(label, getAppLang()) as T & string) : label;
}
