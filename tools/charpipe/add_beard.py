# bake a 'beard' bone (child of head, hinged under the jaw) into max2.bin: the long chin fur that was blended head/chest now follows the head
import json,struct,numpy as np,sys
from PIL import Image
src,dst=sys.argv[1],sys.argv[2]
b=open(src,'rb').read();hl=struct.unpack('<I',b[4:8])[0];h=json.loads(b[8:8+hl]);o=8+hl;nv,ni=h['nv'],h['ni']
arrs=[]
def take(dt,n):
    global o;a=np.frombuffer(b,dt,n,o).copy();o+=n*np.dtype(dt).itemsize;o=(o+3)&~3;arrs.append(a);return a
P=take('<f4',nv*3).reshape(-1,3);N=take('i1',nv*3);UV=take('<u2',nv*2).reshape(-1,2);I=take('<u2',ni);SI=take('u1',nv*4).reshape(-1,4);SW=take('u1',nv*4).reshape(-1,4)
assert 'beard' not in h['bones']
im=np.asarray(Image.open('pbr/max2/col1024.jpg').convert('RGB')).astype(int);H_,W_=im.shape[:2]
uv=UV/65535;C=im[(uv[:,1]*(H_-1)).astype(int),(uv[:,0]*(W_-1)).astype(int)]
red=(C[:,0]-C[:,1]>60)
def ss(a,c,x):t=np.clip((x-a)/(c-a),0,1);return t*t*(3-2*t)
x,y,z=P[:,0],P[:,1],P[:,2]
f=ss(.333,.356,y)*ss(.045,.085,z)*(1-ss(.405,.432,y))*(1-ss(.13,.16,np.abs(x)))
# don't take the jumper collar: fade out red texels (dilate a little via neighbours through faces)
r=red.astype(float);tri=I.reshape(-1,3)
for _ in range(2):
  acc=np.zeros(nv);cnt=np.zeros(nv)
  for k in range(3):np.add.at(acc,tri[:,k],r[tri].max(1));np.add.at(cnt,tri[:,k],1)
  r=np.maximum(r,acc/np.maximum(cnt,1)*.6)
f*=1-np.clip(r,0,1)
bi=len(h['bones']);hi=h['bones'].index('head');n=0
W=SW.astype(float)/255
for i in np.nonzero(f>.02)[0]:
  w=W[i].copy();idx=SI[i].copy();fi=f[i]
  # scale existing weights by (1-f), add beard f
  w*=1-fi
  slot=np.argmin(w) if (w==0).sum()==0 else np.nonzero(w==0)[0][0]
  if w[slot]>0: # merge smallest into the largest remaining
    j=np.argmax(np.where(np.arange(4)==slot,-1,w));w[j]+=w[slot]
  idx[slot]=bi;w[slot]=fi
  q=np.round(w/w.sum()*255).astype(int);q[np.argmax(q)]+=255-q.sum()
  SW[i]=q;SI[i]=idx;n+=1
h['bones'].append('beard');h['parent'].append('head');h['joint'].append([0.0,.405,.115])
print('beard verts',n,'full',(f>.9).sum())
hj=json.dumps(h,separators=(',',':')).encode()
out=bytearray(struct.pack('<II',0x3258414d,len(hj)))+hj
def pad():
  while len(out)%4:out.append(0)
pad()
for a in [P,N,UV,I,SI,SW]:out+=a.tobytes();pad()
open(dst,'wb').write(out)
