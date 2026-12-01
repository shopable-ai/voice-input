"""Reproduce three limits of the historical design-only model; True means a gap.
Do not treat these results as production passes or use the model as runtime.
"""
from reference_model_test import Model
m=Model();m.target='pc';m.start('a');m.release('a');m.event('a',1,'A',final=True);m.start('b');m.release('b');m.event('b',1,'B',final=True); print('PROBE-01 later queued segment can dispatch first:',m.request('b')==('b','pc','B'))
m=Model();m.target='pc';m.start('a');m.release('a');m.event('a',1,'A',final=True);m.request('a');m.uncertain('a');print('PROBE-02 UNKNOWN permits retry without effect-status proof:',m.request('a')==('a','pc','A'))
m=Model();m.start('a');m.release('a');m.event('a',1,'A',final=True);m.docs['local']='manualA';m.start('b');m.release('b','up');m.event('b',1,final=True,silence=True);print('PROBE-03 suffix-only undo permits edited document:',m.docs['local']=='manual')
