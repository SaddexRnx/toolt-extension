# Store float weights as int8 per output channel; they are unpacked to float once when the model loads.
import onnx,numpy as np
from onnx import numpy_helper as nh,helper as h
m=onnx.load('isnet.onnx');g=m.graph;print(m.opset_import[0].version,len(g.initializer),len(g.node))
new=[];keep=[]
for t in g.initializer:
  a=nh.to_array(t)
  if a.dtype==np.float32 and a.ndim==4 and a.size>1024:
    s=np.abs(a).reshape(a.shape[0],-1).max(1)/127;s[s==0]=1
    q=np.clip(np.round(a/s[:,None,None,None]),-127,127).astype(np.int8)
    keep+= [nh.from_array(q,t.name+'_q'),nh.from_array(s.astype('f4'),t.name+'_s')]
    new.append(h.make_node('DequantizeLinear',[t.name+'_q',t.name+'_s'],[t.name],axis=0))
  else: keep.append(t)
del g.initializer[:];g.initializer.extend(keep)
old=list(g.node);del g.node[:];g.node.extend(new+old)
if m.opset_import[0].version<13:m.opset_import[0].version=13
onnx.checker.check_model(m);onnx.save(m,'cutout.onnx')
