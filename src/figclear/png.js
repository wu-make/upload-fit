// PNG RGBA encoder: preserves straight RGB even at partially transparent edges.
const crcTable=Uint32Array.from({length:256},(_,value)=>{let c=value;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function chunk(type,data){
 const bytes=new Uint8Array(data.length+12),view=new DataView(bytes.buffer);view.setUint32(0,data.length);
 for(let i=0;i<4;i++)bytes[4+i]=type.charCodeAt(i);bytes.set(data,8);
 let crc=0xffffffff;for(let i=4;i<bytes.length-4;i++)crc=crcTable[(crc^bytes[i])&255]^(crc>>>8);view.setUint32(bytes.length-4,(crc^0xffffffff)>>>0);return bytes;
}
function paeth(left,up,corner){const p=left+up-corner,a=Math.abs(p-left),b=Math.abs(p-up),c=Math.abs(p-corner);return a<=b&&a<=c?left:b<=c?up:corner;}
export async function encodePng(rgba,width,height){
 const stride=width*4,rows=new Uint8Array((stride+1)*height);
 for(let y=0;y<height;y++){
  const from=y*stride,to=y*(stride+1);rows[to]=4;
  for(let x=0;x<stride;x++)rows[to+x+1]=rgba[from+x]-paeth(x>=4?rgba[from+x-4]:0,y?rgba[from+x-stride]:0,y&&x>=4?rgba[from+x-stride-4]:0);
 }
 const compressed=new Uint8Array(await new Response(new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const header=new Uint8Array(13),view=new DataView(header.buffer);view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=6;
 return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())],{type:'image/png'});
}
