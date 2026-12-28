// No browser, network, account or credentials required. Tests the actual import parser and guard.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const src=fs.readFileSync(__dirname+'/video-import.js','utf8');
const share=String.raw`8.28 复制打开抖音，看看【示例作者的作品】示例标题  https\://v.douyin.com/Example_123/ 后缀`;
const link='https://v.douyin.com/Example_123/';
const direct='https://www.douyin.com/video/7123456789012345678';
function harness(){
  const env={gameSchemaPrompt:()=>'',aiParseJSON:JSON.parse,LOCAL_PREVIEW:true,window:{},
    openEditor:(id,g)=>{env.draft=g;},closeModal:()=>{},structuredClone,fetch:async()=>({ok:true,text:async()=>"frame prompt"}),
    $:()=>({style:{},insertAdjacentHTML(){}}),
    aiChat:async messages=>{env.sent=messages;return JSON.stringify(env.result);}};
  vm.runInNewContext(src.replace('return {init,empty,','return {linkIn,analyze,finish,openSample,init,empty,'),env);
  return env;
}
const frames=Array.from({length:6},(_,i)=>({at:i+1,src:'data:image/jpeg;base64,AA'+i+'=' }));
const video={frames,extra:'',title:'示例标题',source:{link}};
test('recognizes escaped share, underscore, direct link and pasted tracking text',()=>{
 const {VideoImport:vi}=harness();assert.equal(vi.linkIn(share),link);assert.equal(vi.linkIn(direct+'?foo=1'),direct);
 assert.equal(vi.linkIn('https://v.douyin.com/Example-B456/'),'https://v.douyin.com/Example-B456/');
 assert.equal(vi.run('复制打开抖音，看看【某某的作品】'),true);assert.equal(vi.run(share+share),true);
 assert.equal(vi.run('传球接力'),false);assert.equal(vi.run('https://xhslink.com/example'),false);
});
test('only the requested, locally reviewed draft opens',()=>{
 const h=harness();h.window.BGH_SAMPLE=[{name:'first',video:{source:{id:'123'}}},{name:'second',video:{source:{id:'456'}}}];
 h.VideoImport.openSample('unknown');assert.equal(h.draft,undefined);
 h.VideoImport.openSample('456');assert.equal(h.draft.name,'second');assert.notEqual(h.draft,h.window.BGH_SAMPLE[1]);
});
test('no invented rules from title or responses without valid, distinct frame references',async()=>{
 const h=harness();h.result={name:'文字猜测',steps:['分队','抢纸条','计分']};
 await assert.rejects(h.VideoImport.analyze(video,{}),/动作画面/);
 const content=h.sent[1].content;
 assert.equal(content.filter(c=>c.type==='image_url').length,6);assert.equal(JSON.stringify(content).includes(video.title),false);
 h.result.evidence=[[1],[1],[2]];h.result.cover=2;h.result.caption='动作';
 await assert.rejects(h.VideoImport.analyze(video,{}),/动作画面/);assert.equal(h.draft,undefined);
 h.result={unclear:'看不清动作'};await assert.rejects(h.VideoImport.analyze(video,{}),/无法从画面/);
});
test('one cover is selected, while the analysis must cite multiple frames',async()=>{
 const h=harness();h.result={name:'绕圈',steps:['站好','向前走','转身'],evidence:[[1,2],[3],[4,6]],cover:3,caption:'动作3'};
 const result=await h.VideoImport.analyze(video,{});h.VideoImport.finish({},video,result);
 assert.deepEqual([...h.draft.video.selected],[2]);assert.equal(h.draft.video.frames[2].caption,'动作3');
 h.VideoImport.finish({},video,null);assert.equal(h.draft.video.selected.length,1);
});
