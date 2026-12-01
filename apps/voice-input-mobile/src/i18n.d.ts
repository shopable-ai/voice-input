import type {Format} from './core';
export type Locale='zh'|'en'|'ja';
export type LocalePreference='system'|Locale;
export const options:readonly LocalePreference[];
export function normalizePreference(value:unknown):LocalePreference;
export function resolveLocale(preference:unknown,systemTag:unknown):Locale;
export function translate(locale:Locale,key:string):string;
export function formatLabel(locale:Locale,format:Format):string;
