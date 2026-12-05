// Local inference adapter. Only model assets are fetched; image pixels stay here.
import * as ort from './vendor/ort.wasm.min.mjs';
import {mainSubjectMask} from './subject-mask.js';
import {prepareInput,resizeSubjectAlpha} from './sampling.js';
ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
ort.env.wasm.numThreads=1; // Works without SharedArrayBuffer / isolation headers.
const sessions=new Map(),masks=new WeakMap(),portraitMasks=new WeakMap(),faceCache=new WeakMap();
async function loadModel(name,progress){
  const response=await fetch(new URL('./models/'+name+'.json',import.meta.url),{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('模型清单加载失败，请检查网络后重试');
  const manifest=await response.json(),buffer=new Uint8Array(manifest.size);
  let done=0,cursor=0;
  const cache=typeof caches==='undefined'?null:await caches.open('figclear-models-v2').catch(()=>null);
  async function next(){while(cursor<manifest.chunks.length){
    const chunk=manifest.chunks[cursor++],url=new URL('./models/'+chunk.hash,import.meta.url).href;
    let stored=cache?await cache.match(url):null,bytes;
    for(let attempt=0;attempt<2;attempt++){
      const r=stored??await fetch(url,{signal:AbortSignal.timeout(45000)});
      if(!r.ok)throw Error('模型下载失败（'+r.status+'），原图未改变，请重试');
      bytes=new Uint8Array(await r.arrayBuffer());
      const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
      if(digest===chunk.hash&&bytes.length===chunk.offsets[1]-chunk.offsets[0])break;
      bytes=null;stored=null;if(cache)await cache.delete(url);
    }
    if(!bytes)throw Error('模型完整性校验失败，请重试');
    buffer.set(bytes,chunk.offsets[0]);done+=bytes.length;
    progress('正在准备本地 '+name.toUpperCase()+' 模型 '+Math.round(done/manifest.size*100)+'%（约 '+Math.ceil(manifest.size/1e6)+' MB）');
    if(cache&&!stored)await cache.put(url,new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}})).catch(()=>{});
  }}
  await Promise.all(Array.from({length:3},next));
  progress('正在初始化主体识别…');
  return ort.InferenceSession.create(buffer,{executionProviders:['wasm'],graphOptimizationLevel:'all',logSeverityLevel:3});
}
function modelSession(name,progress){if(!sessions.has(name))sessions.set(name,loadModel(name,progress).catch(e=>{sessions.delete(name);throw e;}));return sessions.get(name);}
export async function detectPortrait(pixels,width,height,progress=()=>{}){
 if(faceCache.has(pixels))return faceCache.get(pixels);
 const session=await modelSession('ultraface',progress),input=new ort.Tensor('float32',prepareInput(pixels,width,height,320,240,127/255,128/255),[1,3,240,320]);
 progress('正在判断人像或物体…');const outputs=await session.run({[session.inputNames[0]]:input});
 try{
  const values=Object.values(outputs),scores=values.find(t=>t.dims.at(-1)===2)?.data,boxes=values.find(t=>t.dims.at(-1)===4)?.data;let best=null;
  if(!scores||!boxes)throw Error('人像检测结果无效');
  for(let i=0;i<scores.length/2;i++){const confidence=scores[i*2+1],x0=boxes[i*4],y0=boxes[i*4+1],x1=boxes[i*4+2],y1=boxes[i*4+3],area=(x1-x0)*(y1-y0);if(confidence>.90&&area>.006&&(!best||area>best.area))best={x:Math.max(0,Math.min(1,(x0+x1)/2)),y:Math.max(0,Math.min(1,(y0+y1)/2)),area};}
  faceCache.set(pixels,best);return best;
 }finally{input.dispose();for(const tensor of Object.values(outputs))tensor.dispose();}
}
export async function segmentPortrait(pixels,alpha,width,height,progress=()=>{},cleanup=.02,keepMain=true,face=null){
 let mask=portraitMasks.get(pixels);
 if(!mask){
  const session=await modelSession('modnet',progress),scale=Math.min(512/Math.min(width,height),1024/Math.max(width,height)),mw=Math.max(32,Math.round(width*scale/32)*32),mh=Math.max(32,Math.round(height*scale/32)*32);
  const input=new ort.Tensor('float32',prepareInput(pixels,width,height,mw,mh,.5,.5),[1,3,mh,mw]);progress('正在精细分离人像和发丝…');
  const outputs=await session.run({[session.inputNames[0]]:input});
  try{const prediction=outputs[session.outputNames[0]],data=prediction.data,bytes=new Uint8Array(data.length);let lo=1,hi=0;for(let p=0;p<data.length;p++){if(!Number.isFinite(data[p]))throw Error('人像模型结果无效');lo=Math.min(lo,data[p]);hi=Math.max(hi,data[p]);bytes[p]=Math.round(Math.max(0,Math.min(1,data[p]))*255);}if(hi-lo<.01)throw Error('未识别到可靠人像，请改用通用物体模式或圈选');mask={bytes,width:prediction.dims.at(-1),height:prediction.dims.at(-2)};portraitMasks.set(pixels,mask);}
  finally{input.dispose();for(const tensor of Object.values(outputs))tensor.dispose();}
 }
 const hint=face?Math.min(mask.height-1,Math.floor(face.y*mask.height))*mask.width+Math.min(mask.width-1,Math.floor(face.x*mask.width)):null;
 const selected=keepMain?mainSubjectMask(mask.bytes,mask.width,mask.height,hint):mask.bytes;
 return {...resizeSubjectAlpha(selected,mask.width,mask.height,alpha,width,height,cleanup),colors:[],algorithm:'人像精细抠图'};
}
export async function segmentSubject(pixels,alpha,width,height,progress=()=>{},cleanup=.08,keepMain=true,preserveThin=false){
  const session=await modelSession('isnet',progress),size=1024;
  let mask=masks.get(pixels);
  if(!mask){
  const input=prepareInput(pixels,width,height,size);
  progress('正在识别主体与背景…（可取消）');
  const tensor=new ort.Tensor('float32',input,[1,3,size,size]);
  const outputs=await session.run({[session.inputNames[0]]:tensor});tensor.dispose();
  const prediction=outputs[session.outputNames[0]],values=prediction.data;
  const mh=prediction.dims.at(-2),mw=prediction.dims.at(-1);
  let lo=Infinity,hi=-Infinity;for(const v of values){if(!Number.isFinite(v))throw Error('模型返回无效结果，原图未改变');lo=Math.min(lo,v);hi=Math.max(hi,v);}
  if(hi-lo<1e-6)throw Error('未识别到可靠主体，请使用圈选或取色器');
  const bytes=new Uint8Array(mw*mh);
  for(let p=0;p<bytes.length;p++)bytes[p]=Math.round(Math.max(0,Math.min(1,(values[p]-lo)/(hi-lo)))*255);
  mask={bytes,width:mw,height:mh};masks.set(pixels,mask);for(const tensor of Object.values(outputs))tensor.dispose();
  }else progress('正在更新边缘预览…');
  const selected=keepMain?mainSubjectMask(mask.bytes,mask.width,mask.height,null,preserveThin?128:180):mask.bytes;
  const result=resizeSubjectAlpha(selected,mask.width,mask.height,alpha,width,height,cleanup,.85);
  return {...result,colors:[],algorithm:'AI 主体识别'};
}
export async function segmentSceneWithPortrait(pixels,alpha,width,height,progress=()=>{},cleanup=.02,keepMain=true,face=null,preserveThin=false){
 const subject=await segmentSubject(pixels,alpha,width,height,progress,cleanup,keepMain,preserveThin);
 const portrait=await segmentPortrait(pixels,alpha,width,height,progress,cleanup,keepMain,face);
 const result=new Uint8Array(alpha.length);let changed=0;
 for(let p=0;p<result.length;p++){result[p]=Math.max(subject.alpha[p],portrait.alpha[p]);if(result[p]!==alpha[p])changed++;}
 return {alpha:result,changed,colors:[],algorithm:'人像与物体联合抠图'};
}
