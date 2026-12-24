/* Semantic schema reconstruction. All recognition and photos stay in the device. */
'use strict';
let visionWorker=null,visionReady='',visionJob=0,visionPending=null,aiIssues=[],aiRaw='',aiTranscripts=[],aiSource='',aiGraphCrop=null;
const GRAPH_PROMPT=`You are transcribing a photographed HANDWRITTEN Russian/Belarusian gas pipeline welding as-built sketch. Carefully read all ink, including faint and rotated notes. Reconstruct the actual connected pipe route, bends, and welds, not leader lines, arrows, page borders or handwriting. Preserve the arrangement of branches, straight sections, actual weld marks, their names, dimensions, diameters, welder stamps, dates, materials, fittings and all readable Cyrillic inscriptions EXACTLY. Never invent or calculate source facts, never guess unclear numbers; use "" or [неразборчиво]. Dimensions are actual printed measurements only, not pixel distances. Use the original units; length in metres only if explicitly in metres. Do not infer welds from an unmarked turn. Return strictly valid JSON only. Format:
{"nodes":[["A",120,320],["B",350,320]],"segments":[{"path":["A","B"],"length_m":"","diameter_mm":"","kind":"pipe","note":""}],"joints":[{"node":"A","number":"","diameter_mm":"","stamp":"","date":"","control":"","note":""}],"labels":[{"x":180,"y":290,"text":"точная надпись","anchor":"A"}],"route_points":[{"number":"","x":"","y":"","z":"","depth":"","note":""}],"metadata":{"object":"","address":"","org":"","project":"","author":"","date":""},"unreadable":["место неразборчивого текста"]}
All node and label x,y coordinates are 0..1000 normalized to THIS ENTIRE image (top left 0,0 bottom right 1000,1000). Use shared node ID for actually connected ends. A curved elbow can have path ["A","C","B"] and kind "elbow" only if explicitly visible. Other path may have multiple points, kind pipe. Include ALL legible labels including weld details even if also in data tables. Don't include example values above unless visible in the photo. If no pipe can be reliably delineated return empty segments and explain unreadable areas. JSON only, no markdown.`;
const DETAIL_PROMPT=`Carefully transcribe ALL handwritten text and numbers in this Russian/Belarusian gas pipeline sketch crop, including small, rotated and diagonal annotations, weld IDs, dimensions, diameter signs, dates, stamps, material, arrows' text and title. Do not make up characters. Use [неразборчиво] for an unclear word or digit, preserving legible parts. Do NOT infer missing text and do NOT compute lengths. Return ONLY valid JSON {"labels":[{"x":500,"y":500,"text":"exact inscription"}],"unreadable":["location or description of unreadable annotation"]}. x,y are normalized 0..1000 coordinates relative to this crop. One entry per distinct handwritten annotation. No example values unless visible.`;
function visionStatus(t){$('aiStatus').textContent=t}
function visionControls(active){$('aiPrepare').disabled=active;$('aiCheck').disabled=active;$('aiModel').disabled=active;$('aiCancel').hidden=!active;$('aiCancel').disabled=!active;$('aiImport').disabled=active}
function getVisionWorker(){
 if(visionWorker)return visionWorker;visionWorker=new Worker('./ai-worker.js?v=4',{type:'module'});
 visionWorker.onmessage=e=>{const d=e.data;if(!visionPending||d.id!==visionPending.id)return;
  if(d.type==='status')visionStatus(d.text);
  else if(d.type==='download'){const p=Math.round(d.progress);visionStatus('Загрузка нейросети: '+(d.file?d.file.split('/').pop()+' · ':'')+p+'%');$('aiProgress').hidden=false;$('aiProgress').value=p}
  else if(d.type==='ready'){visionReady=$('aiModel').value;visionStatus('Нейросеть загружена и работает на устройстве.');$('aiProgress').hidden=true}
  else if(d.type==='generating'){visionStatus('Локальное распознавание, этап '+d.phase+' · '+d.tokens+' фрагментов текста…');$('aiProgress').hidden=true}
  else if(d.type==='result'){visionPending.results[d.phase]=d.result;visionPending.onResult?.(d.phase,d.result)}
  else if(d.type==='done'||d.type==='error'||d.type==='compat'){const p=visionPending;visionPending=null;if(d.type==='error')p.reject(Error(d.message));else p.resolve({results:p.results,compat:d.type==='compat'?d:null})}
 };
 visionWorker.onerror=e=>{if(visionPending){const p=visionPending;visionPending=null;p.reject(Error(e.message||'Сбой графического ускорителя или библиотеки модели.'))}visionWorker?.terminate();visionWorker=null;visionReady=''};
 return visionWorker;
}
function visionRequest(type,extra={},onResult=null){return new Promise((resolve,reject)=>{if(visionPending){reject(Error('Уже выполняется задача'));return}const id=++visionJob;visionPending={id,resolve,reject,results:[],onResult};try{getVisionWorker().postMessage({type,id,choice:$('aiModel').value,...extra})}catch(e){visionPending=null;reject(e)}})}
function stopVision(){if(visionWorker)visionWorker.terminate();visionWorker=null;visionReady='';const p=visionPending;visionPending=null;if(p)p.reject(Error('Обработка остановлена. Уже полученные результаты сохранены.'));visionStatus('Остановлено.')}
async function checkVision(){
 visionControls(true);try{const {compat:c}=await visionRequest('check');let free='';try{const q=await navigator.storage.estimate();if(q.quota)free=' Доступное хранилище браузера: '+((q.quota-q.usage)/1e9).toFixed(1)+' ГБ.'}catch{}
 visionStatus(c.webgpu&&c.fp16?'WebGPU и FP16 поддерживаются.'+free:'Устройство не поддерживает необходимые WebGPU/FP16. Локальная нейросеть не запустится в этом браузере.'+free)
 }catch(e){visionStatus(e.message)}finally{visionControls(false)}
}
function confirmModel(){if(visionReady===$('aiModel').value)return true;const size=$('aiModel').value==='light'?'около 1 ГБ':'около 1,9 ГБ';return confirm('Для первого запуска нужно скачать '+size+' файлов модели. Фото не будет отправлено. Продолжить?')}
async function prepareVision(){if(busy||!confirmModel())return;busy=true;toggleBusy(true);visionControls(true);try{try{await navigator.storage.persist()}catch{}await visionRequest('prepare');visionStatus('Модель готова. Загрузите фото и нажмите «Преобразовать в чертёж».')}catch(e){visionStatus(e.message);toast(e.message)}finally{busy=false;toggleBusy(false);visionControls(false);$('aiProgress').hidden=true}}
function pngBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Не удалось подготовить фото')),'image/png'))}
function semanticCrop(){
 const m=inkMask(inputCanvas,1000,55),b=m.bounds;let x=0,y=0,w=1,h=1;
 if(m.count>=40){const pad=.035;x=Math.max(0,b.x0/m.w-pad);y=Math.max(0,b.y0/m.h-pad);w=Math.min(1-x,(b.x1+1)/m.w+pad-x);h=Math.min(1-y,(b.y1+1)/m.h+pad-y);if(w<.2||h<.14){x=y=0;w=h=1}}
 return {x,y,w,h};
}
async function imagePart(crop,title,prompt,maxTokens,maxSide=1344){
 const iw=inputCanvas.width*crop.w,ih=inputCanvas.height*crop.h,k=Math.min(1,maxSide/Math.max(iw,ih)),c=make(Math.max(1,Math.round(iw*k)),Math.max(1,Math.round(ih*k)));
 c.getContext('2d').drawImage(inputCanvas,inputCanvas.width*crop.x,inputCanvas.height*crop.y,iw,ih,0,0,c.width,c.height);return {blob:await pngBlob(c),title,prompt,maxTokens,crop};
}
function parseAIResponse(raw){
 if(typeof raw!=='string')throw Error('Нейросеть вернула пустой ответ.');
 const s=raw.replace(/<think>[\s\S]*?<\/think>/g,'').trim();let i=s.indexOf('{'),depth=0,str=false,escape=false;
 if(i<0)throw Error('В ответе нет структуры JSON.');
 for(let j=i;j<s.length;j++){const c=s[j];if(str){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')str=false;continue}if(c==='"')str=true;else if(c==='{')depth++;else if(c==='}'){if(--depth===0)return JSON.parse(s.slice(i,j+1))}}
 throw Error('Ответ модели не завершён — исходный текст сохранён, чертёж не заменён.');
}
const asText=(x,max=500)=>typeof x==='string'?x.trim().slice(0,max):typeof x==='number'&&Number.isFinite(x)?String(x):'';
const asArray=x=>Array.isArray(x)?x:[];
function coordinates(x,y,crop){if(x===null||y===null||x===''||y===''||!Number.isFinite(Number(x))||!Number.isFinite(Number(y))||Number(x)<0||Number(x)>1000||Number(y)<0||Number(y)>1000)return null;return P((crop.x+Number(x)/1000*crop.w)*modelW,(crop.y+Number(y)/1000*crop.h)*modelH)}
function addIssue(t){t=asText(t,1000);if(t&&!aiIssues.includes(t))aiIssues.push(t)}
function importSemanticGraph(o,crop){
 if(!o||!Array.isArray(o.nodes)||!Array.isArray(o.segments))throw Error('Нет списка узлов и участков. Старый чертёж сохранён.');
 const map=new Map(),newSegments=[],newJoints=[],newLabels=[],newRoute=[],issues=[];
 for(const v of o.nodes.slice(0,400)){const id=asText(Array.isArray(v)?v[0]:v.id,40),p=coordinates(Array.isArray(v)?v[1]:v.x,Array.isArray(v)?v[2]:v.y,crop);if(id&&p&&!map.has(id))map.set(id,p);else issues.push('Проверьте узел с некорректной или повторной координатой: '+(id||'?'))}
 // Snap only almost-horizontal or almost-vertical edges; shared node references stay shared.
 const pairs=[];for(const s of o.segments.slice(0,300)){const ids=asArray(s.path).map(v=>asText(v,40));for(let i=1;i<ids.length;i++){const a=map.get(ids[i-1]),b=map.get(ids[i]);if(a&&b&&dist(a,b)>6)pairs.push([ids[i-1],ids[i]])}}
 function alignAxis(axis,other){const parent=new Map([...map.keys()].map(k=>[k,k]));const root=k=>parent.get(k)===k?k:(parent.set(k,root(parent.get(k))),parent.get(k));for(const [a,b] of pairs){const p=map.get(a),q=map.get(b);if(Math.abs(p[axis]-q[axis])<=Math.abs(p[other]-q[other])*.095){parent.set(root(a),root(b))}}const groups=new Map();for(const key of map.keys()){const r=root(key);if(!groups.has(r))groups.set(r,[]);groups.get(r).push(key)}for(const keys of groups.values()){const avg=keys.reduce((n,k)=>n+map.get(k)[axis],0)/keys.length;for(const k of keys)map.get(k)[axis]=Math.round(avg)}}
 alignAxis('x','y');alignAxis('y','x');
 const edgesSeen=new Set();
 for(const [i,s] of o.segments.slice(0,300).entries()){
  const ids=asArray(s.path).map(v=>asText(v,40)),points=ids.map(k=>map.get(k));if(points.length<2||points.length>50||points.some(p=>!p)||points.some((p,j)=>j>0&&dist(p,points[j-1])<3)){issues.push('Участок '+(i+1)+': проверьте отсутствующий/неверный узел. '+asText(s.note));continue}
  const key=[ids.join('|'),ids.slice().reverse().join('|')].sort()[0];if(edgesSeen.has(key)){issues.push('Повторяющийся участок '+(i+1)+' оставлен в замечаниях: '+asText(s.note));continue}edgesSeen.add(key);
  const len=asText(s.length_m,30),diam=asText(s.diameter_mm,80);const a=section(points.map(p=>P(p.x,p.y)),number(len)!==null?len:'',diam,false,String(newSegments.length+1));
  a.kind=s.kind==='elbow'&&points.length===3?'Отвод':s.kind==='tee'?'Тройник':'Участок';a.note=[asText(s.note),len&&number(len)===null?'Исходный размер: '+len:'','ИИ — сверить с фото'].filter(Boolean).join('; ');newSegments.push(a);
 }
 if(!newSegments.length)throw Error('Модель не выделила надёжную связную схему. Сохранён ответ для проверки.');
 for(const j of asArray(o.joints).slice(0,500)){const p=map.get(asText(j.node,40));if(!p){issues.push('Стык '+(asText(j.number)||'?')+' без положения: '+asText(j.note));continue}const a=weld(p.x,p.y,asText(j.number,80)||'?',asText(j.diameter_mm,80));a.mark=asText(j.stamp);a.date=/^\d{4}-\d{2}-\d{2}$/.test(asText(j.date))?asText(j.date):'';a.control=asText(j.control);a.note=[asText(j.note),!a.date&&j.date?'Дата в исходнике: '+asText(j.date):'','ИИ — проверить'].filter(Boolean).join('; ');newJoints.push(a)}
 for(const l of asArray(o.labels).slice(0,700)){const t=asText(l.text),p=coordinates(l.x,l.y,crop);if(!t)continue;if(!p){issues.push('Подпись без положения: '+t);continue}const a=label(p.x,p.y,t,'Локальный ИИ',false),anchor=map.get(asText(l.anchor,40));if(anchor)a.anchor=P(anchor.x,anchor.y);newLabels.push(a)}
 for(const r of asArray(o.route_points).slice(0,300)){newRoute.push({id:uid(),num:asText(r.number,80)||'?',x:asText(r.x),y:asText(r.y),z:asText(r.z),depth:asText(r.depth),note:asText(r.note)})}
 snapshot();segments=newSegments;joints=newJoints;labels=newLabels;route=newRoute;hypotheses=[];aiIssues=[];for(const i of issues)addIssue(i);for(const i of asArray(o.unreadable))addIssue(i);aiSource='Локальная нейросеть';aiTranscripts=[];
 for(const key of ['object','address','org','project','author','date']){const v=asText(o.metadata?.[key],240);if(v&&(!$(key).value||demo)&& (key!=='date'||/^\d{4}-\d{2}-\d{2}$/.test(v)))$(key).value=v;else if(v&&$(key).value!==v)addIssue('Реквизит '+key+': '+v)}
 demo=false;$('demoTag').hidden=true;$('guide').checked=false;selected=null;invalidate();refresh();return newSegments.length;
}
function mergeSemanticDetails(o,crop){
 if(!o||!Array.isArray(o.labels))throw Error('Нет списка надписей в ответе распознавания.');
 const norm=t=>t.toLowerCase().replace(/\s/g,'').replace(/ё/g,'е');
 for(const l of o.labels.slice(0,500)){const t=asText(l.text),p=coordinates(l.x,l.y,crop);if(!t)continue;if(!p){addIssue('Подпись без положения: '+t);continue}if(aiTranscripts.some(v=>norm(v.text)===norm(t)&&dist(v,p)<modelW*.085))continue;aiTranscripts.push({...p,text:t});if(!labels.some(v=>norm(v.text)===norm(t)&&dist(v,p)<modelW*.11)){const a=label(p.x,p.y,t,'ИИ · увеличение',false);labels.push(a)}}
 for(const i of asArray(o.unreadable))addIssue(i);refresh()
}
function renderAIReview(){const e=$('aiReview');if(!e)return;e.hidden=!aiSource&&!aiIssues.length&&!aiRaw; $('aiIssues').innerHTML=aiIssues.length?aiIssues.map(t=>'<li>'+esc(t)+'</li>').join(''):'<li>Модель не отметила неразборчивые места; это не подтверждает полноту.</li>';$('aiRaw').value=aiRaw;$('aiNotesCount').textContent=aiIssues.length+' замечаний · '+aiTranscripts.length+' надписей уточнено'}
async function recognizeSemantic(){
 if(busy||!inputCanvas)return;if(demo){toast('Загрузите свой чертёж. Учебный пример уже содержит готовые данные.');return}
 if((segments.length||joints.length||labels.length)&&!confirm('Новая распознанная схема заменит текущие линии и данные. Продолжить?'))return;
 if(!confirmModel())return;
 busy=true;toggleBusy(true);visionControls(true);let imported=false,parts=[];
 try{try{await navigator.storage.persist()}catch{}
  visionStatus('Подготавливаю область схемы и увеличенные фрагменты…');
  // Full photo is always analyzed with the graph; close-ups use original pixels, not binarization.
  // Include all page inscriptions, including the title/signature outside the main pipe.
  const full={x:0,y:0,w:1,h:1},ink=semanticCrop();parts.push(await imagePart(ink,'Этап 1: распознаю связи труб, сварные стыки, отводы и данные…',GRAPH_PROMPT,3400,1344));
  if($('aiDeep').checked){const overlap=.13;if(inputCanvas.width/inputCanvas.height>=.95){const w=ink.w*(.5+overlap);parts.push(await imagePart({x:ink.x,y:ink.y,w,h:ink.h},'Этап 2: читаю увеличенную левую часть…',DETAIL_PROMPT,1600,1200),await imagePart({x:ink.x+ink.w-w,y:ink.y,w,h:ink.h},'Этап 3: читаю увеличенную правую часть…',DETAIL_PROMPT,1600,1200))}
   else{const h=ink.h*(.5+overlap);parts.push(await imagePart({x:ink.x,y:ink.y,w:ink.w,h},'Этап 2: читаю увеличенную верхнюю часть…',DETAIL_PROMPT,1600,1200),await imagePart({x:ink.x,y:ink.y+ink.h-h,w:ink.w,h},'Этап 3: читаю увеличенную нижнюю часть…',DETAIL_PROMPT,1600,1200))}
   if(ink.w*ink.h<.82)parts.push(await imagePart(full,'Этап 4: сверяю поля листа, подписи и реквизиты…',DETAIL_PROMPT,1600,1344));
  }
  aiGraphCrop=ink;aiRaw='';if(visionReady!==$('aiModel').value)await visionRequest('prepare');await visionRequest('analyze',{parts:parts.map(({crop,...p})=>p)},(phase,raw)=>{
   aiRaw+=(aiRaw?'\n\n':'')+'Этап '+(phase+1)+'\n'+raw;
   try{const obj=parseAIResponse(raw);if(phase===0){importSemanticGraph(obj,parts[phase].crop);imported=true;visionStatus('Основная структура готова, продолжаю читать подписи…')}else if(imported)mergeSemanticDetails(obj,parts[phase].crop);else {for(const l of asArray(obj.labels)){const t=asText(l.text),p=coordinates(l.x,l.y,parts[phase].crop);if(t&&p)aiTranscripts.push({...p,text:t})}for(const t of asArray(obj.unreadable))addIssue(t);$('ocrText').value=aiTranscripts.map(l=>l.text).join('\n');addIssue('Дополнительный текст сохранён, структура требует исправления.');renderAIReview()}}catch(e){addIssue('Этап '+(phase+1)+': '+e.message);renderAIReview()}
  });
  if(imported){$('ocrText').value=labels.map(l=>l.text).join('\n');visionStatus('Черновик готов. Участков: '+segments.length+', стыков: '+joints.length+', подписей: '+labels.length+'. Сверьте с фото.');status('Нейросеть завершила обработку. Сверьте все размеры и связи.');renderAIReview();refresh()}
  else {visionStatus('Не удалось построить структуру. Ответ модели сохранён, старый чертёж не заменён.');renderAIReview()}
 }catch(e){visionStatus(e.message);status(imported?'Часть результата сохранена, нужна проверка.':'Распознавание не завершено.');renderAIReview()}
 finally{busy=false;toggleBusy(false);visionControls(false);$('aiProgress').hidden=true}
}
function importSemanticFile(){
 const raw=$('aiRaw').value;if(!raw.trim()){toast('Вставьте JSON-схему в поле ответа ИИ.');return}if(!inputCanvas||demo){toast('Сначала загрузите своё исходное фото.');return}
 try{const obj=parseAIResponse(raw);if(!confirm('Заменить чертёж структурой JSON? Будет использована область исходника, распознанная моделью.'))return;importSemanticGraph(obj,aiGraphCrop||{x:0,y:0,w:1,h:1});aiRaw=raw;renderAIReview();refresh();toast('Структура импортирована. Все данные требуют сверки.')}catch(e){toast(e.message)}
}
function resetAI(){aiIssues=[];aiRaw='';aiTranscripts=[];aiSource='';aiGraphCrop=null;renderAIReview()}
