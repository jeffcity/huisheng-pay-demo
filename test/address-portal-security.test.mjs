import test from 'node:test';
import assert from 'node:assert/strict';
import TestAuthenticator from '../scripts/address-test-auth.cjs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('../src/address-portal.js',import.meta.url),'utf8');
function browser(storage, ip) {
  const window = {HSTenantSettlements:{tenants:[101,102,103,104].map(n=>({id:'HS-TEN-'+n,name:'测试租户'+n}))}};
  const auth=storage.auth ??= new TestAuthenticator();
  const data=storage.data ??= Object.defineProperties({},{
    getItem:{value:k=>storage.data[k]},setItem:{value:(k,v)=>{storage.data[k]=v;}}
  });
  vm.runInNewContext(source.replace("const sourceIp = '203.0.113.24'", "const sourceIp = " + JSON.stringify(ip)), {
    window, crypto:webcrypto, TextEncoder, navigator:{locks:{request:(_key,fn)=>fn()}},
    localStorage:data,Date:class extends Date{static now(){return auth.time;}}
  });
  const api=window.HSAddressPortal;
  api.testLogin=async(id,user,password)=>{
    const host=new URL(api.loginDomain(id)).hostname;
    const {challenge,setup}=await api.login(host,user,password);
    return api.verifyLogin(challenge,auth.next(id+user,setup));
  };
  api.operationCode=()=>auth.next('operator','JBSWY3DPEHPK3PXP');
  api.createTestPool=(id,rules=[ip])=>api.configureTenant(api.openPlatformPreview(),id,{ipPolicy:{rules},operatorCode:api.operationCode()});
  return api;
}
test('地址后台共用 IP 策略按租户隔离，并在登录及后续操作时生效', async()=>{
  const storage=new Map(), office=browser(storage,'203.0.113.24'), remote=browser(storage,'192.0.2.9');
  const tenant='POOL-101', other='POOL-102';
  const admin=await office.createTestPool('HS-TEN-101',['203.0.113.24','192.0.2.9']);
  const adminToken=await office.testLogin(tenant,admin.login,admin.password);
  const oldSession=await remote.testLogin(tenant,admin.login,admin.password);
  const account=await office.addAccount(adminToken,'review01','审核员');
  const remoteReviewer=await remote.testLogin(tenant,account.login,account.password);
  await assert.rejects(office.saveIpPolicy(adminToken,true,['203.0.113.24/24/1']),/无效/);
  await assert.rejects(office.saveIpPolicy(adminToken,true,['192.0.2.0/24']),/当前登录来源/);
  await office.saveIpPolicy(adminToken,true,['203.0.113.0/24']);
  await assert.rejects(remote.addAccount(oldSession,'worker2','操作员'),/来源 IP/);
  assert.throws(()=>remote.view(remoteReviewer),/来源 IP/);
  await assert.rejects(remote.testLogin(tenant,account.login,account.password),/来源 IP/);
  const reviewer=await office.testLogin(tenant,account.login,account.password);
  await assert.rejects(office.saveIpPolicy(reviewer,false,[]),/没有此项权限/);
  assert.equal(office.view(reviewer).ipPolicy,null);
  const otherAdmin=await remote.createTestPool('HS-TEN-102');
  assert.ok(await remote.testLogin(other,otherAdmin.login,otherAdmin.password));
  await assert.rejects(office.saveIpPolicy(adminToken,false,[]),/必须使用/);
  await office.saveIpPolicy(adminToken,true,['203.0.113.24','192.0.2.9']);
  assert.ok(await remote.testLogin(tenant,account.login,account.password));
});
test('自定义角色权限变更对现有账号生效，管理员角色受保护',async()=>{
  const api=browser(new Map(),'203.0.113.24');
  const tenant='POOL-103', admin=await api.createTestPool('HS-TEN-103');
  const token=await api.testLogin(tenant,admin.login,admin.password);
  await api.saveRole(token,'查看员',{},false);
  const acc=await api.addAccount(token,'observer','查看员'), viewer=await api.testLogin(tenant,acc.login,acc.password);
  assert.equal(api.view(viewer).roles.length,0);
  await assert.rejects(api.submit(viewer,'usdt',{}),/没有此项权限/);
  await api.saveRole(token,'查看员',{submit:true},true);
  assert.equal(api.view(viewer).permissions.submit,true);
  await api.setAccountRole(token,acc.login,'审核员');
  assert.equal(api.view(viewer).permissions.review,true);
  assert.equal(api.view(viewer).permissions.submit,false);
  await assert.rejects(api.setAccountRole(token,admin.login,'审核员'),/不可分配/);
  await assert.rejects(api.saveRole(viewer,'其他',{},false),/没有此项权限/);
});

test('页面和按钮授权即时生效，账号删除后同名新账号不会恢复旧会话',async()=>{
  const api=browser(new Map(),'203.0.113.24'), tenant='POOL-104';
  const admin=await api.createTestPool('HS-TEN-104');
  const token=await api.testLogin(tenant,admin.login,admin.password);
  await api.saveRole(token,'录入员',{grants:['usdt','usdt.add']},false);
  const a=await api.addAccount(token,'operator1','录入员');
  const session=await api.testLogin(tenant,a.login,a.password);
  assert.deepEqual(Array.from(api.view(session).menus,m=>m.id),['usdt']);
  await assert.rejects(api.saveRole(token,'录入员',{grants:['usdt.edit']},true),/页面及按钮/);
  await assert.rejects(api.submit(session,'usdt',{},'existing'),/没有此项权限/);
  await assert.rejects(api.deleteRole(token,'录入员'),/已分配/);
  await api.updateAccount(token,a.login,{role:'录入员',displayName:'夜班'});
  assert.equal(api.view(token).accounts.find(x=>x.login===a.login).displayName,'夜班');
  await api.saveMenu(token,'usdt','收款地址',3);
  assert.equal(api.view(session).menus[0].label,'收款地址');
  await api.saveRole(token,'录入员',{grants:['audit']},true);
  await assert.rejects(api.submit(session,'usdt',{}),/没有此项权限/);
  await assert.rejects(api.deleteAccount(session,a.login),/没有此项权限/);
  await assert.rejects(api.deleteAccount(token,admin.login),/受保护/);
  await api.deleteAccount(token,a.login);
  assert.throws(()=>api.view(session),/重新登录/);
  await api.addAccount(token,a.login,'审核员');
  assert.throws(()=>api.view(session),/重新登录/);
  await api.deleteRole(token,'录入员');
  await api.deleteRole(token,'操作员');
  assert.ok(!api.view(token).roles.some(r=>['录入员','操作员'].includes(r.name)));
  assert.ok(api.view(token).log.some(l=>l.ref===a.login && l.event==='删除账号'));
});

test('平台菜单与租户默认菜单独立，各租户已保存的覆盖值优先',async()=>{
  const api=browser(new Map(),'203.0.113.24'), platform=api.openPlatformPreview();
  const profile=await api.createTestPool('HS-TEN-101'), tenant=await api.testLogin('POOL-101',profile.login,profile.password);
  await api.saveMenu(platform,'accounts','平台人员',4);
  await api.saveMenu(platform,'accounts','租户人员',8,'tenant-defaults');
  assert.equal(api.view(platform).menus.find(m=>m.id==='accounts').label,'平台人员');
  assert.equal(api.view(tenant).menus.find(m=>m.id==='accounts').order,8);
  await api.saveMenu(tenant,'accounts','本地人员',5);
  await api.saveMenu(platform,'accounts','租户账号',6,'tenant-defaults');
  assert.equal(api.view(tenant).menus.find(m=>m.id==='accounts').label,'本地人员');
  await api.saveMenu(platform,'wallets','地址目录',30,'tenant-defaults');
  assert.equal(api.view(tenant).walletMenu.label,'地址目录');
  await assert.rejects(api.saveMenu(tenant,'accounts','无效',1,'tenant-defaults'),/无权/);
  await assert.rejects(api.saveMenu(platform,'tenants','无效',1,'tenant-defaults'),/菜单名称/);
});

test('租户域名、管理员密码交付及两步验证',async()=>{
  const storage=new Map(), api=browser(storage,'203.0.113.24'), platform=api.openPlatformPreview();
  const admin=await api.createTestPool('HS-TEN-101'), host=admin.domain, id=admin.poolId;
  await assert.rejects(api.login('unknown.example.com',admin.login,admin.password),/账号或密码/);
  const first=await api.login(host,admin.login,admin.password);
  assert.ok(first.setup);assert.throws(()=>api.view(first.challenge));
  await assert.rejects(api.verifyLogin(first.challenge,'bad'),/验证码/);
  const session=await api.verifyLogin(first.challenge,storage.auth.next(host,first.setup));
  await assert.rejects(api.verifyLogin(first.challenge,'123456'),/重新验证/);
  await assert.rejects(api.resetAdminPassword(session,id),/平台管理员/);
  const pending=await api.login(host,admin.login,admin.password);
  assert.equal(pending.setup,null);
  const reset=await api.resetAdminPassword(platform,id,api.operationCode());
  assert.equal(reset.login,admin.login);
  assert.throws(()=>api.view(session),/重新登录/);
  await assert.rejects(api.verifyLogin(pending.challenge,'123456'),/重新验证/);
  await assert.rejects(api.login(host,admin.login,admin.password),/账号或密码/);
  assert.ok(!JSON.stringify(storage.data).includes(reset.password));
  await api.acknowledgeDelivery(platform,id,reset.revision);
  const ready=await api.login(host,reset.login,reset.password);
  assert.equal(ready.setup,null);
  assert.equal(api.view(await api.verifyLogin(ready.challenge,storage.auth.next(host))).login,admin.login);
});

test('单独重置管理员 2FA 后原密码可用于重新绑定，旧会话和旧验证请求失效',async()=>{
  const storage=new Map(), api=browser(storage,'203.0.113.24'), platform=api.openPlatformPreview();
  const {poolId,domain,login,password}=await api.createTestPool('HS-TEN-101');
  const binding=()=>api.bindings(platform).find(r=>r.id===poolId);
  const first=await api.login(domain,login,password);
  const session=await api.verifyLogin(first.challenge,storage.auth.next(domain,first.setup));
  const pending=await api.login(domain,login,password);
  const before=binding();
  await assert.rejects(api.resetAdminFactor(session,poolId,before.factorVersion),/平台管理员/);
  await api.resetAdminFactor(platform,poolId,before.factorVersion,api.operationCode());
  assert.equal(binding().mfaBound,false);
  assert.deepEqual(binding().delivery,before.delivery);
  assert.throws(()=>api.view(session),/重新登录/);
  const next=await api.login(domain,login,password);
  assert.notEqual(next.setup,first.setup);
  const renewed=await api.verifyLogin(next.challenge,storage.auth.next(domain,next.setup));
  assert.equal(api.view(renewed).login,login);
  await assert.rejects(api.verifyLogin(pending.challenge,'123456'),/重新验证/);
  await assert.rejects(api.resetAdminFactor(platform,poolId,before.factorVersion),/状态已更新/);
  assert.equal(binding().mfaBound,true);
});

test('平台在建户时配置租户白名单，两端共享并校验编辑冲突',async()=>{
  const storage=new Map(), platformApi=browser(storage,'203.0.113.24'), tenantApi=browser(storage,'192.0.2.8');
  const token=platformApi.openPlatformPreview(), domain='sample.example.com';
  const create=rules=>platformApi.configureTenant(token,'HS-TEN-101',{domain,ipPolicy:{enabled:true,rules},operatorCode:platformApi.operationCode()});
  await assert.rejects(create([]),/至少/);
  await assert.rejects(create(['oops']),/无效/);
  const admin=await create(['192.0.2.0/24','192.0.2.0/24']);
  const id=admin.poolId;
  await assert.rejects(platformApi.login(domain,admin.login,admin.password),/来源 IP/);
  const session=await tenantApi.testLogin(id,admin.login,admin.password);
  assert.deepEqual(Array.from(tenantApi.view(session).ipPolicy.rules),['192.0.2.0/24']);
  const policy=()=>platformApi.tenantIpPolicy(token,id);
  const original=policy();
  assert.throws(()=>tenantApi.tenantIpPolicy(session,id),/平台管理员/);
  await tenantApi.saveIpPolicy(session,true,['192.0.2.8'],original);
  assert.deepEqual(Array.from(policy().rules),['192.0.2.8']);
  const next={enabled:true,rules:['203.0.113.24']};
  const update=expected=>platformApi.updateTenantSettings(token,id,{domain:'new.example.com',ipPolicy:next},{domain,ipPolicy:expected},platformApi.operationCode());
  await assert.rejects(update(original),/另一入口/);
  assert.equal(platformApi.loginDomain(id),'https://'+domain+'/login');
  await update(policy());
  assert.throws(()=>tenantApi.view(session),/来源 IP/);
  assert.deepEqual(Array.from(platformApi.view(await platformApi.testLogin(id,admin.login,admin.password)).ipPolicy.rules),next.rules);
  assert.equal(platformApi.view(token).ipPolicy.enabled,false);
  const other=await platformApi.createTestPool('HS-TEN-102');
  assert.equal(platformApi.tenantIpPolicy(token,other.poolId).enabled,true);
});

test('平台保存租户按当前账号验证 2FA，日志归属、旧白名单与重用拦截',async()=>{
  const storage=new Map(),api=browser(storage,'203.0.113.24'),platform=api.openPlatformPreview();
  const first=await api.createTestPool('HS-TEN-101'),second=await api.createTestPool('HS-TEN-102');
  const key='huisheng.address.portal.v1.'+first.poolId,old=JSON.parse(storage.data[key]);
  old.ipPolicy={enabled:false,rules:[]};storage.data[key]=JSON.stringify(old);
  await assert.rejects(api.login(first.domain,first.login,first.password),/来源 IP/);
  const change={domain:first.domain,ipPolicy:{rules:['203.0.113.24']}};
  const expected={domain:first.domain,ipPolicy:api.tenantIpPolicy(platform,first.poolId)};
  const commit=code=>api.updateTenantSettings(platform,first.poolId,change,expected,code);
  await assert.rejects(commit('invalid'),/2FA/);
  assert.deepEqual(Array.from(api.tenantIpPolicy(platform,first.poolId).rules),[]);
  const code=api.operationCode();await commit(code);
  await assert.rejects(api.resetAdminPassword(platform,first.poolId,code),/已使用/);
  const entry=api.view(platform).log.find(r=>r.event==='保存租户设置');
  assert.equal(entry.actor,'pool_platform_admin');assert.equal(entry.tenantId,first.poolId);
  assert.equal(entry.surface,'平台');assert.equal(entry.sourceIp,'203.0.113.24');
  assert.ok(!JSON.stringify(entry).includes(code));
  const tenant=await api.testLogin(first.poolId,first.login,first.password);
  assert.ok(api.view(tenant).log.some(r=>r.id===entry.id));
  const other=await api.testLogin(second.poolId,second.login,second.password);
  assert.ok(!api.view(other).log.some(r=>r.id===entry.id));
});

test('平台修改租户管理员账号保留密码与验证器，记录前后值并保留申请人身份',async()=>{
  const storage=new Map(), api=browser(storage,'203.0.113.24'), platform=api.openPlatformPreview();
  const profile=await api.createTestPool('HS-TEN-101'), id=profile.poolId;
  const first=await api.testLogin(id,profile.login,profile.password);
  await api.addAccount(first,'reviewer','审核员');
  await api.submit(first,'usdt',{name:'测试地址',address:'DEMO-A',network:'TRC20',pool:'普通池',layer:1,currency:'USDT'});
  const expected={domain:profile.domain,admin:profile.login};
  const rename=(admin,code=api.operationCode())=>api.updateTenantSettings(platform,id,{domain:profile.domain,admin},expected,code);
  await assert.rejects(rename('reviewer'),/已存在/);
  await assert.rejects(rename('x'),/3 至 32/);
  await assert.rejects(rename('admin_new','invalid'),/2FA/);
  assert.equal(api.view(first).login,profile.login);
  await rename('admin_new');
  assert.throws(()=>api.view(first),/重新登录/);
  await assert.rejects(api.login(profile.domain,profile.login,profile.password),/账号或密码/);
  const login=await api.login(profile.domain,'admin_new',profile.password);
  assert.equal(login.setup,null);
  const token=await api.verifyLogin(login.challenge,storage.auth.next(id+profile.login));
  const request=api.view(token).requests[0];
  assert.equal(request.isApplicant,true);
  assert.equal(request.actor,profile.login);
  await assert.rejects(api.decide(token,request.id,true,''),/申请人/);
  assert.equal(api.bindings(platform).find(x=>x.id===id).admin,'admin_new');
  assert.ok(api.view(platform).log.some(r=>r.ref.includes(profile.login+' → admin_new')));
  await assert.rejects(rename('stale_edit'),/账号已变更/);
});
