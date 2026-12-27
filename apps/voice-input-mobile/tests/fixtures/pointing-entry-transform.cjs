// Keep Metro's real module path for relative imports in an optional baseline.
const {readFileSync} = require('node:fs');
const {resolve, relative} = require('node:path');
const babel = require(process.env.POINTING_ENTRY_BABEL);
const app = resolve(__dirname, '../..');
const overlay = JSON.parse(process.env.POINTING_ENTRY_OVERLAY || '{}');
module.exports = {...babel, transform(input) {
  const name = relative(app, resolve(process.cwd(), input.filename));
  let src = Object.hasOwn(overlay, name) ? readFileSync(overlay[name], 'utf8') : input.src;
  const fixture = '../tests/fixtures/pointing-entry-platform';
  if (['src/useReceiverConnection.ts', 'src/PointingSetup.tsx'].includes(name)) {
    // Metro inlines Platform.OS for direct React Native imports before resolving them.
    src = "import {FixturePlatform} from '" + fixture + "';\n" +
      src.replace(/\bPlatform\.(OS|Version)\b/g, 'FixturePlatform.$1');
  }
  if (['src/useReceiverConnection.ts', 'src/offlineMandarin.ts'].includes(name)) {
    src = src.replace(/(['"])expo-modules-core\1/g, JSON.stringify(fixture));
  }
  if (name === 'src/pointingCommand.ts') src = src.replace(/(['"])expo-audio\1/g, JSON.stringify(fixture));
  return babel.transform({...input, src});
}};
