import {requireOptionalNativeModule} from 'expo-modules-core';
import {AccessibilityInfo,findNodeHandle} from 'react-native';
import {uuid} from '../core';
import {createNativeModelManager,type NativeBridge} from './nativeAdapter';
// Composition root: no native module, no credential access, no network fallback.
const native=requireOptionalNativeModule<NativeBridge&{focusControl?:(reactTag:number)=>void}>('VoiceTextNative');
export const nativeTextModel=native?createNativeModelManager(native,uuid):undefined;

export function focusRefinementControl(node:Parameters<typeof AccessibilityInfo.sendAccessibilityEvent>[0]){
 if(native?.focusControl){
  const tag=findNodeHandle(node);
  if(typeof tag==='number')native.focusControl(tag);
 }else AccessibilityInfo.sendAccessibilityEvent(node,'focus');
}
