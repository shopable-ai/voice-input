// Used only by the isolated Expo Web acceptance export.
const path = require('node:path');
const {FileStore} = require('metro-cache');
const config = require('../../metro.config.js');
config.cacheStores = [new FileStore({root: process.env.POINTING_ENTRY_CACHE})];
process.env.POINTING_ENTRY_BABEL = config.transformer.babelTransformerPath;
config.transformer.babelTransformerPath = path.join(__dirname, 'pointing-entry-transform.cjs');
module.exports = config;
