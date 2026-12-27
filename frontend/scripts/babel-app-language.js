/**
 * Points `import { Text, ... } from 'react-native'` in our own screens at
 * src/lang/components, which shows the app's words in the chosen language.
 * On everything else (<View>, <Switch>, icons) it puts src/lang/spoken around
 * the accessibilityLabel, which is what a screen reader says, and around the
 * title and description of a map <Marker>.
 * `import { Ionicons } from '@expo/vector-icons'` points at src/lang/icons, whose
 * back and forward arrows turn around in right-to-left languages. For those
 * languages the web build also reads "left" and "right" in styles as the side a
 * line starts and ends on; phones already do that themselves.
 * Packages in node_modules and src/lang itself are left alone. Visitor help keeps
 * its own text: it follows the language the visitor picked, not the app's.
 */
const path = require('path');

const NAMES = new Set(['Text', 'TextInput', 'Pressable', 'TouchableOpacity', 'Alert']);
const SPOKEN_PROPS = new Set(['accessibilityLabel']);
const MARKER_PROPS = new Set(['accessibilityLabel', 'title', 'description']);
// "left: 12" becomes "start: 12", which is the right side in Urdu.
const SIDES = {
  left: 'start', right: 'end',
  marginLeft: 'marginStart', marginRight: 'marginEnd',
  paddingLeft: 'paddingStart', paddingRight: 'paddingEnd',
  borderLeftWidth: 'borderStartWidth', borderRightWidth: 'borderEndWidth',
  borderLeftColor: 'borderStartColor', borderRightColor: 'borderEndColor',
  borderTopLeftRadius: 'borderTopStartRadius', borderTopRightRadius: 'borderTopEndRadius',
  borderBottomLeftRadius: 'borderBottomStartRadius', borderBottomRightRadius: 'borderBottomEndRadius',
};
// Drawings and things placed or dragged at a measured point on the screen.
const FIXED_SIDES = [
  'src/comingSoon/BuildingAnimation.tsx', 'src/components/IssueReporterButton.tsx', 'src/guide/ScreenGuide.tsx',
].map((file) => path.normalize(file));
const ROOT = path.resolve(__dirname, '..');
const TARGET = path.join(ROOT, 'src', 'lang', 'components');
const ICONS = path.join(ROOT, 'src', 'lang', 'icons');
const SPOKEN = path.join(ROOT, 'src', 'lang', 'spoken');
const pathTo = (file, target) => {
  const source = path.relative(path.dirname(file), target).split(path.sep).join('/');
  return source.startsWith('.') ? source : `./${source}`;
};
const VISITOR = [path.join('app', 'visitor'), path.join('src', 'visitor')];
const inside = (file, dir) => file.startsWith(path.join(ROOT, dir) + path.sep);

module.exports = function appLanguage({ types: t }) {
  const isSize = (node) => t.isNumericLiteral(node) || t.isStringLiteral(node)
    || (t.isUnaryExpression(node, { operator: '-' }) && t.isNumericLiteral(node.argument));

  /** `left` in a style. A `left` from a measurement, or an inset such as hitSlop, stays where it is. */
  function turnSide(prop) {
    const { key, value, computed } = prop.node;
    const name = !computed && t.isIdentifier(key) ? key.name : null;
    if (name === 'textAlign' && t.isStringLiteral(value) && SIDES[value.value]) {
      prop.node.value = t.stringLiteral(SIDES[value.value]);
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(SIDES, name || '')) return;
    if (name === 'left' || name === 'right') {
      if (!isSize(value)) return;
      const owner = prop.findParent((p) => p.isJSXAttribute() || p.isStatement());
      if (owner && owner.isJSXAttribute() && !/style$/i.test(owner.node.name.name)) return;
    }
    prop.node.key = t.identifier(SIDES[name]);
    prop.node.shorthand = false;
  }

  return {
    name: 'dhara-app-language',
    visitor: {
      // On Program, so this runs before react-native-web's own import rewrite.
      Program(program, state) {
        const file = state.filename || '';
        if (!(inside(file, 'app') || inside(file, 'src')) || inside(file, path.join('src', 'lang'))) return;
        const ownText = VISITOR.some((dir) => inside(file, dir));
        let changed = false;
        for (const node of program.get('body')) {
          if (node.isImportDeclaration() && node.node.source.value === '@expo/vector-icons'
            && node.node.specifiers.length === 1 && t.isImportSpecifier(node.node.specifiers[0])
            && node.node.specifiers[0].imported.name === 'Ionicons') {
            node.node.source = t.stringLiteral(pathTo(file, ICONS));
            changed = true;
            continue;
          }
          if (ownText || !node.isImportDeclaration() || node.node.source.value !== 'react-native') continue;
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
        const web = state.file.opts.caller && state.file.opts.caller.platform === 'web';
        const turns = web && !FIXED_SIDES.includes(path.relative(ROOT, file));
        program.traverse({
          ObjectProperty(prop) {
            if (turns) turnSide(prop);
          },
          JSXOpeningElement(element) {
            if (ownText) return;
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
