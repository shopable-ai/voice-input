import type {FinalCandidate, Journal} from '../core';
import type {Review} from './engine';

export type NativeReviewChoice = 'raw' | 'suggestion';
export type NativeReviewRow = {
  id: string;
  sequence: number;
  rawText: string;
  format: FinalCandidate['formatIntent'];
  finalRevision: number;
  /** The document revision immediately before the original APPEND. */
  documentVersion: number;
  documentGeneration: number;
  currentRevision: number;
  review: Review | null;
  choice: NativeReviewChoice | null;
  /** Verified span of this transcript in the current Markdown, including its formatting. */
  range: {start:number; end:number} | null;
  /** True when a suggestion changes the Markdown, its anchor is current, and the append queue is empty. */
  canAdopt: boolean;
};
export type NativeReviewSegment = NativeReviewRow;

export class NativeReviewStore {
  constructor(journal: Journal, renderAppend: (base: string, format: FinalCandidate['formatIntent'], raw: string) => string);
  list(documentId: string): NativeReviewRow[];
  /** Saves an engine-issued review, replacing an earlier unchosen review. */
  attach(documentId: string, id: string, review: Review): void;
  /** Use the latest review from list, or null when the segment has no review. */
  choose(documentId: string, id: string, choice: NativeReviewChoice, review: Review | null, currentRevision: number): void;
}
