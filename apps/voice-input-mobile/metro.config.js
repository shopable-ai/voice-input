const {getDefaultConfig}=require('expo/metro-config');
const path=require('node:path');
const config=getDefaultConfig(__dirname);
// Only the extracted pure business core, never the historical mobile UI.
config.watchFolders=[...new Set([...(config.watchFolders||[]),path.resolve(__dirname,'../../packages/voice-input-core')])];
config.resolver.assetExts.push('wasm');
module.exports=config;
