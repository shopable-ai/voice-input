import {requireOptionalNativeModule} from 'expo-modules-core';
import {uuid} from '../core';
import {createNativeModelManager,type NativeBridge} from './nativeAdapter';
// Composition root: no native module, no credential access, no network fallback.
const native=requireOptionalNativeModule<NativeBridge>('VoiceTextNative');
export const nativeTextModel=native?createNativeModelManager(native,uuid):undefined;
