function hsv(r,g,b){
 const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
 let h=0;if(delta){h=max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4;h=(h*60+360)%360;}
 return {h,s:max?delta/max:0,v:max};
}
function rgbDistance(r,g,b,color){return Math.sqrt(.299*(r-color[0])**2+.587*(g-color[1])**2+.114*(b-color[2])**2);}

export function connectedColorMask(data,alpha,width,height,{seed,tolerance=35,shadeAware=true,fillHoles=true}={}){
 const n=width*height;
 if(!Number.isInteger(seed)||seed<0||seed>=n)throw Error('请在图片上点选需要去除的颜色');
 if(!alpha[seed])throw Error('这里已经透明，请点选仍可见的颜色区域');
 const color=Array.from(data.slice(seed*4,seed*4+3)),target=hsv(...color),range=Math.max(0,Math.min(100,tolerance));
 const candidates=new Uint8Array(n),mask=new Uint8Array(n),queue=new Int32Array(n);
 const chromatic=shadeAware&&range>0&&target.s>=.18&&target.v>=12;
 const hueRange=range*.3,foldHueRange=range*.45,minSaturation=Math.max(.12,target.s*.55-range*.001),foldSaturation=target.v<128?Math.max(.6,target.s*.7):Math.max(.7,target.s*.9);
 for(let p=0;p<n;p++){
   if(!alpha[p])continue;
   const o=p*4,r=data[o],g=data[o+1],b=data[o+2];let matches;
   if(chromatic){const c=hsv(r,g,b),dh=Math.abs(c.h-target.h),angle=Math.min(dh,360-dh);const saturationMatches=c.s>=minSaturation||(c.v>target.v*2&&c.s>=minSaturation*.7);matches=(saturationMatches&&angle<=hueRange)||(c.s>=foldSaturation&&angle<=foldHueRange);}
   else matches=rgbDistance(r,g,b,color)<=range;
   if(matches)candidates[p]=1;
 }
 let head=0,tail=0;
 const add=p=>{if(candidates[p]&&!mask[p]){mask[p]=1;queue[tail++]=p;}};
 add(seed);
 while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=height)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx>=0&&xx<width&&(dx||dy))add(yy*width+xx);}}}
 // Stabilize a large colour area against a noisy dark pixel or warm highlight.
 // The second pass can only shrink the first component, so a shifted hue cannot
 // introduce pixels that were outside the original colour selection.
 if(chromatic&&tail>=64){
   let sx=0,sy=0;
   for(let i=0;i<tail;i++){
     const o=queue[i]*4,c=hsv(data[o],data[o+1],data[o+2]);
     const weight=c.s*Math.min(1,c.v/64),rad=c.h*Math.PI/180;
     sx+=Math.cos(rad)*weight;sy+=Math.sin(rad)*weight;
   }
   const areaHue=(Math.atan2(sy,sx)*180/Math.PI+360)%360;
   const refinedHueRange=range*.29,refinedFoldSaturation=target.v<128?Math.max(.65,target.s*.8):foldSaturation;
   candidates.fill(0);
   for(let p=0;p<n;p++){
     if(!mask[p])continue;
     const o=p*4,c=hsv(data[o],data[o+1],data[o+2]),dh=Math.abs(c.h-areaHue),angle=Math.min(dh,360-dh);
     const saturationMatches=c.s>=minSaturation||(c.v>target.v*2&&c.s>=minSaturation*.7);
     if((saturationMatches&&angle<=refinedHueRange)||(c.s>=refinedFoldSaturation&&angle<=foldHueRange))candidates[p]=1;
   }
   mask.fill(0);head=0;tail=0;candidates[seed]=1;add(seed);
   while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=height)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx>=0&&xx<width&&(dx||dy))add(yy*width+xx);}}}
 }
 // Only enclosed components of at most 128 pixels are filled. An exterior,
 // disconnected region or a hole connected to existing transparency stays out.
 if(fillHoles&&range>0&&tail){
   candidates.fill(0);
   for(let p=0;p<n;p++){
     if(mask[p]||candidates[p])continue;
     head=0;tail=0;let exterior=false;candidates[p]=1;queue[tail++]=p;
     while(head<tail){const q=queue[head++],x=q%width,y=Math.floor(q/width);if(!alpha[q]||x===0||y===0||x===width-1||y===height-1)exterior=true;
       for(let dy=-1;dy<=1;dy++){const yy=y+dy;if(yy<0||yy>=height)continue;for(let dx=-1;dx<=1;dx++){const xx=x+dx;if(xx<0||xx>=width||!(dx||dy))continue;const k=yy*width+xx;if(!mask[k]&&!candidates[k]){candidates[k]=1;queue[tail++]=k;}}}
     }
     if(!exterior&&tail<=128)for(let i=0;i<tail;i++)mask[queue[i]]=1;
   }
 }
 return {mask,color};
}

export function removeConnectedColor(data,alpha,width,height,options){
 const seeds=options.seeds??[options.seed],result=new Uint8Array(alpha),colors=[];let changed=0;
 for(const seed of seeds){
   const {mask,color}=connectedColorMask(data,alpha,width,height,{...options,seed});colors.push(color);
   for(let p=0;p<mask.length;p++)if(mask[p]&&result[p]){result[p]=0;changed++;}
 }
 return {alpha:result,changed,colors,algorithm:options.shadeAware===false?'相连颜色 · 精确色差':'相连颜色 · 明暗适配'};
}
