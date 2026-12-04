import {encodeTiff} from './engine.js';
import {encodePng} from './png.js';
const sourcePixels=new WeakMap();
export const mimeTypes={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',tiff:'image/tiff'};
export function imageToCanvas(original,alpha,width,height){const c=document.createElement('canvas');c.width=width;c.height=height;const data=new Uint8ClampedArray(original);for(let p=0;p<alpha.length;p++){data[p*4+3]=alpha[p];if(!alpha[p])data[p*4]=data[p*4+1]=data[p*4+2]=0;}sourcePixels.set(c,data);c.getContext('2d').putImageData(new ImageData(data,width,height),0,0);return c;}
async function encode(canvas,format,quality){
  if(format==='png'||format==='tiff'){const rgba=sourcePixels.get(canvas)??canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;return format==='png'?encodePng(rgba,canvas.width,canvas.height):new Blob([encodeTiff(rgba,canvas.width,canvas.height)],{type:mimeTypes.tiff});}
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('浏览器无法编码这个格式')),mimeTypes[format],quality));
  if(blob.type!==mimeTypes[format])throw new Error('此浏览器不支持导出 '+format.toUpperCase()+'，请使用 PNG');return blob;
}
function resized(source,width,height,format,background){
  const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');if(format==='jpeg'){ctx.fillStyle=background;ctx.fillRect(0,0,width,height);}ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,width,height);return c;
}
export async function generateOutput(source,{format,quality=.95,background='#ffffff',targetBytes=null,allowResize=true,onProgress=()=>{}}){
  if(!mimeTypes[format])throw new Error('无效的图片格式');
  if(targetBytes!==null&&(!Number.isFinite(targetBytes)||targetBytes<10000||targetBytes>100e6))throw new Error('请输入 0.01 至 100 MB 的目标大小');
  let w=source.width,h=source.height,canvas=format==='png'||format==='tiff'?source:resized(source,w,h,format,background);let best=null;
  const encodeAt=async q=>({blob:await encode(canvas,format,q),width:w,height:h,quality:format==='png'||format==='tiff'?null:q});
  for(let pass=0;pass<18;pass++){
    onProgress('正在优化 '+w+' × '+h+' px…');
    const high=await encodeAt(quality);if(targetBytes===null||high.blob.size<targetBytes)return {...high,resized:w!==source.width||h!==source.height};
    let low=high;
    if(format==='webp'||format==='jpeg'){
      low=await encodeAt(.75);
      if(low.blob.size<targetBytes){let lo=.75,hi=quality;best=low;for(let i=0;i<7;i++){const mid=(lo+hi)/2,r=await encodeAt(mid);if(r.blob.size<targetBytes){lo=mid;best=r;}else hi=mid;}return {...best,resized:w!==source.width||h!==source.height};}
    }
    if(!allowResize)throw new Error('保留原尺寸时无法达到目标大小。请提高目标大小、改用 WebP，或允许缩小尺寸。');
    if(w<=64&&h<=64)throw new Error('目标太小，无法在可用尺寸内完成。请提高目标大小。');
    const scale=Math.max(.25,Math.min(.9,Math.sqrt(targetBytes/low.blob.size)*.94));
    w=Math.max(1,Math.floor(w*scale));h=Math.max(1,Math.floor(h*scale));canvas=resized(source,w,h,format,background);
  }
  throw new Error('未达到目标大小，请提高目标大小后重试');
}
