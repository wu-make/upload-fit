// A slow connection to Pages can dominate a cold point selection. Only fetch
// immutable project assets here. The caller checks the decoded SHA-256 before
// using or caching any bytes. Self-hosted deployments stay entirely local.
const pointMirror = 'https://fastly.jsdelivr.net/gh/wu-make/upload-fit@c39321f/public/cutout/';
export async function fromMirrors(path, compressed) {
  const backup = pointMirror.replace('fastly.', 'cdn.');
  // A mobile connection may queue some requests behind the first six. Give
  // slow transfers a chance to finish instead of discarding partial data.
  if (navigator.connection?.saveData) {
    return fetchBytes(pointMirror + path, compressed, {timeout: 12000});
  }
  const primary = new AbortController(), secondary = new AbortController();
  let timer, startBackup;
  const waiting = new Promise(resolve => { startBackup = resolve; });
  function watch() {
    clearTimeout(timer);
    timer = setTimeout(startBackup, 3500);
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
  } finally {
    clearTimeout(timer);
    primary.abort();
    secondary.abort();
  }
}

export async function fetchBytes(path,compressed,{timeout=45000,range,controller=new AbortController(),onChunk}={}){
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
    if(compressed && typeof PRIME_WORKER === "undefined" && typeof DecompressionStream==='undefined'){
      const {gunzipSync}=await import('fflate');
      return gunzipSync(new Uint8Array(await packet.arrayBuffer()));
    }
    const bytes=compressed?await new Response(packet.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await packet.arrayBuffer();
    return new Uint8Array(bytes);
  }finally{clearTimeout(timer);}
}
