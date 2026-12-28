/* Video imports live in the existing editor. Only lightweight metadata goes into state.user. */
var VideoImport = (function(){
  'use strict';
  const SHORT = /^https:\/\/v\.douyin\.com\/[a-zA-Z0-9_-]{3,80}\/?$/;
  const DIRECT = /^https:\/\/(?:(?:www\.)?douyin\.com\/video|www\.iesdouyin\.com\/share\/video)\/(\d{12,21})\/?$/;
  const JPEG = /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/;
  let inputFile, pending, controller, editor, dbPromise;
  function linkIn(text){
    let cleaned = text.replace(/\\:/g,':').replace(/\\\//g,'/');
    let candidates = cleaned.match(/https?:\/\/[a-zA-Z0-9.\-]+\/[\w/-]+/gi)||[];
    return candidates.map(x=>x.replace(/^http:/i,'https:')).find(u=>SHORT.test(u)||DIRECT.test(u))||'';
  }
  function time(t){
    let seconds = Math.max(0, Math.round((Number(t)||0)*10));
    const pad=x=>String(x).padStart(2,'0');
    return pad(Math.floor(seconds/600))+':'+pad(Math.floor(seconds/10)%60)+(seconds%10?'.'+seconds%10:'');
  }
  function original(s){
    if(/^\d{12,21}$/.test(s.id||'')) return 'https://www.douyin.com/video/'+s.id;
    return SHORT.test(s.link)?s.link:'';
  }
  function sourceLine(s){
    const url=original(s);
    return '<div class="vi-source"><span>'+esc(s.author?'抖音 · '+s.author:url?'抖音视频':'本地视频')+'　'+time(s.duration)+'</span>'+
      (url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">查看原视频 ↗</a>':'')+'</div>';
  }
  function status(message, error=false){
    const st=$('#ai_status');
    if(st){ st.textContent=message; st.style.color=error?'var(--red)':'var(--muted)'; }
  }
  // A local, reviewed draft is never presented as a model-generated result.
  function samples(){return LOCAL_PREVIEW&&window.BGH_SAMPLE?[].concat(window.BGH_SAMPLE):[];}
  function openSample(id){
    const sample=samples().find(g=>!id||g.video.source.id===id);
    if(!sample) return;
    closeModal();openEditor(null,structuredClone(sample));
    $('#vi_editor').insertAdjacentHTML('afterbegin','<div class="vi-reviewed">人工核对示例 · 尚未入库，不是 AI 实测结果</div>');
  }
  function isShare(text){return /(?:douyin|iesdouyin)\s*[.。．]\s*com|复制打开抖音|打开抖音看/i.test(text);}
  function init(){
    if(LOCAL_PREVIEW){
      const label=document.createElement('div'); label.className='vi-local';
      label.textContent='本机预览 · 示例仅供核对，不会写入正式游戏库';
      $('#view-lib').prepend(label);
      const draft=new URLSearchParams(location.search).get('draft');
      if(draft) openSample(draft);
    }
    // Keep the whole scene visible for horizontal clips, including previously saved photos.
    document.addEventListener('load',e=>{
      const img=e.target;
      if(img.tagName==='IMG'&&img.naturalWidth>img.naturalHeight){
        img.closest('.vi-grid,.vi-contact,.vi-choices,.vi-cover')?.classList.add('vi-wide');
      }
    },true);
    document.addEventListener('click',function(e){
      const el=e.target.closest('[data-vi]');
      if(!el) return;
      const act=el.dataset.vi;
      if(act==='start') openAiImport();
      else if(act==='example') openSample(el.dataset.source);
      else if(act==='rules') $('#e_steps').scrollIntoView({block:'center'});
      else if(act==='existing'){const id=el.dataset.id; if(gid(id)){closeModal();openGame(id);}}
      else if(act==='pick') $('#vi_file').click();
      else if(act==='clear') {inputFile=null;invalidate();updateInput();}
      else if(act==='manual' && pending) finish(manualDraft(), pending, null);
      else if(act==='zoom') zoom(el.querySelector('img'));
      else if(act==='retry') { invalidate(); updateInput(); }
      else if(editor) changeShot(act,Number(el.dataset.idx));
    });
  }
  function empty(list,total){
    if(total) return '<div class="empty">没有符合筛选条件的游戏。</div>';
    const sample=samples()[0];
    return '<div class="vi-welcome"><div><h2>把看到的玩法，收进游戏库</h2><p>粘贴抖音分享文案，自动整理游戏规则。只留一张原片截图，方便下次认出玩法。</p>'+
      '<div class="tbtns"><button class="btn primary" data-vi="start">'+ico('spark')+'抖音 / 图文录入</button>'+
      (sample?'<button class="btn" data-vi="example">查看图文示例</button>':'')+'</div></div>'+
      (sample?'<button data-vi="example" class="vi-strip" aria-label="查看图文示例">'+[sample.video.frames[sample.video.cover||0]].map(f=>'<img src="'+f.src+'" alt="">').join('')+'<span>示例 · '+esc(sample.name)+'</span></button>':'')+'</div>';
  }
  function panel(){
    return `<div id="vi_match" aria-live="polite"></div><div class="vi-input" ${LOCAL_PREVIEW?'':'hidden'}><input id="vi_file" type="file" accept="video/mp4,video/webm,video/quicktime,.mov,.m4v" hidden>
      <button class="vi-pick" data-vi="pick"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="4" width="18" height="16" rx="4"/><path fill="currentColor" stroke="none" d="m10 8 6 4-6 4z"/></svg><span id="vi_name">选择或拖入视频</span><small>最长 3 分钟 · 128 MB 以内</small></button>
      <button data-vi="clear" id="vi_clear" hidden>移除视频</button></div>
      <div class="vi-hint" id="vi_hint">支持整段分享文案。视频仅用于提取画面，保存时不保留原片。</div>
      <div id="vi_connection" hidden>${LOCAL_PREVIEW?'':PrivateSync.desktopButton()}</div>
      <div id="vi_result" aria-live="polite"></div>`;
  }
  function mount(text){
    reset();
    if(typeof text==='string') $('#ai_text').value=text;
    $('#vi_file').onchange=e=>{if(e.target.files.length) accept(Array.from(e.target.files));e.target.value='';};
    $('#ai_text').oninput=()=>{invalidate();updateInput();};
    $('#ai_status').setAttribute('role','status'); updateInput();
  }
  function reset(){
    if(controller) controller.abort();
    controller=null; pending=null; inputFile=null; editor=null;
  }
  function invalidate(){
    pending=null; $('#vi_result').innerHTML=''; status('');
  }
  function updateInput(){
    const text=$('#ai_text').value, link=linkIn(text),video=!!(inputFile||link);
    const match=$('#vi_match');match.innerHTML='';
    if(!inputFile&&link&&(text.match(/(?:douyin|iesdouyin)\.com/ig)||[]).length===1){
      const ref={id:link.match(DIRECT)?.[1],link};
      const existing=findDuplicate(ref,''),sample=samples().find(g=>sameSource(ref,g.video.source));
      if(existing) match.innerHTML=`<div class="vi-match"><span>已收录：${esc(existing.name)}</span><button class="btn sm" data-vi="existing" data-id="${esc(existing.id)}">查看已有游戏</button></div>`;
      else if(sample){
        match.innerHTML=`<div class="vi-match"><span>已核对原片：${esc(sample.name)} · 一张记忆图</span><button class="btn sm" data-vi="example" data-source="${esc(sample.video.source.id)}">使用已核对的图文稿</button></div>`;
      }
    }
    $('#vi_name').textContent=inputFile?inputFile.name:'选择或拖入视频';
    $('#vi_clear').hidden=!inputFile;
    $('#vi_image_section').hidden=video;
    $('#vi_connection').hidden=!video||LOCAL_PREVIEW;
    $('#ai_go').innerHTML=ico('spark')+(video?(LOCAL_PREVIEW&&!state.ai.key?'提取视频截图':'一键解析游戏'):isShare(text)?'检查视频链接':'生成游戏');
    $('#vi_hint').textContent=video?(LOCAL_PREVIEW?'在本机临时提取画面，只保存一张原片截图。':'网页读不到原片时，会把链接交给电脑助手。可关闭页面，完成后在游戏库确认。仅将画面发给 AI 分析，不保存原视频。'):
        isShare(text)?'请重新复制有效的单条视频分享链接。':'抖音只需粘贴链接。没有可核实的动作画面就不会生成规则。';
  }
  function accept(files){
    if($('#ai_go')?.disabled) return false;
    const videos=files.filter(f=>f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm)$/i.test(f.name));
    if(!videos.length){
      if(inputFile||linkIn($('#ai_text').value)){status('视频模式会从视频中取图。如要用图片录入，请先移除视频和抖音链接。',true);return false;}
      return true;
    }
    if(!LOCAL_PREVIEW){status('请直接粘贴单条抖音分享链接。',true);return false;}
    if(videos.length!==1 || videos[0].size>128*1024*1024 || !videos[0].size){status('请一次选择一个 128 MB 以内的有效视频。',true);return false;}
    inputFile=videos[0];invalidate();updateInput();return false;
  }
  function waitEvent(target,type,signal){
    return new Promise((resolve,reject)=>{
      const clear=()=>{clearTimeout(timer);target.removeEventListener(type,ok);target.removeEventListener('error',bad);signal.removeEventListener('abort',bad);};
      function ok(){clear();resolve();}
      function bad(){clear();reject(new Error('浏览器不能读取此视频，请换用 H.264 编码的 MP4。'));}
      const timer=setTimeout(bad,12000);
      target.addEventListener(type,ok,{once:true});target.addEventListener('error',bad,{once:true});signal.addEventListener('abort',bad,{once:true});
      if(signal.aborted) bad();
    });
  }
  async function localFrames(file,signal){
    const player=document.createElement('video'), url=URL.createObjectURL(file);
    player.preload='auto';player.muted=true;player.playsInline=true;
    try{
      const ready=waitEvent(player,'loadedmetadata',signal);player.src=url;await ready;
      const duration=player.duration, canvas=document.createElement('canvas');
      if(!Number.isFinite(duration)||duration<0.4||duration>180) throw new Error('请选择 0.4 秒至 3 分钟的视频片段。');
      const ratio=Math.min(1,640/Math.max(player.videoWidth,player.videoHeight));
      canvas.width=Math.round(player.videoWidth*ratio);canvas.height=Math.round(player.videoHeight*ratio);
      const ctx=canvas.getContext('2d'), frames=[], count=Math.min(32,Math.max(4,Math.round(duration*2)));
      for(let i=0;i<count;i++){
        status(`正在提取视频截图 · ${i+1}/${count}`);
        const seek=waitEvent(player,'seeked',signal);player.currentTime=duration*(i+0.5)/count;await seek;
        ctx.drawImage(player,0,0,canvas.width,canvas.height);
        frames.push({at:+player.currentTime.toFixed(2),src:canvas.toDataURL('image/jpeg',0.83)});
      }
      return {duration,frames};
    }finally{player.removeAttribute('src');player.load();URL.revokeObjectURL(url);}
  }
  // Only use an actual CORS-readable public share page. No proxy or login cookies.
  async function browserFrames(link,signal){
    const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),12000);
    const stop=()=>timeout.abort();signal.addEventListener('abort',stop,{once:true});
    async function bytes(url,limit,redirect='error'){
      const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect,signal:timeout.signal});
      if(!res.ok||Number(res.headers.get('content-length'))>limit) throw Error('不可读取');
      const reader=res.body.getReader(), chunks=[];let size=0;
      while(true){const {value,done}=await reader.read();if(done) break;
        size+=value.length;if(size>limit){await reader.cancel();throw Error('素材过大');}chunks.push(value);}
      return {url:res.url,blob:new Blob(chunks)};
    }
    try{
      const first=await bytes(link,2*1024*1024,'follow');
      const id=first.url.split(/[?#]/)[0].match(DIRECT)?.[1];if(!id) throw Error('无法识别原片');
      const doc=first.url.includes('iesdouyin.com/share/video/')?first:await bytes(`https://www.iesdouyin.com/share/video/${id}/`,2*1024*1024);
      const data=(await doc.blob.text()).match(/window\._ROUTER_DATA\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/)?.[1];
      const item=Object.values(JSON.parse(data).loaderData).flatMap(x=>x?.videoInfoRes?.item_list||[]).find(x=>String(x.aweme_id)===id);
      const url=item?.video?.play_addr?.url_list?.find(x=>/^https:\/\/([a-z0-9-]+\.)+douyinvod\.com\//i.test(x));
      if(!url) throw Error('无法读取视频');
      const file=await bytes(url,32*1024*1024);
      return {id,...await localFrames(file.blob.slice(0,file.blob.size,'video/mp4'),signal)};
    }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
  }
  async function sharedFrames(link,ctl){
    if(location.protocol==='file:') throw new Error('抖音链接需要本机读取服务，请用项目里的启动文件打开工作台，或直接选本地视频。');
    const timer=setTimeout(()=>ctl.abort(),140000);
    try{
      const response=await fetch('/api/douyin/frames',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:link}),signal:ctl.signal});
      if(!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('当前站点未接入抖音读取服务。请改选本地视频。');
      const result=await response.json();
      if(!response.ok) throw new Error((result.error||'视频读取失败。')+' 可以直接选择本地视频。');
      if(!/^\d{12,21}$/.test(result.id)||!result.frames?.length||!result.frames.every(f=>JPEG.test(f.src))) throw new Error('未能提取有效画面，请改选本地视频。');
      return result;
    }finally{clearTimeout(timer);}
  }
  function busy(lock){
    for(const el of document.querySelectorAll('#ai_box button:not(.mclose),#ai_box textarea,#vi_result input')) el.disabled=lock;
    $('#ai_box').setAttribute('aria-busy',String(lock));
  }
  function run(text){
    const link=linkIn(text);
    if(!inputFile&&!link){
      if(isShare(text)) {status('没有识别到单条作品地址。请重新复制抖音分享文案。',true);return true;}
      return false;
    }
    if(!inputFile&&(text.match(/(?:douyin|iesdouyin)\.com/ig)||[]).length>1){status('请一次只粘贴一条抖音作品。',true);return true;}
    if(link&&!inputFile&&!pending){
      const prior=findDuplicate({id:link.match(DIRECT)?.[1],link},'');
      if(prior&&!confirm('此视频已收录为「'+prior.name+'」。仍要重新分析吗？')) return true;
    }
    if(!$('#ai_go').disabled) processVideo(link,text);
    return true;
  }
  async function processVideo(link,text){
    const box=$('#ai_box');busy(true);const ctl=new AbortController();controller=ctl;
    try{
      if(!pending){
        status('正在读取公开作品并提取画面，请稍候…');
        let r;
        if(!LOCAL_PREVIEW){
          const reviewed=await PrivateSync.reviewed(link);
          if(!box.isConnected||ctl.signal.aborted) return;
          if(reviewed&&reviewed.video?.frames?.length===1&&sameSource({link},reviewed.video.source)){
            closeModal();openEditor(null,reviewed);
            $('#vi_editor').insertAdjacentHTML('afterbegin','<div class="vi-reviewed">来自本机已核对的原片草稿 · 未调用 AI，确认保存后才入库</div>');
            return;
          }
          if(state.ai.key){
            try{r=await browserFrames(link,ctl.signal);}catch{if(ctl.signal.aborted) return;}
          }
          if(!r){
            if(!box.isConnected||ctl.signal.aborted) return;
            status('正在把链接交给电脑助手…');
            const added=await PrivateSync.enqueue(link);
            if(box.isConnected){
              if(added){closeModal();$('#job_list').scrollIntoView({block:'nearest'});}
              else status('此链接已在任务列表中，请返回游戏库查看进度。');
            }
            return;
          }
        }else r=inputFile?await localFrames(inputFile,ctl.signal):await sharedFrames(link,ctl);
        if(!box.isConnected) return;
        const source={id:r.id||link.match(DIRECT)?.[1]||'',link,author:r.author||'',duration:r.duration};
        pending={source,frames:r.frames,extra:link?'':text.slice(0,1200)};
        const prior=findDuplicate(source,'');
        const res=$('#vi_result');
        res.innerHTML=sourceLine(source)+'<div class="vi-contact">'+even(r.frames.length,6).map(i=>'<img alt="画面预览" src="'+r.frames[i].src+'">').join('')+'</div>'+
          (prior?`<div class="vi-warn">这条视频已经收录为「${esc(prior.name)}」。<button class="btn sm" data-vi="existing" data-id="${esc(prior.id)}">查看已有游戏</button></div>`:'')+
          '<div class="vi-hint">已提取 '+r.frames.length+' 张候选截图。生成时只会将这些画面和说明发送给所选 AI 服务。</div>'+
          (!state.ai.key?`<div class="vi-config"><label>视觉模型服务地址<input id="vi_url" class="field" type="url" value="${esc(state.ai.url)}"></label><label>模型名称<input class="field" id="vi_model" value="${esc(state.ai.model)}"></label><label>API Key（仅本页有效）<input class="field" id="vi_key" type="password" autocomplete="off" placeholder="请确认服务地址可信后再填入"></label></div>`:'')+
          '<div class="tbtns"><button class="btn sm" data-vi="manual">挑图并手动填规则</button><button class="btn sm" data-vi="retry">重新取图</button></div>';
        $('#ai_go').innerHTML=ico('spark')+'生成游戏规则';
        if(!state.ai.key||prior){$('#ai_go').scrollIntoView({block:'nearest'});status(prior?'已发现相同来源，请确认是否需要新建。':'可使用视觉模型生成，或直接手动整理。');return;}
      }
      const config=$('#vi_key')?{url:$('#vi_url').value.trim(),key:$('#vi_key').value.trim(),model:$('#vi_model').value.trim()}:state.ai;
      if(!config.key||!config.model||!config.url) throw new Error('请补全视觉模型设置，或选择「挑图并手动填规则」。');
      status('正在根据连续画面整理玩法、挑选截图…');
      const video=pending;
      const result=await analyze(video,config,ctl.signal);
      if(!box.isConnected||video!==pending) return;
      if($('#vi_key')) Object.assign(state.ai,config);
      finish(normalizeAI(result),video,result);
    }catch(err){
      if(box.isConnected){status(err.name==='AbortError'?'读取超时，请重试。':aiErrText(err),true);$('#ai_status').scrollIntoView({block:'nearest'});}
    }finally{if(box.isConnected) busy(false);if(controller===ctl) controller=null;}
  }
  const VISION_TEXT='vision.txt';
  async function analyze(video,config,signal){
    const frames=video.frames;
    if(new Set(frames.map(f=>f.src)).size<3) throw Error('有效画面不足，未生成游戏。');
    const rsp=await fetch(VISION_TEXT,{signal,credentials:'omit',redirect:'error'});
    if(!rsp.ok) throw Error('无法载入识别要求，请刷新后重试。');
    const sys=await rsp.text(), content=[];
    frames.forEach((f,i)=>content.push({type:'text',text:`画面 ${i+1} · ${time(f.at)}`},{type:'image_url',image_url:{url:f.src}}));
    const out=aiParseJSON(await aiChat([{role:'system',content:sys},{role:'user',content}],config,signal));
    if(out.unclear) throw Error('无法从画面确认玩法，未生成游戏。');
    if(typeof out.name!=='string'||!out.name.trim()||!Array.isArray(out.steps)||out.steps.length<2||out.steps.length>12||
       !out.steps.every(x=>typeof x==='string'&&x.trim())||!Array.isArray(out.evidence)||out.evidence.length!==out.steps.length||
       !out.evidence.every(row=>Array.isArray(row)&&row.length&&row.every(n=>Number.isInteger(n)&&n>=1&&n<=frames.length))) throw Error('AI 没有指出每一步对应的动作画面，未生成游戏。');
    const used=out.evidence.flat();
    if(new Set(used.map(n=>frames[n-1].src)).size<3||!used.includes(out.cover)||typeof out.caption!=='string'||!out.caption.trim()) throw Error('AI 没有选出有依据的动作画面，未生成游戏。');
    return out;
  }
  function even(n,k){const size=Math.min(k,n);return Array.from({length:size},(_,i)=>Math.floor((i+0.5)*n/size));}
  function manualDraft(){return {name:'',cat:'分组对抗',min:8,max:20,dur:10,venue:['开阔场地'],pl:'无道具',noise:2,move:2,shy:false,desc:'',steps:[],variants:[],pits:[],props:[]};}
  function finish(game,v,raw){
    const i=raw?raw.cover-1:Math.floor(v.frames.length*0.4),selected=[i];
    if(raw){v.frames[i].caption=String(raw.caption).slice(0,32);game.variants=Array.isArray(raw.variants)?raw.variants.map(String):[];}
    const sizes=Array.isArray(raw?.groupSizes)?raw.groupSizes.map(Number):[];
    const total=sizes.reduce((a,b)=>a+b,0);
    const groupSizes=sizes.length<=50&&sizes.every(x=>Number.isSafeInteger(x)&&x>0)&&total>=game.min&&total<=game.max?sizes:[];
    game.video={source:v.source,frames:v.frames,selected,cover:selected[0],groupSizes,suggestions:String(raw?.suggestions||'').slice(0,500)};
    closeModal();openEditor(null,game);
  }
  function sameSource(source,other){
    if(!other) return false;
    if(source.id&&other.id) return source.id===other.id;
    return source.link&&source.link.replace(/\/$/,'')===(other.link||'').replace(/\/$/,'');
  }
  function findDuplicate(source,id){
    return ALL().find(g=>g.id!==id&&sameSource(source,g.video?.source));
  }

  // Cache JPEG bytes in IndexedDB. Sync immutable image IDs separately from the library.
  function store(){
    if(!dbPromise) dbPromise=new Promise((resolve,reject)=>{
      const open=indexedDB.open(LOCAL_PREVIEW?'bgh_preview_frames_v2':'bgh_frames_v2',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('frames');
      open.onsuccess=()=>{
        const db=open.result;
        db.onversionchange=()=>{db.close();dbPromise=null;};
        resolve(db);
      };
      open.onerror=()=>reject(open.error);
      open.onblocked=()=>reject(new Error('请关闭其他工作台标签页后重试。'));
    }).catch(err=>{dbPromise=null;throw err;});
    return dbPromise;
  }
  async function transaction(mode,action){
    const db=await store();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('frames',mode);
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
      try{action(tx.objectStore('frames'));}catch(err){tx.abort();reject(err);}
    });
  }
  async function stored(key){
    let src;await transaction('readonly',s=>{const r=s.get(key);r.onsuccess=()=>src=r.result;});return src;
  }
  function cache(key,src){return transaction('readwrite',s=>s.put(src,key));}
  function keys(v){return (v?.frames||[]).map(f=>f.key).filter(Boolean);}
  function erase(ids){
    if(!ids?.length) return;
    const used=new Set(ALL().flatMap(g=>keys(g.video)));
    return transaction('readwrite',s=>{for(const key of ids) if(!used.has(key)) s.delete(key);})
      .catch(()=>console.warn('浏览器未能清理已移除的截图。'));
  }
  function discard(result){return erase(result?.added);}
  function commit(result){return erase(result?.removed);}
  function remove(g){return erase(keys(g?.video));}
  async function prepare(obj,id){
    const v=editor;
    if(v?.selected.length!==1) throw new Error('请选一张代表画面。');
    if(!id&&v.jobId&&ALL().some(g=>g.video?.jobId===v.jobId)) throw Error('这条草稿已经入库。');
    const prior=findDuplicate(v.source,id)||ALL().find(g=>g.id!==id&&g.name===obj.name);
    if(!id&&prior&&!confirm('游戏库已有「'+prior.name+'」，确定另存为新游戏吗？')) throw new Error('');
    const writes=[];
    const frames=v.selected.map(i=>{
      const f=v.frames[i], key=f.key||crypto.randomUUID();
      if(!f.key){
        if(!JPEG.test(f.src)||f.src.length>610000) throw new Error('有截图不可用，请重新选图。');
        writes.push([key,f.src]);
      }
      return {at:+f.at||0,...(f.manual?{manual:true}:{}),caption:(f.caption||'').trim(),key};
    });
    const sizes=$('#vi_groups').value.trim();
    const groupSizes=sizes?sizes.split(/[,，、\s]+/).map(Number):[];
    if(groupSizes.length){
      const total=groupSizes.reduce((a,b)=>a+b,0);
      if(groupSizes.length>50||!groupSizes.every(x=>Number.isSafeInteger(x)&&x>0)||total<obj.min||total>obj.max){
        $('#vi_groups').focus();throw new Error('请用逗号分隔每组人数，合计应在最少和最多人数之间。没有固定分组可留空。');
      }
    }
    const meta={source:v.source,frames,groupSizes,cover:0,suggestions:v.suggestions.trim()};
    if(v.jobId) meta.jobId=v.jobId;
    const kept=new Set(keys(meta)), removed=keys(v).filter(k=>!kept.has(k));
    if(writes.length){
      try{await transaction('readwrite',s=>writes.forEach(([key,src])=>s.add(src,key)));}
      catch{throw new Error('浏览器无法保存截图。请检查存储权限与剩余空间，再试一次。');}
    }
    return {meta,added:writes.map(x=>x[0]),removed};
  }
  function image(f){
    const src=JPEG.test(f.src)?`src="${f.src}"`:`data-frame-key="${esc(f.key)}"`;
    return `<img ${src} alt="${esc(f.caption||'游戏画面 '+time(f.at))}" decoding="async">`;
  }
  async function hydrate(root){
    const imgs=Array.from(root.querySelectorAll('img[data-frame-key]'));
    if(!imgs.length) return;
    const urls=new Map();
    try{
      await transaction('readonly',s=>{
        for(const img of imgs){
          const key=img.dataset.frameKey;
          const req=s.get(key);req.onsuccess=()=>urls.set(key,req.result);
        }
      });
    }catch{/* A different device / storage policy must not prevent reading the rules. */}
    for(const img of imgs){
      if(!img.isConnected) continue;
      let src=urls.get(img.dataset.frameKey);
      if(!src&&PrivateSync.online()){
        try{src=await PrivateSync.cover(img.dataset.frameKey);}catch{}
      }
      if(!img.isConnected) continue;
      img.hidden=false;img.closest('.vi-cover')?.removeAttribute('hidden');
      img.parentElement.querySelector('.vi-missing')?.remove();
      if(JPEG.test(src)) img.src=src;
      else{
        const cover=img.closest('.vi-cover');
        if(cover) cover.hidden=true;
        else{
          img.hidden=true;
          const hint=document.createElement('span');hint.className='vi-missing';hint.textContent='此浏览器没有这张截图';
          img.parentElement.append(hint);
        }
      }
    }
  }
  function zoom(img){
    if(!img||!JPEG.test(img.src)) return;
    const d=document.createElement('dialog');d.id='vi_zoom';d.setAttribute('aria-label','查看原图');
    d.innerHTML='<button aria-label="关闭大图">×</button><img alt=""><p></p>';
    d.querySelector('img').src=img.src;d.querySelector('p').textContent=img.alt;
    d.onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  }
  function card(g){
    const v=g.video;if(!v?.frames?.length) return '';
    const f=v.frames[v.cover]||v.frames[0];
    return `<button class="vi-cover" data-open="${esc(g.id)}" aria-label="查看${esc(g.name)}的图文规则">${image(f)}<span>${ico('image')}${esc(f.caption||'原片截图')}</span></button>`;
  }
  function photo(f){
    const label=f.manual?'手动更换':time(f.at);
    return `<button class="vi-photo" data-vi="zoom" aria-label="放大 ${label} 的截图">${image(f)}<time>${label}</time></button>`;
  }
  function detail(g){
    const v=g.video;if(!v?.frames?.length) return '';
    return `<section class="msection vi-detail"><h3>${v.frames[0].manual?'记忆图':'原片截图'}</h3>${sourceLine(v.source)}<div class="vi-grid">`+
      v.frames.map((f,i)=>`<figure>${photo(f)}<figcaption>${esc(f.caption||'玩法截图')}</figcaption></figure>`).join('')+'</div>'+
      (v.suggestions?`<div class="vi-note"><strong>生日会建议与待确认项</strong>${esc(v.suggestions)}</div>`:'')+'</section>';
  }
  function edit(game){
    reset();
    if(!game.video) return;
    const v=structuredClone(game.video);
    v.selected=[v.frames[v.cover]?v.cover:0];
    v.suggestions=String(v.suggestions||'');
    v.expanded=false;editor=v;
    const root=$('#vi_editor');
    root.innerHTML=sourceLine(v.source)+`<div class="vi-head"><strong>记忆图 · 只保存一张</strong><div><button data-vi="rules">核对规则 ↓</button><button data-vi="toggle" aria-expanded="false" aria-controls="vi_all">管理截图</button></div></div>
      <div id="vi_all" hidden></div><div class="vi-grid" id="vi_chosen"></div>
      <div class="vi-hint">点图放大。原片未提供的赛制和口令只作为建议。</div>
      <label class="vi-suggestions">生日会建议与待确认项<textarea id="vi_advice" class="field" rows="3" maxlength="500" placeholder="记录片中未交代的规则，例如分组、赛制和判胜方式。">${esc(v.suggestions)}</textarea></label>
      <label class="vi-suggestions">推荐每组人数（可选，加入本次生日会时带入）<input id="vi_groups" class="field" value="${esc((v.groupSizes||[]).join('、'))}" placeholder="例如 6、6 表示两队各 6 人"></label>`;
    root.oninput=e=>{
      if(e.target.id==='vi_advice') v.suggestions=e.target.value;
      else if(e.target.hasAttribute('data-caption')) v.frames[Number(e.target.dataset.caption)].caption=e.target.value;
    };
    $('#e_save').textContent=game.id?'保存修改':'保存到游戏库';
    const file=document.createElement('input');file.type='file';file.accept='image/jpeg,image/png,image/webp';file.hidden=true;root.append(file);
    file.onchange=async()=>{
      const pic=file.files[0];if(!pic) return;
      try{
        if(pic.size>12*1024*1024) throw Error();
        const img=await createImageBitmap(pic),canvas=document.createElement('canvas');
        const ratio=Math.min(1,640/Math.max(img.width,img.height));
        canvas.width=Math.round(img.width*ratio);canvas.height=Math.round(img.height*ratio);
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();
        if(v!==editor) return;
        v.frames.push({src:canvas.toDataURL('image/jpeg',.82),at:0,caption:'手动更换的截图',manual:true});
        changeShot('select',v.frames.length-1);
      }catch{alert('请选择 12 MB 以内的有效截图。');}
    };
    renderShots();
  }
  function renderShots(){
    const v=editor,chosen=$('#vi_chosen'),all=$('#vi_all'),toggle=$('#vi_editor [data-vi="toggle"]');
    toggle.textContent=v.frames.length===1?'更换截图':v.expanded?'收起画面':'从原片换一张';
    toggle.setAttribute('aria-expanded',String(v.expanded));
    all.hidden=!v.expanded;
    all.innerHTML=v.expanded?'<div class="vi-hint">点一下即替换当前画面，不会多存一张。</div><div class="vi-choices">'+
      v.frames.map((f,i)=>`<button class="vi-photo" data-vi="select" data-idx="${i}" aria-pressed="${v.cover===i}" aria-label="选择 ${time(f.at)} 的截图">${image(f)}<time>${time(f.at)}</time></button>`).join('')+'</div>':'';
    const i=v.selected[0],f=v.frames[i];
    chosen.innerHTML=`<figure>${photo(f)}<input class="field" maxlength="32" data-caption="${i}" aria-label="截图说明" value="${esc(f.caption)}" placeholder="简短描述这个动作"></figure>`;
    hydrate($('#vi_editor'));
  }
  function changeShot(act,i){
    const v=editor;
    if(act==='toggle'&&v.frames.length===1){$('#vi_editor input[type=file]').click();return;}
    if(act==='toggle') v.expanded=!v.expanded;
    else if(act==='select'&&v.frames[i]){v.selected=[i];v.cover=i;v.expanded=false;}
    else return;
    renderShots();
  }
  return {init,empty,stored,cache,card,detail,hydrate,reset,panel,mount,accept,run,edit,prepare,discard,commit,remove,isShare};
})();
