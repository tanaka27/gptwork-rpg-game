const {test:base,expect}=require('@playwright/test');

const contextRules=new WeakMap();

function allowExpectedRequestFailure(page,url){
 const rules=contextRules.get(page.context());
 if(!rules)throw new Error('Browser diagnostics fixture is not active for this page');
 rules.expectedRequestFailures.add(new URL(url,rules.baseURL).href);
}

const test=base.extend({
 // 送り回数を数えるspecが多いため、戦闘メッセージは既定で手動送りにする。自動送りを確認するspecは test.use({messageMode:null}) などで変える。
 messageMode:['manual',{option:true}],
 // 通常戦の敵の数も既定で4体に固定する。ランダムな体数を確認するspecは test.use({encounterSize:null}) で外す。
 encounterSize:[4,{option:true}],
 browserDiagnostics:[async({context,messageMode,encounterSize},use,testInfo)=>{
  if(messageMode)await context.addInitScript(mode=>{try{if(!localStorage.getItem('starlight-rpg-message-mode'))localStorage.setItem('starlight-rpg-message-mode',mode);}catch{}},messageMode);
  if(encounterSize)await context.addInitScript(size=>document.addEventListener('DOMContentLoaded',()=>{if(window.GameRules)GameRules.encounterSize=()=>size;}),encounterSize);
  const baseURL=testInfo.project.use.baseURL;
  if(!baseURL)throw new Error(`Project ${testInfo.project.name} needs a baseURL`);
  const appOrigin=new URL(baseURL).origin;
  const errors=[];
  const failedRequests=new Set();
  const rules={baseURL,expectedRequestFailures:new Set(),failedRequests};
  contextRules.set(context,rules);

  await context.route('**/*',async route=>{
   const url=route.request().url();
   let origin='';
   try{origin=new URL(url).origin;}catch{}
   if(origin===appOrigin){await route.continue();return;}
   errors.push({type:'external-request',url});
   await route.abort();
  });
  context.on('requestfailed',request=>failedRequests.add(request.url()));
  const watchPage=page=>{
   page.on('pageerror',error=>errors.push({type:'pageerror',message:error.message,stack:error.stack||''}));
   page.on('console',message=>{
    if(message.type()!=='error')return;
    const url=message.location().url;
    const explicitAbort=message.text()==='Failed to load resource: net::ERR_FAILED'&&rules.expectedRequestFailures.has(url)&&failedRequests.has(url);
    if(!explicitAbort)errors.push({type:'console.error',message:message.text(),url});
   });
  };
  context.pages().forEach(watchPage);
  context.on('page',watchPage);

  await use(context);

  context.off('page',watchPage);
  contextRules.delete(context);
  if(errors.length){
   await testInfo.attach('browser-errors.json',{body:Buffer.from(JSON.stringify(errors,null,2)),contentType:'application/json'});
  }
  expect(errors,`Unexpected browser errors in ${testInfo.project.name}`).toEqual([]);
 },{auto:true}],
});

module.exports={test,expect,allowExpectedRequestFailure};
