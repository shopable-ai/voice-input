import type {Format} from './core';
import type {XfyunFailure} from './xfyunSocket';

export type RecoveryReason = XfyunFailure | 'timeout' | 'disconnected' | 'overloaded' | 'restarted' | 'interrupted'
 | 'expired' | 'low-storage' | 'microphone' | 'authorization' | 'route-changed' | 'no-audio'
 | 'no-speech' | 'recognition' | 'write-failed' | 'document-changed';

export type RecoveryRecording = {
 id:string;
 seq:number;
 format:Exclude<Format,'cancel'>;
 state:'recording'|'recognizing'|'ready'|'failed'|'missing';
 reason:RecoveryReason|null;
 retryBlockedBy:'authorization'|'route-changed'|null;
 audio:'saved'|'partial'|'missing';
 bytes:number;
 expiresAt:number;
 computerIntent:boolean;
};
