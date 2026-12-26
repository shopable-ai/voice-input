import {requireOptionalNativeModule} from 'expo-modules-core';
import type {XfyunBridge} from './xfyunSocket';

export const xfyunNative=requireOptionalNativeModule<XfyunBridge>('VoiceXfyunNative');
