/* Only user content crosses devices. No sync code, tokens, API settings, or video bytes. */
var PrivateSync = (function(){
  'use strict';
  const REPO='AHH20250507/bgh-sync-data', BASE='https://api.github.com/repos/'+REPO;
  const ROOT='/contents/workbench-v2/', MAIN='main', LIB='library.json', QUEUE='queue.json';
  const ID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const JPEG=/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/;
  let token='', verified=0, jobs=[], timer, syncing=false, again=false, checking=false;
  let lastMessage='仅保存在本机', tabBlocked=false;
  // This port lives only in the paired tabs. It is not an access token and is
  // never persisted or passed to the GitHub REST client.
  const DESKTOP='http://127.0.0.1:8741';
  let peer=null, port=null, connected=false, seq=0, watch=null;
  const replies=new Map();
  const online=()=>!!token||connected;
  function desktopMessage(msg){
    if($('#s_credentials')) $('#s_credentials').hidden=connected;
    for(const el of document.querySelectorAll('[data-desktop-status]')) el.textContent=msg;
    for(const el of document.querySelectorAll('[data-desktop-start]')) el.hidden=connected;
  }
  function closeDesktop(msg){
    if(port){port.postMessage({type:'stop'});port.close();}
    peer=null;port=null;connected=false;verified=0;clearInterval(watch);
    for(const reply of [...replies.values()]) reply({status:503});
    jobs=[];++revision;renderJobs();desktopMessage(msg);
    if(!token&&!tabBlocked) setStatus('off',msg);
  }
  function viaDesktop(path,opts={}){
    if(!port||!peer||peer.closed) return Promise.reject(Error('电脑助手已断开，请重新连接。'));
    const current=port,id=++seq;
    return new Promise((resolve,reject)=>{
      const expire=setTimeout(()=>{replies.delete(id);reject(Error('电脑助手未响应，请检查连接后再试。'));},78000);
      replies.set(id,({status,result})=>{
        clearTimeout(expire);replies.delete(id);
        if(current!==port) return reject(Error('电脑已断开，未继续同步。'));
        if(status===404&&opts.optional) return resolve(null);
        if(status===200) return resolve(result);
        const e=Error(status===409?'另一台设备刚刚更新了数据，请重新同步。':status===400?'本机助手未接受这份数据，请检查备份。':'请检查电脑助手和 GitHub 登录是否正常。');
        e.conflict=status===409;reject(e);
      });
      current.postMessage({id,path,method:opts.method||'GET',body:opts.body});
    });
  }
  function watchPeer(){
    clearInterval(watch);
    watch=setInterval(()=>{if(!peer||peer.closed) closeDesktop('电脑助手已关闭。请重新连接。');},1500);
  }
  function openDesktop(){
    if(tabBlocked||LOCAL_PREVIEW||token||connected) return;
    if(peer&&!peer.closed&&port){peer.focus();return;}
    peer=window.open(DESKTOP+'/','_blank');
    desktopMessage(peer?'请在电脑助手里确认连接。若无法打开，请先启动「连接生日会工作台」。':'请允许打开电脑助手，再试一次。');
    if(peer) watchPeer();
  }
  async function receiveDesktop(e){
    if(e.origin!==DESKTOP||!peer||e.source!==peer||tabBlocked||token||port) return;
    if(e.data?.type==='bgh:hello'){peer.postMessage({type:'bgh:request'},DESKTOP);return;}
    if(e.data?.type!=='bgh:port'||e.ports.length!==1) return;
    const current=port=e.ports[0];
    current.onmessage=({data})=>{
      if(port!==current) return;
      if(data.type==='stop') closeDesktop('电脑助手已断开，本机内容保留。');
      else replies.get(data.id)?.(data);
    };
    verified=0;setStatus('busy','正在连接电脑助手…');
    try{
      await verify(true);
      if(port!==current||token||tabBlocked) return;
      connected=true;current.postMessage({type:'active'});
      desktopMessage('本机 GitHub 已连接。使用期间请保留助手页面。');
      if($('#ai_text')) $('#ai_status').textContent='连接成功，可以继续解析。';
      setStatus('ok','已通过电脑连接私有库。');
      await Promise.all([sync(),refreshJobs()]);VideoImport.hydrate($('#grid'));
    }catch(err){if(port===current) closeDesktop(err.message);}
  }
  function desktopButton(){
    if(token) return '';
    return `<div class="desktop-connect"><button type="button" class="btn sm" data-desktop-start ${connected?'hidden':''}>用这台电脑连接</button><span class="ehint" role="status" data-desktop-status>${connected?'本机 GitHub 已连接。使用期间请保留助手页面。':'电脑先启动「连接生日会工作台」，无需填令牌。手机请在设置中单独授权。'}</span></div>`;
  }
  const encode=s=>{
    const bytes=new TextEncoder().encode(s);
    if(bytes.length>900000) throw Error('单份记录超过 900 KB。请先导出备份，再整理历史记录。');
    let binary='';
    for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(binary);
  };
  const decode=s=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0))));
  const authKey=()=>KEY+':device';
  function setStatus(mode,msg){
    lastMessage=msg;
    const dot=$('#syncDot');
    dot.style.background=({off:'#aaa',ok:'#228554',init:'#228554',busy:'#cc7700',err:'#c13630'})[mode];
    dot.title=msg;dot.setAttribute('aria-label',msg);
    for(const s of [$('#sync_info'),$('#sync_notice')]) if(s){
      s.textContent=msg;s.dataset.mode=mode;
      if(s.id==='sync_notice') s.hidden=mode!=='err'&&mode!=='init';
    }
  }
  async function request(path,opts={}){
    if(port) return viaDesktop(path,opts);
    const credential=token;
    if(!credential) throw Error('请先连接电脑助手，或在设备设置里授权。');
    const ctl=new AbortController(), timeout=setTimeout(()=>ctl.abort(),30000);
    try{
      const r=await fetch(BASE+path,{method:opts.method||'GET',signal:ctl.signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer '+credential,Accept:'application/vnd.github+json',...(opts.body?{'Content-Type':'application/json'}:{})},
        body:opts.body?JSON.stringify(opts.body):undefined});
      if(token!==credential) throw Error('设备已断开。');
      if(opts.optional&&r.status===404) return null;
      if(!r.ok){
        const e=Error([409,422].includes(r.status)?'另一台设备刚刚更新了数据，请重新同步。':
          [401,403,404].includes(r.status)?'请检查 GitHub 令牌、私有库权限和请求额度。':'GitHub 暂时无法访问（'+r.status+'）。');
        e.conflict=[409,422].includes(r.status);throw e;
      }
      return await r.json();
    }catch(e){if(e.name==='AbortError'||e.name==='TypeError') throw Error('GitHub 连接中断，本机数据已保留。');throw e;}
    finally{clearTimeout(timeout);}
  }
  async function verify(force=false){
    if(!force&&verified>Date.now()-120000) return;
    const repo=await request('');
    if(repo.private!==true||repo.full_name?.toLowerCase()!==REPO.toLowerCase()) throw Error('目标不是指定的私有仓库，已停止同步。');
    verified=Date.now();
  }
  async function read(file, binary=false){
    await verify();
    const r=await request(ROOT+file+'?ref='+MAIN,{optional:true});
    if(!r) return null;
    if(!r.content||r.encoding!=='base64'||!r.sha) throw Error('远端文件格式或大小异常，未覆盖数据。');
    return {sha:r.sha,value:binary?r.content.replace(/\s/g,''):decode(r.content)};
  }
  async function write(file,value,sha,binary=false){
    await verify(true);
    const content=binary?value:encode(JSON.stringify(value));
    const r=await request(ROOT+file,{method:'PUT',body:{message:'Update personal workbench '+(binary?'cover':file),branch:MAIN,content,...(sha?{sha}:{})}});
    if(!r.content?.sha) throw Error('GitHub 未确认保存结果，请重新同步。');
    return r.content.sha;
  }
  function payload(s){
    const {stars,logs,user,edits,hidden,aiGames,cur,_ts}=s;
    const ai={scriptPresets:s.ai?.scriptPresets||['warm','time','link','ending'],scriptCustom:s.ai?.scriptCustom||''};
    return {stars,logs,user,edits,hidden,aiGames:aiGames||[],cur,ai,_ts:_ts||0};
  }
  function keysOf(data){
    return [...new Set([...data.user,...Object.values(data.edits)].flatMap(g=>(g.video?.frames||[]).map(f=>f.key)))];
  }
  function checked(v){
    if(!v||!['stars','logs','user','hidden'].every(k=>Array.isArray(v[k]))||!Array.isArray(v.cur?.items)||
       !v.edits||typeof v.edits!=='object'||Array.isArray(v.edits)||!Array.isArray(v.aiGames||[])||
       !v.logs.every(l=>Array.isArray(l?.gids))||!v.user.every(g=>g&&typeof g.name==='string'&&/^[\w-]+$/.test(g.id)&&
         ['venue','steps','props','variants','pits'].every(k=>Array.isArray(g[k]))&&(!g.video||(g.video.source&&g.video.frames?.length===1)))||
       !keysOf(v).every(k=>ID.test(k))||!Array.isArray(v.ai?.scriptPresets||[])||typeof (v.ai?.scriptCustom||'')!=='string'){
      throw Error('数据格式不完整，未覆盖本机或远端。');
    }
    const clean=payload(v);
    // No markup is expected in imported records, including fields rendered as numbers.
    for(const game of v.user){
      const nums=[game.min,game.max,game.dur,game.noise,game.move,...game.props.flatMap(p=>[p?.q,p?.p])];
      if(nums.some(n=>n!=null&&!Number.isFinite(Number(n)))) throw Error('导入记录含有无效数字。');
    }
    if(/data:(image|video)\//i.test(JSON.stringify(clean))) throw Error('记录中含有未分离的媒体，已暂停同步。');
    return clean;
  }
  function count(v){return `${v.user.length} 个自建游戏、${v.stars.length} 项收藏、${v.logs.length} 条往期记录、${v.cur.items.length} 项本次安排`;}
  function hasData(v){return !!(v.user.length||v.logs.length||v.stars.length||v.hidden.length||Object.keys(v.edits).length||v.aiGames?.length||v.cur.items.length||v.cur.name||v.cur.date||v.cur.script||v.cur.theme||v.cur.people||v.cur.who||v.cur.scriptReq||v.cur.aiPlanReq||v.cur.aiPlan?.length||v.ai?.scriptCustom||v._ts);}
  const coverName=k=>{if(typeof k!=='string'||!ID.test(k)) throw Error('封面标识无效。');return 'covers/'+k+'.jpg';};
  async function cover(k){
    const local=await VideoImport.stored(k);
    if(JPEG.test(local)) return local;
    const file=await read(coverName(k),true);
    const src='data:image/jpeg;base64,'+(file?.value||'');
    if(!JPEG.test(src)||src.length>610000) throw Error('无法读取原片截图。请检查私有库或重新同步。');
    await VideoImport.cache(k,src);return src;
  }
  async function publishCovers(data){
    const known=new Set(state.sync.covers||[]);
    for(const k of keysOf(data)){
      if(known.has(k)) continue;
      const name=coverName(k), existing=await read(name,true);
      const src=await VideoImport.stored(k);
      if(existing){
        if(!existing.value.startsWith('/9j/')||src&&existing.value!==src.split(',')[1]) throw Error('封面内容不一致，请先导出备份。');
      }else{
        if(!JPEG.test(src)||src.length>610000) throw Error('没有可同步的原片截图，未上传不完整的游戏。');
        await write(name,src.split(',')[1],null,true);
      }
    }
  }
  function apply(data,base,dirty=false){
    const copy=checked(data), prev=state;
    state={...state,...copy,cur:{...blankPlan(),...copy.cur},ai:{...state.ai,...copy.ai},sync:{base,dirty,covers:dirty?[]:keysOf(copy)}};
    try{if(!rawSave()) throw Error('本机空间不足或其他标签页已更新，请先导出备份。');syncPlanInputs(); refreshAll();}
    catch(e){state=prev;rawSave();syncPlanInputs();refreshAll();throw e;}
  }
  async function pull(file,stamp,manual){
    const next=checked(file.value);
    for(const k of keysOf(next)) await cover(k);
    if(JSON.stringify(payload(state))!==stamp||tabBlocked) throw Error('读取期间本机有更新，请再次同步。');
    if(!manual&&(!$('#modal').hidden||document.activeElement?.matches('input,textarea,select'))) throw Error('当前正在编辑，稍后自动同步。');
    apply(next,file.sha);
  }
  let activeSync=null;
  function sync(manual=false){
    if(activeSync){
      if(manual) return activeSync.then(()=>sync(true));
      again=true;return activeSync;
    }
    activeSync=performSync(manual).finally(()=>{activeSync=null;});
    return activeSync;
  }
  async function performSync(manual){
    if(!online()||tabBlocked) return;
    clearTimeout(timer);syncing=true;setStatus('busy','正在核对私有库…');
    try{
      const remote=await read(LIB), base=state.sync.base;
      const data=checked(structuredClone(payload(state))), stamp=JSON.stringify(data);
      if(!remote&&base) throw Error('找不到已连接的资料库，已停止自动写入。');
      if(remote){
        const other=checked(remote.value);
        if(JSON.stringify(other)===stamp){
          state.sync={base:remote.sha,dirty:false,covers:keysOf(data)};
          if(!rawSave()) throw Error('无法记录同步状态。');
        }else if(remote.sha!==base){
          if((!base&&hasData(data))||(base&&state.sync.dirty)){
            if(!manual||!confirm('两端内容不同。\n本机：'+count(data)+'。\n私有库：'+count(other)+'。\n确定：先导出本机备份，再使用私有库版本。取消：保留两端原样。')) throw Error('两端有不同修改，已暂停覆盖。请到设置中核对。');
            await backup();
          }
          if(!manual&&(!$('#modal').hidden||document.activeElement?.matches('input,textarea,select'))){setStatus('busy','编辑结束后同步新内容');return;}
          await pull(remote,stamp,manual);
        }
      }else if(!hasData(data)){
        setStatus('ok','已连接，等待从有数据的设备首次同步。');return;
      }else{
        if(!manual&&connected){setStatus('init','视频任务已连接。首次同步游戏库，请在资料最齐的设备上点设置 → 立即同步。');return;}
        if(!manual||!confirm('首次同步：'+count(data)+'。\n请确认这是数据最完整的设备。将先导出备份，再写入私有库的新目录，不改旧文件。')) throw Error('请在数据最完整的设备上进入设置，点「立即同步」初始化。');
        await backup();
      }
      if(!remote||state.sync.dirty){
        if(tabBlocked||JSON.stringify(payload(state))!==stamp) throw Error('本机正在编辑，请稍后同步。');
        await publishCovers(data);
        if(tabBlocked) throw Error('其他标签页已更新，请刷新。');
        const sha=await write(LIB,data,base);
        if(!base){
          const check=await read(LIB);
          if(check?.sha!==sha||JSON.stringify(checked(check.value))!==stamp) throw Error('首次写入未通过回读核对，请重新同步。');
        }
        const dirty=JSON.stringify(payload(state))!==stamp;
        state.sync={base:sha,dirty,covers:keysOf(data)};
        if(!rawSave()) throw Error('本机未记下同步状态，请重新打开工作台。');
        if(dirty) again=true;
      }
      setStatus('ok','已同步 · '+count(state));
      if(!state.sync.dirty) await acknowledge();
    }catch(e){setStatus('err',e.message||'同步失败，已保留本机内容。');}
    finally{syncing=false;if(again){again=false;schedule();}}
  }
  function schedule(){
    if(!online()||tabBlocked) return;
    setStatus('busy','本机已保存，等待同步…');
    clearTimeout(timer);timer=setTimeout(()=>sync(),1500);
  }
  function blockTab(reason){tabBlocked=true;readOnly=true;setStatus('err',reason||'另一个标签页已保存。请导出未保存的修改后刷新此页。');}
  async function backup(){
    const data=checked(structuredClone(payload(state))), covers={};
    for(const k of keysOf(data)) covers[k]=await cover(k);
    const blob=new Blob([JSON.stringify({format:'bgh-v2',data,covers})],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='生日会备份-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  async function restore(file){
    if(!file||file.size>80*1024*1024) throw Error('请选择 80 MB 以内的备份文件。');
    if(syncing||tabBlocked) throw Error('同步中或有其他标签页更新，请稍后重试。');
    const item=JSON.parse(await file.text()), data=checked(item.format==='bgh-v2'?item.data:item.payload||item);
    if(!confirm('恢复这份备份？包含'+count(data)+'。当前内容会先导出。')) return;
    const before=JSON.stringify(payload(state));
    if(hasData(state)) await backup();
    for(const k of keysOf(data)){
      const src=item.covers?.[k];
      if(!JPEG.test(src)||src.length>610000) throw Error('备份中缺失原片截图。');
      const old=await VideoImport.stored(k);
      if(old&&old!==src) throw Error('备份中的封面不一致。');
      await VideoImport.cache(k,src);
    }
    if(before!==JSON.stringify(payload(state))||syncing) throw Error('本机内容有变化，请重试。');
    apply(data,state.sync.base,true);schedule();alert('已恢复：'+count(state));
  }
  async function queue(){
    const f=await read(QUEUE), list=f?.value??[];
    if(!Array.isArray(list)||list.length>20||list.some(j=>typeof j?.link!=='string'||typeof j?.id!=='string'||!ID.test(j.id)||!['pending','processing','failed','ready'].includes(j.status))) throw Error('任务列表格式异常，未覆盖。');
    return {list,sha:f?.sha};
  }
  let revision=0;
  async function changeJobs(edit){
    for(let i=0;i<3;i++){
      const {list,sha}=await queue();
      if(edit(list)===false){jobs=list;renderJobs();return false;}
      try{await write(QUEUE,list,sha);++revision;jobs=list;renderJobs();return true;}
      catch(e){if(!e.conflict||i===2) throw e;}
    }
  }
  async function enqueue(link){
    if(tabBlocked) throw Error('请刷新页面后再提交。');
    if(!online()) throw Error('请点「用这台电脑连接」再提交。手机请在设置中连接 GitHub 私有库。');
    const id=crypto.randomUUID();
    return changeJobs(list=>{
      if(list.some(j=>j.link.replace(/\/$/,'')===link.replace(/\/$/,''))) return false;
      if(list.length>=20) throw Error('最多暂存 20 条，请先处理已有草稿。');
      list.push({id,link,status:'pending',created:Date.now()});
    });
  }
  async function acknowledge(){
    const ids=new Set(state.user.map(g=>g.video?.jobId).filter(Boolean));
    if(!jobs.some(j=>ids.has(j.id)&&j.status==='ready')) return;
    await changeJobs(list=>{
      const kept=list.filter(j=>!ids.has(j.id)||j.status!=='ready');
      if(list.length===kept.length) return false;
      list.splice(0,list.length,...kept);
    });
  }
  async function refreshJobs(){
    if(!online()||checking||tabBlocked) return;
    const start=revision;checking=true;
    try{const {list}=await queue();if(start===revision&&online()){jobs=list;renderJobs();}}
    catch(e){setStatus('err','视频任务：'+e.message);}
    finally{checking=false;}
  }
  function renderJobs(){
    const el=$('#job_list');el.hidden=!jobs.length;
    const titles={pending:'等待电脑处理',processing:'正在分析画面',ready:'待确认',failed:'未能解析'};
    el.innerHTML=jobs.map(j=>{
      const saved=state.user.some(g=>g.video?.jobId===j.id);
      const button=(act,text)=>`<button class="btn sm" data-job="${j.id}" data-act="${act}">${text}</button>`;
      return `<div class="vi-job"><div><strong>${saved?'已保存，等待同步':titles[j.status]}</strong>　${esc(j.game?.name||j.link)}${j.error?'<p>'+esc(j.error)+'</p>':''}${j.status==='pending'?'<small style="display:block">链接已保存，不用重复提交。若一直在等待，请打开「生日会电脑助手」选 4 开始处理。首次使用请先选 1 设置密钥。</small>':''}</div><div class="tbtns">`+
        (!saved&&j.status==='ready'?button('review','查看草稿'):'')+(j.status==='failed'?button('retry','重试'):'')+(j.status!=='processing'&&!saved?button('remove','移除'):'')+'</div></div>';
    }).join('');
  }
  async function act(btn){
    const {job:id,act}=btn.dataset, j=jobs.find(x=>x.id===id);if(!j) return;
    btn.disabled=true;
    try{
      if(act==='review'){
        if(j.status!=='ready'||!Array.isArray(j.game?.steps)||j.game.steps.length<2||!j.game.steps.every(x=>typeof x==='string'&&x.trim())||!ID.test(j.frame?.key)||!/^\d{12,21}$/.test(j.source?.id)) throw Error('草稿缺少规则或截图。');
        const src=await cover(j.frame.key);
        const game=normalizeAI(j.game);game.variants=Array.isArray(j.game.variants)?j.game.variants.map(String):[];
        game.video={jobId:id,source:j.source,cover:0,frames:[{...j.frame,src}],suggestions:String(j.game.suggestions||''),groupSizes:Array.isArray(j.game.groupSizes)?j.game.groupSizes:[]};
        openEditor(null,game);return;
      }
      if(act==='remove'&&!confirm('从待办中移除这条链接及其草稿？不会删除游戏库记录。')) return;
      await changeJobs(list=>{
        const i=list.findIndex(x=>x.id===id);if(i<0||list[i].status!==j.status) return false;
        if(act==='retry'&&j.status==='failed') list[i]={id,link:j.link,status:'pending',created:Date.now()};
        else if(act==='remove'&&j.status!=='processing') list.splice(i,1);else return false;
      });
    }catch(e){alert(e.message);}finally{btn.disabled=false;}
  }
  function settings(){
    if(LOCAL_PREVIEW) return '<div class="vi-note">本机演示与正式游戏库隔离。可导出本机备份。</div>';
    return `<div class="msection"><h3>GitHub 私有同步</h3><p id="sync_info" class="ehint">${esc(lastMessage)}</p>
      ${token?'':desktopButton()}
      <div id="s_credentials" ${connected?'hidden':''}><div class="efield"><label for="s_token">设备令牌 · 仅授权 bgh-sync-data 读写内容</label><input class="field" id="s_token" type="password" autocomplete="off" placeholder="${token?'已连接，留空不变':'粘贴 GitHub 细粒度令牌'}"></div>
      <label class="vi-hint"><input type="checkbox" id="s_remember" ${localStorage.getItem(authKey())?'checked':''}> 在此私人设备记住令牌（同域网页可读取）</label></div>
      <p class="ehint">首次请从数据最完整的设备开始。仅同步游戏、封面与工作台内容，AI 密钥不上传。</p>
      <div class="tbtns"><button class="btn sm" id="s_sync">立即同步</button><button class="btn sm" id="s_off">断开此设备</button></div></div>`;
  }
  async function connect(manual){
    if(LOCAL_PREVIEW||tabBlocked) return;
    const input=$('#s_token'),remember=$('#s_remember').checked;
    const val=input.value.trim();
    if(connected){
      if(val){setStatus('err','请先断开电脑助手，再切换到设备令牌。');return;}
      await sync(manual);await refreshJobs();return;
    }
    if(val&&peer) closeDesktop('已取消电脑连接。');
    if(val&&!/^github_pat_[A-Za-z0-9_]+$/.test(val)){
      setStatus('err','这里需要 GitHub 细粒度令牌，不是 AI 密钥。请只授权私有数据仓库。');return;
    }
    if(val){token=val;verified=0;$('#s_token').value='';}
    if(!token){if(manual) setStatus('err','请点「用这台电脑连接」，或在本设备填写令牌。');return;}
    try{
      await verify(true);
      if(!input.isConnected||!token) return;
      localStorage.removeItem(authKey());sessionStorage.removeItem(authKey());
      (remember?localStorage:sessionStorage).setItem(authKey(),token);
      await sync(manual);await refreshJobs();VideoImport.hydrate($('#grid'));
    }catch(e){setStatus('err',e.message);}
  }
  function disconnect(){
    if(peer){closeDesktop('已断开电脑连接，本机内容保留。');openSettings();return;}
    token='';verified=0;localStorage.removeItem(authKey());sessionStorage.removeItem(authKey());
    jobs=[];++revision;renderJobs();setStatus('off','已断开，本机内容保留。');openSettings();
  }
  function init(){
    $('#modal').addEventListener('click',e=>{
      if(e.target.id==='s_off') disconnect();
      if(e.target.id==='s_backup') backup().catch(e=>alert(e.message));
      if(e.target.id==='s_restore') $('#s_file').click();
    });
    $('#modal').addEventListener('change',e=>{if(e.target.id==='s_file') restore(e.target.files[0]).catch(e=>alert(e.message));});
    $('#sync_notice').onclick=openSettings;$('#syncDot').onclick=openSettings;
    $('#job_list').onclick=e=>{const b=e.target.closest('[data-job]');if(b) act(b);};
    window.addEventListener('storage',e=>{if(e.key===KEY&&e.newValue!==localSnapshot) blockTab();});
    if(LOCAL_PREVIEW||tabBlocked) return;
    window.addEventListener('message',receiveDesktop);
    document.addEventListener('click',e=>{if(e.target.closest('[data-desktop-start]')) openDesktop();});
    if(location.hash==='#desktop'&&window.opener){
      peer=window.opener;watchPeer();peer.postMessage({type:'bgh:request'},DESKTOP);
    }else token=sessionStorage.getItem(authKey())||localStorage.getItem(authKey())||'';
    const tick=async()=>{if(!document.hidden&&online()&&!tabBlocked){await sync();await refreshJobs();}};
    window.addEventListener('online',tick);window.addEventListener('focus',tick);
    document.addEventListener('visibilitychange',tick);setInterval(tick,45000);tick();
  }
  return {init,schedule,settings,connect,cover,enqueue,blockTab,checked,payload,refreshJobs,online,desktopButton,reviewed:link=>connected?viaDesktop(link,{method:'REVIEW'}):null};
})();
