// Keep the chosen confident component and its nearest soft boundary. No RGB changes.
export function mainSubjectMask(values,width,height,hint=null,threshold=180){
 const n=width*height,labels=new Int32Array(n),queue=new Int32Array(n);let label=0,best=0,bestSize=0;
 for(let p=0;p<n;p++){
  if(labels[p]||values[p]<threshold)continue;
  label++;let head=0,tail=1;queue[0]=p;labels[p]=label;
  const add=q=>{if(!labels[q]&&values[q]>=threshold){labels[q]=label;queue[tail++]=q;}};
  while(head<tail){const q=queue[head++],x=q%width;if(x)add(q-1);if(x<width-1)add(q+1);if(q>=width)add(q-width);if(q<n-width)add(q+width);}
  if(tail>bestSize){bestSize=tail;best=label;}
 }
 const multiple=Array.isArray(hint);
 if(!best)return multiple?new Uint8Array(n):new Uint8Array(values);
 if(Number.isInteger(hint)&&hint>=0&&hint<n&&labels[hint])best=labels[hint];
 // All confident components compete for soft pixels. A nearby background
 // component must not be retained merely because it is within the edge radius.
 const distance=new Uint8Array(n);distance.fill(100);let head=0,tail=0;
 for(let p=0;p<n;p++)if(labels[p]){distance[p]=0;queue[tail++]=p;}
 const add=(p,owner,depth)=>{if(!labels[p]){labels[p]=owner;distance[p]=depth;queue[tail++]=p;}};
 while(head<tail){const p=queue[head++],depth=distance[p]+1;if(depth>12)continue;const x=p%width,owner=labels[p];if(x)add(p-1,owner,depth);if(x<width-1)add(p+1,owner,depth);if(p>=width)add(p-width,owner,depth);if(p<n-width)add(p+width,owner,depth);}
 const selected=new Uint8Array(label+1);
 if(multiple){
   for(const index of hint)if(labels[index])selected[labels[index]]=1;
 }else selected[best]=1;
 const result=new Uint8Array(n);for(let p=0;p<n;p++)result[p]=selected[labels[p]]?values[p]:0;return result;
}
