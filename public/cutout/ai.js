// Local inference adapter. Only model assets are fetched; image pixels stay here.
import * as ort from './vendor/ort.wasm.min.mjs';
import {mainSubjectMask} from './subject-mask.js';
import {prepareInput,resizeSubjectAlpha} from './sampling.js';
ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
ort.env.wasm.numThreads=1; // Works without SharedArrayBuffer / isolation headers.
const sessions=new Map(),masks=new WeakMap(),portraitMasks=new WeakMap(),faceCache=new WeakMap();
const modelIndex=typeof UPLOADFIT_MODEL_INDEX==='undefined'?null:UPLOADFIT_MODEL_INDEX;
const wasmPack=typeof UPLOADFIT_WASM==='undefined'?null:UPLOADFIT_WASM;
const publicSite=new URL(import.meta.url).hostname==='wu-make.github.io';
const repository='https://raw.githubusercontent.com/wu-make/upload-fit/ad7a6b13fdfa0ff082620b52523a041c0262443c/public/cutout/';
async function sha256(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
// A slow connection to Pages can dominate a cold point selection. Only fetch
// immutable project assets here. The caller checks the decoded SHA-256 before
// using or caching any bytes. Self-hosted deployments stay entirely local.
const pointMirror = 'https://fastly.jsdelivr.net/gh/wu-make/upload-fit@c39321f/public/cutout/';
let pointMode = false;
export function configureSelection() {
  if (pointMode) return;
  pointMode = true;
  if (self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined")
    ort.env.wasm.numThreads = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
}

async function pointAsset(path, compressed, fallback) {
  if (!publicSite || !pointMode) return fallback();
  const backup = pointMirror.replace('fastly.', 'cdn.');
  // A mobile connection may queue some requests behind the first six. Give
  // slow transfers a chance to finish instead of discarding partial data.
  if (navigator.connection?.saveData) {
    try { return await fetchBytes(pointMirror + path, compressed, {timeout: 12000}); }
    catch { return fallback(); }
  }
  const primary = new AbortController(), secondary = new AbortController();
  let timer, startBackup;
  const waiting = new Promise(resolve => { startBackup = resolve; });
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(startBackup, 2400);
  }
  watch();
  try {
    const first = fetchBytes(pointMirror + path, compressed, {
      timeout: 15000, controller: primary, onChunk: watch,
    });
    first.catch(startBackup);
    const second = waiting.then(() => fetchBytes(backup + path, compressed, {
      timeout: 12500, controller: secondary,
    }));
    return await Promise.any([first, second]);
  } catch {
    return fallback();
  } finally {
    clearTimeout(timer);
    primary.abort();
    secondary.abort();
  }
}

async function fetchBytes(path,compressed,{timeout=45000,range,controller=new AbortController(),onChunk}={}){
  let timer;
  function watch(){
    clearTimeout(timer);
    timer=setTimeout(()=>controller.abort(),timeout);
  }
  watch();
  try{
    const res=await fetch(new URL(path,import.meta.url),{signal:controller.signal,referrerPolicy:'no-referrer',credentials:'omit',headers:range?{Range:range}:undefined});
    if(!res.ok)throw Error('模型资源下载失败（'+res.status+'），请重试。');
    if(range&&res.status!==206){controller.abort();throw Error('模型源未提供分段读取');}
    const reader=res.body.getReader(), parts=[];
    while(true){
      watch();
      const {done,value}=await reader.read();
      if(done)break;
      parts.push(value);
      onChunk?.();
    }
    clearTimeout(timer);
    const packet=new Blob(parts);
    if(compressed && typeof DecompressionStream==='undefined'){
      const {gunzipSync}=await import('fflate');
      return gunzipSync(new Uint8Array(await packet.arrayBuffer()));
    }
    const bytes=compressed?await new Response(packet.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await packet.arrayBuffer();
    return new Uint8Array(bytes);
  }finally{clearTimeout(timer);}
}
let wasmReady;
function prepareWasm(){
  if(!wasmPack||typeof DecompressionStream==='undefined')return Promise.resolve();
  if(!wasmReady)wasmReady=(async()=>{
    const local='./packed/'+wasmPack.packed;
    const sources=[local];
    if(publicSite)sources.push(repository+'vendor/ort-'+wasmPack.hash.slice(0,16)+'.bin');
    sources.push(local,'./vendor/ort-wasm-simd-threaded.wasm');
    for(const [index,url] of sources.entries()){
      try{
        const compressed=!url.endsWith('.wasm');
        const direct=()=>fetchBytes(url,compressed,{timeout:index===0?18000:45000});
        const binary=index===0
          ? await pointAsset('vendor/ort-'+wasmPack.hash.slice(0,16)+'.bin',true,direct)
          : await direct();
        if(await sha256(binary)!==wasmPack.hash)throw Error('运行库校验失败，请重试。');
        ort.env.wasm.wasmBinary=binary;
        return;
      }catch{
        if(index===sources.length-1)throw Error('运行库下载中断，请在网络稳定后重试。');
        await new Promise(resolve=>setTimeout(resolve,1000*(index+1)));
      }
    }
  })().catch(e=>{wasmReady=undefined;throw e;});
  return wasmReady;
}
async function loadModel(name,progress){
  const manifest=modelIndex?.[name]??await (await fetch(new URL('./models/'+name+'.json',import.meta.url))).json();
  const buffer=new Uint8Array(manifest.size);
  const cache=typeof caches==='undefined'?null:await caches.open('figclear-models-v2').catch(()=>null);
  let cursor=0,done=0;
  const external=publicSite && manifest.chunks.length>1;
  const compact=manifest.encoding==='gzip';
  async function download(source,chunk){
    if(compact){
      const path='compact/'+chunk.packed;
      const url=source==='repository'
        ? 'https://raw.githubusercontent.com/wu-make/upload-fit/main/public/cutout/'+path
        : './'+path;
      const direct=()=>fetchBytes(url,true,{timeout:source==='repository'?25000:45000});
      return source==='mirror' ? pointAsset(path,true,direct) : direct();
    }
    const path='./models/'+chunk.hash;
    if(source==='repository')return fetchBytes(repository+'models/'+chunk.hash,false,{timeout:25000});
    if(source==='upstream'){
      if(name==='isnet')return fetchBytes(manifest.source+chunk.hash,false,{timeout:25000});
      const [start,end]=chunk.offsets;
      return fetchBytes(manifest.source,false,{timeout:25000,range:'bytes='+start+'-'+(end-1)});
    }
    if(source==='original'||!chunk.packed||typeof DecompressionStream==='undefined')return fetchBytes(path,false);
    if(source==='mirror')return pointAsset('models/'+chunk.hash,false,()=>download('site',chunk));
    const packed=await fetchBytes('./packed/'+chunk.packed,true,{timeout:30000});
    const mid=Math.ceil(packed.length/2),bytes=new Uint8Array(packed.length);
    for(let i=0;i<mid;i++){
      bytes[2*i]=packed[i];
      if(i+mid<packed.length)bytes[2*i+1]=packed[mid+i];
    }
    return bytes;
  }
  async function valid(bytes,chunk){
    return bytes && bytes.length===chunk.offsets[1]-chunk.offsets[0] && await sha256(bytes)===chunk.hash;
  }
  function save(chunk,bytes){
    buffer.set(bytes,chunk.offsets[0]);done+=bytes.length;
    progress('正在准备 '+name.toUpperCase()+' 模型 '+Math.round(done/manifest.size*100)+'%');
  }
  async function load(chunk,source){
    const url=new URL('./models/'+chunk.hash,import.meta.url).href;
    const bytes=await download(source,chunk);
    if(!await valid(bytes,chunk))throw Error('模型分块校验失败，请重试。');
    save(chunk,bytes);
    await cache?.put(url,new Response(bytes)).catch(()=>{});
  }
  async function weights(){
    const pending=[];
    async function inspect(){
      while(cursor<manifest.chunks.length){
        const chunk=manifest.chunks[cursor++],url=new URL('./models/'+chunk.hash,import.meta.url).href;
        const cached=await cache?.match(url).catch(()=>null);
        const bytes=await cached?.arrayBuffer().then(b=>new Uint8Array(b)).catch(()=>null);
        if(await valid(bytes,chunk))save(chunk,bytes);
        else pending.push(chunk);
      }
    }
    await Promise.all(Array.from({length:4},inspect));
    pending.sort((a,b)=>a.offsets[0]-b.offsets[0]);
    async function lane(source){
      while(pending.length){
        const chunk=pending.shift();
        try{await load(chunk,source);}
        catch{
          // Release this connection. Other origins can take the unfinished chunk.
          pending.push(chunk);
          return;
        }
      }
    }
    const publicSources=compact
      ? ['site','repository','site','repository','site','repository']
      : ['upstream','repository','site','site'];
    // The raw GitHub source remains a recovery route for point models.
    const pointModel=name==='encoder'||name==='decoder';
    const mirror=publicSite&&pointMode&&(pointModel||name==='ultraface');
    const lanes=external&&!pointModel?publicSources:Array(Math.min(6,pending.length)).fill(mirror?'mirror':'site');
    await Promise.all(lanes.map(lane));
    // A network change can reset every in-flight fetch together. Keep successes,
    // wait for connectivity to settle, then retry only outstanding chunks.
    const recovery=['site'];
    if(external)recovery.push('repository');
    if(!compact){
      if(external)recovery.push('upstream');
      recovery.push('original');
    }
    for(let pass=0;pending.length && pass<2;pass++){
      progress('连接中断，正在续传 '+name.toUpperCase()+' 剩余 '+pending.length+' 个分块…');
      await new Promise(resolve=>setTimeout(resolve,1000*(pass+1)));
      for(const source of recovery){
        if(!pending.length)break;
        await lane(source);
      }
    }
    if(pending.length)throw Error('模型下载中断。请在网络稳定后再试，已校验的分块会保留。');
  }
  await Promise.all([prepareWasm(),weights()]);
  progress('正在初始化主体识别…');
  return ort.InferenceSession.create(buffer,{executionProviders:['wasm'],graphOptimizationLevel:'all',logSeverityLevel:3});
}
export function modelSession(name,progress){if(!sessions.has(name))sessions.set(name,loadModel(name,progress).catch(e=>{sessions.delete(name);throw e;}));return sessions.get(name);}
export async function detectFaces(pixels,width,height,progress=()=>{}){
 if(faceCache.has(pixels))return faceCache.get(pixels);
 const session=await modelSession('ultraface',progress),input=new ort.Tensor('float32',prepareInput(pixels,width,height,320,240,127/255,128/255),[1,3,240,320]);
 progress('正在判断人像或物体…');const outputs=await session.run({[session.inputNames[0]]:input});
 try{
  const values=Object.values(outputs),scores=values.find(t=>t.dims.at(-1)===2)?.data,boxes=values.find(t=>t.dims.at(-1)===4)?.data;
  if(!scores||!boxes)throw Error('人像检测结果无效');
  const faces=[];
  for(let i=0;i<scores.length/2;i++){
    if(scores[i*2+1]<=.90)continue;
    const [x0,y0,x1,y1]=boxes.subarray(i*4,i*4+4);
    const w=x1-x0,h=y1-y0;
    if(w*h<.002 || w<=0 || h<=0)continue;
    faces.push({x:Math.max(0,Math.min(1,(x0+x1)/2)),y:Math.max(0,Math.min(1,(y0+y1)/2)),w,h,area:w*h});
  }
  faces.sort((a,b)=>b.area-a.area);
  const distinct=[];
  for(const f of faces){
    if(!distinct.some(a=>Math.abs(f.x-a.x)<a.w*.5 && Math.abs(f.y-a.y)<a.h*.5))distinct.push(f);
  }
  faceCache.set(pixels,distinct);return distinct;
 }finally{input.dispose();for(const tensor of Object.values(outputs))tensor.dispose();}
}
export async function detectPortrait(pixels,width,height,progress=()=>{}){
  const [first]=await detectFaces(pixels,width,height,progress);
  return first?.area>.006?first:null;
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
