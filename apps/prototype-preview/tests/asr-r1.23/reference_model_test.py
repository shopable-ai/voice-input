"""R1.23 design-only model; deterministic, no mic/network/OS effects.
Not the production implementation and not a proof of provider or OS correctness.
Run: python3 reference_model_test.py
"""
import unittest
from dataclasses import dataclass, field
from collections import defaultdict

@dataclass
class Segment:
    sid: str
    target: str
    sequence: int
    stage: str = 'CAPTURING'
    gesture: str = ''
    rev: int = -1
    text: str = ''
    final: bool = False
    silence: bool = False
    speech: bool = False
    processed: str = ''
    payload: str = ''
    ai: bool = False
    strict: bool = False
    undo_ref: str | None = None

class Model:
    def __init__(self):
        self.segments = {}; self.active = None; self.target = 'local'; self.seq = defaultdict(int)
        self.commits = defaultdict(list); self.docs = defaultdict(str); self.receipts = {}; self.undo_requests = []
    def start(self, sid, ai=False, strict=False):
        assert sid not in self.segments and self.active is None
        self.seq[self.target] += 1
        s = Segment(sid, self.target, self.seq[self.target], ai=ai, strict=strict)
        s.undo_ref = self.commits[s.target][-1][0] if self.commits[s.target] else None
        self.segments[sid] = s; self.active = sid
        return s
    def event(self, sid, rev, text='', final=False, silence=False, speech=False):
        s = self.segments.get(sid)
        if not s or s.stage not in ('CAPTURING','WAIT_FINAL') or s.final or rev <= s.rev: return
        s.rev=rev; s.text=text; s.final=final; s.speech |= speech or bool(text.strip())
        s.silence=final and silence and not s.speech and not text.strip()
        self.advance(s)
    def release(self, sid, gesture='plain', abort=False):
        s=self.segments[sid]
        if s.stage != 'CAPTURING': return
        if self.active == sid: self.active=None
        s.gesture=gesture
        if abort or (gesture=='up' and s.speech): s.stage='CANCELLED'; self.drain(s.target); return
        s.stage='WAIT_FINAL'; self.advance(s)
    def advance(self,s):
        if s.stage!='WAIT_FINAL': return
        if s.gesture=='up' and s.speech: s.stage='CANCELLED'; self.drain(s.target); return
        if not s.final: return
        if s.gesture=='up':
            if s.silence: s.stage='UNDO_READY'
            else: s.stage='CANCELLED'
        elif not s.text.strip(): s.stage='EMPTY' if s.silence else 'REVIEW'
        elif s.ai: s.stage='PROCESSING'
        else: s.processed=s.text; self.ready(s); return
        self.drain(s.target)
    def ready(self,s):
        s.payload=('# ' if s.gesture=='h1' else '')+s.processed
        s.stage='READY'; self.drain(s.target)
    def error(self,sid):
        s=self.segments[sid]
        if s.stage not in ('CAPTURING','WAIT_FINAL'): return
        if self.active==sid:self.active=None
        s.stage='REVIEW' if s.text else 'FAILED'; self.drain(s.target)
    def timeout(self,sid):
        self.error(sid)
    def ai_result(self,sid,text=None,valid=True):
        s=self.segments[sid]
        if s.stage!='PROCESSING': return
        if not valid or not text or not text.strip():
            if s.strict: s.stage='REVIEW'; self.drain(s.target); return
            text=s.text
        s.processed=text; self.ready(s)
    def drain(self,target):
        for s in sorted((x for x in self.segments.values() if x.target==target), key=lambda x:x.sequence):
            if s.stage in ('CAPTURING','WAIT_FINAL','PROCESSING'): break
            if s.stage=='UNDO_READY':
                if self.commits[target] and self.commits[target][-1][0]==s.undo_ref:
                    prev, payload=self.commits[target][-1]
                    if target=='local' and self.docs[target].endswith(payload):
                        self.docs[target]=self.docs[target][:-len(payload)]; self.commits[target].pop(); s.stage='UNDONE'; continue
                    if target!='local': self.undo_requests.append(prev)
                s.stage='CANCELLED'; continue
            if s.stage!='READY': continue
            self.commits[target].append((s.sid,s.payload))
            if target=='local': self.docs[target]+=s.payload; s.stage='LOCAL'
            else: s.stage='QUEUED'
    def request(self,sid):
        s=self.segments[sid]
        if s.stage not in ('QUEUED','UNKNOWN'): return None
        s.stage='IN_FLIGHT'; return (sid,s.target,s.payload)
    def receiver(self,request):
        sid,target,payload=request
        if sid in self.receipts:
            if self.receipts[sid]!=(target,payload): raise ValueError('ID collision')
        else: self.receipts[sid]=(target,payload)
        return (sid,target,payload)
    def uncertain(self,sid):
        s=self.segments[sid]
        if s.stage=='IN_FLIGHT':s.stage='UNKNOWN'
    def ack(self,sid,target,payload):
        s=self.segments[sid]
        if s.stage in ('IN_FLIGHT','UNKNOWN') and (target,payload)==(s.target,s.payload):s.stage='ACKED'

class Tests(unittest.TestCase):
    def setUp(self):self.m=Model()
    def finish(self,sid,text='abc',gesture='plain'):
        self.m.start(sid);self.m.release(sid,gesture);self.m.event(sid,1,text,final=True)
    def test_01_final_after_release(self):
        self.m.start('a');self.m.event('a',1,'old');self.m.release('a');self.assertEqual(self.m.docs['local'],'');self.m.event('a',2,'new',final=True);self.assertEqual(self.m.docs['local'],'new')
    def test_02_final_before_release(self):
        self.m.start('a');self.m.event('a',1,'new',final=True);self.assertEqual(self.m.docs['local'],'');self.m.release('a','h1');self.assertEqual(self.m.docs['local'],'# new')
    def test_03_revision_replacement(self):
        self.m.start('a');self.m.event('a',1,'abc');self.m.event('a',2,'abd');self.m.release('a');self.m.event('a',3,'abe',final=True);self.assertEqual(self.m.docs['local'],'abe')
    def test_04_duplicate_final(self):
        self.finish('a');self.m.event('a',2,'abc',final=True);self.assertEqual(self.m.docs['local'],'abc')
    def test_05_same_text_distinct_segments(self):
        self.finish('a');self.finish('b');self.assertEqual(self.m.docs['local'],'abcabc')
    def test_06_out_of_order_segments(self):
        self.m.start('a');self.m.release('a');self.finish('b','B');self.assertEqual(self.m.docs['local'],'');self.m.event('a',1,'A',final=True);self.assertEqual(self.m.docs['local'],'AB')
    def test_07_stale_revision(self):
        self.m.start('a');self.m.event('a',2,'new');self.m.event('a',1,'old',final=True);self.assertEqual(self.m.segments['a'].text,'new');self.assertFalse(self.m.segments['a'].final)
    def test_08_cancel_with_speech(self):
        self.finish('a');self.m.start('b');self.m.event('b',1,'x');self.m.release('b','up');self.m.event('b',2,'y',final=True);self.assertEqual(self.m.docs['local'],'abc')
    def test_09_confirmed_silence_undo(self):
        self.finish('a');self.m.start('b');self.m.release('b','up');self.m.event('b',1,final=True,silence=True);self.assertEqual(self.m.docs['local'],'')
    def test_10_empty_not_silence(self):
        self.finish('a');self.m.start('b');self.m.release('b','up');self.m.event('b',1,final=True);self.assertEqual(self.m.docs['local'],'abc')
    def test_11_failure_no_undo(self):
        self.finish('a');self.m.start('b');self.m.release('b','up');self.m.error('b');self.assertEqual(self.m.docs['local'],'abc')
    def test_12_timeout_no_send(self):
        self.m.start('a');self.m.event('a',1,'draft');self.m.release('a');self.m.timeout('a');self.m.event('a',2,'late',final=True);self.assertEqual(self.m.docs['local'],'');self.assertEqual(self.m.segments['a'].stage,'REVIEW')
    def test_13_pointer_abort_no_undo(self):
        self.finish('a');self.m.start('b');self.m.release('b','up',abort=True);self.m.event('b',1,final=True,silence=True);self.assertEqual(self.m.docs['local'],'abc')
    def test_14_speech_then_empty_final_no_undo(self):
        self.finish('a');self.m.start('b');self.m.event('b',1,speech=True);self.m.event('b',2,final=True,silence=True);self.m.release('b','up');self.assertEqual(self.m.docs['local'],'abc')
    def test_15_ai_fallback_once(self):
        self.m.start('a',ai=True);self.m.release('a');self.m.event('a',1,'raw',final=True);self.m.ai_result('a',valid=False);self.m.ai_result('a','late');self.assertEqual(self.m.docs['local'],'raw')
    def test_16_ai_strict_review(self):
        self.m.start('a',ai=True,strict=True);self.m.release('a');self.m.event('a',1,'raw',final=True);self.m.ai_result('a',valid=False);self.assertEqual(self.m.segments['a'].stage,'REVIEW');self.assertEqual(self.m.docs['local'],'')
    def test_17_ai_order(self):
        self.m.start('a',ai=True);self.m.release('a');self.m.event('a',1,'A',final=True);self.finish('b','B');self.m.ai_result('a','AA');self.assertEqual(self.m.docs['local'],'AAB')
    def test_18_target_frozen(self):
        self.m.target='pc1';self.m.start('a');self.m.release('a');self.m.target='pc2';self.m.event('a',1,'x',final=True);self.assertEqual(self.m.request('a'),('a','pc1','x'))
    def test_19_lost_ack_retry_same_id(self):
        self.m.target='pc';self.finish('a');r=self.m.request('a');self.m.receiver(r);self.m.uncertain('a');r2=self.m.request('a');self.assertEqual(r,r2);self.m.ack(*self.m.receiver(r2));self.assertEqual(len(self.m.receipts),1);self.assertEqual(self.m.segments['a'].stage,'ACKED')
    def test_20_wrong_ack_rejected(self):
        self.m.target='pc';self.finish('a');self.m.request('a');self.m.ack('a','wrong','abc');self.assertEqual(self.m.segments['a'].stage,'IN_FLIGHT')
    def test_21_id_hash_conflict(self):
        self.m.target='pc';self.finish('a');self.m.receiver(self.m.request('a'));self.assertRaises(ValueError,self.m.receiver,('a','pc','different'))
    def test_22_local_manual_edit_conflict(self):
        self.finish('a');self.m.docs['local']+='manual';self.m.start('b');self.m.release('b','up');self.m.event('b',1,final=True,silence=True);self.assertEqual(self.m.docs['local'],'abcmanual')
    def test_23_independent_target(self):
        self.m.start('a');self.m.release('a');self.m.target='pc';self.finish('b','B');self.assertEqual(self.m.segments['b'].stage,'QUEUED')
    def test_24_unknown_segment_ignored(self):
        self.finish('a');self.m.event('unknown',1,'x',final=True);self.assertEqual(self.m.docs['local'],'abc')
    def test_25_offline_keeps_payload(self):
        self.m.target='pc';self.finish('a');self.assertEqual(self.m.segments['a'].stage,'QUEUED');self.assertEqual(self.m.segments['a'].payload,'abc')
    def test_26_no_blind_remote_undo(self):
        self.m.target='pc';self.finish('a');self.m.start('b');self.m.release('b','up');self.m.event('b',1,final=True,silence=True);self.assertEqual(self.m.undo_requests,['a']);self.assertEqual(self.m.segments['a'].stage,'QUEUED')

if __name__=='__main__':unittest.main(verbosity=2)
