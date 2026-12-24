'use strict';
function imageToCanvas(img){
 const max=1900,scale=Math.min(1,max/Math.max(img.naturalWidth||img.width,img.naturalHeight||img.height)),c=make(Math.max(1,Math.round((img.naturalWidth||img.width)*scale)),Math.max(1,Math.round((img.naturalHeight||img.height)*scale)));const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);return c;
}
async function decodeImage(blob){const u=URL.createObjectURL(blob);try{const im=new Image();im.src=u;await im.decode();return imageToCanvas(im)}finally{URL.revokeObjectURL(u)}}
async function scanPdf(file){
 const bytes=new Uint8Array(await file.arrayBuffer()),latin=new TextDecoder('latin1').decode(bytes);const found=[];
 const stream=/\/Filter\s*(?:\[\s*)?\/DCTDecode\b[\s\S]{0,1500}?stream\r?\n/g;let m;
 while((m=stream.exec(latin))!==null&&found.length<50){const start=stream.lastIndex;let a=start;while(a<Math.min(bytes.length-1,start+30)&&!(bytes[a]===255&&bytes[a+1]===216))a++;if(!(bytes[a]===255&&bytes[a+1]===216))continue;let b=a+2;while(b<bytes.length-1&&!(bytes[b]===255&&bytes[b+1]===217))b++;if(b<bytes.length-1)found.push(bytes.slice(a,b+2))}
 if(!found.length)throw Error('В этом PDF не найден JPEG-скан. Откройте нужную страницу и загрузите её снимок.');
 const decoded=[];for(const f of found){try{decoded.push(await decodeImage(new Blob([f],{type:'image/jpeg'})))}catch{}}
 if(!decoded.length)throw Error('Не удалось открыть JPEG из PDF. Загрузите снимок страницы.');
 decoded.sort((a,b)=>b.width*b.height-a.width*a.height);if(decoded.length>1)toast('Из PDF выбран крупнейший JPEG. Проверьте, что это нужная страница.');return decoded[0];
}

function cleanImage(){
 const w=inputCanvas.width,h=inputCanvas.height;const c=make(w,h),x=c.getContext('2d');x.drawImage(inputCanvas,0,0);const im=x.getImageData(0,0,w,h),p=im.data;const gray=new Uint8Array(w*h),sum=new Float64Array((w+1)*(h+1)),stride=w+1;
 for(let y=0;y<h;y++){let r=0;for(let i=0;i<w;i++){let j=y*w+i,k=j*4;gray[j]=Math.round(.299*p[k]+.587*p[k+1]+.114*p[k+2]);r+=gray[j];sum[(y+1)*stride+i+1]=sum[y*stride+i+1]+r}}
 const rad=Math.max(12,Math.floor(Math.min(w,h)*.034)),delta=28-Number($('sens').value)*.22;
 for(let y=0;y<h;y++){const y1=Math.max(0,y-rad),y2=Math.min(h,y+rad+1);for(let i=0;i<w;i++){const x1=Math.max(0,i-rad),x2=Math.min(w,i+rad+1),j=y*w+i,k=j*4,mean=(sum[y2*stride+x2]-sum[y2*stride+x1]-sum[y1*stride+x2]+sum[y1*stride+x1])/((x2-x1)*(y2-y1));const d=mean-gray[j];let v=255;if(d>delta||gray[j]<75)v=Math.max(0,Math.min(255,190-(d-delta)*14));p[k]=p[k+1]=p[k+2]=v;p[k+3]=255}}
 x.putImageData(im,0,0);return c;
}
// Hough segments: find straight strokes without connecting or interpreting them.
function detectSegments(c){
 const scale=Math.min(1,560/Math.max(c.width,c.height)),w=Math.round(c.width*scale),h=Math.round(c.height*scale),s=make(w,h),z=s.getContext('2d');z.drawImage(c,0,0,w,h);const im=z.getImageData(0,0,w,h).data,b=new Uint8Array(w*h),pts=[];
 for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){let k=y*w+x;if(im[k*4]<145)b[k]=1}
 // Reject small connected ink components before line detection (typically letters and dots).
 const seen=new Uint8Array(w*h),q=new Int32Array(w*h),limit=Math.max(35,Math.round(Math.max(w,h)*.085));
 for(let j=0;j<b.length;j++){if(!b[j]||seen[j])continue;let first=0,last=0,x0=w,x1=0,y0=h,y1=0;q[last++]=j;seen[j]=1;
  while(first<last){const k=q[first++],x=k%w,y=(k/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;let n=k+dx+dy*w;if(b[n]&&!seen[n]){seen[n]=1;q[last++]=n}}}
  if(Math.max(x1-x0,y1-y0)<limit){for(let i=0;i<last;i++)b[q[i]]=0}else for(let i=0;i<last;i++)pts.push([q[i]%w,(q[i]/w)|0]);
 }
 if(pts.length>70000) return [];
 const n=90,R=Math.ceil(Math.hypot(w,h)),rw=2*R+1,acc=new Uint16Array(n*rw),cos=[],sin=[];
 for(let t=0;t<n;t++){cos[t]=Math.cos(t*Math.PI/n);sin[t]=Math.sin(t*Math.PI/n)}
 for(const [x,y] of pts)for(let t=0;t<n;t++)acc[t*rw+Math.round(x*cos[t]+y*sin[t])+R]++;
 const peaks=[],minVotes=Math.max(23,Math.round(Math.max(w,h)*.065));
 for(let t=0;t<n;t++)for(let r=2;r<rw-2;r++){let v=acc[t*rw+r];if(v<minVotes)continue;if(v<acc[t*rw+r-1]||v<acc[t*rw+r+1])continue;peaks.push({t,r:r-R,v})}peaks.sort((a,b)=>b.v-a.v);
 const picked=[],out=[],minLen=Math.max(35,Math.max(w,h)*.085);
 function support(x,y){x=Math.round(x);y=Math.round(y);if(x<3||y<3||x>=w-3||y>=h-3)return false;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(b[(y+dy)*w+x+dx])return true;return false}
 for(const p of peaks){if(picked.length>=55||out.length>=70)break;const similar=picked.some(q=>{const a=Math.abs(p.t-q.t);return (a<=2&&Math.abs(p.r-q.r)<6)||(a>=n-2&&Math.abs(p.r+q.r)<6)});if(similar)continue;picked.push(p);
 const C=cos[p.t],S=sin[p.t],px=p.r*C,py=p.r*S,dx=-S,dy=C;let start=null,last=null,hits=0;
 function close(){if(start!==null&&last-start>=minLen&&hits/(last-start+1)>.93){let a={x1:(px+start*dx)/w,y1:(py+start*dy)/h,x2:(px+last*dx)/w,y2:(py+last*dy)/h};const dist=(x,y,l)=>{const ax=(l.x1-x)*w,ay=(l.y1-y)*h,bx=(l.x2-l.x1)*w,by=(l.y2-l.y1)*h,t=Math.max(0,Math.min(1,-(ax*bx+ay*by)/(bx*bx+by*by||1)));return Math.hypot(ax+t*bx,ay+t*by)};if(!out.some(l=>dist(a.x1,a.y1,l)<6&&dist(a.x2,a.y2,l)<6))out.push(a)}start=null;last=null;hits=0}
 for(let t=-R;t<=R;t++){const hit=support(px+t*dx,py+t*dy);if(hit){if(start===null)start=t;last=t;hits++}else if(last!==null&&t-last>2)close()}close();
 }
 const sorted=out.sort((a,b)=>Math.hypot((b.x2-b.x1)*w,(b.y2-b.y1)*h)-Math.hypot((a.x2-a.x1)*w,(a.y2-a.y1)*h));const filtered=[];
 for(const a of sorted){
  const ax=a.x1*w,ay=a.y1*h,bx=a.x2*w,by=a.y2*h,L=Math.hypot(bx-ax,by-ay),ux=(bx-ax)/L,uy=(by-ay)/L;
  const duplicate=filtered.some(l=>{const x=l.x1*w,y=l.y1*h,X=l.x2*w,Y=l.y2*h,M=Math.hypot(X-x,Y-y);if(!M||Math.abs((X-x)*uy-(Y-y)*ux)/M>.24)return false;const t0=(x-ax)*ux+(y-ay)*uy,t1=(X-ax)*ux+(Y-ay)*uy;const overlap=Math.max(0,Math.min(L,Math.max(t0,t1))-Math.max(0,Math.min(t0,t1)));const d=Math.abs(((x+X)/2-(ax+bx)/2)*uy-((y+Y)/2-(ay+by)/2)*ux);return overlap>Math.min(L,M)*.35&&d<12});
  if(!duplicate)filtered.push(a)
 }return filtered;
}
