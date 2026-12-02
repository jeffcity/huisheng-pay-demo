const assert=require('node:assert/strict');
const puppeteer=require('puppeteer-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
(async()=>{
 const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-sandbox']});
 try{
 const page=await browser.newPage(), errors=[];
 page.on('pageerror',e=>errors.push(e.stack));
 await page.setViewport({width:1440,height:1000});
 await page.setRequestInterception(true);page.on('request',r=>/^https?:/.test(r.url())?r.abort():r.continue());
 await page.goto(pathToFileURL(resolve(__dirname,'../dist/index.html')).href,{waitUntil:'load'});
 async function surface(id){await page.click('#tab-'+id);await page.waitForSelector('iframe[data-active-surface="'+id+'"]');assert.equal(await page.$$eval('#surface-panel>iframe',xs=>xs.length),1);return(await page.$('#surface-panel>iframe')).contentFrame()}
 async function menu(f,label,last=false){await f.waitForFunction(t=>[...document.querySelectorAll('.arco-menu-item')].some(e=>e.textContent.trim()===t),{},label);await f.evaluate((t,last)=>{const xs=[...document.querySelectorAll('.arco-menu-item')].filter(e=>e.textContent.trim()===t);xs[last?xs.length-1:0].click()},label,last)}
 async function content(f,selector){await f.waitForFunction(sel=>!!document.querySelector('iframe')?.contentDocument?.querySelector(sel),{},selector);return(await f.$('iframe')).contentFrame()}
 async function business(){const p=await surface('platform');await menu(p,'租户管理');const f=await content(p,'[data-open="HS-TEN-001"]');await f.click('[data-open="HS-TEN-001"]');await f.click('[data-tab="business"]');return f}
 async function authorize(enabled){const f=await business();await f.click('#beautyAuthorizationRow [data-confirm]');await f.waitForFunction(()=>document.querySelector('#confirmModal').getAnimations().every(a=>a.playState!=='running'));await f.type('#confirmReason','美人桥迁移回归');await f.type('#confirmOperator2fa','123456');await f.$eval('#confirmActionBtn',button=>button.click());await f.waitForFunction(expected=>document.querySelector('#beautyAuthorizationRow').innerText.includes(expected),{timeout:5000},enabled?'已授权':'未授权').catch(async e=>{console.error('AUTH_DEBUG',enabled,await f.evaluate(()=>({modal:document.querySelector('#confirmModal')?.innerText,row:document.querySelector('#beautyAuthorizationRow')?.innerText,state:window.HSBeautyDemo.enabled('HS-TEN-001')})),errors);throw e});return f}
 await page.waitForFunction(()=>window.__HSBeautyDemo?.enabled('HS-TEN-001'));
 await page.evaluate(()=>window.__HSBeautyDemo.setEnabled('HS-TEN-001',false));
 let t=await surface('tenant');assert.equal(await t.evaluate(()=>document.body.innerText.includes('美人桥业务')),false);
 // Direct route must be denied even though no menu is present.
 await t.evaluate(()=>{location.hash='admin-pay-order'});await t.waitForFunction(()=>document.body.innerText.includes('当前租户未开通美人桥业务'));assert.equal(await t.$$eval('iframe',xs=>xs.length),0);
 let b=await surface('beauty');await b.waitForSelector('.empty');assert.match(await b.$eval('#content',e=>e.textContent),/未开通/);assert.equal(await b.$$eval('iframe',xs=>xs.length),0);
 let domainsFrame=await authorize(true);await domainsFrame.$eval('[data-tab="domains"]',e=>e.click());await domainsFrame.waitForSelector('#beautyDomainRows');
 const systemDomainId=await domainsFrame.$eval('#beautyDomainRows [data-domain-id]',e=>e.dataset.domainId);
 async function domainFill(selector,value){await domainsFrame.$eval(selector,(e,value)=>{e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))},value)}
 async function domainConfirm(){await domainsFrame.waitForSelector('#confirmModal.open #domainActionReason',{visible:true});await domainsFrame.waitForFunction(()=>document.querySelector('#confirmModal').getAnimations().every(a=>a.playState!=='running'));await domainFill('#domainActionReason','验证美人桥域名');await domainFill('#domainAction2fa','123456');await domainsFrame.$eval('#confirmActionBtn',e=>e.click());await domainsFrame.waitForFunction(()=>!document.querySelector('#confirmModal').classList.contains('open'),{timeout:5000}).catch(async error=>{console.error('DOMAIN_DEBUG',await domainsFrame.evaluate(()=>({form:document.querySelector('#confirmModal').innerText,domain:document.querySelector('#newCustomDomain')?.value,reason:document.querySelector('#domainAddReason')?.value,grant:window.HSBeautyDemo.enabled('HS-TEN-001')})),errors);throw error});}
 await domainsFrame.$eval('[data-domain-action="新增美人桥商户端域名"]',e=>e.click());await domainsFrame.waitForFunction(()=>document.querySelector('#confirmModal').getAnimations().every(a=>a.playState!=='running'));await domainFill('#newCustomDomain','beauty-a.example.com');await domainFill('#domainAddReason','新增美人桥入口');await domainsFrame.$eval('#confirmActionBtn',e=>e.click());await domainsFrame.waitForFunction(()=>!document.querySelector('#confirmModal').classList.contains('open'),{timeout:5000}).catch(async error=>{console.error('DOMAIN_DEBUG',await domainsFrame.evaluate(()=>({form:document.querySelector('#confirmModal').innerText,domain:document.querySelector('#newCustomDomain')?.value,reason:document.querySelector('#domainAddReason')?.value,grant:window.HSBeautyDemo.enabled('HS-TEN-001')})),errors);throw error});
 let domainRows=await domainsFrame.evaluate(()=>window.HSBeautyDemo.portalDomains('HS-TEN-001'));const customDomainId=domainRows.find(row=>row.value==='beauty-a.example.com').id;assert.equal(domainRows[1].status,'未启用');
 await domainsFrame.$eval('#beautyDomainRows [data-domain-id="'+customDomainId+'"][data-domain-action="启用域名"]',e=>e.click());await domainConfirm();const enabledDomainState=await domainsFrame.evaluate(()=>({rows:window.HSBeautyDemo.portalDomains('HS-TEN-001'),grant:window.HSBeautyDemo.enabled('HS-TEN-001'),receipt:window.__platformTenantTest.getLatestReceipt(),confirm:document.querySelector('#confirmTitle').textContent}));assert.equal(enabledDomainState.rows.find(row=>row.value==='beauty-a.example.com').status,'可用',JSON.stringify(enabledDomainState));assert.equal(await domainsFrame.evaluate(()=>window.HSBeautyDemo.resolvePortal('https://beauty-a.example.com/login')),'HS-TEN-001');
 await domainsFrame.$eval('#beautyDomainRows [data-domain-id="'+systemDomainId+'"][data-domain-action="停用域名"]',e=>e.click());await domainConfirm();assert.equal(await domainsFrame.evaluate(()=>window.HSBeautyDemo.portalAddress('HS-TEN-001')),'https://beauty-a.example.com/login');
 await domainsFrame.$eval('#beautyDomainRows [data-domain-id="'+customDomainId+'"][data-domain-action="停用域名"]',e=>e.click());await domainConfirm();assert.equal(await domainsFrame.evaluate(()=>window.HSBeautyDemo.portalAddress('HS-TEN-001')),'');
 await domainsFrame.$eval('#beautyDomainRows [data-domain-id="'+systemDomainId+'"][data-domain-action="启用域名"]',e=>e.click());await domainConfirm();
 await domainsFrame.$eval('#beautyDomainSection',e=>e.scrollIntoView({block:'center'}));await domainsFrame.waitForFunction(()=>getComputedStyle(document.querySelector('#confirmModal')).opacity==='0'&&!document.querySelector('#toastStack .toast'));await page.screenshot({path:resolve(require('node:os').tmpdir(),'hs-beauty-domain-management.jpg'),type:'jpeg',quality:85});
 await domainsFrame.$eval('#beautyDomainRows [data-domain-id="'+customDomainId+'"][data-domain-action="解绑域名"]',e=>e.click());await domainConfirm();assert.equal((await domainsFrame.evaluate(()=>window.HSBeautyDemo.portalDomains('HS-TEN-001'))).length,1);
 t=await surface('tenant');await menu(t,'商户管理');
 const merchantFrame=await content(t,'[data-detail="MCH-1188"]');
 await merchantFrame.click('[data-detail="MCH-1188"]');
 await merchantFrame.waitForSelector('#moreEditName');
 assert.equal(await merchantFrame.$('#merchantBeautyLoginField'),null);
 assert.match(await merchantFrame.$eval('#moreEditName',e=>e.closest('.form-grid').innerText),/商户后台登录地址/);
 await merchantFrame.click('#modalClose');
 await menu(t,'租户配置');
 const addressFrame=await content(t,'[data-tenant-tab="access"]');
 assert.ok(await addressFrame.$eval('#beautyAccessDomains',e=>e.closest('[data-tenant-panel]').dataset.tenantPanel==='access'));
 await addressFrame.click('[data-tenant-tab="access"]');
 await addressFrame.waitForSelector('#beautyAccessDomains',{visible:true});
 assert.equal(await addressFrame.$eval('#beautyAccessDomainRows td',e=>e.textContent),'https://tenant-001.beauty.hs-pay.com/login');
 assert.equal(await addressFrame.$$eval('#beautyAccessDomains input, #beautyAccessDomains button',els=>els.length),0);
 const extraId=await page.evaluate(()=>window.__HSBeautyDemo.addPortalDomain('HS-TEN-001','beauty-second.example.com').id);
 assert.equal(await addressFrame.$$eval('#beautyAccessDomainRows tr',els=>els.length),1);
 await page.evaluate(id=>window.__HSBeautyDemo.changePortalDomain('HS-TEN-001',id,'启用域名'),extraId);
 await addressFrame.waitForFunction(()=>document.querySelectorAll('#beautyAccessDomainRows tr').length===2);
 await page.evaluate(id=>window.__HSBeautyDemo.changePortalDomain('HS-TEN-001',id,'解绑域名'),extraId);
 await page.evaluate(id=>window.__HSBeautyDemo.changePortalDomain('HS-TEN-001',id,'停用域名'),systemDomainId);
 await addressFrame.waitForFunction(()=>document.querySelector('#beautyAccessDomainRows').textContent.includes('暂无可用域名'));
 await page.evaluate(id=>window.__HSBeautyDemo.changePortalDomain('HS-TEN-001',id,'启用域名'),systemDomainId);
 await page.evaluate(()=>window.__HSBeautyDemo.setEnabled('HS-TEN-001',false));
 await addressFrame.waitForFunction(()=>document.querySelector('#beautyAccessDomains').hidden&&!document.querySelector('#beautyAccessDomainRows').textContent);
 await page.evaluate(()=>window.__HSBeautyDemo.setEnabled('HS-TEN-001',true));
 await addressFrame.waitForSelector('#beautyAccessDomains',{visible:true});
 await addressFrame.$eval('#beautyAccessDomains',e=>e.scrollIntoView({block:'center'}));
 await page.screenshot({path:resolve(require('node:os').tmpdir(),'hs-beauty-tenant-access-domain.jpg'),type:'jpeg',quality:90});
 t=await surface('tenant');for(const label of ['订单管理','商户管理','钱包管理','统计报表']){await menu(t,label,true);await t.waitForFunction(label=>document.querySelector('iframe')?.title.endsWith(' · '+label),{},label);const f=await content(t,'body');await f.waitForFunction(()=>document.body.innerText.trim().length>100);assert.equal(await t.$$eval('iframe',xs=>xs.length),1)}
 assert.equal(await t.evaluate(()=>document.body.innerText.includes('骗子库')),false);
 // Existing wallet -> ledger navigation remains in the same tenant surface.
 await menu(t,'商户管理',true);let f=await content(t,'#app');await f.waitForSelector('[data-wallet-detail]');await f.click('[data-wallet-detail]');await f.click('#walletDetailLedger');await t.waitForFunction(()=>location.hash==='#admin-beauty-wallet-ledger');
 b=await surface('beauty');for(const id of ['beauty-order-list','beauty-wallet-home','beauty-wallet-records']){await b.waitForSelector('#menu button');await b.evaluate(id=>[...document.querySelectorAll('#menu button')].find(x=>x.textContent.includes({'beauty-order-list':'订单列表','beauty-wallet-home':'首页钱包','beauty-wallet-records':'钱包记录'}[id])).click(),id);f=await content(b,'body');await f.waitForFunction(()=>document.body.innerText.trim().length>100)}

 // The same account IDs in each tenant belong to independent snapshots. No tenant switch is added to product UI.
 t=await surface('tenant');await menu(t,'商户管理',true);f=await content(t,'#app');
 await f.evaluate(()=>{const s=getState();s.merchants[0].name='租户A隔离标记';saveState(s);render()});
 await page.evaluate(()=>{window.__HSBeautyDemo.setEnabled('HS-TEN-018',true);window.__HSBeautyDemo.currentTenantId='HS-TEN-018'});
 await t.waitForFunction(()=>document.querySelector('iframe')?.contentDocument?.documentElement.dataset.beautyTenant==='HS-TEN-018');f=await content(t,'#app');assert.equal(await f.evaluate(()=>getState().merchants.some(x=>x.name==='租户A隔离标记')),false);
 await f.evaluate(()=>{const s=getState();s.merchants[0].name='租户B隔离标记';saveState(s);render()});
 b=await surface('beauty');await b.evaluate(()=>[...document.querySelectorAll('#menu button')].find(x=>x.textContent.includes('首页钱包')).click());f=await content(b,'#app');assert.equal(await f.evaluate(()=>document.documentElement.dataset.beautyTenant),'HS-TEN-018');assert.equal(await f.evaluate(()=>getState().merchants[0].name),'租户B隔离标记');assert.equal(await b.evaluate(()=>document.body.innerText.includes('骗子库')),false);
 await page.evaluate(()=>{window.__HSBeautyDemo.currentTenantId='HS-TEN-001'});await b.waitForFunction(()=>document.querySelector('iframe')?.contentDocument?.documentElement.dataset.beautyTenant==='HS-TEN-001');f=await content(b,'#app');assert.equal(await f.evaluate(()=>getState().merchants[0].name),'租户A隔离标记');
 // Removed legacy direct routes never load the risk source.
 t=await surface('tenant');await t.evaluate(()=>{location.hash='admin-beauty-risk-library'});await t.waitForFunction(()=>!document.querySelector('iframe')?.title.includes('骗子库'));
 assert.equal(await t.evaluate(()=>Boolean(window.__HS_EMBEDDED_SOURCES__['beauty-risk'])),false);
 // Returning to the platform after a profile has already been initialized must work.
 let p=await authorize(false);t=await surface('tenant');assert.equal(await t.evaluate(()=>document.body.innerText.includes('美人桥业务')),false);b=await surface('beauty');await b.waitForSelector('.empty');
 p=await authorize(true);
 await p.waitForFunction(()=>getComputedStyle(document.querySelector('#tenantDetailModal')).opacity==='1' && !document.querySelector('#confirmModal').classList.contains('open'));
 await page.screenshot({path:resolve(require('node:os').tmpdir(),'hs-beauty-authorization-review.jpg'),type:'jpeg',quality:85});
 // The added navigation uses the current shell, never an old relative project URL.
 await p.click('[data-business-module]');const platform=await(await page.$('#surface-panel>iframe')).contentFrame();await platform.waitForFunction(()=>document.querySelector('iframe')?.title.endsWith(' · 通道商授权'));
 for(const width of [1029,390]){await page.setViewport({width,height:959});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.$eval('#tab-beauty',e=>e.getBoundingClientRect().right<=innerWidth),true)}
 assert.deepEqual(errors,[]);
 console.log('BEAUTY_MIGRATION_PASS 授权开停、未授权菜单/直接路由/商户端、四个后台与三个商户页面、双租户读写隔离及骗子库排除、租户配置访问域名与开通停用联动、平台域名新增启停解绑与共享地址同步、返回平台初始化、单活跃iframe及窄屏');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
