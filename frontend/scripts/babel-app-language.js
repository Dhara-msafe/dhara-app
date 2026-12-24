/**
 * Points `import { Text, ... } from 'react-native'` in our own screens at
 * src/lang/components, which shows the app's words in the chosen language.
 * Packages in node_modules and src/lang itself are left alone.
 */
const path = require('path');

const NAMES = new Set(['Text', 'TextInput', 'Pressable', 'TouchableOpacity', 'Alert']);
const ROOT = path.resolve(__dirname, '..');
const TARGET = path.join(ROOT, 'src', 'lang', 'components');
const inside = (file, dir) => file.startsWith(path.join(ROOT, dir) + path.sep);

module.exports = function appLanguage({ types: t }) {
  return {
    name: 'dhara-app-language',
    visitor: {
      // On Program, so this runs before react-native-web's own import rewrite.
      Program(program, state) {
        const file = state.filename || '';
        if (!(inside(file, 'app') || inside(file, 'src')) || inside(file, path.join('src', 'lang'))) return;
        let changed = false;
        for (const node of program.get('body')) {
          if (!node.isImportDeclaration() || node.node.source.value !== 'react-native') continue;
          if (node.node.importKind === 'type') continue;
          const ours = [];
          const rest = [];
          for (const spec of node.node.specifiers) {
            const moved = t.isImportSpecifier(spec) && spec.importKind !== 'type'
              && NAMES.has(spec.imported.name || spec.imported.value);
            (moved ? ours : rest).push(spec);
          }
          if (!ours.length) continue;
          changed = true;
          let source = path.relative(path.dirname(file), TARGET).split(path.sep).join('/');
          if (!source.startsWith('.')) source = `./${source}`;
          const added = t.importDeclaration(ours, t.stringLiteral(source));
          if (rest.length) {
            node.node.specifiers = rest;
            node.insertAfter(added);
          } else {
            node.replaceWith(added);
          }
        }
        // Later steps drop unused imports by position. Without this they use the
        // old positions and can drop a used one (ScrollView on the complaints page).
        if (changed) program.scope.crawl();
      },
    },
  };
};
