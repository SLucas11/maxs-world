// usage: node render.js <charsDir> <name> <outDir>   (or: node render.js --bin f.bin --col c.jpg --nrm n.jpg <outDir> <prefix>)
// writes <outDir>/<name>_views.png (turntable + weight colours + markers) and <name>_poses.png (rig test poses)
const {chromium}=require('playwright');const fs=require('fs'),path=require('path');
const a=process.argv.slice(2);let bin,col,nrm,out,name;
if(a[0]==='--bin'){bin=a[1];col=a[3];nrm=a[5];out=a[6];name=a[7]}else{const [d,n,o]=a;name=n;out=o;bin=path.join(d,n+'.bin');col=path.join(d,n+'_col1k.jpg');nrm=path.join(d,n+'_nrm1k.jpg')}
fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:1600,height:1200}});
  const files={'/bin':bin,'/col':col,'/nrm':nrm,'/render.html':path.join(__dirname,'render.html'),'/three.min.js':path.join(__dirname,'three.min.js')};
  await p.route('http://rig.local/**',r=>{const u=new URL(r.request().url()),f=files[u.pathname];if(!f||!fs.existsSync(f))return r.fulfill({status:404});r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.html')?'text/html':f.endsWith('.js')?'application/javascript':f.endsWith('.png')?'image/png':'image/jpeg'})});
  p.on('console',m=>{if(m.type()==='error')console.log('page:',m.text())});
  const modes=process.env.TILES?['custom']:['views','poses'];for(const mode of modes){
    await p.goto('http://rig.local/render.html?bin=/bin&col=/col'+(nrm&&fs.existsSync(nrm)?'&nrm=/nrm':'')+'&mode='+mode+(mode==='poses'?'&cols=6&tw=260&th=300':'')+(mode==='custom'?'&tiles='+encodeURIComponent(process.env.TILES)+'&cols='+(process.env.COLS||4)+'&tw=400&th=400':''));
    await p.waitForFunction(()=>window.done,null,{timeout:120000});const err=await p.evaluate(()=>window.err);if(err)throw new Error(err);
    const [labels,grid]=await p.evaluate(()=>[window.LABELS,window.GRID]);
    // stamp labels
    await p.evaluate(([labels,grid])=>{const c=document.getElementById('c'),d=document.createElement('canvas');d.width=c.width;d.height=c.height;const g=d.getContext('2d');g.drawImage(c,0,0);g.font='bold 15px sans-serif';
      labels.forEach((l,i)=>{const x=(i%grid[0])*grid[1],y=Math.floor(i/grid[0])*grid[2];g.fillStyle='rgba(255,255,255,.75)';g.fillRect(x+3,y+3,g.measureText(l).width+8,20);g.fillStyle='#222';g.fillText(l,x+7,y+18);g.strokeStyle='#999';g.strokeRect(x+.5,y+.5,grid[1],grid[2])});
      window.PNG=d.toDataURL('image/png')},[labels,grid]);
    const png=await p.evaluate(()=>window.PNG);const f=path.join(out,name+'_'+mode+'.png');fs.writeFileSync(f,Buffer.from(png.split(',')[1],'base64'));console.log('wrote',f)}
  await b.close()})().catch(e=>{console.error(e);process.exit(1)});
