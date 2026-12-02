# GameJoyPad Mobile

This directory is a migration starter from the old React Native `app/`. Open the [current interaction preview](../prototype-preview/voice-input.html) to try the gestures and layout. The earlier [GameJoyPad HTML preview](../prototype-preview/archive/gamejoypad-preview/index.html) is archived for reference.

The starter contains the TypeScript source for the joystick, Markdown WebView, recording indicator, and early audio and FunASR WebSocket clients. It also includes the existing React Native 0.73 manifest and basic Babel, TypeScript, and lint configuration.

## Native work pending

The `ios/` and `android/` projects and Metro configuration are missing. The `ios` and `android` npm scripts become usable after native project setup.

After preview approval, create the native projects, complete Metro and native module configuration, and wire microphone permissions and device-reachable WebSocket endpoints. The values in `src/config/index.ts` are examples. Verify audio capture and the FunASR Runtime WebSocket protocol on a device before treating recognition as working.
