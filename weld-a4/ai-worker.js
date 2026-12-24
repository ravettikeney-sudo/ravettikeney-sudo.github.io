/* Local, browser-only vision inference. No inference service or API keys. */
'use strict';
const MODEL={
 detail:{id:'onnx-community/Qwen3-VL-2B-Instruct-ONNX',cls:'Qwen3VLForConditionalGeneration',dtype:{embed_tokens:'q4f16',vision_encoder:'fp16',decoder_model_merged:'q4f16'}},
 light:{id:'onnx-community/Qwen3.5-0.8B-ONNX',cls:'Qwen3_5ForConditionalGeneration',dtype:{embed_tokens:'q4',vision_encoder:'fp16',decoder_model_merged:'q4'}}
};
const nativeFetch=self.fetch.bind(self);let processing=false;
// Model/code downloads are GET-only. While the photograph is being analyzed,
// the worker refuses all HTTP requests, including remote inference requests.
self.fetch=(input,opts={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,self.location.href);
 const method=String(opts.method||(input instanceof Request?input.method:'GET')).toUpperCase();
 if(url.protocol==='blob:'||url.protocol==='data:')return nativeFetch(input,opts);
 if(processing||!['GET','HEAD'].includes(method))return Promise.reject(new Error('Сетевой запрос запрещён во время локального анализа.'));
 return nativeFetch(input,opts);
};
let lib,processor,model,loaded='',running=false,jobId=0;
const send=(type,payload={})=>postMessage({type,id:jobId,...payload});
function progress(p){if(p.status==='progress'){send('download',{file:p.file||'',loaded:p.loaded||0,total:p.total||0,progress:p.progress||0})}else if(p.status==='initiate')send('status',{text:'Подготовка модели: '+(p.file||'')});}
async function load(choice){
 const spec=MODEL[choice]||MODEL.detail;if(model&&loaded===choice)return;
 if(!self.navigator.gpu)throw Error('WebGPU недоступен. Нужен современный Chrome для Android и поддерживаемый графический процессор.');
 const adapter=await self.navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!adapter)throw Error('Графический процессор не поддерживает WebGPU.');
 if(!adapter.features.has('shader-f16'))throw Error('Графический процессор не поддерживает FP16, необходимый этой модели.');
 if(model){await model.dispose();model=null;processor=null;loaded=''}
 send('status',{text:'Загрузка локальной библиотеки нейросети…'});
 lib=lib||await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2');
 lib.env.allowLocalModels=false;lib.env.allowRemoteModels=true;lib.env.useBrowserCache=true;
 if(lib.env.backends?.onnx?.wasm){lib.env.backends.onnx.wasm.numThreads=1}
 processor=await lib.AutoProcessor.from_pretrained(spec.id,{progress_callback:progress});
 if(!lib[spec.cls])throw Error('В этой версии библиотеки нет нужной модели.');
 model=await lib[spec.cls].from_pretrained(spec.id,{device:'webgpu',dtype:spec.dtype,progress_callback:progress});
 // Warm up the processor and vision model before any user photo is passed in.
 // A synthetic blank page is generated entirely on the device.
 send('status',{text:'Проверяю запуск модели на пустом листе…'});
 const blank=new OffscreenCanvas(112,112),ctx=blank.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,112,112);
 const test=new lib.RawImage(new Uint8ClampedArray(112*112*3).fill(255),112,112,3);
 const messages=[{role:'user',content:[{type:'image'},{type:'text',text:'Reply OK.'}]}];
 const prompt=processor.apply_chat_template(messages,{add_generation_prompt:true,enable_thinking:false});
 const inputs=await processor(prompt,test);
 const warm=await model.generate({...inputs,max_new_tokens:2,do_sample:false});
 if(warm?.dispose)warm.dispose();for(const val of Object.values(inputs))if(val?.dispose)val.dispose();
 loaded=choice;send('ready',{model:spec.id});
}
async function generate(imageBlob,prompt,maxNewTokens,phase){
 processing=true;let inputs,out;try{
  const img=await lib.RawImage.fromBlob(imageBlob);
  const messages=[{role:'user',content:[{type:'image'},{type:'text',text:prompt}]}];
  const text=processor.apply_chat_template(messages,{add_generation_prompt:true,enable_thinking:false});
  inputs=await processor(text,img);let tokens=0;
  const streamer=new lib.TextStreamer(processor.tokenizer,{skip_prompt:true,skip_special_tokens:true,callback_function:()=>{if(++tokens%12===0)send('generating',{phase,tokens})}});
  out=await model.generate({...inputs,max_new_tokens:maxNewTokens,do_sample:false,streamer});
  const suffix=out.slice(null,[inputs.input_ids.dims.at(-1),null]);
  const decoded=processor.batch_decode(suffix,{skip_special_tokens:true})[0];if(suffix?.dispose)suffix.dispose();
  return decoded;
 }finally{if(out?.dispose)out.dispose();if(inputs)for(const val of Object.values(inputs))if(val?.dispose)val.dispose();processing=false}
}
self.onmessage=async e=>{
 const d=e.data;if(running)return;running=true;jobId=d.id;
 try{
  if(d.type==='check'){const a=await self.navigator.gpu?.requestAdapter();send('compat',{webgpu:!!a,fp16:!!a?.features?.has('shader-f16'),ram:self.navigator.deviceMemory||null});return}
  if(d.type==='prepare'){await load(d.choice);send('done');return}
  if(d.type==='analyze'){
   await load(d.choice);
   for(let i=0;i<d.parts.length;i++){
    const part=d.parts[i];send('status',{text:part.title});
    const result=await generate(part.blob,part.prompt,part.maxTokens,i+1);
    send('result',{phase:i,result});
   }send('done');
  }
 }catch(e){if(!loaded&&model){try{await model.dispose()}catch{}model=null;processor=null}send('error',{message:String(e?.message||e)})}finally{running=false;processing=false}
};
