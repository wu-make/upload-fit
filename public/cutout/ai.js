// Local inference adapter. Only model assets are fetched; image pixels stay here.
import * as ort from './vendor/ort.wasm.min.mjs';
import {mainSubjectMask} from './subject-mask.js';
import {prepareInput,resizeSubjectAlpha} from './sampling.js';
ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
ort.env.wasm.numThreads=1; // Works without SharedArrayBuffer / isolation headers.
const sessions=new Map(),masks=new WeakMap(),portraitMasks=new WeakMap(),faceCache=new WeakMap();
const modelIndex=typeof UPLOADFIT_MODEL_INDEX==='undefined'?null:UPLOADFIT_MODEL_INDEX;
const wasmPack=typeof UPLOADFIT_WASM==='undefined'?null:UPLOADFIT_WASM;
async function sha256(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
async function fetchBytes(path,compressed){
  const res=await fetch(new URL(path,import.meta.url),{signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error('模型资源下载失败（'+res.status+'），请重试。');
  if(!compressed)return new Uint8Array(await res.arrayBuffer());
  return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
let wasmReady;
function prepareWasm(){
  if(!wasmPack||typeof DecompressionStream==='undefined')return Promise.resolve();
  if(!wasmReady)wasmReady=(async()=>{
    let binary;
    try{binary=await fetchBytes('./packed/'+wasmPack.packed,true);}
    catch{binary=await fetchBytes('./vendor/ort-wasm-simd-threaded.wasm',false);}
    if(await sha256(binary)!==wasmPack.hash)throw Error('运行库校验失败，请重试。');
    ort.env.wasm.wasmBinary=binary;
  })().catch(e=>{wasmReady=undefined;throw e;});
  return wasmReady;
}
function unshuffle(packed){
  const mid=Math.ceil(packed.length/2), bytes=new Uint8Array(packed.length);
  for(let i=0;i<mid;i++){
    bytes[2*i]=packed[i];
    if(i+mid<packed.length)bytes[2*i+1]=packed[mid+i];
  }
  return bytes;
}
async function streamModel(manifest,accept){
  const controller=new AbortController();
  let timer;
  const resetTimeout=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(),45000);
  };
  resetTimeout();
  try{
    const response=await fetch(new URL('./packed/'+manifest.bundle,import.meta.url),{signal:controller.signal});
    if(!response.ok||!response.body)throw Error('无法读取连续模型文件');
    const reader=response.body.getReader();
    let frame=new Uint8Array(0);
    for(const chunk of manifest.chunks){
      const packet=new Uint8Array(chunk.packedSize);
      let used=0;
      while(used<packet.length){
        if(!frame.length){
          resetTimeout();
          const result=await reader.read();
          if(result.done)throw Error('模型文件传输不完整');
          frame=result.value;
        }
        const count=Math.min(frame.length,packet.length-used);
        packet.set(frame.subarray(0,count),used);
        used+=count;
        frame=frame.subarray(count);
      }
      const decoded=new Blob([packet]).stream().pipeThrough(new DecompressionStream('gzip'));
      await accept(chunk,unshuffle(new Uint8Array(await new Response(decoded).arrayBuffer())));
    }
  }finally{
    clearTimeout(timer);
    controller.abort();
  }
}
async function loadModel(name,progress){
  const manifest=modelIndex?.[name]??await (await fetch(new URL('./models/'+name+'.json',import.meta.url))).json();
  const buffer=new Uint8Array(manifest.size);
  const cache=typeof caches==='undefined'?null:await caches.open('figclear-models-v2').catch(()=>null);
  let cursor=0,done=0;
  const accepted=new Set();
  function record(chunk,bytes){
    buffer.set(bytes,chunk.offsets[0]);accepted.add(chunk);done+=bytes.length;
    progress('正在准备 '+name.toUpperCase()+' 模型 '+Math.round(done/manifest.size*100)+'%');
  }
  const cacheURL=chunk=>new URL('./models/'+chunk.hash,import.meta.url).href;
  async function valid(chunk,bytes){
    return bytes.length===chunk.offsets[1]-chunk.offsets[0] && await sha256(bytes)===chunk.hash;
  }
  async function next(){
    while(cursor<manifest.chunks.length){
      const chunk=manifest.chunks[cursor++],path='./models/'+chunk.hash,url=new URL(path,import.meta.url).href;
      if(accepted.has(chunk))continue;
      const stored=await cache?.match(url).catch(()=>null);
      let bytes=stored?new Uint8Array(await stored.arrayBuffer()):null;
      for(let attempt=0;attempt<3;attempt++){
        try{if(!bytes){
          if(chunk.packed && typeof DecompressionStream!=='undefined' && attempt<2){
            const packed=await fetchBytes('./packed/'+chunk.packed,true);
            bytes=unshuffle(packed);
          }else bytes=await fetchBytes(path,false);
        }}catch(error){if(attempt===2)throw error;bytes=null;continue;}
        if(await valid(chunk,bytes))break;
        bytes=null;await cache?.delete(url);
      }
      if(!bytes)throw Error('模型校验失败，请重试。');
      record(chunk,bytes);
      if(cache && !stored)await cache.put(url,new Response(bytes)).catch(()=>{});
    }
  }
  async function weights(){
    if(manifest.bundle && typeof DecompressionStream!=='undefined'){
      const keys=new Set((await cache?.keys().catch(()=>[])??[]).map(key=>key.url));
      if(!manifest.chunks.some(chunk=>keys.has(cacheURL(chunk)))){
        try{
          await streamModel(manifest,async(chunk,bytes)=>{
            if(!await valid(chunk,bytes))throw Error('模型分块校验失败');
            record(chunk,bytes);
            await cache?.put(cacheURL(chunk),new Response(bytes)).catch(()=>{});
          });
          return;
        }catch{ /* Resume at the first unverified chunk using the individual files. */ }
      }
    }
    await Promise.all(Array.from({length:Math.min(8,manifest.chunks.length)},next));
  }
  await Promise.all([prepareWasm(),weights()]);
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
