# quick ortho point-splat viewer (no GL): python3 splat.py <workdir> <out.png> [res]
import numpy as np,sys
from PIL import Image
def views_img(P,C,res=420,axes=None,labels=True):
  """P (n,3) points, C (n,3) uint8 colours. 6 ortho views: +Z front,+X,-Z,-X,+Y top,-Y bottom."""
  c=(P.max(0)+P.min(0))/2;s=(P.max(0)-P.min(0)).max()*1.05
  V=[('front +Z',0,1,2,1),('right +X',2,1,0,-1),('back -Z',0,1,2,-1),('left -X',2,1,0,1),('top +Y',0,2,1,1),('bottom -Y',0,2,1,-1)]
  out=[]
  for name,a,b,dd,sg in V:
    Q=(P-c)/s;u=Q[:,a];v=Q[:,b];z=Q[:,dd]
    if name.startswith('right'):u=-Q[:,2];z=Q[:,0]
    if name.startswith('left'):u=Q[:,2];z=-Q[:,0]
    if name.startswith('back'):u=-Q[:,0];z=-Q[:,2]
    if name.startswith('top'):v=-Q[:,2];z=Q[:,1]
    if name.startswith('bottom'):v=Q[:,2];z=-Q[:,1]
    x=((u+.5)*res).astype(int);y=((.5-v)*res).astype(int);ok=(x>=0)&(x<res)&(y>=0)&(y<res)
    x,y,z,cc=x[ok],y[ok],z[ok],C[ok];o=np.argsort(z);img=np.full((res,res,3),200,np.uint8);img[y[o],x[o]]=cc[o]
    out.append(img)
  im=Image.fromarray(np.concatenate(out,1))
  if labels:
    from PIL import ImageDraw;d=ImageDraw.Draw(im)
    for i,(n,*_) in enumerate(V):d.text((i*res+5,5),n,fill=(255,0,0))
  return im
if __name__=='__main__':
  d=sys.argv[1];P=np.fromfile(d+'/pos.bin',np.float32).reshape(-1,3);U=np.fromfile(d+'/uv.bin',np.float32).reshape(-1,2);I=np.fromfile(d+'/idx.bin',np.uint32).reshape(-1,3)
  import json;m=json.load(open(d+'/meta.json'));T=np.asarray(Image.open(d+'/'+m['col']).convert('RGB'))
  sel=I[::2];cp=P[sel].mean(1);cu=U[sel].mean(1);h,w=T.shape[:2];C=T[np.clip((cu[:,1]*h).astype(int),0,h-1),np.clip((cu[:,0]*w).astype(int),0,w-1)]
  views_img(cp,C,int(sys.argv[3]) if len(sys.argv)>3 else 420).save(sys.argv[2])
