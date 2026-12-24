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

// Extract pen strokes, not the perimeter of the photographed sheet.
// Blue ballpoint is separated by chroma; neutral ink uses local contrast.
function inkMask(source,maxSide=1100,sensitivity=55){
 const scale=Math.min(1,maxSide/Math.max(source.width,source.height)),w=Math.round(source.width*scale),h=Math.round(source.height*scale),c=make(w,h),ctx=c.getContext('2d');ctx.drawImage(source,0,0,w,h);
 const p=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h),sum=new Float64Array((w+1)*(h+1)),st=w+1,chrom=new Int16Array(w*h);
 let blue=0,strong=0,inner=0;
 for(let y=0;y<h;y++){let row=0;for(let x=0;x<w;x++){let i=y*w+x,k=i*4,r=p[k],g=p[k+1],b=p[k+2];gray[i]=(.299*r+.587*g+.114*b)|0;chrom[i]=Math.min(b-r,b-g+2);row+=gray[i];sum[(y+1)*st+x+1]=sum[y*st+x+1]+row;if(x>w*.045&&x<w*.955&&y>h*.045&&y<h*.955){inner++;if(b-r>4&&b-g>1)blue++;if(b-r>11&&b-g>6)strong++}}}
 const blueMode=blue>inner*.0015&&blue<inner*.28&&strong>Math.max(15,blue*.025);
 const mask=new Uint8Array(w*h),margin=Math.max(3,Math.round(Math.min(w,h)*.028)),rad=Math.max(4,Math.min(18,Math.round(Math.min(w,h)*.014))),delta=20-sensitivity*.15;
 for(let y=margin;y<h-margin;y++){const y0=Math.max(0,y-rad),y1=Math.min(h,y+rad+1);for(let x=margin;x<w-margin;x++){let i=y*w+x,k=i*4,x0=Math.max(0,x-rad),x1=Math.min(w,x+rad+1),mean=(sum[y1*st+x1]-sum[y0*st+x1]-sum[y1*st+x0]+sum[y0*st+x0])/((x1-x0)*(y1-y0)),d=mean-gray[i];if(blueMode){if(d>Math.max(2,7-sensitivity*.065)&&(p[k+2]-p[k]>0||p[k+2]-p[k+1]>-3))mask[i]=1;}else if(d>delta)mask[i]=1;}}
 // Mask long dense borders or table/shadow stripes before Hough voting.
 const rows=new Uint32Array(h),cols=new Uint32Array(w);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){rows[y]++;cols[x]++}
 for(let y=0;y<h;y++)if((y<h*.15||y>h*.85)&&rows[y]>w*.46){for(let yy=Math.max(0,y-2);yy<=Math.min(h-1,y+2);yy++)mask.fill(0,yy*w,(yy+1)*w)}
 for(let x=0;x<w;x++)if((x<w*.14||x>w*.86)&&cols[x]>h*.46){for(let xx=Math.max(0,x-2);xx<=Math.min(w-1,x+2);xx++)for(let y=0;y<h;y++)mask[y*w+xx]=0}
 // Eliminate broad dark blobs, and the page edge when it appears as a large component.
 const q=new Int32Array(w*h),seen=new Uint8Array(w*h);
 for(let j=0;j<mask.length;j++){if(!mask[j]||seen[j])continue;let a=0,n=0,x0=w,x1=0,y0=h,y1=0;q[n++]=j;seen[j]=1;while(a<n){const i=q[a++],x=i%w,y=(i/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;const k=yy*w+xx;if(mask[k]&&!seen[k]){seen[k]=1;q[n++]=k}}}const bw=x1-x0+1,bh=y1-y0+1;const border=(bw>w*.60&&(y1<h*.18||y0>h*.82))||(bh>h*.60&&(x1<w*.18||x0>w*.82));const blob=n>(w*h)*.018&&n/(bw*bh)>.36;if(border||blob)for(let i=0;i<n;i++)mask[q[i]]=0;}
 // Robust bounds: ignore a few stray pixels rather than scaling to the entire photo.
 const rx=new Uint32Array(w),ry=new Uint32Array(h);let count=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){rx[x]++;ry[y]++;count++}
 const quant=(a,t)=>{let v=0;for(let i=0;i<a.length;i++){v+=a[i];if(v>=t)return i}return a.length-1};
 const pad=Math.max(4,Math.round(Math.max(w,h)*.025)),bounds=count?{x0:Math.max(0,quant(rx,count*.005)-pad),x1:Math.min(w-1,quant(rx,count*.995)+pad),y0:Math.max(0,quant(ry,count*.005)-pad),y1:Math.min(h-1,quant(ry,count*.995)+pad)}:{x0:0,y0:0,x1:w-1,y1:h-1};
 return {mask,w,h,bounds,blueMode,count};
}
function cleanImage(){
 const m=inkMask(inputCanvas,1300,Number($('sens').value)),c=make(m.w,m.h),ctx=c.getContext('2d'),im=ctx.createImageData(m.w,m.h);
 for(let i=0;i<m.mask.length;i++){let k=i*4,v=m.mask[i]?0:255;im.data[k]=im.data[k+1]=im.data[k+2]=v;im.data[k+3]=255}ctx.putImageData(im,0,0);c.ink=m;return c;
}
function detectSegments(c){
 const m=c.ink||inkMask(c,1100,55),{mask:b,w,h,bounds:box}=m;
 if(m.count<50||m.count>w*h*.27)return [];
 const span=Math.max(box.x1-box.x0,box.y1-box.y0),minLen=Math.max(22,span*.071),radius=Math.max(.8,Math.min(2.6,span*.0025)),gap=Math.max(4,Math.min(11,span*.009)),n=180,R=Math.ceil(Math.hypot(w,h)),rw=2*R+1,acc=new Uint16Array(n*rw),cos=[],sin=[],pts=[];
 for(let t=0;t<n;t++){cos[t]=Math.cos(t*Math.PI/n);sin[t]=Math.sin(t*Math.PI/n)}
 for(let y=box.y0;y<=box.y1;y++)for(let x=box.x0;x<=box.x1;x++)if(b[y*w+x])pts.push([x,y]);
 const skip=Math.max(1,Math.ceil(pts.length/60000));
 for(let i=0;i<pts.length;i+=skip){const [x,y]=pts[i];for(let t=0;t<n;t++)acc[t*rw+Math.round(x*cos[t]+y*sin[t])+R]++}
 const peaks=[],minVotes=Math.max(10,Math.round(minLen*.48/skip));
 for(let t=0;t<n;t++)for(let r=2;r<rw-2;r++){const k=t*rw+r,v=acc[k-1]+acc[k]+acc[k+1];if(v<minVotes||v<acc[k-2]+acc[k-1]+acc[k]||v<acc[k]+acc[k+1]+acc[k+2])continue;peaks.push({t,r:r-R,v})}peaks.sort((a,b)=>b.v-a.v);
 const picked=[],out=[];
 function support(x,y){x=Math.round(x);y=Math.round(y);if(x<4||y<4||x>=w-4||y>=h-4)return false;const r=Math.ceil(radius);for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++)if(dx*dx+dy*dy<=radius*radius+1&&b[(y+dy)*w+x+dx])return true;return false}
 for(const p of peaks){if(picked.length>=330)break;const similar=picked.some(q=>{const a=Math.abs(p.t-q.t);return (a<=2&&Math.abs(p.r-q.r)<radius*2.0)||(a>=n-2&&Math.abs(p.r+q.r)<radius*2.0)});if(similar)continue;picked.push(p);
 const C=cos[p.t],S=sin[p.t],px=p.r*C,py=p.r*S,dx=-S,dy=C;let start=null,last=null,hits=0,exact=0;
 function close(){if(start!==null){const L=last-start+1,coverage=hits/L;if(L>=minLen&&coverage>=.67&&exact/L>=.52){const a={x1:px+start*dx,y1:py+start*dy,x2:px+last*dx,y2:py+last*dy,L,score:L*(coverage*.7+exact/L*.3)};if(!(Math.abs(dy)<.12&&L>w*.6&&(a.y1<h*.11||a.y1>h*.89))&&!(Math.abs(dx)<.12&&L>h*.6&&(a.x1<w*.11||a.x1>w*.89)))out.push(a)}}start=last=null;hits=exact=0}
 const lo=Math.floor(Math.min(box.x0*dx+box.y0*dy,box.x0*dx+box.y1*dy,box.x1*dx+box.y0*dy,box.x1*dx+box.y1*dy)),hi=Math.ceil(Math.max(box.x0*dx+box.y0*dy,box.x0*dx+box.y1*dy,box.x1*dx+box.y0*dy,box.x1*dx+box.y1*dy));
 for(let t=lo;t<=hi;t++){let x=px+t*dx,y=py+t*dy;if(support(x,y)){if(start===null)start=t;last=t;hits++;const xx=Math.round(x),yy=Math.round(y);if(b[yy*w+xx]||b[yy*w+xx-1]||b[yy*w+xx+1]||b[(yy-1)*w+xx]||b[(yy+1)*w+xx])exact++}else if(last!==null&&t-last>gap)close()}close();
 }
 const filtered=[];
 for(const a of out.sort((a,b)=>b.score-a.score)){const dx=a.x2-a.x1,dy=a.y2-a.y1,L=a.L,ux=dx/L,uy=dy/L;
 const duplicate=filtered.some(l=>{const X=l.x2-l.x1,Y=l.y2-l.y1,M=l.L;if(Math.abs(X*uy-Y*ux)/M>.22)return false;const t0=(l.x1-a.x1)*ux+(l.y1-a.y1)*uy,t1=(l.x2-a.x1)*ux+(l.y2-a.y1)*uy,overlap=Math.max(0,Math.min(L,Math.max(t0,t1))-Math.max(0,Math.min(t0,t1))),d=Math.abs(((l.x1+l.x2-a.x1-a.x2)/2)*uy-((l.y1+l.y2-a.y1-a.y2)/2)*ux);return overlap>Math.min(L,M)*.35&&d<Math.max(5,span*.013)});
 if(!duplicate)filtered.push(a);if(filtered.length>=55)break}
 // Prioritize the longest connected structure; disconnected marks are not automatically pipes.
 const dist=(x,y,l)=>{const dx=l.x2-l.x1,dy=l.y2-l.y1,t=Math.max(0,Math.min(1,((x-l.x1)*dx+(y-l.y1)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-l.x1-t*dx,y-l.y1-t*dy)};
 const gate=Math.max(6,span*.025),linked=(a,b)=>Math.min(dist(a.x1,a.y1,b),dist(a.x2,a.y2,b),dist(b.x1,b.y1,a),dist(b.x2,b.y2,a))<gate;
 const groups=[];for(const a of filtered){const match=groups.filter(g=>g.some(b=>linked(a,b)));if(!match.length)groups.push([a]);else{match[0].push(a);for(const g of match.slice(1)){match[0].push(...g);groups.splice(groups.indexOf(g),1)}}}
 groups.sort((a,b)=>b.reduce((s,l)=>s+l.score,0)-a.reduce((s,l)=>s+l.score,0));
 if(!groups.length)return [];
 const primary=groups[0],longest=Math.max(...primary.map(a=>a.L));
 const candidates=primary.filter(a=>a.L>=Math.max(minLen,longest*.16));
 const axis=a=>Math.min(Math.abs(a.x2-a.x1),Math.abs(a.y2-a.y1))/a.L<.16;
 const conf=a=>a.score/a.L;
 const main=candidates.filter(a=>a.L>=longest*.32&&conf(a)>=.89&&(axis(a)||(conf(a)>=.965&&a.L>=longest*.65)));
 if(!main.length&&candidates[0]&&conf(candidates[0])>=.83)main.push(candidates[0]);
 function nearEnd(a,l){return Math.min(Math.hypot(a.x1-l.x1,a.y1-l.y1),Math.hypot(a.x1-l.x2,a.y1-l.y2),Math.hypot(a.x2-l.x1,a.y2-l.y1),Math.hypot(a.x2-l.x2,a.y2-l.y2))<gate}
 for(const a of candidates){if(main.includes(a)||a.L<longest*.24||conf(a)<.92)continue;if(axis(a)&&main.some(l=>nearEnd(a,l))&& !main.some(l=>Math.abs((a.x2-a.x1)*(l.y2-l.y1)-(a.y2-a.y1)*(l.x2-l.x1))/(a.L*l.L)<.22&&Math.min(dist(a.x1,a.y1,l),dist(a.x2,a.y2,l))<gate))main.push(a)}
 // Keep hypotheses in a separate layer. They never become measured pipes unless selected.
 let result=main.map(a=>({...a,tentative:false})).concat(candidates.filter(a=>!main.includes(a)).map(a=>({...a,tentative:true})));
 return result.map(a=>({x1:a.x1/w,y1:a.y1/h,x2:a.x2/w,y2:a.y2/h,confidence:a.score/a.L,tentative:a.tentative}));
}
// Crop around the pen ink and enlarge it for the character engine. The transform
// preserves positions in the full-sized drawing.
function prepareOCR(source){
 const m=inkMask(source,1900,Number($('sens').value)),{w,h,bounds:b}=m,c=make(w,h),ctx=c.getContext('2d'),im=ctx.createImageData(w,h);
 for(let i=0;i<m.mask.length;i++){let k=i*4,v=m.mask[i]?0:255;im.data[k]=im.data[k+1]=im.data[k+2]=v;im.data[k+3]=255}ctx.putImageData(im,0,0);
 let bw=b.x1-b.x0+1,bh=b.y1-b.y0+1,scale=Math.min(4,Math.max(1,1900/Math.max(bw,bh))),out=make(Math.round(bw*scale),Math.round(bh*scale));out.getContext('2d').drawImage(c,b.x0,b.y0,bw,bh,0,0,out.width,out.height);
 return {canvas:out,x:b.x0/w,y:b.y0/h,w:bw/w,h:bh/h};
}
