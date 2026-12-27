// Android reports its pointing bridge on just the two Android-gated imports.
// The App root, React Native Web renderer and browser recording stay unchanged.
export const FixturePlatform = { OS: 'android', Version: 35 };
export const requireOptionalNativeModule = name => window.pointingEntry.modules[name] ?? null;
export const AudioModule = { get AudioStream() { return window.pointingEntry.CommandAudioStream; } };
export const getRecordingPermissionsAsync = async () => ({ granted: true });
