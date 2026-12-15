import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
// Bake the full source once, offline. Only the small RGBA impostor ships.
import { _electron } from '@playwright/test'
import {build} from 'vite'
import {mkdtemp,cp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=await mkdtemp(join(tmpdir(),'fir-bake-'))
let app
const server=createServer((_req,res)=>{res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','model/gltf-binary');createReadStream('scripts/.cache/fir-tree/fir-source.glb').pipe(res)})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url='http://127.0.0.1:'+server.address().port+'/source.glb'
try {
 await cp('electron',join(dir,'electron'),{recursive:true});await cp('package.json',join(dir,'package.json'));await mkdir(join(dir,'profile'))
 await build({logLevel:'error',build:{outDir:join(dir,'dist')},plugins:[{name:'fir-bake',enforce:'pre',transform(code,id){if(id.endsWith('/main.tsx'))return `import * as THREE from 'three';import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';window.THREE=THREE;window.GLTFLoader=GLTFLoader;`}}]})
 app=await _electron.launch({args:[dir],env:{...process.env,SPINROAD_USER_DATA:join(dir,'profile'),VITE_DEV_SERVER_URL:''}})
 const p=await app.firstWindow();p.on('pageerror',console.error)
 await p.waitForFunction(()=>window.THREE&&window.GLTFLoader)

 const result=await p.evaluate(async url=>{
  const THREE=window.THREE
  const {scene}=await new window.GLTFLoader().loadAsync(url)
  const box=new THREE.Box3().setFromObject(scene),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3())
  scene.traverse(o=>{if(o.isMesh){o.material.alphaToCoverage=true}})
  scene.position.x-=center.x;scene.position.z-=center.z;scene.position.y-=box.min.y
  const canvas=document.createElement('canvas'),out=document.createElement('canvas');canvas.width=canvas.height=1024;out.width=1024;out.height=1024
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});renderer.setSize(1024,2048,false);renderer.setClearColor(0,0)
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping
  const world=new THREE.Scene();world.add(scene,new THREE.HemisphereLight(0xc9dceb,0x6a6648,2.1));const sun=new THREE.DirectionalLight(0xffefd5,2.3);sun.position.set(-5,12,8);world.add(sun)
  const radius=Math.max(size.x,size.z)*.65,height=size.y*1.04
  const camera=new THREE.OrthographicCamera(-radius,radius,height/2,-height/2,.1,100)
  const ctx=out.getContext('2d');ctx.imageSmoothingQuality='high'
  for(let i=0;i<8;i++){const angle=i*Math.PI/4;camera.position.set(Math.sin(angle)*30,height*.5,Math.cos(angle)*30);camera.lookAt(0,height*.5,0);renderer.render(world,camera);ctx.drawImage(canvas,(i%4)*256,Math.floor(i/4)*512,256,512)}
  // A conservative envelope across every view avoids shading large empty
  // rectangles. Adjacent bands overlap, leaving room for filtering and wind.
  const pixels=ctx.getImageData(0,0,1024,1024).data,outline=[]
  for(let row=0;row<=8;row++){
   let extent=0
   for(let frame=0;frame<8;frame++)for(let y=Math.max(0,row*64-64);y<Math.min(512,row*64+64);y++)for(let x=0;x<256;x++){
    if(pixels[(((Math.floor(frame/4)*512+y)*1024+(frame%4)*256+x)*4)+3]>30)extent=Math.max(extent,Math.abs((x+.5)/256-.5)*2)
   }
   outline.push(Math.min(1,extent+0.065))
  }
  renderer.dispose()
  return {png:out.toDataURL('image/png').split(',')[1],dimensions:[radius*2,height],outline,triangles:renderer.info.render.triangles}
 },url)
 await mkdir('src/world/assets',{recursive:true})
 await writeFile('src/world/assets/fir-views.png',Buffer.from(result.png,'base64'))
 await writeFile('src/world/assets/fir-views.json',JSON.stringify({dimensions:result.dimensions,outline:result.outline,views:8,source:'Poly Haven Fir Tree 01 B',sourceTriangles:result.triangles},null,2)+'\n')
 console.log('Baked',result.dimensions,result.triangles)
}finally{server.close();await app?.close();await rm(dir,{recursive:true,force:true})}
