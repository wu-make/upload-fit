// Bounded CPU resampling avoids allocating full-resolution worker canvases.
function columns(source,target){
 const left=new Int32Array(target),right=new Int32Array(target),fraction=new Float64Array(target);
 for(let x=0;x<target;x++){const at=Math.max(0,Math.min(source-1,(x+.5)*source/target-.5));left[x]=Math.floor(at);right[x]=Math.min(source-1,left[x]+1);fraction[x]=at-left[x];}
 return {left,right,fraction};
}
export function prepareInput(pixels,width,height,size,targetHeight=size,mean=.5,std=1){
 const count=size*targetHeight,out=new Float32Array(count*3),xs=columns(width,size),ys=columns(height,targetHeight);
 for(let y=0;y<targetHeight;y++)for(let x=0;x<size;x++){
  const a=(ys.left[y]*width+xs.left[x])*4,b=(ys.left[y]*width+xs.right[x])*4,c=(ys.right[y]*width+xs.left[x])*4,d=(ys.right[y]*width+xs.right[x])*4,fx=xs.fraction[x],fy=ys.fraction[y];
  for(let channel=0;channel<3;channel++){
   const composite=p=>pixels[p+channel]*pixels[p+3]/255+255-pixels[p+3];
   const top=composite(a)*(1-fx)+composite(b)*fx,bottom=composite(c)*(1-fx)+composite(d)*fx;
   out[channel*count+y*size+x]=(Math.round(top*(1-fy)+bottom*fy)/255-mean)/std;
  }
 }
 return out;
}
export function resizeSubjectAlpha(mask,mw,mh,alpha,width,height,cleanup,solidAt=.98){
 const result=new Uint8Array(alpha.length),xs=columns(mw,width),ys=columns(mh,height);let changed=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const p=y*width+x;if(!alpha[p])continue;
  const fx=xs.fraction[x],fy=ys.fraction[y],top=mask[ys.left[y]*mw+xs.left[x]]*(1-fx)+mask[ys.left[y]*mw+xs.right[x]]*fx,bottom=mask[ys.right[y]*mw+xs.left[x]]*(1-fx)+mask[ys.right[y]*mw+xs.right[x]]*fx;
  let v=Math.round(top*(1-fy)+bottom*fy)/255;v=v>solidAt?1:Math.max(0,(v-cleanup)/(1-cleanup));result[p]=Math.round(alpha[p]*v);if(result[p]!==alpha[p])changed++;
 }
 return {alpha:result,changed};
}
