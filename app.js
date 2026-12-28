var CATS = ['破冰暖场','分组对抗','爆笑整蛊','协作挑战','温情收尾'];

var GAMES = [];

var LOCAL_PREVIEW = ['127.0.0.1','localhost',''].includes(location.hostname);
var KEY=LOCAL_PREVIEW?'bgh_preview_github_v2':'bgh_github_v2';
var AI_DEF={url:'https://ai666.live/v1',key:'',model:'gpt-6.3-astra'};
function blankPlan(){ return {id:'',name:'',theme:'',who:'',date:'',people:'',items:[],scriptReq:'',script:'',aiPlanReq:'',aiPlan:[],archived:false}; }
var state={stars:[],logs:[],user:[],edits:{},hidden:[],aiGames:[],cur:blankPlan(),
  ai:{...AI_DEF,scriptPresets:['warm','time','link','ending'],scriptCustom:''},sync:{base:null,dirty:false,covers:[]},_ts:0};
var localSnapshot=null, readOnly=false, justMigrated=false;
function ico(name){
  var p={search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',filter:'<path d="M4 5h16M7 12h10M10 19h4"/>',plus:'<path d="M12 5v14M5 12h14"/>',spark:'<path d="m12 3 1.7 6.3L20 11l-6.3 1.7L12 19l-1.7-6.3L4 11l6.3-1.7L12 3Z"/>',eye:'<path d="M2.5 12s3.3-5 9.5-5 9.5 5 9.5 5-3.3 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/>',trash:'<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/>',copy:'<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V5a2 2 0 0 1 2-2h8"/>',edit:'<path d="m4 16-.8 4.8L8 20l11-11a2.8 2.8 0 0 0-4-4L4 16Z"/>',save:'<path d="M5 4h12l3 3v13H5zM8 4v6h8V4M8 20v-6h8v6"/>',image:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 2-2 6 5"/>',refresh:'<path d="M20 11a8 8 0 0 0-14.7-4L3 10M3 5v5h5M4 13a8 8 0 0 0 14.7 4L21 14m0 5v-5h-5"/>',arrowUp:'<path d="m6 14 6-6 6 6"/>',arrowDown:'<path d="m6 10 6 6 6-6"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>'};
  return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+(p[name]||'')+'</svg>';
}
function rawSave(dirty=false){
  if(readOnly) return false;
  try{
    if(localStorage.getItem(KEY)!==localSnapshot){PrivateSync.blockTab();return false;}
    const sync={...state.sync,dirty:dirty||state.sync.dirty};
    const data=PrivateSync.payload(state);
    const saved=JSON.stringify({...data,sync,ai:{...data.ai,url:state.ai.url,model:state.ai.model,defaultModel:AI_DEF.model}});
    if(saved!==localSnapshot) localStorage.setItem(KEY,saved);
    localSnapshot=saved;state.sync=sync;return true;
  }catch(e){ return false; }
}
function scheduleSync(){PrivateSync.schedule();}
function save(){
  state._ts=Date.now();
  if(!rawSave(true)){alert('未能写入本机，请先导出备份，检查可用空间和其他标签页。');return;}
  scheduleSync();
}
function load(){
  try{
    localSnapshot=localStorage.getItem(KEY);
    // Only read the original browser copy. Do not copy old credentials or write back to it.
    const text=localSnapshot||(!LOCAL_PREVIEW&&localStorage.getItem('bgh_v1'));
    if(!text) return;
    const r=JSON.parse(text), data=PrivateSync.checked(r);
    const ai={...state.ai,...data.ai};
    if(localSnapshot){
      ai.url=r.ai.url||AI_DEF.url;
      // Old snapshots saved the bundled model even when the user never chose one.
      const previousDefault=r.ai.defaultModel||'gpt-5.6-sol';
      const followDefault=ai.url.replace(/\/+$/,'')===AI_DEF.url && r.ai.model===previousDefault;
      ai.model=followDefault?AI_DEF.model:(r.ai.model||AI_DEF.model);
    }
    state={...state,...data,cur:{...blankPlan(),...data.cur},ai,sync:localSnapshot?r.sync:state.sync};
    justMigrated=!localSnapshot;
    if(!localSnapshot&&!rawSave()) throw Error('无法复制原有内容');
  }catch(e){readOnly=true;PrivateSync.blockTab('本机数据未能完整读取，已暂停同步。');alert('旧数据未能完整读取，已暂停同步。原有记录不会被改写，请先核对浏览器备份。');}
}
function ALL(){
  var out=[];
  GAMES.forEach(function(g){
    if(state.hidden.indexOf(g.id)>=0) return;
    out.push(state.edits[g.id] ? Object.assign({}, g, state.edits[g.id]) : g);
  });
  state.user.forEach(function(g){ if(state.hidden.indexOf(g.id)<0) out.push(g); });
  return out;
}
function isCustom(id){ return String(id).indexOf('u_')===0; }

var FCFG = [
  {k:'cat',   label:'环节', opts:CATS},
  {k:'ppl',   label:'人数', opts:['10人以下','10-20人','20-50人','50人以上']},
  {k:'dur',   label:'时长', opts:['5分钟内','5-15分钟','15-30分钟','30分钟以上']},
  {k:'venue', label:'场地', opts:['会议室','开阔场地','户外','座位上']},
  {k:'plv',   label:'道具', opts:['无道具','纸笔','手机','需采购']},
  {k:'noise', label:'音量', opts:['安静','中等','吵闹']}
];
var PRANGE = {'10人以下':[1,10],'10-20人':[10,20],'20-50人':[20,50],'50人以上':[50,999]};
var DRANGE = {'5分钟内':[0,5],'5-15分钟':[5,15],'15-30分钟':[15,30],'30分钟以上':[30,999]};
var NVAL = {'安静':1,'中等':2,'吵闹':3};
var NTXT = {1:'安静',2:'中等',3:'吵闹'};
var MTXT = {1:'原地',2:'走动',3:'跑动'};
var CAT_COLOR={'破冰暖场':'#0071e3','分组对抗':'#ff9500','爆笑整蛊':'#ff2d55','协作挑战':'#34c759','温情收尾':'#af52de','过渡':'#8e8e93'};
var CAT_TINT={'破冰暖场':'#e8f2fd','分组对抗':'#fff1e3','爆笑整蛊':'#ffe9ee','协作挑战':'#e7f8ec','温情收尾':'#f4ecfb','过渡':'#f2f2f4'};
function catStyle(cat){ return 'color:'+(CAT_COLOR[cat]||'#6e6e73')+';background:'+(CAT_TINT[cat]||'#f2f2f4'); }
var F = {cat:'',ppl:'',dur:'',venue:'',plv:'',noise:'',shy:false,star:false,fresh:false,q:'',collapsed:true};

function $(s){ return document.querySelector(s); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function gid(id){ var a=ALL(); for(var i=0;i<a.length;i++){ if(a[i].id===id) return a[i]; } return null; }
function starred(id){ return state.stars.indexOf(id)>=0; }
function lastPlayed(id){
  var d='';
  state.logs.forEach(function(l){ if(l.gids.indexOf(id)>=0 && l.date>d) d=l.date; });
  return d;
}
function daysAgo(ds){
  if(!ds) return 99999;
  var t=new Date(ds).getTime(); if(isNaN(t)) return 99999;
  return Math.floor((Date.now()-t)/86400000);
}
function playsCount(id){
  var n=0;
  state.logs.forEach(function(l){ if(l.gids && l.gids.indexOf(id)>=0) n++; });
  return n;
}
function inPlan(id){ for(var i=0;i<state.cur.items.length;i++){ if(state.cur.items[i].gid===id) return true; } return false; }

function match(g){
  if(F.cat && g.cat!==F.cat) return false;
  if(F.ppl){ var r=PRANGE[F.ppl]; if(!(g.min<=r[1] && g.max>=r[0])) return false; }
  if(F.dur){ var d=DRANGE[F.dur]; if(!(g.dur<=d[1] && g.dur>=d[0])) return false; }
  if(F.venue && g.venue.indexOf(F.venue)<0) return false;
  if(F.plv && g.pl!==F.plv) return false;
  if(F.noise && g.noise!==NVAL[F.noise]) return false;
  if(F.shy && !g.shy) return false;
  if(F.star && !starred(g.id)) return false;
  if(F.fresh && daysAgo(lastPlayed(g.id))<180) return false;
  if(F.q){
    var q=F.q.toLowerCase();
    var hay=(g.name+' '+g.cat+' '+g.desc+' '+(g.variants||[]).join(' ')).toLowerCase();
    if(hay.indexOf(q)<0) return false;
  }
  return true;
}
function matched(){ return ALL().filter(match); }

function starSvg(on){
  return '<svg viewBox="0 0 24 24" fill="'+(on?'#e8a33d':'none')+'" stroke="'+(on?'#e8a33d':'#c7c7cc')+'" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2.6l3 6.1 6.7 1-4.9 4.7 1.2 6.7L12 18l-6 2.9 1.2-6.7-4.9-4.7 6.7-1z"/></svg>';
}

/* ---------- 游戏库 ---------- */
function filtersHtml(){
  var h='';
  FCFG.forEach(function(f){
    h+='<div class="frow"><div class="flabel">'+f.label+'</div><div class="chips">';
    h+='<button class="chip" data-k="'+f.k+'" data-v="">全部</button>';
    f.opts.forEach(function(o){
      h+='<button class="chip" data-k="'+f.k+'" data-v="'+esc(o)+'">'+esc(o)+'</button>';
    });
    h+='</div></div>';
  });
  h+='<div class="frow"><div class="flabel">筛选</div><div class="chips">';
  h+='<button class="chip ghost" data-k="shy" data-v="1">社恐友好</button>';
  h+='<button class="chip ghost" data-k="star" data-v="1">只看收藏</button>';
  h+='<button class="chip ghost" data-k="fresh" data-v="1">排除半年内玩过的</button>';
  h+='</div></div>';
  h+='<div class="filter-actions"><button class="btn sm" id="btnClear">清空筛选</button></div>';
  return h;
}
function syncFilters(){
  document.querySelectorAll('#filterBody .chip').forEach(function(b){
    var k=b.getAttribute('data-k'), v=b.getAttribute('data-v');
    var on = (k==='shy'||k==='star'||k==='fresh') ? !!F[k] : (!F[k] ? v==='' : F[k]===v);
    b.classList.toggle('on', on);
  });
}
function renderFilterSummary(){
  var parts=[];
  FCFG.forEach(function(f){ if(F[f.k]) parts.push(f.label+'：'+F[f.k]); });
  if(F.shy) parts.push('社恐友好');
  if(F.star) parts.push('只看收藏');
  if(F.fresh) parts.push('排除半年内玩过的');
  if(F.q) parts.push('搜索「'+F.q+'」');
  $('#filterSummary').textContent = parts.length? parts.join(' · ') : '未选择筛选条件';
  $('#btnToggleFilter').textContent = F.collapsed? '展开筛选' : '收起筛选';
  $('#filterBody').hidden = F.collapsed;
}
$('#filterBody').innerHTML = filtersHtml();
$('#filters').addEventListener('click', function(e){
  if(e.target.id==='btnClear'){
    F={cat:'',ppl:'',dur:'',venue:'',plv:'',noise:'',shy:false,star:false,fresh:false,q:'',collapsed:false};
    renderLib();
    return;
  }
  var b=e.target.closest('.chip'); if(!b) return;
  var k=b.getAttribute('data-k'), v=b.getAttribute('data-v');
  if(k==='shy'||k==='star'||k==='fresh'){ F[k]=!F[k]; } else { F[k]=v; }
  renderLib();
});
$('#filters').addEventListener('input', function(e){
  if(e.target.id!=='q') return;
  F.q=e.target.value.trim();
  renderLib();
});
$('#btnToggleFilter').addEventListener('click', function(){
  F.collapsed=!F.collapsed;
  renderFilterSummary();
  syncFilters();
});

function cardHtml(g){
  var lp=lastPlayed(g.id), recent=daysAgo(lp)<180;
  var t='<div class="gcard'+(recent?' used':'')+'">';
  t+='<div class="ghead"><div class="gname">'+esc(g.name)+'</div>';
  t+='<button class="star" data-star="'+g.id+'" title="收藏">'+starSvg(starred(g.id))+'</button></div>';
  t+=VideoImport.card(g);
  t+='<div class="gtags">';
  t+='<span class="tag" style="'+catStyle(g.cat)+'">'+esc(g.cat)+'</span>';
  if(isCustom(g.id)) t+='<span class="tag cus">自定义</span>';
  t+='<span class="tag">'+g.min+'-'+g.max+' 人</span>';
  t+='<span class="tag">'+g.dur+' 分钟</span>';
  t+='<span class="tag">'+esc(g.venue.join(' / '))+'</span>';
  t+='<span class="tag'+(g.pl==='无道具'?' none':(g.pl==='需采购'?' buy':''))+'">'+esc(g.pl)+'</span>';
  t+='<span class="tag">'+NTXT[g.noise]+'</span>';
  if(g.shy) t+='<span class="tag none">社恐友好</span>';
  if(recent) t+='<span class="tag used">'+esc(lp)+' 玩过</span>';
  t+='</div>';
  t+='<div class="gdesc">'+esc(g.desc)+'</div>';
  t+='<div class="gfoot"><button class="btn sm" data-open="'+g.id+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.3-5 9.5-5 9.5 5 9.5 5-3.3 5-9.5 5-9.5-5-9.5-5Z"/><circle cx="12" cy="12" r="2.5"/></svg>详情</button>';
  t+='<button class="btn sm'+(inPlan(g.id)?'':' solid')+'" data-add="'+g.id+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'+(inPlan(g.id)?'移除':'加入')+'</button>';
  t+='<button class="btn sm ghost icon-only" data-del="'+g.id+'" title="删除游戏" aria-label="删除游戏"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg></button></div>';
  t+='</div>';
  return t;
}

function renderLib(){
  syncFilters();
  renderFilterSummary();
  var list=matched();
  $('#count').innerHTML='共 <b>'+list.length+'</b> 个游戏';
  $('#grid').innerHTML = list.length? list.map(cardHtml).join('') : VideoImport.empty(list,ALL().length);
  VideoImport.hydrate($('#grid'));
}

$('#grid').addEventListener('click', function(e){
  var s=e.target.closest('[data-star]');
  if(s){ var id=s.getAttribute('data-star');
    var i=state.stars.indexOf(id);
    if(i>=0) state.stars.splice(i,1); else state.stars.push(id);
    save(); renderLib(); return; }
  var o=e.target.closest('[data-open]');
  if(o){ openGame(o.getAttribute('data-open')); return; }
  var a=e.target.closest('[data-add]');
  if(a){ togglePlan(a.getAttribute('data-add')); renderLib(); renderPlan(); }
  var dl=e.target.closest('[data-del]');
  if(dl){ delGameFromLib(dl.getAttribute('data-del')); }
});

/* ---------- 详情弹窗 ---------- */
var currentGid=null;
function openGame(id){
  var g=gid(id); if(!g) return;
  window.scrollTo(0,0);
  currentGid=id;
  var lp=lastPlayed(g.id);
  var h='<div class="mbox">';
  h+='<button class="mclose">&times;</button>';
  h+='<div class="mtitle"><span class="herodot" style="background:'+CAT_COLOR[g.cat]+'"></span>'+esc(g.name)+'</div>';
  h+='<div class="msub"><span class="tag" style="'+catStyle(g.cat)+'">'+esc(g.cat)+'</span> &nbsp;'+(g.video?'建议 ':'')+g.min+'-'+g.max+' 人 · '+g.dur+' 分钟 · '+esc(g.venue.join(' / '))+' · '+esc(g.pl)+' · '+NTXT[g.noise]+' · '+MTXT[g.move]+(g.shy?' · 社恐友好':'')+'</div>';
  h+='<div class="msection"><div class="mtext">'+esc(g.desc)+'</div></div>';

  h+=VideoImport.detail(g);
  h+='<div class="msection"><h3>道具</h3>';
  if(!g.props.length){ h+='<div class="mtext" style="color:var(--green)">无需任何道具</div>'; }
  else{
    h+='<table class="ptable"><tr><th>名称</th><th style="text-align:right">数量</th></tr>';
    g.props.forEach(function(p){
      h+='<tr><td>'+esc(p.n)+(p.buy?' <span class="tag buy">需采购</span>':' <span class="tag none">办公室现成</span>')+'</td>'+
         '<td class="num">'+p.q+' '+esc(p.u)+'</td></tr>';
    });
    h+='</table>';
  }
  h+='</div>';

  h+='<div class="msection"><h3 style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>'+(g.video?'原片可见的玩法':'游戏规则')+'</span><button class="btn sm" data-copyrules="'+g.id+'" title="复制规则"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 16V5a2 2 0 0 1 2-2h8"/></svg>复制</button></h3>';
  if(g.steps.length){ h+='<ol class="steps">'; g.steps.forEach(function(s){ h+='<li>'+esc(s)+'</li>'; }); h+='</ol>'; }
  else h+='<div class="mtext" style="font-size:15px;color:var(--faint)">还没有填写规则，点下方「编辑」补充</div>';
  h+='</div>';

  if(g.variants.length){ h+='<div class="msection"><h3>'+(g.video?'生日会改编建议':'变体玩法')+'</h3><ul class="plain">'; g.variants.forEach(function(s){ h+='<li>'+esc(s)+'</li>'; }); h+='</ul></div>'; }

  if(g.pits.length){ h+='<div class="msection"><h3>踩坑提醒</h3><ul class="plain pit">'; g.pits.forEach(function(s){ h+='<li>'+esc(s)+'</li>'; }); h+='</ul></div>'; }

  h+='<div class="msection"><h3>历史</h3><div class="mtext" style="font-size:15px;color:var(--muted)">';
  var cnt=0; state.logs.forEach(function(l){ if(l.gids.indexOf(g.id)>=0) cnt++; });
  h+= cnt? '玩过 '+cnt+' 次，最近一次 '+esc(lp) : '还没玩过';
  h+='</div></div>';

  h+='<div class="mafoot">';
  h+='<button class="btn'+(inPlan(g.id)?'':' primary')+'" data-madd="'+g.id+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'+(inPlan(g.id)?'移除':'加入')+'</button>';
  h+='<button class="btn" data-mstar="'+g.id+'">'+(starred(g.id)?'取消收藏':'收藏')+'</button>';
  h+='<button class="btn" data-medit="'+g.id+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16-.8 4.8L8 20l11-11a2.8 2.8 0 0 0-4-4L4 16Z"/></svg>编辑</button>';
  h+='<button class="btn ghost" data-mhide="'+g.id+'"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>删除</button>';
  h+='</div></div>';

  var m=$('#modal');
  m.innerHTML=h; m.hidden=false; m.scrollTop=0;
  VideoImport.hydrate(m);
  document.body.style.overflow='hidden';
}
function closeModal(){ VideoImport.reset(); $('#modal').hidden=true; $('#modal').innerHTML=''; document.body.style.overflow=''; }
function fallbackCopy(txt){
  var ta=document.createElement('textarea');
  ta.value=txt; document.body.appendChild(ta); ta.select();
  try{ document.execCommand('copy'); alert('已复制，可直接粘贴到 PPT。'); }
  catch(e){ prompt('手动复制：', txt); }
  document.body.removeChild(ta);
}
function copyText(txt){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ alert('已复制，可直接粘贴到 PPT。'); }, function(){ fallbackCopy(txt); });
  } else fallbackCopy(txt);
}
function copyRules(id){
  var g=gid(id); if(!g) return;
  var t='【'+g.name+'】';
  t+='\n'+(g.video?'建议人数：':'人数：')+g.min+'-'+g.max+'人 · 时长：'+g.dur+'分钟 · 道具：'+(g.props.length? g.props.map(function(p){ return p.n+'×'+p.q; }).join('、') : '无');
  t+='\n游戏规则：';
  g.steps.forEach(function(s,i){ t+='\n'+(i+1)+'、'+s; });
  if(g.video && g.video.suggestions) t+='\n生日会建议与待确认项：'+g.video.suggestions;
  copyText(t);
}

$('#modal').addEventListener('click', function(e){
  if(e.target.id==='modal'){ closeModal(); return; }
  var c=e.target.closest('.mclose'); if(c){ closeModal(); return; }
  var cr=e.target.closest('[data-copyrules]');
  if(cr){ copyRules(cr.getAttribute('data-copyrules')); return; }
  var a=e.target.closest('[data-madd]');
  if(a){ togglePlan(a.getAttribute('data-madd')); openGame(a.getAttribute('data-madd')); renderLib(); renderPlan(); return; }
  var st=e.target.closest('[data-mstar]');
  if(st){ var id=st.getAttribute('data-mstar'), i=state.stars.indexOf(id);
    if(i>=0) state.stars.splice(i,1); else state.stars.push(id);
    save(); openGame(id); renderLib(); return; }
});
document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !document.querySelector('#vi_zoom[open]')) closeModal(); });


/* ---------- 本次生日会 ---------- */
function togglePlan(id, arrangement){
  var items=state.cur.items, found=-1;
  for(var i=0;i<items.length;i++){ if(items[i].gid===id) found=i; }
  if(found>=0) items.splice(found,1);
  else { var g=gid(id); items.push({gid:id, type:'game', dur:g.dur, arrangement:arrangement||null}); }
  save(); renderPlan();
}
function defaultArrangement(g){
  var n=Math.max(1,parseInt(state.cur.people,10)||g.max||1);
  var sizes=g.video&&g.video.groupSizes;
  if(Array.isArray(sizes)&&sizes.length&&sizes.every(function(x){return Number.isSafeInteger(x)&&x>0;})){
    var total=sizes.reduce(function(a,b){return a+b;},0);
    if(total<=n && total>=g.min && total<=g.max) return {participants:total,groups:sizes.length,groupSizes:sizes.slice(),awards:0,reward:'',notes:g.video.suggestions||'按游戏规则安排参与人员'};
  }
  return {participants:Math.min(n,g.max||n),groups:1,groupSizes:[Math.min(n,g.max||n)],awards:0,reward:'',notes:'按游戏规则安排参与人员'};
}
function itemName(it){ return it.type==='break'? '休息 / 自由交流' : (gid(it.gid)? gid(it.gid).name : '已删除'); }

function updatePlanBadge(){
  var badge=$('#planBadge'); if(!badge) return;
  var count=(state.cur.items||[]).filter(function(it){ return it.type==='game'; }).length;
  badge.textContent=count;
  badge.hidden=count===0;
}
function renderPlan(){
  updatePlanBadge();
  var items=state.cur.items;
  if(!items.length){
    $('#planList').innerHTML='<div class="empty">还没有游戏。去游戏库添加。</div>';
  } else {
    var h='';
    items.forEach(function(it,i){
      var g=it.type==='game'? gid(it.gid):null;
      h+='<div class="plan-item">';
      h+='<div class="pidx">'+(i+1)+'</div>';
      if(g){
        var ar=it.arrangement||defaultArrangement(g);
        if(!it.arrangement){it.arrangement=ar;}
        h+='<div class="pmain"><button class="pname plink" data-mopen="'+g.id+'">'+esc(itemName(it))+'</button>';
        h+='<div class="plan-arrangement">参与 '+ar.participants+' 人 · '+ar.groups+' 组（每组 '+(ar.groupSizes||[]).join('、')+' 人） · 奖励 '+ar.awards+' 份'+(ar.reward?'：'+esc(ar.reward):'')+'</div>';
        h+='<button class="btn sm" data-edit-arr="'+i+'">修改安排</button></div>';
      } else {
        h+='<div class="pmain"><div class="pname">'+esc(itemName(it))+'</div></div>';
      }
      h+='<div class="pops">';
      h+='<button class="iconbtn" data-up="'+i+'" title="上移" aria-label="上移"'+(i===0?' disabled':'')+'><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg></button>';
      h+='<button class="iconbtn" data-dn="'+i+'" title="下移" aria-label="下移"'+(i===items.length-1?' disabled':'')+'><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6"/></svg></button>';
      h+='<button class="iconbtn" data-rm="'+i+'" title="移除" aria-label="移除"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>';
      h+='</div></div>';
    });
    $('#planList').innerHTML=h;
  }
  renderProps();
}
function openArrangementEditor(index){
  var it=state.cur.items[index],g=it&&gid(it.gid);if(!it||!g)return;
  var a=it.arrangement||defaultArrangement(g);
  var h='<div class="mbox" id="arr_box" data-index="'+index+'"><button class="mclose">&times;</button><div class="mtitle">修改参与安排</div><div class="msub">'+esc(g.name)+' · 只修改这场生日会的安排</div><div class="msection"><div class="egrid"><div class="efield"><label>总参与人数</label><input class="field" id="arr_people" type="number" min="1" value="'+(+a.participants||1)+'"></div><div class="efield"><label>组数</label><input class="field" id="arr_groups" type="number" min="1" value="'+(+a.groups||1)+'"></div><div class="efield efull"><label>每组人数（用逗号分隔）</label><input class="field" id="arr_sizes" value="'+esc((a.groupSizes||[]).join('、'))+'" placeholder="例如：5、5、4"></div><div class="efield"><label>奖励份数</label><input class="field" id="arr_awards" type="number" min="0" value="'+(+a.awards||0)+'"></div><div class="efield efull"><label>奖励内容</label><input class="field" id="arr_reward" value="'+esc(a.reward||'')+'" placeholder="例如：小礼品、饮料、积分"></div><div class="efield efull"><label>其他安排</label><textarea class="field" id="arr_notes" rows="3">'+esc(a.notes||'')+'</textarea></div></div></div><div class="mafoot"><button class="btn primary" id="arr_save">保存安排</button><button class="btn" id="arr_cancel">取消</button></div></div>';
  var m=$('#modal');m.innerHTML=h;m.hidden=false;document.body.style.overflow='hidden';
}
function saveArrangementEditor(){
  var box=$('#arr_box');if(!box)return;var it=state.cur.items[+box.getAttribute('data-index')];if(!it)return;
  var people=Math.max(1,+$('#arr_people').value||1),groups=Math.max(1,+$('#arr_groups').value||1),sizes=$('#arr_sizes').value.split(/[、,，\\s]+/).map(function(x){return +x||0;}).filter(function(x){return x>0;});
  if(sizes.length!==groups){alert('请填写与组数一致的每组人数。');return;}
  var sum=sizes.reduce(function(a,b){return a+b;},0);if(sum!==people){alert('每组人数合计必须等于总参与人数。');return;}
  it.arrangement={participants:people,groups:groups,groupSizes:sizes,awards:Math.max(0,+$('#arr_awards').value||0),reward:$('#arr_reward').value.trim(),notes:$('#arr_notes').value.trim()};save();openPlanView();
}
function openPlanView(){closeModal();renderPlan();}
function renderProps(){
  var buy={}, own={};
  state.cur.items.forEach(function(it){
    if(it.type!=='game') return;
    var g=gid(it.gid); if(!g) return;
    g.props.forEach(function(p){
      var k=p.n+'|'+p.u;
      var t=p.buy? buy:own;
      if(!t[k]) t[k]={n:p.n,u:p.u,q:0,p:p.p};
      t[k].q+=p.q;
    });
  });
  var h='', n=0;
  Object.keys(buy).forEach(function(k){
    var v=buy[k]; n++;
    h+='<div class="side-row"><span>'+esc(v.n)+'</span><span class="v">'+v.q+' '+esc(v.u)+'</span></div>';
  });
  if(!n) h+='<div class="empty">无需采购</div>';

  var ownKeys=Object.keys(own);
  if(ownKeys.length){
    h+='<div style="margin-top:18px;font-size:14px;color:var(--muted);margin-bottom:8px">办公室现成 / 需自备</div>';
    ownKeys.forEach(function(k){
      var v=own[k];
      h+='<div class="side-row"><span>'+esc(v.n)+'</span><span class="v mut">'+v.q+' '+esc(v.u)+'</span></div>';
    });
  }
  $('#propList').innerHTML=h;
}

$('#planList').addEventListener('click', function(e){
  var ar=e.target.closest('[data-edit-arr]'); if(ar){openArrangementEditor(+ar.getAttribute('data-edit-arr'));return;}
  var o;
  if((o=e.target.closest('[data-mopen]'))){ openGame(o.getAttribute('data-mopen')); return; }
  var b;
  if((b=e.target.closest('[data-up]'))){ var i=+b.getAttribute('data-up');
    var a=state.cur.items; var tmp=a[i]; a[i]=a[i-1]; a[i-1]=tmp; save(); renderPlan(); return; }
  if((b=e.target.closest('[data-dn]'))){ var j=+b.getAttribute('data-dn');
    var c=state.cur.items; var t2=c[j]; c[j]=c[j+1]; c[j+1]=t2; save(); renderPlan(); return; }
  if((b=e.target.closest('[data-rm]'))){ state.cur.items.splice(+b.getAttribute('data-rm'),1); save(); renderPlan(); renderLib(); return; }
});
['planTitle','planTheme','planDate','planPeople'].forEach(function(id){
  var k={planTitle:'name',planTheme:'theme',planDate:'date',planPeople:'people'}[id];
  $('#'+id).addEventListener('input', function(e){ state.cur[k]=e.target.value; save(); });
});

function archivePlan(){
  if(!state.cur.items.length){ alert('还没加游戏，先去「游戏库」挑几个加入这场生日会。'); return; }
  if(!state.cur.name){ state.cur.name=prompt('给这场生日会起个名字', '生日会 '+(state.logs.length+1)); if(!state.cur.name) return; $('#planTitle').value=state.cur.name; }
  if(!state.cur.id) state.cur.id='p_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
  var gids=state.cur.items.filter(function(it){ return it.type==='game'; }).map(function(it){ return it.gid; });
  var entry={pid:state.cur.id,name:state.cur.name,theme:state.cur.theme,who:state.cur.who,date:state.cur.date||todayStr(),people:state.cur.people,gids:gids,items:JSON.parse(JSON.stringify(state.cur.items)),script:state.cur.script||'',archivedAt:todayStr()};
  var li=-1; state.logs.forEach(function(l,i){ if(l.pid===state.cur.id) li=i; });
  if(li>=0) state.logs[li]=entry; else state.logs.push(entry);
  state.cur={id:'',name:'',theme:'',who:'',date:'',people:'',items:[],scriptReq:'',script:'',aiPlanReq:'',aiPlan:[],archived:false};
  save(); syncPlanInputs(); renderPlan(); renderLogQueryOpts(); renderLogQuery(); renderLogs(); renderStats(); renderLib();
  document.querySelector('.tabs button[data-view="log"]').click();
}
function confirmArchivePlan(){
  if(!state.cur.items.length){ alert('还没加游戏，先去「游戏库」挑几个加入这场生日会。'); return; }
  var date=state.cur.date||'今天';
  if(confirm('归档后，这场生日会会从「本次生日会」移到「往期记录」，流程、主题、人数和主持稿都会保留，当前页面会开启一场新的生日会。\n\n确定归档 '+date+' 的生日会吗？')) archivePlan();
}
$('#btnArchivePlan').addEventListener('click', confirmArchivePlan);
function autoArchiveExpired(){
  if(!state.cur.date || state.cur.date>=todayStr() || !state.cur.items.length) return;
  archivePlan();
}
function syncPlanInputs(){
  $('#planTitle').value=state.cur.name||'';
  $('#planTheme').value=state.cur.theme||'';
  $('#planDate').value=state.cur.date||'';
  $('#planPeople').value=state.cur.people||'';
}
/* ---------- 使用记录 ---------- */
function renderLogQueryOpts(){
  var hp='<option value="">全部生日会</option>';
  state.logs.slice().sort(function(a,b){ return (b.date||'')<(a.date||'')?-1:1; }).forEach(function(l){
    hp+='<option value="'+esc(l.pid||'')+'">'+esc((l.name||l.occ||'未命名生日会')+(l.date?' · '+l.date:''))+'</option>';
  });
  $('#logByParty').innerHTML=hp;
  var hg='<option value="">全部游戏</option>';
  ALL().forEach(function(g){ hg+='<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>'; });
  $('#logByGame').innerHTML=hg;
}
function renderLogQuery(){
  var pid=$('#logByParty').value, gidv=$('#logByGame').value;
  var h='';
  if(pid){
    var l=state.logs.filter(function(x){ return x.pid===pid; })[0];
    if(!l){ h='<div class="empty">找不到这条生日会记录。</div>'; }
    else {
      h+='<div class="logtop"><span class="logdate">'+esc(l.date||'')+'</span>';
      h+='<span class="logocc">'+esc(l.name||l.occ||'未命名生日会')+'</span>';
      if(l.theme) h+='<span class="logocc">'+esc(l.theme)+'</span>';
      if(l.who) h+='<span class="logocc">'+esc(l.who)+'</span>';
      if(l.people) h+='<span class="logocc">'+esc(l.people)+' 人</span></div>';
      var names=(l.gids||[]).map(function(id){ var g=gid(id); return g? g.name : ''; }).filter(Boolean);
      h+='<div class="loggames">'+(names.length? names.join('、') : '（无游戏）')+'</div>';
    }
  } else if(gidv){
    var ls=state.logs.filter(function(x){ return (x.gids||[]).indexOf(gidv)>=0; });
    if(!ls.length){ h='<div class="empty">这个游戏还没在记录里出现过。</div>'; }
    else {
      ls.sort(function(a,b){ return (b.date||'')<(a.date||'')?-1:1; });
      h+='<div style="font-size:14px;color:var(--muted);margin-bottom:8px">共出现在 '+ls.length+' 场生日会：</div>';
      ls.forEach(function(l){
        h+='<div class="logitem"><div class="logtop"><span class="logdate">'+esc(l.date||'')+'</span>';
        h+='<span class="logocc">'+esc(l.name||l.occ||'未命名生日会')+'</span></div></div>';
      });
    }
  } else {
    h='<div class="empty" style="padding:18px 0">选择上方条件，按生日会或按游戏查看记录。</div>';
  }
  $('#logResult').innerHTML=h;
}
$('#logByParty').addEventListener('change', function(){ $('#logByGame').value=''; renderLogQuery(); });
$('#logByGame').addEventListener('change', function(){ $('#logByParty').value=''; renderLogQuery(); });
function renderLogs(){
  if(!state.logs.length){ $('#logList').innerHTML='<div class="empty">还没有归档记录。归档生日会后，会自动出现在这里。</div>'; return; }
  var ls=state.logs.slice().sort(function(a,b){ return (a.date||'')<(b.date||'')?1:-1; });
  var h='';
  ls.forEach(function(l){
    var idx=state.logs.indexOf(l);
    var names=(l.gids||[]).map(function(id){ var g=gid(id); return g? g.name : ''; }).filter(Boolean);
    h+='<div class="logitem"><div class="logtop"><span class="logdate">'+esc(l.date||'')+'</span>';
    h+='<span class="logocc">'+esc(l.name||'未命名生日会')+'</span>';
    if(l.theme) h+='<span class="logocc">'+esc(l.theme)+'</span>';
    if(l.people) h+='<span class="logocc">'+esc(l.people)+' 人</span>';
    h+='<button class="btn sm" data-dellog="'+idx+'">删除</button></div>';
    h+='<div class="loggames">'+esc(names.join('、'))+'</div>';
    h+='</div>';
  });
  $('#logList').innerHTML=h;
}
$('#logList').addEventListener('click', function(e){
  var b=e.target.closest('[data-dellog]'); if(!b) return;
  if(!confirm('删除这条记录？')) return;
  var idx=+b.getAttribute('data-dellog');
  var l=state.logs[idx];
  state.logs.splice(idx,1);
  save(); renderLogs(); renderStats(); renderLogQueryOpts(); renderLogQuery(); renderPlan(); renderLib();
});
function renderStats(){
  var rows=ALL().map(function(g){
    return {g:g, cnt:playsCount(g.id), last:lastPlayed(g.id)};
  }).filter(function(r){ return r.cnt>0; })
    .sort(function(a,b){ return b.cnt-a.cnt; });
  if(!rows.length){ $('#statList').innerHTML='<div class="empty">还没有数据</div>'; return; }
  var max=rows[0].cnt;
  var h='';
  rows.forEach(function(r,i){
    var w=Math.round(r.cnt/max*100);
    h+='<div class="statrow"><span class="n">'+(i+1)+'</span>';
    h+='<span class="nm">'+esc(r.g.name)+'</span>';
    h+='<span class="bar"><i style="width:'+w+'%"></i></span>';
    h+='<span style="width:60px;text-align:right;color:var(--muted);font-size:14px">'+r.cnt+' 次</span>';
    h+='<span style="width:88px;text-align:right;color:var(--faint);font-size:13px">'+esc(r.last)+'</span>';
    h+='</div>';
  });
  $('#statList').innerHTML=h;
}

/* ---------- 新增 / 编辑游戏 ---------- */
var VENUES=['会议室','开阔场地','户外','座位上'];
var PLV=['无道具','纸笔','手机','需采购'];
var editId=null, editProps=[];

function openEditor(id, preset){
  var g = id? gid(id) : null;
  editId = id||null;
  editProps = JSON.parse(JSON.stringify((g || preset || {}).props || []));
  var v = g || preset || {name:'',cat:'破冰暖场',min:20,max:50,dur:15,venue:['开阔场地'],pl:'无道具',noise:2,move:2,shy:false,desc:'',steps:[],script:'',variants:[],pits:[]};
  function sel(id2, opts, cur, nums){
    return '<select class="field" id="'+id2+'">'+opts.map(function(o){
      var val = nums? o : o;
      return '<option value="'+esc(val)+'"'+(String(cur)===String(val)?' selected':'')+'>'+esc(nums? o : o)+'</option>';
    }).join('')+'</select>';
  }
  var h='<div class="mbox"><button class="mclose" data-eclose>&times;</button>';
  h+='<div class="mtitle">'+(g?'编辑游戏':v.video?'确认视频游戏'+(v.name?' · '+esc(v.name):''):(preset?'确认 AI 录入内容':'手动录入'))+'</div>';
  h+='<div class="msub">'+(v.video?'核对原片动作和一张记忆图。人数、时长、道具数量及变体是活动建议。确认后才入库。':g?'编辑已有游戏':(preset?'AI 已按当前游戏详情模板录入，确认无误后点保存入库，也可以先修改。':'填完保存即进入游戏库'))+'</div>';
  if(v.video) h+='<div id="vi_editor"></div>';
  h+='<div class="msection"><h3>基本信息</h3><div class="egrid">';
  h+='<div class="efield efull"><label>游戏名称</label><input class="field" id="e_name" value="'+esc(v.name)+'" placeholder="例如：气球接力赛"></div>';
  h+='<div class="efield"><label>环节</label><select class="field" id="e_cat">'+CATS.map(function(c){ return '<option'+(v.cat===c?' selected':'')+'>'+c+'</option>'; }).join('')+'</select></div>';
  h+='<div class="efield"><label>最少人数</label><input class="field" id="e_min" type="number" min="1" value="'+v.min+'"></div>';
  h+='<div class="efield"><label>最多人数</label><input class="field" id="e_max" type="number" min="1" value="'+v.max+'"></div>';
  h+='<div class="efield"><label>时长（分钟）</label><input class="field" id="e_dur" type="number" min="1" value="'+v.dur+'"></div>';
  h+='<div class="efield"><label>道具级别</label><select class="field" id="e_pl">'+PLV.map(function(c){ return '<option'+(v.pl===c?' selected':'')+'>'+c+'</option>'; }).join('')+'</select></div>';
  h+='<div class="efield"><label>音量</label><select class="field" id="e_noise">'+[1,2,3].map(function(n){ return '<option value="'+n+'"'+(v.noise===n?' selected':'')+'>'+NTXT[n]+'</option>'; }).join('')+'</select></div>';
  h+='<div class="efield"><label>运动量</label><select class="field" id="e_move">'+[1,2,3].map(function(n){ return '<option value="'+n+'"'+(v.move===n?' selected':'')+'>'+MTXT[n]+'</option>'; }).join('')+'</select></div>';
  h+='<div class="efield efull"><label>适用场地</label><div class="checks" id="e_venue">'+VENUES.map(function(x){ return '<label><input type="checkbox" value="'+x+'"'+((v.venue||[]).indexOf(x)>=0?' checked':'')+'>'+x+'</label>'; }).join('')+'</div></div>';
  h+='<div class="efield efull"><label>其他</label><div class="checks"><label><input type="checkbox" id="e_shy"'+(v.shy?' checked':'')+'>社恐友好（不用被迫表演、不会被单独cue）</label></div></div>';
  h+='<div class="efield efull"><label>一句话简介</label><textarea class="field" id="e_desc" rows="2">'+esc(v.desc)+'</textarea></div>';
  h+='</div></div>';
  h+='<div class="msection"><h3>'+(v.video?'原片可见的动作':'规则分步')+'</h3><textarea class="field" id="e_steps" rows="6" placeholder="一行一步">'+esc((v.steps||[]).join('\n'))+'</textarea><div class="ehint">一行一步，保存后自动编号</div></div>';
  h+='<div class="msection"><h3>变体玩法</h3><textarea class="field" id="e_variants" rows="3" placeholder="一行一条">'+esc((v.variants||[]).join('\n'))+'</textarea></div>';
  h+='<div class="msection"><h3>踩坑提醒</h3><textarea class="field" id="e_pits" rows="3" placeholder="一行一条">'+esc((v.pits||[]).join('\n'))+'</textarea></div>';
  h+='<div class="msection"><h3>道具清单</h3><div id="e_props"></div><button class="btn sm" id="e_addprop" style="margin-top:8px">添加一项</button>';
  h+='<div class="ehint">勾了「需采购」的会进道具采购清单；办公室现成的只做提醒。</div></div>';
  h+='<div class="mafoot"><button class="btn primary" id="e_save">保存</button><button class="btn" data-eclose>取消</button>';
  if(g) h+='<button class="btn" id="e_del">删除这个游戏</button>';
  h+='</div></div>';
  var m=$('#modal'); m.innerHTML=h; m.hidden=false; document.body.style.overflow='hidden';
  m.scrollTop=0; VideoImport.edit(v);
  renderEditorProps();
}
function renderEditorProps(){
  var el=$('#e_props'); if(!el) return;
  var h='';
  editProps.forEach(function(p,i){
    h+='<div class="prow">';
    h+='<input class="field pn" type="text" placeholder="名称" value="'+esc(p.n)+'" data-pi="'+i+'" data-pk="n">';
    h+='<input class="field" type="number" min="0" value="'+(+p.q||0)+'" data-pi="'+i+'" data-pk="q">';
    h+='<input class="field pu" type="text" value="'+esc(p.u)+'" data-pi="'+i+'" data-pk="u">';
    h+='<label style="font-size:14px;color:var(--muted);white-space:nowrap"><input type="checkbox" data-pi="'+i+'" data-pk="buy"'+(p.buy?' checked':'')+'>需采购</label>';
    h+='<button class="del" data-premove="'+i+'">&times;</button>';
    h+='</div>';
  });
  if(!editProps.length) h+='<div class="ehint">暂无道具</div>';
  el.innerHTML=h;
}
async function saveEditor(){
  var name=$('#e_name').value.trim();
  if(!name){ alert('游戏名称不能为空。'); return; }
  function lines(id){ return $('#'+id).value.split('\n').map(function(x){ return x.trim(); }).filter(Boolean); }
  var venues=[]; document.querySelectorAll('#e_venue input:checked').forEach(function(x){ venues.push(x.value); });
  var obj={
    name:name,
    cat:$('#e_cat').value,
    min:Math.max(1, +$('#e_min').value||1),
    max:Math.max(1, +$('#e_max').value||1),
    dur:Math.max(1, +$('#e_dur').value||5),
    venue: venues.length? venues : ['会议室'],
    pl:$('#e_pl').value,
    noise:+$('#e_noise').value,
    move:+$('#e_move').value,
    shy:$('#e_shy').checked,
    desc:$('#e_desc').value.trim(),
    steps:lines('e_steps'),
    variants:lines('e_variants'),
    pits:lines('e_pits'),
    props: editProps.filter(function(p){ return p.n && String(p.n).trim(); }).map(function(p){
      return {n:String(p.n).trim(), q:Math.max(1,+p.q||1), u:p.u||'个', buy:!!p.buy, p:+p.p||0};
    })
  };
  if(obj.max<obj.min) obj.max=obj.min;
  var btn=$('#e_save'), id=editId, result;
  if(btn.disabled) return;
  btn.disabled=true;
  try {
    if($('#vi_editor')){
      if(!obj.steps.length) throw new Error('请先填写可执行的游戏规则。');
      result=await VideoImport.prepare(obj,id);
      if(!btn.isConnected){ VideoImport.discard(result); return; }
      obj.video=result.meta;
    }
    var before={user:state.user,edits:state.edits,_ts:state._ts};
    if(id){
      if(!gid(id)) throw new Error('该游戏已不存在，请重新打开游戏库。');
      if(isCustom(id)) state.user=state.user.map(function(g){return g.id===id?Object.assign({},g,obj):g;});
      else state.edits=Object.assign({},state.edits,{[id]:obj});
    } else {
      obj.id='u_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
      state.user=state.user.concat([obj]);
    }
    state._ts=Date.now();
    if(!rawSave(true)){
      Object.assign(state,before);
      throw new Error('本机存储空间不足，游戏未保存。请释放空间后重试。');
    }
  } catch(err){ VideoImport.discard(result); btn.disabled=false; if(err.message) alert(err.message); return; }
  VideoImport.commit(result);
  scheduleSync();closeModal();refreshAll();
  if(obj.video && !id) openGame(obj.id);
}
function purgeGame(id){
  var game=gid(id), before={stars:state.stars,logs:state.logs,user:state.user,hidden:state.hidden,cur:state.cur,_ts:state._ts};
  state.stars=state.stars.filter(function(x){return x!==id;});
  state.logs=state.logs.map(function(l){return Object.assign({},l,{gids:l.gids.filter(function(x){return x!==id;})});});
  state.cur=Object.assign({},state.cur,{items:state.cur.items.filter(function(it){return it.gid!==id;})});
  state.user=state.user.filter(function(g){return g.id!==id;});
  if(!isCustom(id)&&state.hidden.indexOf(id)<0) state.hidden=state.hidden.concat(id);
  state._ts=Date.now();
  if(!rawSave(true)){ Object.assign(state,before); alert('本机存储不可用，没有删除游戏。'); return; }
  VideoImport.remove(game); scheduleSync(); closeModal(); refreshAll();
}
function delGameFromLib(id){
  if(confirm('删除这个游戏？将无法恢复。')) purgeGame(id);
}
function refreshAll(){
  renderLib(); renderLogs(); renderStats(); renderLogQueryOpts(); renderLogQuery(); renderPlan();
}
$('#modal').addEventListener('click', function(e){
  if(e.target.closest('#arr_save')){saveArrangementEditor();return;}
  if(e.target.closest('#arr_cancel')){openPlanView();return;}
  if(!$('#e_save')) return;
  if(e.target.closest('[data-eclose]')){ closeModal(); return; }
  if(e.target.id==='e_addprop'){ editProps.push({n:'',q:1,u:'个',buy:false,p:0}); renderEditorProps(); return; }
  var pr=e.target.closest('[data-premove]');
  if(pr){ editProps.splice(+pr.getAttribute('data-premove'),1); renderEditorProps(); return; }
  if(e.target.id==='e_save'){ saveEditor(); return; }
  if(e.target.id==='e_del'){
    if(!confirm('删除这个自定义游戏？将无法恢复。')) return;
    purgeGame(editId); return;
  }
});
$('#modal').addEventListener('input', function(e){
  var t=e.target, pi=t.getAttribute && t.getAttribute('data-pi');
  if(pi==null) return;
  var i=+pi, k=t.getAttribute('data-pk');
  if(k==='buy') editProps[i].buy=t.checked;
  else if(k==='q') editProps[i].q=Math.max(0,+t.value||0);
  else editProps[i][k]=t.value;
});
$('#modal').addEventListener('click', function(e){
  var ed=e.target.closest('[data-medit]');
  if(ed){ openEditor(ed.getAttribute('data-medit')); return; }
  var hd=e.target.closest('[data-mhide]');
  if(hd){
    var id=hd.getAttribute('data-mhide');
    if(!confirm('删除这个游戏？将无法恢复。')) return;
    purgeGame(id); return;
  }
});

function todayStr(){ const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }
$('#btnNewGame').addEventListener('click', function(){ openEditor(null); });

/* ---------- 设置（AI 配置） ---------- */
function openSettings(){
  var a=state.ai;
  var h='<div class="mbox"><button class="mclose">&times;</button>';
  h+='<div class="mtitle">设置</div>';
  h+=PrivateSync.settings();h+='<div class="msub">AI 服务 · 网页录入、策划和主持稿</div>';
  h+='<div class="msection"><div class="egrid">';
  h+='<div class="efield efull"><label>API 地址（Base URL）</label><input class="field" id="s_url" value="'+esc(a.url)+'" placeholder="https://你的服务地址/v1"></div>';
  h+='<div class="efield efull"><label>API Key（仅当前页面有效，不参与同步）</label><input class="field" id="s_key" type="password" autocomplete="off" value="'+esc(a.key)+'" placeholder="请使用新密钥"></div>';
  h+='<div class="efield efull"><label>模型名称</label><input class="field" id="s_model" value="'+esc(a.model)+'" placeholder="服务商提供的模型名称"></div>';
  h+='</div></div>';
  h+='<div class="mafoot"><button class="btn primary" id="s_save">保存设置</button><button class="btn" id="s_test">测试 AI</button><span id="s_result" class="ehint"></span></div>';
  h+='<div class="msection"><h3>本机数据</h3><div class="tbtns"><button class="btn sm" id="s_backup">导出备份</button><button class="btn sm" id="s_restore">恢复备份</button><input type="file" accept="application/json,.json" id="s_file" hidden></div><p class="ehint">备份包含游戏、封面、策划、收藏和历史。不含密钥或设备令牌。</p></div></div>';
  var m=$('#modal'); m.innerHTML=h; m.hidden=false; document.body.style.overflow='hidden';
}
function readAISettings(){
  state.ai.url=$('#s_url').value.trim()||AI_DEF.url;
  state.ai.key=$('#s_key').value.trim();
  state.ai.model=$('#s_model').value.trim()||AI_DEF.model;
}
function aiErrText(err){
  var m=(err && err.message) || String(err);
  if(m.indexOf('Failed to fetch')>=0){
    return '浏览器无法连接 AI 接口。请检查代理规则、浏览器扩展或网络连接后重试。';
  }
  return m;
}
function aiChat(messages,config,signal){
  var settings=config||state.ai, url;
  if(!settings.key||!settings.model||!settings.url) return Promise.reject(new Error('请先在右上角设置里填写新的 AI 密钥。'));
  try{url=new URL(settings.url);}catch(e){return Promise.reject(new Error('AI 服务地址无效。'));}
  if((url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) || url.username || url.password || url.search || url.hash)
    return Promise.reject(new Error('请使用可信的 HTTPS 服务或本机地址，不要在地址中填写密钥。'));
  return fetchTimeout(url.href.replace(/\/+$/,'')+'/chat/completions', {
    method:'POST',signal:signal,credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+settings.key},
    body: JSON.stringify({model:settings.model, messages:messages})
  }, config?110000:60000).then(function(res){
    if(!res.ok) throw new Error('AI 服务请求失败（HTTP '+res.status+'），请检查服务地址、模型和密钥。');
    return res.json().then(function(j){
      var txt=j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if(!txt) throw new Error('响应里没有内容');
      return txt;
    });
  });
}
$('#btnSettings').addEventListener('click', openSettings);
$('#modal').addEventListener('click', function(e){
  if(e.target.id==='s_save'||e.target.id==='s_sync'){
    const btn=e.target,manual=btn.id==='s_sync';
    readAISettings();
    if(!rawSave()){alert('设置未能保存，请检查存储空间及其他标签页。');return;}
    btn.disabled=true;
    PrivateSync.connect(manual).then(()=>{if(!manual&&btn.isConnected&&$('#sync_info')?.dataset.mode!=='err')closeModal();}).finally(()=>btn.disabled=false);
    return;
  }
  if(e.target.id==='s_test'){
    readAISettings();
    var r=$('#s_result'); r.textContent='测试中…'; r.style.color='var(--muted)';
    aiChat([{role:'user',content:'请只回复两个字：正常'}]).then(function(txt){
      r.textContent='连接成功 · '+txt.trim().slice(0,24); r.style.color='var(--green)';
    }).catch(function(err){
      r.textContent='连接失败：'+aiErrText(err); r.style.color='var(--red)';
    });
    return;
  }
});

/* ---------- AI自动录入 ---------- */
var aiImgs=[];
var XHS_RE=/https?:\/\/(www\.)?(xiaohongshu\.com|xhslink\.com)\/[\w\-./?=&%]+/i;
function openAiImport(initialText){
  aiImgs=[];
  var h='<div class="mbox" id="ai_box"><button class="mclose">&times;</button>';
  h+='<div class="mtitle">抖音 / 图文录入</div>';
  h+='<div class="msub">粘贴一条抖音分享文案，自动整理玩法和一张原片截图。也支持普通图文和小红书笔记。</div>';
  h+='<div class="msection"><div class="efield"><label>玩法 / 链接</label>';
  h+='<textarea class="field" id="ai_text" rows="4" placeholder="直接粘贴整段分享文案，无需截取网址"></textarea></div></div>';
  h+=VideoImport.panel();
  h+='<div class="msection" id="vi_image_section"><div class="efield"><label>补充图片（可选）</label>';
  h+='<div class="tbtns" style="margin-top:8px"><button class="btn sm" id="ai_pickimg"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 2-2 6 5"/></svg>添加图片</button><input type="file" id="ai_files" accept="image/*" multiple hidden></div>';
  h+='<div class="chips" id="ai_thumbs" style="margin-top:12px"></div></div></div>';
  h+='<div class="mafoot"><button class="btn primary" id="ai_go"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.7 6.3L20 11l-6.3 1.7L12 19l-1.7-6.3L4 11l6.3-1.7L12 3Z"/></svg>生成游戏</button><span id="ai_status" style="font-size:14px;color:var(--muted);align-self:center"></span></div></div>';
  var m=$('#modal'); m.innerHTML=h; m.hidden=false; document.body.style.overflow='hidden';
  renderAiThumbs(); VideoImport.mount(initialText); m.scrollTop=0;
}
function addAiFiles(fs){
  if(!VideoImport.accept(fs)) return;
  fs=fs.filter(function(f){ return f.type && f.type.indexOf('image/')===0; });
  if(!fs.length) return;
  Promise.all(fs.map(function(f){
    return new Promise(function(done){
      var r=new FileReader(); r.onload=function(){ aiImgs.push(r.result); done(); }; r.readAsDataURL(f);
    });
  })).then(renderAiThumbs);
}
function renderAiThumbs(){
  var el=$('#ai_thumbs'); if(!el) return;
  el.innerHTML=aiImgs.map(function(u,i){
    return '<span class="aithumb"><img src="'+u+'" alt=""><button data-aimgrm="'+i+'" title="移除">&times;</button></span>';
  }).join('') || '<span style="font-size:14px;color:var(--faint)">还没添加图片</span>';
}
function openAiGame(){
  var h='<div class="mbox" id="ag_box"><button class="mclose">&times;</button><div class="mtitle">AI生成游戏</div><div class="msub">告诉 AI 参与人数、场地和限制条件，一次生成 3 个游戏。</div><div class="msection"><div class="egrid"><div class="efield"><label>参与人数</label><input class="field" id="ag_people" type="number" min="1" placeholder="例如：30"></div><div class="efield"><label>参与场地</label><input class="field" id="ag_venue" placeholder="例如：会议室、户外"></div><div class="efield efull"><label>补充条件</label><textarea class="field" id="ag_req" rows="4" placeholder="例如：不需要复杂道具、适合男女混合、不要跑动、气氛轻松…"></textarea></div></div></div><div class="mafoot"><button class="btn primary" id="ag_go">'+ico('spark')+'生成3个游戏</button><span id="ag_status" style="font-size:14px;color:var(--muted);align-self:center"></span></div></div>';
  if((state.aiGames||[]).length){
    h+='<div class="msection"><h3>上次生成结果</h3>'+aiGameCards()+'<div class="ehint" style="margin-top:10px">结果会自动保留，重新生成后替换。<button class="btn sm" id="ag_clear" style="margin-left:8px">清空结果</button></div></div>';
  }
  var m=$('#modal');m.innerHTML=h;m.hidden=false;document.body.style.overflow='hidden';
}
function normalizeGeneratedGames(raw){
  var o=aiParseJSON(raw),list=Array.isArray(o.games)?o.games:[];return list.slice(0,3).map(function(x){return normalizeAI(x);});
}
function genAiGames(){
  var people=$('#ag_people').value.trim(),venue=$('#ag_venue').value.trim(),req=$('#ag_req').value.trim(),st=$('#ag_status'),go=$('#ag_go');
  var share=[req,venue,people].find(VideoImport.isShare);
  if(share){openAiImport(share);return;}
  if(!people||!venue){st.textContent='请先填写参与人数和场地。';st.style.color='var(--red)';return;}
  st.textContent='AI 生成中…';go.disabled=true;
  var sys='你是公司生日会游戏策划。请根据用户条件生成3个不同的公司生日会游戏，只返回JSON，不要markdown。每个游戏严格使用现有详情字段：name,cat,min,max,dur,venue,pl,noise,move,shy,desc,steps,variants,pits,props。steps必须是4-6条，每条一句话，规则清楚可执行；props每项包含n,q,u,buy,p。';
  aiChat([{role:'system',content:sys},{role:'user',content:'参与人数：'+people+'；场地：'+venue+'；补充条件：'+(req||'无')+'。请返回：{"games":[{...},{...},{...}]}'}]).then(function(raw){
    var games=normalizeGeneratedGames(raw); if(!games.length)throw new Error('AI 没有生成有效游戏');
    state.aiGames=games.map(function(g){return {g:g,adopted:false,adoptedId:''};});save();
    closeModal();openGeneratedGames();
  }).catch(function(err){st.textContent='生成失败：'+aiErrText(err);st.style.color='var(--red)';go.disabled=false;});
}
function aiGameCards(){
  return (state.aiGames||[]).map(function(it,i){
    var g=it.g, live=it.adopted&&it.adoptedId&&(state.user||[]).some(function(x){return x.id===it.adoptedId;});
    return '<div class="ai-plan-card"><div class="ai-plan-top"><div><div class="ai-plan-role">游戏 '+(i+1)+'</div><div class="ai-plan-name">'+esc(g.name)+'</div></div><span class="tag" style="'+catStyle(g.cat)+'">'+esc(g.cat)+'</span></div><div class="ai-plan-reason">'+esc(g.desc)+'</div><div class="ai-plan-meta"><b>规则</b>：'+esc((g.steps||[]).join('；'))+'</div><div class="ai-plan-actions"><button class="btn'+(live?'':' primary')+'" data-adopt-game="'+i+'"'+(live?' disabled':'')+'>'+(live?'已采用':(it.adopted?'重新采用':'采用'))+'</button></div></div>';
  }).join('');
}
function openGeneratedGames(){
  var h='<div class="mbox" id="ag_result"><button class="mclose">&times;</button><div class="mtitle">AI生成结果</div><div class="msub">分别采用，采用后会进入游戏库；结果会保留，从游戏库删除后可重新采用。</div><div class="msection">'+aiGameCards()+'</div></div>';
  var m=$('#modal');m.innerHTML=h;m.hidden=false;document.body.style.overflow='hidden';
}
function adoptAiGame(i){
  var it=state.aiGames&&state.aiGames[i];if(!it)return;
  if(it.adopted&&it.adoptedId&&(state.user||[]).some(function(x){return x.id===it.adoptedId;}))return;
  var g=JSON.parse(JSON.stringify(it.g));g.id='u_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  state.user.push(g);it.adopted=true;it.adoptedId=g.id;save();renderLib();
  var b=$('[data-adopt-game="'+i+'"]');if(b){b.textContent='已采用';b.disabled=true;b.classList.remove('primary');}
}
$('#btnAiImport').addEventListener('click', openAiImport);
$('#btnAiGame').addEventListener('click', openAiGame);
$('#modal').addEventListener('change', function(e){
  if(e.target.id!=='ai_files') return;
  addAiFiles(Array.prototype.slice.call(e.target.files||[]));
  e.target.value='';
});
$('#modal').addEventListener('dragover', function(e){
  if(!$('#ai_text')) return;
  e.preventDefault(); if(e.dataTransfer) e.dataTransfer.dropEffect='copy';
  var box=$('#ai_box'); if(box) box.classList.add('dropping');
});
$('#modal').addEventListener('dragleave', function(e){
  if(e.target!==$('#modal')) return;
  var box=$('#ai_box'); if(box) box.classList.remove('dropping');
});
$('#modal').addEventListener('drop', function(e){
  var box=$('#ai_box'); if(box) box.classList.remove('dropping');
  if(!$('#ai_text')) return;
  e.preventDefault();
  var fs=Array.prototype.slice.call((e.dataTransfer&&e.dataTransfer.files)||[]);
  if(fs.length) addAiFiles(fs);
});
$('#modal').addEventListener('paste', function(e){
  if(!$('#ai_text')) return;
  var items=e.clipboardData && e.clipboardData.items; if(!items) return;
  var fs=[];
  for(var i=0;i<items.length;i++){
    if(items[i].kind==='file' && items[i].type.indexOf('image/')===0){
      var f=items[i].getAsFile(); if(f) fs.push(f);
    }
  }
  if(fs.length){ e.preventDefault(); addAiFiles(fs); }
});
$('#modal').addEventListener('click', function(e){
  var rm=e.target.closest('[data-aimgrm]');
  if(rm){ aiImgs.splice(+rm.getAttribute('data-aimgrm'),1); renderAiThumbs(); return; }
  if(e.target.closest('#ai_pickimg')){ $('#ai_files').click(); return; }
  if(e.target.closest('#ai_go')){ aiGenerate(); return; }
  if(e.target.id==='ag_go'){ genAiGames(); return; }
  if(e.target.id==='ag_clear'){ state.aiGames=[]; save(); openAiGame(); return; }
});
/* ---------- AI 策划 ---------- */
var PLAN_ROLES=[
  {k:'warm', title:'热场参与', desc:'快速把场子热起来，让大家都有参与感'},
  {k:'team', title:'团队协作', desc:'需要分组合作与比拼'},
  {k:'fun', title:'轻松搞笑', desc:'节奏轻松，制造笑点和互动'}
];
var planMsg=null;
function planPeople(){ return Math.max(1,parseInt(state.cur.people,10)||0); }
function groupPlan(g,n){
  n=Math.max(1,n||planPeople());
  var detail=(g&&g.plan)?g.plan:null;
  if(detail && Array.isArray(detail.groups) && detail.groups.length){
    return {mode:detail.mode||'按游戏规则安排',participants:detail.participants||n,groups:detail.groups,awards:detail.awards||0,notes:detail.notes||''};
  }
  var max=g?Math.max(1,Math.min(g.max||n,n)):n;
  var participants=g&&g.cat==='破冰暖场'?n:Math.min(n,Math.max(6,Math.ceil(max*.6)));
  var count=g&&g.cat==='协作挑战'?Math.max(2,Math.min(4,Math.ceil(participants/8))):1;
  var size=Math.ceil(participants/count),groups=[];
  for(var i=0;i<count;i++) groups.push(Math.min(size,Math.max(0,participants-i*size)));
  groups=groups.filter(function(x){return x>0;});
  return {mode:g&&g.cat==='破冰暖场'?'尽量多人参与':'按游戏规则安排，不强求全员参与',participants:participants,groups:groups,awards:g&&g.cat==='分组对抗'?groups.length:0,notes:participants<n?'其余人员可观摩、协助、计分或下一轮轮换。':'全员参与或按规则轮换。'};
}
function planGameIds(){
  return ALL().map(function(g){ return g.id; });
}
function normalizePlanResult(raw, pending){
  var o;
  try{o=JSON.parse(String(raw).trim().replace(/^```(?:json)?/i,'').replace(/```$/,'').trim());}
  catch(e){ var a=String(raw).indexOf('{'),b=String(raw).lastIndexOf('}'); if(a<0||b<0) throw new Error('AI 没有返回有效方案'); o=JSON.parse(String(raw).slice(a,b+1)); }
  var list=Array.isArray(o.plans)?o.plans:[];
  var used=[];
  return pending.map(function(role){
    var x=list.filter(function(v){ return v && v.role===role.k; })[0] || {};
    var id=String(x.gameId||x.id||'');
    if(planGameIds().indexOf(id)<0 || used.indexOf(id)>=0){
      var fallback=ALL().filter(function(g){ return used.indexOf(g.id)<0 && state.cur.items.every(function(it){return it.gid!==g.id;}); })[0];
      id=fallback?fallback.id:'';
    }
    var g=gid(id); if(g) used.push(id);
    var a=x.arrangement||{}, rawGroups=Array.isArray(a.groups)?a.groups:[];
    var gp=groupPlan(g,planPeople());
    if(rawGroups.length){
      var groups=rawGroups.map(function(z,i){return {name:String(z.name||('第'+(i+1)+'组')),people:Math.max(0,+z.people||0),task:String(z.task||'按游戏规则完成任务')};}).filter(function(z){return z.people>0;});
      var total=groups.reduce(function(sum,z){return sum+z.people;},0);
      if(total>0){gp.groups=groups;gp.participants=Math.min(planPeople(),total);}
      gp.mode=String(a.mode||gp.mode);gp.awards=Math.max(0,+a.awards||0);gp.notes=String(a.notes||gp.notes);
    }
    return {role:role.k,title:role.title,desc:role.desc,gameId:id,reason:String(x.reason||'根据主题、人数和游戏特点匹配'),rule:String(x.rule||'按游戏详情中的规则执行即可。'),selection:String(x.selection||x.selectionAdvice||'由主持人按参与方式现场选择人员'),participants:gp.participants,mode:gp.mode,groups:gp.groups,awards:gp.awards,reward:String(a.reward||x.reward||''),notes:gp.notes,status:'pending'};
  });
}
function planPrompt(pending){
  var c=state.cur,n=planPeople(), existing=(c.aiPlan||[]).filter(function(p){return p.status==='accepted';}).map(function(p){return p.gameId;});
  var games=ALL().filter(function(g){return existing.indexOf(g.id)<0;}).map(function(g){return {id:g.id,name:g.name,cat:g.cat,min:g.min,max:g.max,dur:g.dur,venue:g.venue,noise:g.noise,move:g.move,desc:g.desc,steps:g.steps,props:g.props,variants:g.variants};});
  return '请为一场生日会从给定游戏库中匹配方案。生日会信息：主题 '+(c.theme||'未填写')+'，名称 '+(c.name||'未填写')+'，人数 '+n+' 人，日期 '+(c.date||'未填写')+'。\n'
    +'用户本次补充要求：'+(c.aiPlanReq||'无')+'。必须优先满足这段要求。\n'
    +'只为以下未确定位置返回方案：'+pending.map(function(r){return r.k+'（'+r.desc+'）';}).join('、')+'。\n'
    +'参与人数原则：第一个 warm 尽量让更多人参与；第二个 team 按游戏规则正常安排，不强求每个人参加；第三个 fun 尽量让更多人参与，但允许观摩、计分或轮换。绝对不能为了凑人数简单平均分组。\n'
    +'已经接受的游戏不能重复：'+(existing.join(',')||'无')+'。\n游戏库 JSON：'+JSON.stringify(games)+'\n'
    +'规则摘要只写一句话，不能复述 steps，也不能把同一内容重复写到各小组。\n'
    +'请严格只返回 JSON，不要 markdown：{"plans":[{"role":"warm/team/fun","gameId":"游戏库中的id","reason":"不超过50字的匹配理由","rule":"只写一次的简明游戏规则，80字内","selection":"具体选人建议，可包含性别比例、衣服颜色、座位区域、随机/自愿等，不要歧视或强制","arrangement":{"mode":"具体参与方式","participants":数字,"groups":[{"name":"A组或主持人指定","people":数字,"task":"这一组具体怎么做"}],"awards":数字,"reward":"奖励具体内容","notes":"未参与人员如何观摩/计分/轮换"}}]}。每个 role 只能一个，gameId 必须来自游戏库。\n'
    +'你必须先读懂该游戏的 steps、desc、props 和 variants，再决定 rule、selection、participants、groups、每组人数、每组任务、奖励份数。groups 中的人数总和必须等于 participants；如果游戏不是分组对抗，可以只有一个参与队伍或按规则轮换。奖励份数必须符合游戏规则，不要默认每组一份。如果各小组的任务完全相同，每组的 task 直接写同一句话，页面会自动合并展示，不要为每组改写不同说法。\n'
    +'匹配原则：warm 优先破冰暖场且低门槛；team 优先协作挑战或分组对抗；fun 优先爆笑整蛊且轻松。相同的规则或任务只概括一次，禁止在每个小组重复输出。';
}
function renderPlanGroups(p){
  var groups=p.groups||[], total=groups.reduce(function(a,b){return a+(typeof b==='number'?b:(+b.people||0));},0);
  var buckets=[], byTask={};
  groups.forEach(function(x,i){
    var people=typeof x==='number'?x:(+x.people||0);
    var name=typeof x==='number'?'':(x.name||'');
    var task=typeof x==='number'?'按游戏规则完成任务':(x.task||'按游戏规则完成任务');
    if(!byTask[task]){byTask[task]={task:task,items:[]};buckets.push(byTask[task]);}
    byTask[task].items.push({name:name,people:people});
  });
  var detail=buckets.map(function(b){
    var cnt=b.items.length, sum=b.items.reduce(function(a,it){return a+it.people;},0);
    var sizes={}; b.items.forEach(function(it){sizes[it.people]=(sizes[it.people]||0)+1;});
    var keys=Object.keys(sizes);
    if(cnt>1){
      var sizeTxt=(keys.length===1)?'每组'+keys[0]+'人':('共'+sum+'人');
      return '分成'+cnt+'组 · '+sizeTxt+'（'+b.task+'）';
    }
    var it=b.items[0];
    return (it.name||'第1组')+' '+it.people+'人（'+b.task+'）';
  }).join('；');
  return '参与 '+(p.participants||total)+' 人 · '+(p.mode||'按游戏规则安排')+' · '+detail+' · 奖励 '+(p.awards||0)+' 份'+(p.notes?' · '+p.notes:'');
}
function planCard(p){
  var g=gid(p.gameId), stateClass=p.status==='accepted'?' accepted':(p.status==='rejected'?' rejected':'');
  var h='<div class="ai-plan-card'+stateClass+'" data-plan-card="'+esc(p.role)+'"><div class="ai-plan-top"><div><div class="ai-plan-role">'+esc(p.title)+(p.status==='accepted'?' · 已接受':(p.status==='rejected'?' · 不接受':''))+'</div>';
  h+='<div class="ai-plan-name">'+esc(g?g.name:'暂未匹配')+'</div></div>';
  if(g) h+='<span class="tag" style="'+catStyle(g.cat)+'">'+esc(g.cat)+'</span>';
  h+='</div><div class="ai-plan-reason">匹配理由：'+esc(p.reason||p.desc)+'</div>';
  h+='<div class="ai-plan-meta"><b>游戏规则</b>：'+esc(p.rule||'按游戏规则进行')+'</div>';
  h+='<div class="ai-plan-meta"><b>选人建议</b>：'+esc(p.selection||'由主持人按上述参与方式现场选择人员')+'</div>';
  h+='<div class="ai-plan-meta"><b>分组安排</b>：'+esc(renderPlanGroups(p))+'</div>';
  h+='<div class="ai-plan-meta"><b>奖励内容</b>：'+esc(p.reward||'未设置')+'</div>';
  h+='<div class="ai-plan-actions"><button class="btn'+(p.status==='accepted'?' primary':'')+'" data-plan-toggle="'+esc(p.role)+'">'+(p.status==='accepted'?'改为不接受':'接受')+'</button><button class="btn'+(p.status==='rejected'?' primary':'')+'" data-plan-reject="'+esc(p.role)+'">'+(p.status==='rejected'?'改为接受':'不接受')+'</button></div>';
  h+='</div>'; return h;
}
function openAiPlan(){
  var plans=state.cur.aiPlan||[], h='<div class="mbox" id="ap_box"><button class="mclose">&times;</button>';
  h+='<div class="mtitle">AI 策划</div><div class="msub">根据主题、人数和游戏库，为你安排一场完整的三段式流程。</div>';
  h+='<div class="msection"><div class="ehint">'+esc((state.cur.name||'未命名生日会')+' · '+(state.cur.theme||'未填写主题')+' · '+planPeople()+' 人')+'</div></div>';
  h+='<div class="msection"><h3>本次补充要求</h3><textarea class="field" id="ap_req" rows="3" placeholder="例如：不要需要跑动的游戏；希望女生多参与；场地比较小；预算有限…">'+esc(state.cur.aiPlanReq||'')+'</textarea><div class="ehint" style="margin-top:8px">AI 会结合这段要求重新选游戏和安排参与方式。</div></div>';
  if(!plans.length) h+='<div class="ai-plan-empty">点击下方按钮，让 AI 开始匹配。</div>';
  else { h+='<div class="msection">'; plans.forEach(function(p){h+=planCard(p);}); h+='</div>'; }
  if(planMsg){h+='<div class="ehint" style="color:'+planMsg.c+'">'+esc(planMsg.t)+'</div>'; planMsg=null;}
  h+='<div class="mafoot"><button class="btn primary" id="ap_go">'+ico('spark')+(plans.length?'AI再次策划':'开始AI策划')+'</button><span id="ap_status" style="font-size:14px;color:var(--muted);align-self:center"></span></div></div>';
  var m=$('#modal');m.innerHTML=h;m.hidden=false;document.body.style.overflow='hidden';
}
function openPlanEditor(role){
  var p=(state.cur.aiPlan||[]).filter(function(x){return x.role===role;})[0]; if(!p)return;
  var h='<div class="mbox" id="ape_box" data-role="'+esc(role)+'"><button class="mclose">&times;</button><div class="mtitle">编辑策划方案</div><div class="msub">修改后会保留当前的接受/不接受状态。</div>';
  h+='<div class="msection"><div class="efield"><label>游戏</label><select class="field" id="ape_game">'+ALL().map(function(g){return '<option value="'+esc(g.id)+'"'+(g.id===p.gameId?' selected':'')+'>'+esc(g.name)+'</option>';}).join('')+'</select></div>';
  h+='<div class="efield"><label>匹配理由</label><input class="field" id="ape_reason" value="'+esc(p.reason||'')+'"></div>';
  h+='<div class="efield"><label>游戏规则（只写一次）</label><textarea class="field" id="ape_rule" rows="3">'+esc(p.rule||'')+'</textarea></div>';
  h+='<div class="efield"><label>选人建议</label><textarea class="field" id="ape_selection" rows="3" placeholder="例如：随机抽签；男生3人、女生3人；优先选穿红色/蓝色衣服的人…">'+esc(p.selection||'')+'</textarea></div>';
  h+='<div class="efield"><label>参与方式</label><input class="field" id="ape_mode" value="'+esc(p.mode||'')+'"></div>';
  h+='<div class="efield"><label>参与人数</label><input class="field" id="ape_participants" type="number" min="1" value="'+(+p.participants||planPeople())+'"></div>';
  h+='<div class="efield"><label>分组安排（每行：组名｜人数｜任务）</label><textarea class="field" id="ape_groups" rows="5">'+esc((p.groups||[]).map(function(x){return (x.name||'')+'｜'+(+x.people||0)+'｜'+(x.task||'');}).join('\n'))+'</textarea></div>';
  h+='<div class="efield"><label>奖励份数</label><input class="field" id="ape_awards" type="number" min="0" value="'+(+p.awards||0)+'"></div>';
  h+='<div class="efield"><label>奖励内容</label><input class="field" id="ape_reward" value="'+esc(p.reward||'')+'" placeholder="例如：小礼品、饮料、积分"></div>';
  h+='<div class="efield"><label>其他人员安排</label><textarea class="field" id="ape_notes" rows="2">'+esc(p.notes||'')+'</textarea></div></div>';
  h+='<div class="mafoot"><button class="btn primary" id="ape_save">保存修改</button><button class="btn" id="ape_cancel">取消</button></div></div>';
  var m=$('#modal');m.innerHTML=h;m.hidden=false;document.body.style.overflow='hidden';
}
function savePlanEditor(){
  var box=$('#ape_box'); if(!box)return;
  var role=box.getAttribute('data-role'),p=(state.cur.aiPlan||[]).filter(function(x){return x.role===role;})[0];if(!p)return;
  p.gameId=$('#ape_game').value;p.reason=$('#ape_reason').value.trim();p.rule=$('#ape_rule').value.trim();p.selection=$('#ape_selection').value.trim();p.mode=$('#ape_mode').value.trim();p.participants=Math.max(1,+$('#ape_participants').value||1);p.awards=Math.max(0,+$('#ape_awards').value||0);p.reward=$('#ape_reward').value.trim();p.notes=$('#ape_notes').value.trim();
  p.groups=$('#ape_groups').value.split('\n').map(function(line){var a=line.split('｜');return {name:(a[0]||'未命名').trim(),people:Math.max(0,+a[1]||0),task:(a[2]||'按规则完成任务').trim()};}).filter(function(x){return x.people>0;});
  save();openAiPlan();
}
function aiPlanGenerate(){
  var req=$('#ap_req'); if(req){state.cur.aiPlanReq=req.value.trim();save();}
  var current=state.cur.aiPlan||[], pending=PLAN_ROLES.filter(function(r){var p=current.filter(function(x){return x.role===r.k;})[0];return !p||p.status==='rejected'||p.status==='pending';});
  if(!pending.length){planMsg={t:'3 个游戏都已接受，已全部写入流程。',c:'var(--green)'};openAiPlan();return;}
  var st=$('#ap_status'),go=$('#ap_go'); if(st)st.textContent='AI 策划中，可能需要几十秒…'; if(go)go.disabled=true;
  aiChat([{role:'system',content:'你是专业的生日会策划师，只能从用户提供的游戏库中选游戏。'},{role:'user',content:planPrompt(pending)}]).then(function(raw){
    var fresh=normalizePlanResult(raw,pending), next=current.filter(function(p){return p.status==='accepted';}).concat(fresh);
    state.cur.aiPlan=next; save(); openAiPlan();
  }).catch(function(err){planMsg={t:'策划失败：'+aiErrText(err),c:'var(--red)'};openAiPlan();});
}
function planArrangementFromAI(p){
  var groups=p.groups||[], sizes=groups.map(function(x){return typeof x==='number'?x:(+x.people||0);}).filter(function(x){return x>0;});
  return {participants:+p.participants||sizes.reduce(function(a,b){return a+b;},0)||planPeople(),groups:sizes.length||1,groupSizes:sizes.length?sizes:[+p.participants||planPeople()],awards:+p.awards||0,reward:p.reward||'',notes:p.notes||p.mode||''};
}
function acceptPlan(role){
  var p=(state.cur.aiPlan||[]).filter(function(x){return x.role===role;})[0],g=p&&gid(p.gameId); if(!p||!g)return;
  var old=state.cur.items.filter(function(it){return it.type==='game'&&it.gid===g.id;})[0];
  if(!old) state.cur.items.push({gid:g.id,type:'game',dur:g.dur,arrangement:planArrangementFromAI(p)});
  else old.arrangement=planArrangementFromAI(p);
  p.status='accepted'; save(); renderPlan(); renderLib(); openAiPlan();
}
function setPlanStatus(role,status){
  var p=(state.cur.aiPlan||[]).filter(function(x){return x.role===role;})[0],g=p&&gid(p.gameId);if(!p)return;
  p.status=status;
  var idx=-1;state.cur.items.forEach(function(it,i){if(it.type==='game'&&g&&it.gid===g.id)idx=i;});
  if(status==='accepted'&&g){if(idx<0)state.cur.items.push({gid:g.id,type:'game',dur:g.dur,arrangement:planArrangementFromAI(p)});else state.cur.items[idx].arrangement=planArrangementFromAI(p);}
  if(status==='rejected'&&idx>=0)state.cur.items.splice(idx,1);
  save();renderPlan();renderLib();openAiPlan();
}
function rejectPlan(role){var p=(state.cur.aiPlan||[]).filter(function(x){return x.role===role;})[0];if(p)setPlanStatus(role,p.status==='rejected'?'accepted':'rejected');}

$('#btnAiPlan').addEventListener('click',openAiPlan);
$('#modal').addEventListener('click',function(e){
  var adopt=e.target.closest('[data-adopt-game]');if(adopt){adoptAiGame(+adopt.getAttribute('data-adopt-game'));return;}
});
$('#modal').addEventListener('click',function(e){
  var t=e.target.closest('[data-plan-toggle]');if(t){var tp=(state.cur.aiPlan||[]).filter(function(x){return x.role===t.getAttribute('data-plan-toggle');})[0];if(tp&&tp.status==='accepted')rejectPlan(tp.role);else acceptPlan(t&&t.getAttribute('data-plan-toggle'));return;}
  var r=e.target.closest('[data-plan-reject]');if(r){var rp=(state.cur.aiPlan||[]).filter(function(x){return x.role===r.getAttribute('data-plan-reject');})[0];if(rp&&rp.status==='rejected')acceptPlan(rp.role);else rejectPlan(r&&r.getAttribute('data-plan-reject'));return;}
  var edit=e.target.closest('[data-plan-edit]');if(edit){openPlanEditor(edit.getAttribute('data-plan-edit'));return;}
  if(e.target.closest('#ape_save')){savePlanEditor();return;}
  if(e.target.closest('#ape_cancel')){openAiPlan();return;}
  if(e.target.closest('#ap_go')){aiPlanGenerate();return;}
});
$('#modal').addEventListener('input',function(e){
  if(e.target.id==='ap_req'){state.cur.aiPlanReq=e.target.value;save();}
});

/* ---------- AI 主持稿 ---------- */
var SCRIPT_PRESETS=[
  {k:'warm',   t:'开场暖场活跃气氛'},
  {k:'humor',  t:'语言幽默接地气'},
  {k:'shy',    t:'照顾社恐，不强制上台'},
  {k:'time',   t:'每环节标注预计时长'},
  {k:'link',   t:'环节之间串场衔接自然'},
  {k:'action', t:'标注主持人动作与走位提示'},
  {k:'ending', t:'结尾温情，有仪式感'},
  {k:'save',   t:'附救场话术（冷场/超时）'}
];
var scMsg=null;
function scriptPresets(){
  if(!Array.isArray(state.ai.scriptPresets)) state.ai.scriptPresets=['warm','time','link','ending'];
  return state.ai.scriptPresets;
}
function planGames(){
  return (state.cur.items||[]).filter(function(it){ return it.type==='game'; })
    .map(function(it){ return gid(it.gid); }).filter(Boolean);
}
function planSummary(){
  var c=state.cur, gs=planGames(), mins=0, p=[];
  gs.forEach(function(g){ mins+=+g.dur||0; });
  if(c.name) p.push(c.name);
  if(c.theme) p.push('主题 '+c.theme);
  if(c.date) p.push(c.date);
  if(c.people) p.push(c.people+' 人');
  p.push(gs.length+' 个游戏');
  if(mins) p.push('约 '+mins+' 分钟');
  return p.join(' · ');
}
function openAiScript(){
  var c=state.cur;
  var h='<div class="mbox" id="sc_box"><button class="mclose">&times;</button>';
  h+='<div class="mtitle">AI 主持稿</div>';
  h+='<div class="msub">按这场生日会的流程和游戏，生成可直接照读的口播稿。</div>';
  h+='<div class="msection"><div class="ehint">'+esc(planSummary())+'</div></div>';
  h+='<div class="msection"><h3>预设要求</h3><div class="chips" id="sc_chips">';
  var on=scriptPresets();
  SCRIPT_PRESETS.forEach(function(p){
    h+='<button type="button" class="chip'+(on.indexOf(p.k)>=0?' on':'')+'" data-scp="'+p.k+'">'+esc(p.t)+'</button>';
  });
  h+='</div><div class="ehint" style="margin-top:8px">选过的会自动记住，下次打开不用重选。</div></div>';
  h+='<div class="msection"><h3>我的固定要求</h3><textarea class="field" id="sc_custom" rows="3" placeholder="例如：主持人语气要自然，不要太夸张；公司内部活动，不要涉及敏感话题。">'+esc(state.ai.scriptCustom||'')+'</textarea><div class="ehint" style="margin-top:8px">保存后会作为每次主持稿的默认要求。</div></div>';
  h+='<div class="msection"><h3>本次补充要求</h3>';
  h+='<textarea class="field" id="sc_req" rows="4" placeholder="寿星是谁、想突出的环节、特殊流程、忌讳的话…">'+esc(c.scriptReq||'')+'</textarea></div>';
  if(c.script){
    h+='<div class="msection"><h3 style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>主持稿</span>'
      +'<button class="btn sm" id="sc_copy" title="复制主持稿">'+ico('copy')+'复制</button></h3>'
      +'<textarea class="field" id="sc_out" rows="14" style="line-height:1.7">'+esc(c.script)+'</textarea>'
      +'<div class="ehint" style="margin-top:8px">可以直接改，改完自动保存。</div></div>';
  }
  h+='<div class="mafoot"><button class="btn primary" id="sc_go">'+ico('spark')+(c.script?'重新生成':'生成主持稿')+'</button>'
    +(c.script?'<button class="btn" id="sc_clear">清空</button>':'')
    +'<span id="sc_status" style="font-size:14px;color:var(--muted);align-self:center"></span></div></div>';
  var m=$('#modal'); m.innerHTML=h; m.hidden=false; document.body.style.overflow='hidden';
  if(scMsg){ var st=$('#sc_status'); if(st){ st.textContent=scMsg.t; st.style.color=scMsg.c; } scMsg=null; }
}
function genScript(){
  var c=state.cur, reqEl=$('#sc_req');
  if(reqEl) c.scriptReq=reqEl.value.trim();
  save();
  var gs=planGames();
  if(!gs.length){ scMsg={t:'先在游戏库加入这场生日会的游戏，AI 才能按流程写稿。', c:'var(--red)'}; openAiScript(); return; }
  var st=$('#sc_status'), go=$('#sc_go');
  if(st){ st.textContent='AI 生成中，可能需要几十秒…'; st.style.color='var(--muted)'; }
  if(go) go.disabled=true;
  var lines=[], mins=0;
  gs.forEach(function(g,i){
    mins+=+g.dur||0;
    lines.push((i+1)+'. '+g.name+'（'+g.cat+' · '+g.dur+'分钟'+(g.desc?' · '+g.desc:'')+'）');
    if(g.steps&&g.steps.length) lines.push('   规则要点：'+g.steps.join('；'));
  });
  var on=scriptPresets();
  var presetTxt=SCRIPT_PRESETS.filter(function(p){ return on.indexOf(p.k)>=0; }).map(function(p){ return '- '+p.t; }).join('\n');
  var prompt='请为下面这场生日会写一篇完整的主持稿。\n\n'
    +'【生日会信息】\n名称：'+(c.name||'未填写')+'\n主题：'+(c.theme||'未填写')+'\n日期：'+(c.date||'未填写')+'\n人数：'+(c.people||'未填写')+'\n\n'
    +'【流程与游戏（按此顺序进行）】\n'+lines.join('\n')+'\n\n'
    +'【主持稿要求】\n'+(presetTxt||'- 无特殊要求')+'\n\n'
    +'【我的固定要求】\n'+(state.ai.scriptCustom||'无')+'\n\n'
    +'【本次补充要求】\n'+(c.scriptReq||'无')+'\n\n'
    +'【输出要求】\n'
    +'- 纯中文，主持人可以直接照读的口播稿，不要写成提纲。\n'
    +'- 结构：开场白 → 每个游戏前的串场与规则讲解 → 游戏进行中的互动话术 → 结果宣布与颁奖 → 结尾祝福。\n'
    +'- 每个环节用【环节名】开头并标注预计用时，全场总时长约 '+mins+' 分钟。\n'
    +'- 语气自然口语化，像真人说话，不要书面腔。\n'
    +'- 不要使用 markdown 标题符号（#），用【】标注即可。\n'
    +'- 全文控制在 1200 字以内。';
  aiChat([
    {role:'system', content:'你是一位经验丰富的团队生日会主持人兼策划，擅长写可直接照读、气氛热烈的中文主持稿。'},
    {role:'user', content:prompt}
  ]).then(function(txt){
    state.cur.script=String(txt).trim();
    scMsg={t:'已生成，可直接复制使用', c:'var(--green)'};
    save(); openAiScript();
  }).catch(function(err){
    scMsg={t:'生成失败：'+aiErrText(err), c:'var(--red)'};
    openAiScript();
  });
}
function copyScriptText(txt){
  function ok(){ alert('主持稿已复制。'); }
  function fb(){
    var ta=document.createElement('textarea'); ta.value=txt; document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); ok(); }catch(e){ prompt('手动复制：', txt); }
    document.body.removeChild(ta);
  }
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, fb);
  else fb();
}
$('#btnAiScript').addEventListener('click', openAiScript);
$('#modal').addEventListener('click', function(e){
  var cp=e.target.closest('[data-scp]');
  if(cp){
    var k=cp.getAttribute('data-scp'), arr=scriptPresets(), i=arr.indexOf(k);
    if(i>=0) arr.splice(i,1); else arr.push(k);
    cp.classList.toggle('on', i<0);
    save(); return;
  }
  if(e.target.closest('#sc_go')){ genScript(); return; }
  if(e.target.closest('#sc_copy')){
    var t=$('#sc_out'); if(!t || !t.value.trim()){ alert('还没有内容可复制。'); return; }
    copyScriptText(t.value); return;
  }
  if(e.target.closest('#sc_clear')){ state.cur.script=''; save(); openAiScript(); return; }
});
$('#modal').addEventListener('input', function(e){
  if(e.target.id==='sc_out'){ state.cur.script=e.target.value; save(); }
  else if(e.target.id==='sc_req'){ state.cur.scriptReq=e.target.value; save(); }
  else if(e.target.id==='sc_custom'){ state.ai.scriptCustom=e.target.value; save(); }
});
function aiParseJSON(raw){
  var s=String(raw).trim().replace(/^```(?:json)?/i,'').replace(/```$/,'').trim();
  var a=s.indexOf('{'), b=s.lastIndexOf('}');
  if(a<0||b<0) throw new Error('AI 没有返回 JSON');
  return JSON.parse(s.slice(a,b+1));
}
function normalizeAI(o){
  var cats=['破冰暖场','分组对抗','爆笑整蛊','协作挑战','温情收尾'];
  var vens=['会议室','开阔场地','户外','座位上'];
  var pls=['无道具','纸笔','手机','需采购'];
  function int(x,d){ x=+x; return isFinite(x)&&x>0? Math.round(x):d; }
  var g={
    name:String(o.name||'AI 新游戏').slice(0,30),
    cat:cats.indexOf(o.cat)>=0? o.cat : '破冰暖场',
    min:int(o.min,5), max:int(o.max,50),
    dur:int(o.dur,15),
    venue:Array.isArray(o.venue)? o.venue.filter(function(x){return vens.indexOf(x)>=0;}) : [],
    pl:pls.indexOf(o.pl)>=0? o.pl : '无道具',
    props:Array.isArray(o.props)? o.props.map(function(p){ return {n:String(p&&p.n||''), q:int(p&&p.q,1), u:String(p&&p.u||'个'), buy:!!(p&&p.buy), p:+(p&&p.p)||0}; }).filter(function(p){return p.n;}) : [],
    noise:[1,2,3].indexOf(+o.noise)>=0? +o.noise : 2,
    move:[1,2,3].indexOf(+o.move)>=0? +o.move : 2,
    shy:!!o.shy,
    desc:String(o.desc||'').slice(0,120),
    steps:Array.isArray(o.steps)? o.steps.map(String) : [],
    variants:Array.isArray(o.variants)? o.variants.map(String) : [],
    pits:Array.isArray(o.pits)? o.pits.map(String) : [],
    plan:o.plan||null
  };
  if(!g.venue.length) g.venue=['开阔场地'];
  if(!g.steps.length) g.steps=['根据现场人数完成分组或站位','主持人说明目标、顺序和判定方式','所有参与者按规则完成游戏','达到结束条件后公布结果'];
  if(!g.variants.length) g.variants=['根据现场人数调整分组和轮次'];
  if(!g.pits.length) g.pits=['开始前确认场地安全，并完整讲解规则'];
  if(g.max<g.min) g.max=g.min;
  return g;
}
function fetchTimeout(url, opts, ms){
  opts=opts||{};
  var ctl=typeof AbortController!=='undefined'?new AbortController():null;
  if(ctl){
    if(opts.signal){
      if(opts.signal.aborted) ctl.abort();
      else opts.signal.addEventListener('abort',function(){ctl.abort();},{once:true});
    }
    opts.signal=ctl.signal;
  }
  var timer=setTimeout(function(){ if(ctl) ctl.abort(); }, ms||60000);
  return fetch(url, opts).then(function(r){ clearTimeout(timer); return r; }, function(err){
    clearTimeout(timer);
    if(err && err.name==='AbortError') throw new Error('请求超时，请检查 VPN 或稍后重试');
    throw err;
  });
}
function fetchXHS(url){
  return fetchTimeout('https://r.jina.ai/'+url, {}, 20000).then(function(r){
    if(!r.ok) throw new Error('HTTP '+r.status);
    return r.text();
  });
}
function aiGenerate(){
  var text=$('#ai_text')? $('#ai_text').value.trim() : '';
  var st=$('#ai_status'), go=$('#ai_go');
  if(VideoImport.run(text)) return;
  if(!text && !aiImgs.length){ st.textContent='先输入文字或链接，或添加图片。'; return; }
  var m=text.match(XHS_RE);
  if(m){
    st.textContent='正在读取小红书笔记…'; st.style.color='var(--muted)'; go.disabled=true;
    fetchXHS(m[0]).then(function(md){
      var imgs=[], re=/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g, mm;
      while((mm=re.exec(md)) && imgs.length<6) imgs.push(mm[1]);
      var clean=md.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\n{3,}/g,'\n\n').trim().slice(0,6000);
      if(!clean) clean='（未能提取到笔记正文）';
      var extra=text.replace(m[0],'').trim();
      st.textContent='笔记读取成功，AI 生成中…';
      doGenerate('【小红书笔记原文】\n'+clean+(extra?'\n\n【用户补充】'+extra:''), imgs);
    }).catch(function(err){
      go.disabled=false;
      st.textContent='读取小红书失败（'+(err.message||'网络不通')+'，读取服务国内直连可能被墙，开代理后可重试）。也可以直接把笔记文字复制粘贴过来，或把笔记截图拖进来。';
      st.style.color='var(--red)';
    });
    return;
  }
  doGenerate(text, []);
}
function gameSchemaPrompt(){
  return '你是公司生日会游戏策划。请把用户提供的文字和图片整理成一个适合公司生日会的团体游戏，并严格匹配当前游戏详情页的字段和展示顺序。只输出一个 JSON 对象，不要 markdown 代码块，不要解释。模板顺序和字段如下：'
    +'【基本信息】name(游戏名,不超过12字),cat(环节,只能是破冰暖场/分组对抗/爆笑整蛊/协作挑战/温情收尾),min(最少人数数字),max(最多人数数字),dur(时长分钟数字),venue(适用场地数组,只能取会议室/开阔场地/户外/座位上),pl(道具级别,只能取无道具/纸笔/手机/需采购),noise(音量数字1安静/2中等/3吵闹),move(运动量数字1原地/2走动/3跑动),shy(社恐友好布尔),desc(一句话简介,不超过40字)；'
    +'【游戏规则】steps(规则分步字符串数组,必须4-6步,每步一句话,内容要能直接复制到 PPT)；'
    +'【变体玩法】variants(字符串数组,2-3条)；【踩坑提醒】pits(字符串数组,1-3条)；【道具清单】props(数组,每项{n:名称,q:数量数字,u:单位,buy:是否需采购布尔,p:单价数字})。不要生成主持人口播字段。所有字段都必须返回，不能省略。';
}
function doGenerate(text, extraUrls){
  var st=$('#ai_status'), go=$('#ai_go');
  if(!st){ closeModal(); return; }
  st.textContent='AI 生成中，可能需要十几秒…'; st.style.color='var(--muted)'; go.disabled=true;
  var sys=gameSchemaPrompt();
  var content=[{type:'text',text: text || '请根据图片内容设计一个生日会游戏'}];
  aiImgs.forEach(function(u){ content.push({type:'image_url',image_url:{url:u}}); });
  (extraUrls||[]).forEach(function(u){ content.push({type:'image_url',image_url:{url:u}}); });
  aiChat([{role:'system',content:sys},{role:'user',content:content}]).then(function(raw){
    var obj=normalizeAI(aiParseJSON(raw));
    closeModal();
    openEditor(null, obj);
  }).catch(function(err){
    st.textContent='生成失败：'+aiErrText(err); st.style.color='var(--red)'; go.disabled=false;
  });
}

/* ---------- 视图切换 ---------- */
document.querySelector('.tabs').addEventListener('click', function(e){
  var b=e.target.closest('button'); if(!b) return;
  var v=b.getAttribute('data-view');
  document.querySelectorAll('.tabs button').forEach(function(x){ x.classList.remove('on'); });
  b.classList.add('on');
  ['lib','plan','log'].forEach(function(k){ $('#view-'+k).hidden = (k!==v); });
  if(v==='plan') renderPlan();
  if(v==='log'){ renderLogQueryOpts(); renderLogQuery(); renderLogs(); renderStats(); }
});

/* ---------- 启动 ---------- */
if('scrollRestoration' in history) history.scrollRestoration='manual';
window.scrollTo(0,0);
load();
VideoImport.init();
if(!readOnly&&!justMigrated) autoArchiveExpired();
syncPlanInputs();
renderLogQueryOpts();
renderLib();
renderPlan();
renderLogQuery();
renderLogs();
renderStats();
PrivateSync.init();
