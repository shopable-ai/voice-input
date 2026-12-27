// Match the on-device Mandarin recognizer's final-text rule. This only checks
// whether the transcript contains a word or number, without inferring who spoke.
export function hasDictationText(text: string): boolean {
 return /[\p{L}\p{N}]/u.test(text);
}
