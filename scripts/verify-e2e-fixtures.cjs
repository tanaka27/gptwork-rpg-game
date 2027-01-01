const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const resultDirectory=path.join(root,'work','playwright-fixture-probe',`${Date.now()}-${process.pid}`);
const specDirectory=path.join(resultDirectory,'specs');
const port=43000+(process.pid%2000);
const baseURL=`http://127.0.0.1:${port}`;
const fixturePath=path.join(root,'tests','e2e','fixtures.cjs');
const configPath=path.join(resultDirectory,'playwright.config.cjs');
const cliPath=path.join(root,'node_modules','playwright','cli.js');
fs.mkdirSync(specDirectory,{recursive:true});
fs.writeFileSync(configPath,`const path=require('node:path');
module.exports={
 testDir:${JSON.stringify(specDirectory)},
 fullyParallel:false,
 reporter:[['list']],
 use:{browserName:'chromium',launchOptions:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{},viewport:{width:1440,height:900}},
 projects:[{name:'fixture-probe',use:{baseURL:${JSON.stringify(baseURL)}}}],
 webServer:{command:'node server/dev.mjs',cwd:${JSON.stringify(root)},env:{PORT:${JSON.stringify(String(port))},RPG_DB_PATH:path.join(${JSON.stringify(resultDirectory)},'probe.sqlite')},url:${JSON.stringify(baseURL)},reuseExistingServer:false},
};
`);

function runProbe(name,probePath){
 const result=spawnSync(process.execPath,[cliPath,'test','--config',configPath,probePath,'--project=fixture-probe','--workers=1'],{
  cwd:root,
  env:process.env,
  encoding:'utf8',
  maxBuffer:10*1024*1024,
 });
 fs.writeFileSync(path.join(resultDirectory,`${name}.stdout.log`),result.stdout||'');
 fs.writeFileSync(path.join(resultDirectory,`${name}.stderr.log`),result.stderr||'');
 return result;
}

function assertResult(name,result,condition,message){
 if(result.error)throw new Error(`${name} probe could not start: ${result.error.message}`);
 if(!condition)throw new Error(`${message}\n${result.stdout||''}\n${result.stderr||''}`);
}

const cleanPath=path.join(specDirectory,'clean-start.spec.cjs');
fs.writeFileSync(cleanPath,`const {test,expect}=require(${JSON.stringify(fixturePath)});
test('the game starts without external requests or browser errors',async({page})=>{
 await page.goto('/');
 await expect(page.locator('html')).toHaveAttribute('data-game-ready','true');
});
`);
const clean=runProbe('clean-start',cleanPath);
assertResult('clean start',clean,clean.status===0,'Expected a normal start to pass without external requests or browser errors.');

const externalPath=path.join(specDirectory,'external-request.spec.cjs');
fs.writeFileSync(externalPath,`const {test}=require(${JSON.stringify(fixturePath)});
test('external requests fail diagnostics',async({page})=>{
 await page.goto('/');
 await page.evaluate(()=>fetch('https://external.invalid/qa-fixture-external-probe').catch(()=>{}));
});
`);
const external=runProbe('external-request',externalPath);
assertResult('external request',external,external.status!==0&&external.signal===null&&(external.stdout||'').includes('external-request')&&(external.stdout||'').includes('qa-fixture-external-probe'),'Expected an external request to make the child Playwright run fail.');

const unknownErrorsPath=path.join(specDirectory,'unknown-browser-errors.spec.cjs');
fs.writeFileSync(unknownErrorsPath,`const {test}=require(${JSON.stringify(fixturePath)});
test('unknown console and page errors fail diagnostics',async({page})=>{
 await page.goto('/');
 await page.evaluate(()=>{
  console.error('qa-fixture-console-probe: Failed to load resource: net::ERR_FAILED');
  setTimeout(()=>{throw new Error('qa-fixture-pageerror-probe');},0);
 });
 await page.waitForTimeout(40);
});
`);
const unknownErrors=runProbe('unknown-errors',unknownErrorsPath);
const output=`${unknownErrors.stdout||''}\n${unknownErrors.stderr||''}`;
assertResult('unknown browser errors',unknownErrors,
 unknownErrors.status!==0&&unknownErrors.signal===null&&output.includes('qa-fixture-console-probe')&&output.includes('qa-fixture-pageerror-probe'),
 'Expected an unknown console ERR_FAILED and pageerror to make the child Playwright run fail.');

console.log(`E2E diagnostics probes passed. Evidence: ${path.relative(root,resultDirectory)}`);
