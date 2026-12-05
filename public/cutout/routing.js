import {colorDistance,dominantColors} from './engine.js';
// The cheap route is restricted to nearly uniform borders (charts / flat scans).
export function hasUniformBorder(data,width,height){
  const points=[],step=Math.max(1,Math.floor((width+height)/500));
  for(let x=0;x<width;x+=step)points.push(x,(height-1)*width+x);
  for(let y=0;y<height;y+=step)points.push(y*width,y*width+width-1);
  const visible=points.filter(p=>data[p*4+3]>16),ranked=dominantColors(data,visible,1);
  if(!ranked.length)return false;
  if(visible.filter(p=>colorDistance(data,p*4,ranked[0].color)<10).length/visible.length<.96)return false;
  // A plain wall is not evidence that a photograph is a flat-colour chart.
  // Restrict this route to images predominantly made of a small exact palette.
  const bins=new Map(),stride=Math.max(1,Math.floor(width*height/16000));let count=0;
  for(let p=0;p<width*height;p+=stride){const o=p*4;if(data[o+3]<16)continue;const key=data[o]*65536+data[o+1]*256+data[o+2];bins.set(key,(bins.get(key)??0)+1);count++;}
  if(!count)return true;
  const rankedPixels=[...bins.values()].sort((a,b)=>b-a);
  return rankedPixels.slice(0,24).reduce((a,b)=>a+b,0)/count>=.98;
}
