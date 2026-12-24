/**
 * Points `import { Text, ... } from 'react-native'` in our own screens at
 * src/lang/components, which shows the app's words in the chosen language.
 * On everything else (<View>, <Switch>, icons) it puts src/lang/spoken around
 * the accessibilityLabel, which is what a screen reader says, and around the
 * title and description of a map <Marker>.
 * Packages in node_modules and src/lang itself are left alone.
 */
const path = require('path');

const NAMES = new Set(['Text', 'TextInput', 'Pressable', 'TouchableOpacity', 'Alert']);
const SPOKEN_PROPS = new Set(['accessibilityLabel']);
const MARKER_PROPS = new Set(['accessibilityLabel', 'title', 'description']);
const ROOT = path.resolve(__dirname, '..');
const TARGET = path.join(ROOT, 'src', 'lang', 'components');
const SPOKEN = path.join(ROOT, 'src', 'lang', 'spoken');
const pathTo = (file, target) => {
  const source = path.relative(path.dirname(file), target).split(path.sep).join('/');
  return source.startsWith('.') ? source : `./${source}`;
};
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
          const added = t.importDeclaration(ours, t.stringLiteral(pathTo(file, TARGET)));
          if (rest.length) {
            node.node.specifiers = rest;
            node.insertAfter(added);
          } else {
            node.replaceWith(added);
          }
        }
        let spoken = null;
        program.traverse({
          JSXOpeningElement(element) {
            const { name, attributes } = element.node;
            if (t.isJSXIdentifier(name) && NAMES.has(name.name)) return;
            const props = t.isJSXIdentifier(name, { name: 'Marker' }) ? MARKER_PROPS : SPOKEN_PROPS;
            for (const attr of attributes) {
              if (!t.isJSXAttribute(attr) || !props.has(attr.name.name) || !attr.value) continue;
              spoken = spoken || program.scope.generateUidIdentifier('spoken');
              const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value;
              attr.value = t.jsxExpressionContainer(t.callExpression(t.cloneNode(spoken), [value]));
            }
          },
        });
        if (spoken) {
          changed = true;
          program.unshiftContainer('body', t.importDeclaration(
            [t.importSpecifier(spoken, t.identifier('spoken'))], t.stringLiteral(pathTo(file, SPOKEN)),
          ));
        }
        // Later steps drop unused imports by position. Without this they use the
        // old positions and can drop a used one (ScrollView on the complaints page).
        if (changed) program.scope.crawl();
      },
    },
  };
};
