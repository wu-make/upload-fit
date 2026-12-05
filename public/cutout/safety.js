// These checks reject specific destructive failure modes, not semantic quality.
export function hasTransparentBorder(pixels,width,height){
 for(let x=0;x<width;x++)if(pixels[x*4+3]>16||pixels[((height-1)*width+x)*4+3]>16)return false;
 for(let y=0;y<height;y++)if(pixels[y*width*4+3]>16||pixels[(y*width+width-1)*4+3]>16)return false;
 return true;
}
export function foregroundFraction(before,after){
 let source=0,result=0;for(let p=0;p<before.length;p++){source+=before[p];result+=after[p];}
 return source?result/source:1;
}
export function historyBytes(entries){
 const arrays=new Set();for(const entry of entries){if(entry.alpha)arrays.add(entry.alpha);if(entry.autoBase)arrays.add(entry.autoBase);if(entry.protection)arrays.add(entry.protection);}
 return [...arrays].reduce((total,array)=>total+array.byteLength,0);
}
export function protectAlpha(before,result,protection){
 if(protection)for(let p=0;p<before.length;p++)result.alpha[p]=Math.max(result.alpha[p],Math.min(before[p],protection[p]));
 result.changed=0;for(let p=0;p<before.length;p++)if(before[p]!==result.alpha[p])result.changed++;
 return result;
}
