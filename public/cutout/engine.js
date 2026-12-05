import {removeConnectedColor} from './connected-color.js';
// All edits are alpha-only. Original RGB samples are never synthesized.
export function colorDistance(data, offset, color) {
  const r=data[offset]-color[0], g=data[offset+1]-color[1], b=data[offset+2]-color[2];
  return Math.sqrt(.299*r*r+.587*g*g+.114*b*b);
}
export function dominantColors(data, indices, limit=1) {
  const bins=new Map();
  for(const p of indices){const o=p*4;if(data[o+3]<16)continue;const r=data[o],g=data[o+1],b=data[o+2],key=(r>>4)*256+(g>>4)*16+(b>>4);let v=bins.get(key);if(!v){v={n:0,r:0,g:0,b:0};bins.set(key,v);}v.n++;v.r+=r;v.g+=g;v.b+=b;}
  const sorted=[...bins.values()].sort((a,b)=>b.n-a.n), result=[];
  for(const v of sorted){const c=[v.r/v.n,v.g/v.n,v.b/v.n];if(result.some(x=>colorDistance([...c,255],0,x.color)<25))continue;if(result.length&&v.n<sorted[0].n*.2)break;result.push({color:c,count:v.n});if(result.length===limit)break;}
  return result;
}
function connectedMask(candidate,width,height,seeds){
  const n=width*height,queue=new Int32Array(n),mask=new Uint8Array(n);let head=0,tail=0;
  const add=p=>{if(p>=0&&p<n&&!mask[p]&&candidate[p]){mask[p]=1;queue[tail++]=p;}};
  for(const p of seeds)add(p);
  while(head<tail){const p=queue[head++],x=p%width;if(x>0)add(p-1);if(x<width-1)add(p+1);if(p>=width)add(p-width);if(p<n-width)add(p+width);}
  return mask;
}
function soften(mask,width,height,feather){
  if(!feather)return {values:mask,scale:1};
  const n=width*height,max=Math.ceil(feather)+1,dist=new Uint8Array(n);
  for(let p=0;p<n;p++)dist[p]=mask[p]?max:0;
  for(let p=0;p<n;p++){if(!dist[p])continue;const x=p%width;let d=dist[p];if(x)d=Math.min(d,dist[p-1]+1);if(p>=width)d=Math.min(d,dist[p-width]+1);dist[p]=d;}
  for(let p=n-1;p>=0;p--){if(!dist[p])continue;const x=p%width;let d=dist[p];if(x<width-1)d=Math.min(d,dist[p+1]+1);if(p<n-width)d=Math.min(d,dist[p+width]+1);dist[p]=d;}
  for(let p=0;p<n;p++)dist[p]=Math.round(Math.min(1,dist[p]/(feather+1))*255);return {values:dist,scale:255};
}
export function removeBackground(data,alpha,width,height,options){
  if(options.mode==='connected-color')return removeConnectedColor(data,alpha,width,height,options);
  const n=width*height,tolerance=options.tolerance??24,region=options.region;let colors=[],seed=null;
  if(options.mode==='restore-region'){
    if(!region)throw new Error('请先圈选需要恢复保护的主体');
    const result=new Uint8Array(alpha);let changed=0;
    for(let p=0;p<n;p++)if(region[p]){result[p]=data[p*4+3];if(result[p]!==alpha[p])changed++;}
    return {alpha:result,changed,colors:[],algorithm:'恢复并保护主体'};
  }
  if(options.mode==='auto'){
    const edge=[];const step=Math.max(1,Math.floor((width+height)/350));
    for(let x=0;x<width;x+=step){let top=x,bottom=(height-1)*width+x;while(top<width*height&&data[top*4+3]<16)top+=width;while(bottom>=0&&data[bottom*4+3]<16)bottom-=width;if(top<width*height)edge.push(top);if(bottom>=0)edge.push(bottom);}
    for(let y=0;y<height;y+=step){let left=y*width,right=left+width-1;while(left<y*width+width&&data[left*4+3]<16)left++;while(right>=y*width&&data[right*4+3]<16)right--;if(left<y*width+width)edge.push(left);if(right>=y*width)edge.push(right);}
    const ranked=dominantColors(data,edge,3);
    if(!ranked.length)return {alpha:new Uint8Array(alpha),changed:0,colors:[]};
    colors=ranked.map(x=>x.color);
  }else if(options.mode==='smart-region'){
    if(!region)throw new Error('请先圈选处理区域');
    let count=0;for(let p=0;p<n;p++)if(region[p]&&alpha[p])count++;const indices=[],step=Math.max(1,Math.floor(count/150000));let selected=0;for(let p=0;p<n;p++)if(region[p]&&alpha[p]&&selected++%step===0)indices.push(p);
    const ranked=dominantColors(data,indices,1);if(!ranked.length)throw new Error('选区内没有可处理的像素');colors=[ranked[0].color];
  }else if(options.mode==='picker'){
    colors=[options.color];seed=options.seed;
    if(!colors[0]||colors[0].length!==3||colors[0].some(v=>!Number.isFinite(v)||v<0||v>255))throw new Error('请选择有效颜色');
  }
  let mask=new Uint8Array(n);
  for(let p=0;p<n;p++){if(region&&!region[p])continue;if(!alpha[p]){if(options.mode==='auto'||(options.mode==='picker'&&options.connected))mask[p]=1;continue;}if(options.mode==='erase-region'||colors.some(c=>colorDistance(data,p*4,c)<=tolerance))mask[p]=1;}
  if(options.mode==='auto'){
    const seeds=[];for(let x=0;x<width;x++){seeds.push(x,(height-1)*width+x);}for(let y=0;y<height;y++){seeds.push(y*width,y*width+width-1);}mask=connectedMask(mask,width,height,seeds);
  }else if(options.mode==='picker'&&options.connected){
    if(!Number.isInteger(seed)||seed<0||seed>=n)throw new Error('请在图片上点击背景取样点');
    mask=connectedMask(mask,width,height,[seed]);
  }
  const strengths=soften(mask,width,height,options.feather??0),result=new Uint8Array(alpha);let changed=0;
  for(let p=0;p<n;p++){const a=Math.round(alpha[p]*(1-strengths.values[p]/strengths.scale));if(a!==alpha[p])changed++;result[p]=a;}
  return {alpha:result,changed,colors:colors.map(c=>c.map(Math.round))};
}
export function brushSegment(data,originalAlpha,base,alpha,strengths,width,height,from,to,options){
  const radius=options.size/2,soft=Math.min(options.feather??0,radius),distance=Math.hypot(to.x-from.x,to.y-from.y),steps=Math.max(1,Math.ceil(distance/Math.max(1,radius/3)));let changed=0;
  for(let j=0;j<=steps;j++){
    const cx=from.x+(to.x-from.x)*j/steps,cy=from.y+(to.y-from.y)*j/steps;
    for(let y=Math.max(0,Math.floor(cy-radius));y<=Math.min(height-1,Math.ceil(cy+radius));y++)for(let x=Math.max(0,Math.floor(cx-radius));x<=Math.min(width-1,Math.ceil(cx+radius));x++){
      const d=Math.hypot(x+.5-cx,y+.5-cy);if(d>radius)continue;const p=y*width+x;
      if(!options.restore&&options.smart&&colorDistance(data,p*4,options.color)>options.tolerance)continue;
      const strength=soft?Math.min(1,(radius-d)/soft):1,byte=Math.round(strength*255);if(byte<=strengths[p])continue;strengths[p]=byte;
      const value=options.restore?Math.round(base[p]+(originalAlpha[p]-base[p])*byte/255):Math.round(base[p]*(1-byte/255));
      if(alpha[p]!==value)changed++;alpha[p]=value;
    }
  }return changed;
}
export function applyAlpha(original,alpha){const out=new Uint8ClampedArray(original);for(let p=0;p<alpha.length;p++)out[p*4+3]=alpha[p];return out;}
export function encodeTiff(rgba,width,height){
  const entries=12,ifdSize=2+entries*12+4,bitsOffset=8+ifdSize,pixelOffset=bitsOffset+8,total=pixelOffset+rgba.length;
  const buffer=new ArrayBuffer(total),v=new DataView(buffer),b=new Uint8Array(buffer);v.setUint16(0,0x4949,true);v.setUint16(2,42,true);v.setUint32(4,8,true);v.setUint16(8,entries,true);let p=10;
  const tag=(id,type,count,value)=>{v.setUint16(p,id,true);v.setUint16(p+2,type,true);v.setUint32(p+4,count,true);if(type===3&&count===1)v.setUint16(p+8,value,true);else v.setUint32(p+8,value,true);p+=12;};
  tag(256,4,1,width);tag(257,4,1,height);tag(258,3,4,bitsOffset);tag(259,3,1,1);tag(262,3,1,2);tag(273,4,1,pixelOffset);tag(274,3,1,1);tag(277,3,1,4);tag(278,4,1,height);tag(279,4,1,rgba.length);tag(284,3,1,1);tag(338,3,1,2);v.setUint32(p,0,true);for(let i=0;i<4;i++)v.setUint16(bitsOffset+i*2,8,true);b.set(rgba,pixelOffset);return b;
}
