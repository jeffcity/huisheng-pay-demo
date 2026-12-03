// Standalone demo only. Account, address and audit data are local to this browser.
window.HSAddressPortal = (function createPortal(localStorage) {
  const previewId = 'DEMO-ADDRESS';
  const platformId='ADDRESS-PLATFORM';
  const platformKey='huisheng.address.platform.v1';
  const prefix = 'huisheng.address.portal.v1.';
  const titles = { usdt: 'USDT 代收', beauty: '美人桥' };
  const sessions = new WeakMap();
  const key = id => {
    if (id===platformId) return platformKey;
    if (id !== previewId && !/^(?:POOL|HS-TEN)-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(id)) throw Error('租户地址无效');
    return prefix + id;
  };
  function read(id) {
    const saved=JSON.parse(localStorage.getItem(key(id)) || 'null');
    if(saved && id===previewId)seedPreviewAdmin(saved);
    if(saved && id!==platformId){
      saved.ipPolicy={enabled:true,rules:saved.ipPolicy?.rules || []};
    }
    if(saved || id!==platformId)return saved;
    const state=empty(platformId,'地址池平台');
    state.accounts.push({login:'pool_platform_admin',role:'管理员',displayName:'平台演示管理员'});
    state.ipPolicy={enabled:false,rules:[sourceIp]};
    return state;
  }
  const granted = (s,biz) => biz === 'usdt' ? !!s.usdt : biz === 'beauty' && (s.beauty ?? (s.id === previewId || s.id === 'HS-TEN-001'));
  const now = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const initialTiers = () => [{lower:0,upper:100},{lower:100,upper:500},{lower:500,upper:null}];
  const empty = (id, name) => ({ id, name, usdt:id === 'HS-TEN-001', accounts:[], addresses:[], requests:[], log:[], tiers:initialTiers() });
  const serial = (id, fn) => navigator.locks.request(key(id), fn);
  const save = s => localStorage.setItem(key(s.id), JSON.stringify(s));
  const log = (s, actor, event, biz = '', ref = '', objectId = '') => s.log.unshift({id:'AUD-'+crypto.randomUUID(),time:now(),sourceIp,actor,event,biz,ref,objectId});
  const pwd = () => crypto.randomUUID().replaceAll('-','').slice(0,16);
  async function digest(password, salt) {
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt + password));
    return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function account(login, role) {
    const password = pwd(), salt = crypto.randomUUID();
    return { initial: {login,password}, record:{login,role,salt,hash:await digest(password,salt)} };
  }
  function validateLogin(login) {
    if (typeof login!=='string' || !/^[a-zA-Z0-9_-]{3,32}$/.test(login)) throw Error('请输入 3 至 32 位字母、数字、下划线或短横线作为账号');
  }
  const isApplicant=(request,user)=>request.actorId ? request.actorId===user.id : request.actor===user.login;
  async function provisionAdmin(s) {
    if (s.accounts.length) return;
    const admin = await account('addr_'+(s.boundTenant || s.id).replace(/^(POOL-|HS-TEN-)/,'').toLowerCase(),'管理员');
    s.accounts.push(admin.record);
    return admin.initial;
  }
  function seedReviewPreview(s) {
    const beautyAddress={id:'preview-beauty-main',biz:'beauty',name:'美人桥主收款地址',currency:'USDT',
      network:'TRC20',address:'DEMO-BEAUTY-001',sign:'主收款池',enabled:true};
    const reserve={id:'preview-usdt-reserve',biz:'usdt',name:'USDT 备用收款地址',currency:'USDT',
      network:'TRC20',address:'DEMO-USDT-RESERVE',pool:'普通池',layer:1,enabled:true};
    const submitted={actor:'demo_operator',before:null};
    const reviewed={reviewer:'demo_admin',addressId:beautyAddress.id,biz:beautyAddress.biz};
    s.addresses.push(beautyAddress);
    s.requests.push(
      {...submitted,id:'preview-review-pending',addressId:reserve.id,biz:reserve.biz,after:reserve,
        time:'2026-11-26 10:15:00',status:'待审核'},
      {...submitted,...reviewed,id:'preview-review-rejected',before:beautyAddress,
        after:{...beautyAddress,sign:'备用收款池'},time:'2026-11-25 15:20:00',status:'已驳回',
        reviewedAt:'2026-11-25 15:42:00',reason:'申请中的地址池标识与商户确认的主收款池不一致。'},
      {...submitted,...reviewed,id:'preview-review-approved',after:beautyAddress,
        time:'2026-11-24 09:10:00',status:'已通过',reviewedAt:'2026-11-24 09:35:00',reason:'已核对收款地址与公链网络。'}
    );
    s.reviewPreviewReady=true;
  }
  // Fixed source for this offline prototype. The deployed service must supply the connection IP.
  const sourceIp = '203.0.113.24';
  const defaultPolicy = () => ({enabled:false, rules:[]});
  function ipv4Value(ip) {
    const parts = ip.split('.');
    if (parts.length !== 4 || parts.some(p => !/^(0|[1-9]\d{0,2})$/.test(p) || Number(p)>255)) return null;
    return parts.reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
  }
  function parseNetwork(rule) {
    const [ip, bits, ...extra] = rule.split('/');
    const value = ipv4Value(ip);
    if (extra.length || value === null || (bits !== undefined && !/^(?:[0-9]|[12][0-9]|3[0-2])$/.test(bits))) {
      throw Error('无效的 IPv4 地址或 CIDR 网段：' + rule);
    }
    const prefix = bits === undefined ? 32 : Number(bits);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32-prefix)) >>> 0;
    return {mask, network:(value & mask) >>> 0};
  }
  function permitsIp(policy) {
    return !policy?.enabled || policy.rules.some(rule => {
      const {mask,network} = parseNetwork(rule);
      return ((ipv4Value(sourceIp) & mask) >>> 0) === network;
    });
  }
  function normalizedRules(entries) {
    return [...new Set(entries.map(rule=>rule.trim()).filter(Boolean))];
  }
  function samePolicy(a,b) {
    return a.enabled===b.enabled && JSON.stringify(a.rules)===JSON.stringify(b.rules);
  }
  function setIpRules(s,enabled,rules,protectCurrentLogin=true) {
    rules.forEach(parseNetwork);
    if(s.id!==platformId && !enabled)throw Error('租户登录必须使用 IP 白名单');
    const policy={enabled,rules};
    if(enabled && !rules.length)throw Error('至少填写一个允许登录的 IP 或网段');
    if (protectCurrentLogin && !permitsIp(policy)) throw Error('启用白名单时，请保留当前登录来源 IP 或其所在网段');
    s.ipPolicy=policy;
  }
  function checkPolicySnapshot(state, expected) {
    const current = state.ipPolicy || defaultPolicy();
    if (expected && !samePolicy(current,expected)) {
      throw Error('地址池白名单已在另一入口修改，请重新打开查看最新配置');
    }
  }
  const builtins = [
    {name:'管理员', submit:true, review:true}, {name:'操作员', submit:true, review:false},
    {name:'审核员', submit:false, review:true}
  ];
  const menuDefinitions = [
    ['usdt','USDT 代收地址',{add:'新增地址',edit:'申请变更',export:'导出地址'}],
    ['beauty','美人桥地址',{add:'新增地址',edit:'申请变更',export:'导出地址'}],
    ['levels','金额层级与目标池',{save:'保存层级'}],
    ['review','地址审核',{decide:'审核申请'}],
    ['accounts','账号管理',{add:'新增账号',edit:'编辑账号',delete:'删除账号'},true],
    ['roles','角色管理',{add:'新增角色',edit:'编辑角色',delete:'删除角色'},true],
    ['menus','菜单管理',{edit:'编辑配置'},true],
    ['ip','登录 IP 白名单',{edit:'编辑白名单',editRule:'编辑规则',deleteRule:'删除规则'},true],
    ['audit','操作审计',{export:'导出审计日志'}]
  ];
  function menuSettings(s) {
    if(s.id===platformId)return s.menuSettings || {};
    return {...read(platformId).tenantMenuDefaults,...s.menuSettings};
  }
  function walletMenu(settings) {
    return {id:'wallets',label:'钱包地址管理',order:10,...settings.wallets};
  }
  function menus(s,settings=menuSettings(s)) {
    const definitions=s.id===platformId
      ? [['tenants','租户管理',{manage:'创建与编辑租户'}],...menuDefinitions.filter(m=>m[3] || m[0]==='audit')]
      : menuDefinitions;
    return definitions.map(([id,label,buttons,adminOnly=false],index)=>({
      id,label:settings[id]?.label || label,buttons,adminOnly,
      system:['accounts','roles','menus','ip','audit'].includes(id),order:settings[id]?.order ?? (index+1)*10
    })).sort((a,b)=>a.order-b.order);
  }
  function availableKeys(s,admin) {
    return menus(s).filter(m=>admin || !m.adminOnly).flatMap(m=>[m.id,...Object.keys(m.buttons).map(k=>m.id+'.'+k)]);
  }
  function roleList(s) {
    const stored=s.customRoles || [];
    const baseRoles=s.id===platformId ? [{name:'管理员'},{name:'运营员',grants:['tenants','tenants.manage','audit']},{name:'只读员',grants:['tenants','audit']}] : builtins;
    const defaults=baseRoles.filter(r=>!stored.some(x=>x.name===r.name) && !s.deletedRoles?.includes(r.name));
    return [...defaults,...stored].map(r=>{
      const admin=r.name==='管理员';
      const grants=admin?availableKeys(s,true):r.grants || [
        'usdt','beauty','levels','review','audit',
        ...(r.submit?['usdt.add','usdt.edit','beauty.add','beauty.edit']:[]),...(r.review?['review.decide']:[])
      ];
      return {...r,builtin:baseRoles.some(b=>b.name===r.name),grants,submit:grants.some(k=>/^(usdt|beauty)\.(add|edit)$/.test(k)),review:grants.includes('review.decide')};
    });
  }
  function authorize(token, s, permission, biz) {
    const session = sessions.get(token);
    const user = s?.accounts.find(a=>a.login===session?.login && s.id===session.id && a.salt===session.salt && a.factorVersion===session.factorVersion);
    if (!user || (s.id!==platformId && !Object.keys(titles).some(b=>granted(s,b)))) throw Error('请重新登录地址后台');
    if (!permitsIp(s.ipPolicy)) {
      sessions.delete(token);
      throw Error('登录来源 IP 未获当前后台放行');
    }
    const role = roleList(s).find(r=>r.name===user.role);
    if (!role || (permission && !(permission==='admin' ? role.name==='管理员' : role.grants.includes(permission)))) throw Error('当前账号没有此项权限');
    if (biz && !granted(s,biz)) throw Error('该业务尚未开通或已停用');
    return user;
  }
  function change(token, permission, biz, fn) {
    const session = sessions.get(token);
    if (!session) throw Error('请重新登录地址后台');
    return serial(session.id, async () => {
      const s = read(session.id), user = authorize(token,s,permission,biz);
      const result = await fn(s,user);
      save(s);
      return result;
    });
  }
  // The pre-bound sample exists even before anyone opens the service console.
  function seedPreviewAdmin(s) {
    let admin=s.accounts.find(a=>a.role==='管理员');
    if(!admin && !s.accounts.length){
      admin={login:'demo_admin',role:'管理员'};
      s.accounts.push(admin);
    }
    // Bootstrap only the original demo identity. A reset or rename has its own factorVersion.
    if(admin?.login==='demo_admin' && (!admin.hash || admin.demoPassword) && !admin.totp && !admin.factorVersion){
      admin.totp='ONSWG4TFORSGK3LP';
      admin.factorVersion='preview-bound-v1';
    }
  }
  function previewState() {
    const s=read(previewId) || empty(previewId,'地址池演示租户');
    if (!read(previewId)) {
      seedPreviewAdmin(s);
      s.usdt = true;
      s.addresses.push({id:'preview-usdt',biz:'usdt',name:'USDT 收款示例',network:'TRC20',
        address:'DEMO-USDT-001',currency:'USDT',pool:'普通池',layer:1,enabled:true});
    }
    s.ipPolicy ??= {enabled:true,rules:[sourceIp,'198.51.100.0/24']};
    s.boundTenant ??= 'HS-TEN-001';
    return s;
  }
  function poolTenants() {
    const stored=Object.keys(localStorage).filter(k=>k.startsWith(prefix) && k!==key(previewId))
      .map(k=>read(k.slice(prefix.length))).filter(s=>s?.accounts?.length);
    const mapped=[previewState(),...stored.filter(s=>s.boundTenant)];
    const claimed=new Set(mapped.map(s=>s.boundTenant));
    // Older platform-created accounts used the Huisheng tenant code as their storage key.
    for(const s of stored){
      if(s.boundTenant || claimed.has(s.id) || !window.HSTenantSettlements?.tenants.some(t=>t.id===s.id))continue;
      mapped.push({...s,boundTenant:s.id});
      claimed.add(s.id);
    }
    return mapped;
  }
  function tenantIdentity(s) {
    return window.HSTenantSettlements?.tenants.find(t=>t.id===s?.boundTenant);
  }
  function loginHost(id) {
    return 'tenant-' + id.replace(/^(?:POOL-|HS-TEN-)/,'').toLowerCase() + '.address.hs-pay.com';
  }
  function normalizeHost(value) {
    const host = value.trim().toLowerCase();
    if (host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) throw Error('请输入有效域名，例如 pool-002.example.com');
    return host;
  }
  function registryAdmin(token,permission='tenants.manage') {
    if (sessions.get(token)?.id!==platformId) throw Error('仅地址池平台管理员或获授权账号可管理租户');
    authorize(token,read(platformId),permission);
  }
  const challenges = new WeakMap();
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  function newSecret() {
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), n=>alphabet[n & 31]).join('');
  }
  async function authenticatorCode(secret,step) {
    const bits=Array.from(secret,c=>alphabet.indexOf(c).toString(2).padStart(5,'0')).join('');
    const bytes=Uint8Array.from(bits.match(/.{8}/g),b=>parseInt(b,2));
    const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-1'},false,['sign']);
    const counter=new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0,BigInt(step));
    const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter.buffer));
    const number=new DataView(mac.buffer).getUint32(mac[19]&15) & 0x7fffffff;
    return String(number%1000000).padStart(6,'0');
  }
  async function matchingStep(secret, code, lastStep) {
    if (!/^\d{6}$/.test(code)) return null;
    const current=Math.floor(Date.now()/30000);
    for(const step of [current,current-1,current+1]){
      if(step>lastStep && await authenticatorCode(secret,step)===code)return step;
    }
    return null;
  }
  // The sample platform administrator has its own demo authenticator.
  const demoOperatorSecret='JBSWY3DPEHPK3PXP';
  async function commitTenantOperation(token,tenant,code) {
    return serial(platformId,async()=>{
      const platform=read(platformId);
      const operator=authorize(token,platform,'tenants.manage');
      const secret=operator.totp || (operator.login==='pool_platform_admin' && !operator.hash ? demoOperatorSecret : null);
      if(!secret)throw Error('请先绑定当前平台账号的验证器');
      const step=await matchingStep(secret,code,operator.lastTotpStep ?? -1);
      if(step===null)throw Error('当前操作账号的 2FA 验证码无效或已使用');
      operator.lastTotpStep=step;
      save(platform);
      save(tenant);
    });
  }
  async function beginLogin(s,host,login,password) {
    const user=s?.accounts.find(a=>a.login===login);
    if(!user?.hash || await digest(password,user.salt)!==user.hash)throw Error('账号或密码错误');
    if(!permitsIp(s.ipPolicy))throw Error('登录来源 IP 未获当前后台放行');
    const challenge={}, setup=user.totp ? null : newSecret();
    challenges.set(challenge,{id:s.id,host,login,salt:user.salt,factorVersion:user.factorVersion,setup,expires:Date.now()+300000,attempts:0});
    return {challenge,setup};
  }
  const tenantManagementEvents=new Set(['绑定汇盛租户','确认已保存初始管理员资料','编辑租户登录域名','重置初始管理员密码','重置初始管理员 2FA','代管租户登录 IP 白名单','保存租户设置']);
  function auditRows(state) {
    const platform=state.id===platformId;
    return state.log.map((row,i)=>{
      const managed=tenantManagementEvents.has(row.event);
      const module=managed?'租户管理':titles[row.biz] || (/登录|2FA|白名单|IP 规则/.test(row.event)?'登录安全':'系统管理');
      return {...row,id:row.id || 'AUD-'+state.id+'-'+(state.log.length-i),module,
        surface:platform || managed?'平台':'租户',tenantId:platform?'':state.id,
        tenantName:platform?'':tenantIdentity(state)?.name || state.name,
        businessTenantId:platform?'':state.boundTenant || state.id,
        objectId:row.objectId || (managed?state.boundTenant || state.id:'')};
    });
  }
  function visibleAudit(state){
    const rows=auditRows(state);
    if(state.id===platformId){
      for(const pool of poolTenants())rows.push(...auditRows(pool).filter(row=>row.surface==='平台'));
    }
    return rows.filter(row=>!row.biz || granted(state,row.biz)).sort((a,b)=>b.time.localeCompare(a.time));
  }
  function poolByHost(host) {
    return poolTenants().find(s=>(s.domain || loginHost(s.id))===String(host).toLowerCase());
  }
  return {
    async loginExample(mode,domain) {
      if(!['bound','unbound'].includes(mode))throw Error('请选择演示账号');
      // Each walkthrough has its own browser-storage adapter, including after sign-in.
      const memory=Object.defineProperties(Object.create(null),{
        getItem:{value:k=>memory[k] ?? null},setItem:{value:(k,v)=>{memory[k]=v;}}
      });
      const portal=createPortal(memory);
      await portal.preparePreview();
      const state=JSON.parse(memory.getItem(key(previewId)));
      state.domain=domain;
      const user=state.accounts.find(a=>a.login==='demo_admin');
      user.login='demo_'+mode;
      const secret=mode==='bound'?newSecret():null;
      user.totp=secret;
      memory.setItem(key(previewId),JSON.stringify(state));
      return {portal,code:setup=>authenticatorCode(secret || setup,Math.floor(Date.now()/30000))};
    },
    titles,
    openPlatformPreview() {
      const token={};
      sessions.set(token,{id:platformId,login:'pool_platform_admin'});
      authorize(token,read(platformId));
      return token;
    },
    info(id) {
      const s = read(id);
      return {name:tenantIdentity(s)?.name || s?.name,usdt:!!s?.usdt,login:s?.accounts[0]?.login,beauty:s && granted(s,"beauty")};
    },
    loginDomain(id) { key(id); return 'https://'+(read(id)?.domain || loginHost(id))+'/login'; },
    url(id) { key(id); const url=new URL(location.href); url.hash=''; url.search=''; url.searchParams.set('addressHost',read(id)?.domain || loginHost(id)); return url.href; },
    tenantForHost(host) { return poolByHost(host)?.id; },
    bindings(token) {
      registryAdmin(token,'tenants');
      return poolTenants().map(s=>{
        const admin=s.accounts.find(a=>a.role==='管理员');
        return {id:s.id,name:tenantIdentity(s)?.name || s.name,boundTenant:s.boundTenant,domain:s.domain || loginHost(s.id),
          admin:admin?.login || (s.id===previewId?'demo_admin':null),mfaBound:!!admin?.totp,
          factorVersion:admin?.factorVersion,delivery:s.delivery};
      });
    },
    businessTenants(token) {
      registryAdmin(token);
      const bound = new Set(poolTenants().map(s=>s.boundTenant));
      return window.HSTenantSettlements.tenants.map(({id,name})=>({id,name,bound:bound.has(id)}));
    },
    acknowledgeDelivery(token,id,revision) {
      return serial(id,()=>{
        registryAdmin(token);
        const s=read(id);
        if(!s?.delivery) throw Error('没有待确认的交付记录');
        if(s.delivery.revision!==revision)throw Error('登录资料已更新，请领取最新密码');
        if(s.delivery.at) return;
        const actor=sessions.get(token).login;
        s.delivery={...s.delivery,actor,at:now()};
        log(s,actor,'确认已保存初始管理员资料');
        save(s);
      });
    },
    configureTenant(token,businessId,{domain,ipPolicy=defaultPolicy(),operatorCode}={}) {
      return navigator.locks.request('huisheng.pool.bindings',async()=>{
        registryAdmin(token);
        const business=window.HSTenantSettlements.tenants.find(t=>t.id===businessId);
        if (!business) throw Error('请选择汇盛租户列表中的租户');
        const pools=poolTenants();
        if (pools.some(s=>s.boundTenant===businessId)) throw Error('该汇盛租户已有绑定');
        let id=businessId.replace(/^HS-TEN-/, 'POOL-');
        if(read(id))id='POOL-'+crypto.randomUUID().toUpperCase();
        return serial(id,async()=>{
          registryAdmin(token);
          const s=empty(id,business.name);
          s.boundTenant=businessId;
          s.usdt=true;s.beauty=true;
          s.domain=normalizeHost(domain ?? loginHost(id));
          if(pools.some(p=>(p.domain || loginHost(p.id))===s.domain)) throw Error('登录域名已被其他地址池租户使用');
          setIpRules(s,true,normalizedRules(ipPolicy.rules),false);
          s.delivery={actor:null,at:null};
          const initial=await provisionAdmin(s);
          log(s,sessions.get(token).login,'绑定汇盛租户','',businessId+' · '+s.domain+' · 白名单 '+s.ipPolicy.rules.join('、'));
          await commitTenantOperation(token,s,operatorCode);
          return {...initial,poolId:id,domain:s.domain};
        });
      });
    },
    resetAdminPassword(token,id,operatorCode) {
      return serial(id,async()=>{
        registryAdmin(token);
        const s=poolTenants().find(pool=>pool.id===id);
        if(!s)throw Error('找不到该地址池租户');
        let admin=s.accounts.find(a=>a.role==='管理员');
        if(!admin && id===previewId){admin={login:'demo_admin',role:'管理员'};s.accounts.push(admin);}
        if(!admin)throw Error('找不到初始管理员');
        const {initial,record}=await account(admin.login,admin.role);
        Object.assign(admin,{salt:record.salt,hash:record.hash});
        delete admin.demoPassword;
        const revision=crypto.randomUUID();
        s.delivery={actor:null,at:null,revision};
        log(s,sessions.get(token).login,'重置初始管理员密码','',admin.login);
        await commitTenantOperation(token,s,operatorCode);
        return {...initial,poolId:id,domain:s.domain || loginHost(id),revision};
      });
    },
    async resetAdminFactor(token,id,expectedVersion,operatorCode) {
      return serial(id,async()=>{
        registryAdmin(token);
        const s=poolTenants().find(pool=>pool.id===id);
        const admin=s?.accounts.find(a=>a.role==='管理员');
        if(!admin?.totp || admin.factorVersion!==expectedVersion)throw Error('绑定状态已更新，请重新打开租户设置');
        delete admin.totp;
        delete admin.lastTotpStep;
        admin.factorVersion=crypto.randomUUID();
        log(s,sessions.get(token).login,'重置初始管理员 2FA','',admin.login);
        await commitTenantOperation(token,s,operatorCode);
      });
    },
    tenantIpPolicy(token,id) {
      registryAdmin(token);
      const s=poolTenants().find(pool=>pool.id===id);
      if(!s)throw Error('找不到该地址池租户');
      return s.ipPolicy || defaultPolicy();
    },
    updateTenantDomain(token,id,value,expected,operatorCode) {
      return this.updateTenantSettings(token,id,{domain:value},{domain:expected},operatorCode);
    },
    async updateTenantSettings(token,id,changes,expected,operatorCode) {
      return navigator.locks.request('huisheng.pool.bindings',()=>serial(id,async()=>{
        registryAdmin(token);
        const pools=poolTenants(), s=pools.find(pool=>pool.id===id);
        if(!s)throw Error('找不到该地址池租户');
        const host=normalizeHost(changes.domain), previous=s.domain || loginHost(id);
        const actor=sessions.get(token).login;
        const details=[];
        if(host!==expected.domain && host!==previous){
          if(previous!==expected.domain)throw Error('域名已变更，请关闭后重新编辑');
          if(pools.some(pool=>pool.id!==id && (pool.domain || loginHost(pool.id))===host))throw Error('登录域名已被其他地址池租户使用');
          s.domain=host;
          details.push('域名 '+previous+' → '+host);
        }
        if(changes.admin!==undefined){
          const login=changes.admin.trim();
          validateLogin(login);
          let admin=s.accounts.find(a=>a.role==='管理员');
          const oldLogin=admin?.login || (id===previewId?'demo_admin':'');
          if(oldLogin!==expected.admin)throw Error('管理员账号已变更，请重新打开租户设置');
          if(login!==oldLogin){
            if(s.accounts.some(a=>a.login===login))throw Error('该账号已存在');
            if(!admin && id===previewId){admin={login:oldLogin,role:'管理员'};s.accounts.push(admin);}
            if(!admin)throw Error('找不到初始管理员');
            admin.id ??= crypto.randomUUID();
            for(const request of s.requests){
              if(!request.actorId && request.actor===oldLogin)request.actorId=admin.id;
            }
            admin.login=login;
            admin.factorVersion=crypto.randomUUID();
            details.push('管理员账号 '+oldLogin+' → '+login);
          }
        }
        if(changes.ipPolicy){
          const policy={enabled:true,rules:normalizedRules(changes.ipPolicy.rules)};
          if(!policy.rules.length)throw Error('至少保留一条登录 IP 规则');
          if(!samePolicy(policy,expected.ipPolicy)){
            checkPolicySnapshot(s,expected.ipPolicy);
            setIpRules(s,policy.enabled,policy.rules,false);
            details.push('白名单 '+(expected.ipPolicy.rules.join('、') || '空')+' → '+policy.rules.join('、'));
          }
        }
        log(s,actor,'保存租户设置','',details.join('；') || '资料无变更');
        await commitTenantOperation(token,s,operatorCode);
      }));
    },
    async allocate(tenant,merchant,order,network,amount) {
      const pool=poolTenants().find(s=>s.boundTenant===tenant);
      if(!pool) throw Error('该租户尚未绑定地址池，取址失败');
      return serial(pool.id,()=>{
        const s=pool.id===previewId?previewState():read(pool.id);
        const records=s.allocations ??= [];
        const prior=records.find(r=>r.merchant===merchant && r.order===order);
        if(prior) {
          if(prior.network!==network || Number(prior.amount)!==Number(amount)) throw Error('订单参数与原取址请求不一致');
          return prior;
        }
        const layer=s.tiers.findIndex(t=>Number(amount)>=t.lower && (t.upper===null || Number(amount)<t.upper))+1;
        const wallet=s.addresses.find(a=>a.enabled!==false && a.biz==='usdt' && a.currency==='USDT' && a.network===network && a.pool==='普通池' && a.layer===layer);
        if(!wallet) throw Error('该租户在所选网络和金额层级没有可用地址');
        const result={merchant,order,amount,network,address:wallet.address,pool:wallet.pool,orderId:'HS-'+crypto.randomUUID(),time:now()};
        records.push(result);save(s);return result;
      });
    },
    async preparePreview() {
      await serial(previewId, async () => {
        const s=previewState();
        if (s.accounts.find(a=>a.role==='管理员')?.hash && s.accountPreviewReady && read(previewId)?.ipPolicy && s.reviewPreviewReady && read(previewId)?.boundTenant) return;
        if (!s.accounts.length) s.accounts.push({login:'demo_admin',role:'管理员'});
        const admin=s.accounts.find(a=>a.role==='管理员');
        if(admin && !admin.hash){
          admin.salt=crypto.randomUUID();admin.hash=await digest('address-demo',admin.salt);admin.demoPassword=true;
        }
        if (!s.accountPreviewReady && !s.accounts.some(a=>a.login==='demo_operator') && roleList(s).some(r=>r.name==='操作员')) {
          s.accounts.push((await account('demo_operator','操作员')).record);
        }
        if (!s.reviewPreviewReady) seedReviewPreview(s);
        s.accountPreviewReady=true;
        save(s);
      });
      const s=read(previewId);
      return {domain:s.domain || loginHost(previewId),sample:s.accounts.find(a=>a.role==='管理员')?.demoPassword===true};
    },
    resolveTenantCode(code) {
      return poolTenants().find(s=>s.boundTenant===code)?.id || code;
    },
    loginPlatform(login,password) {return beginLogin(read(platformId),null,login,password);},
    login(host,login,password) {return beginLogin(poolByHost(host),host,login,password);},
    async verifyLogin(challenge,code) {
      const pending=challenges.get(challenge);
      if(!pending)throw Error('请重新验证账号和密码');
      return serial(pending.id,async()=>{
        const s=read(pending.id), user=s?.accounts.find(a=>a.login===pending.login);
        if(!challenges.has(challenge) || Date.now()>=pending.expires || pending.attempts>=5 ||
           !user || user.salt!==pending.salt || user.factorVersion!==pending.factorVersion || (s.id!==platformId && (s.domain || loginHost(s.id))!==pending.host) ||
           (!!user.totp===!!pending.setup)){
          challenges.delete(challenge);throw Error('请重新验证账号和密码');
        }
        if(!permitsIp(s.ipPolicy))throw Error('登录来源 IP 未获当前后台放行');
        pending.attempts++;
        const step=await matchingStep(user.totp || pending.setup,code,user.lastTotpStep ?? -1);
        if(step===null)throw Error('验证码无效或已使用，请输入验证器中的新验证码');
        const token={};
        sessions.set(token,{id:s.id,login:user.login,salt:user.salt,factorVersion:user.factorVersion});
        authorize(token,s);
        if(pending.setup){user.totp=pending.setup;log(s,user.login,'绑定 2FA');}
        log(s,user.login,'登录后台');
        user.lastTotpStep=step;save(s);challenges.delete(challenge);
        return token;
      });
    },
    logout(token) { sessions.delete(token); },
    view(token) {
      const s=read(sessions.get(token)?.id), user=authorize(token,s);
      const businesses=Object.keys(titles).filter(b=>granted(s,b));
      const visible=r=>businesses.includes(r.biz);
      const roles = roleList(s);
      const isAdmin = user.role === '管理员';
      const grants=roles.find(r=>r.name===user.role).grants;
      return {name:tenantIdentity(s)?.name || s.name,login:user.login,role:user.role,permissions:{...roles.find(r=>r.name===user.role)},businesses,walletMenu:walletMenu(menuSettings(s)),
        tenantMenuDefaults:s.id===platformId && isAdmin ? {menus:menus({},s.tenantMenuDefaults || {}),walletMenu:walletMenu(s.tenantMenuDefaults || {})} : null,
        menus:menus(s).filter(m=>isAdmin || grants.includes(m.id)),tiers:grants.some(k=>['usdt','levels'].includes(k))?s.tiers:[],
        roles:isAdmin ? roles.map(r=>({...r,members:s.accounts.filter(a=>a.role===r.name).length})) : [],
        ipPolicy:isAdmin ? {...(s.ipPolicy || defaultPolicy()),sourceIp} : null,
        addresses:s.addresses.filter(a=>visible(a) && (grants.includes(a.biz) || (a.biz==='usdt' && grants.includes('levels')))), requests:grants.includes('review')?s.requests.filter(visible).map(r=>({...r,isApplicant:isApplicant(r,user)})):[],
        log:grants.includes('audit')?visibleAudit(s):[], accounts:user.role==='管理员'?s.accounts.map(({login,role,displayName})=>({login,role,displayName})):[]};
    },
    addAccount(token,login,role) {
      return change(token,'admin',null,async(s,user)=>{
        validateLogin(login);
        if(role==='管理员'||!roleList(s).some(r=>r.name===role)) throw Error('请选择有效的角色');
        if(s.accounts.some(a=>a.login===login)) throw Error('该账号已存在');
        const a=await account(login,role); s.accounts.push(a.record); log(s,user.login,'创建'+role,'',login); return a.initial;
      });
    },
    setAccountRole(token, login, role) {
      return this.updateAccount(token,login,{role});
    },
    updateAccount(token,login,{role,displayName}) {
      return change(token,'admin',null,(s,user)=>{
        const target=s.accounts.find(a=>a.login===login);
        if (!target) throw Error('账号已被删除，请刷新列表');
        if ((role==='管理员') !== (target.role==='管理员') || !roleList(s).some(r=>r.name===role)) throw Error('该角色不可分配');
        const name=(displayName ?? target.displayName ?? '').trim();
        if (name.length>32) throw Error('账号名称最多 32 个字符');
        if (name===(target.displayName || '') && role===target.role) return;
        const changes=[];
        if (name!==(target.displayName || '')) changes.push('名称 '+(target.displayName || '—')+' → '+(name || '—'));
        if (role!==target.role) changes.push('角色 '+target.role+' → '+role);
        target.displayName=name;
        target.role=role;
        log(s,user.login,'编辑账号 · '+changes.join('、'),'',login);
      });
    },
    deleteAccount(token,login) {
      return change(token,'admin',null,(s,user)=>{
        const target=s.accounts.find(a=>a.login===login);
        if (!target) throw Error('账号已被删除，请刷新列表');
        if (target.role==='管理员' || target.login===user.login) throw Error('管理员账号受保护');
        s.accounts=s.accounts.filter(a=>a!==target);
        log(s,user.login,'删除账号','',login);
      });
    },
    saveRole(token,name,rights,editing) {
      return change(token,'admin',null,(s,user)=>{
        name = String(name).trim();
        if (!name || name.length>32 || name==='管理员') throw Error('请输入有效的角色名称');
        const roles = s.customRoles || (s.customRoles=[]);
        const current = roleList(s).find(r=>r.name===name);
        if (!!current!==editing) throw Error(current?'角色名称已存在':'角色不存在');
        const role = {name,submit:rights.submit===true,review:rights.review===true};
        if (rights.grants) {
          const keys=availableKeys(s,false);
          if (!Array.isArray(rights.grants) || rights.grants.some(k=>!keys.includes(k) || !rights.grants.includes(k.split('.')[0]))) throw Error('请核对页面及按钮权限');
          role.grants=[...new Set(rights.grants)];
        }
        const index=roles.findIndex(r=>r.name===name);
        if (index<0) roles.push(role); else roles[index]=role;
        log(s,user.login,(editing?'编辑':'新增')+'角色','',name);
      });
    },
    deleteRole(token,name) {
      return change(token,'admin',null,(s,user)=>{
        if (name==='管理员' || !roleList(s).some(r=>r.name===name)) throw Error('该角色无法删除');
        if (s.accounts.some(a=>a.role===name)) throw Error('该角色已分配账号，请先调整这些账号的角色');
        s.customRoles=(s.customRoles || []).filter(r=>r.name!==name);
        if (builtins.some(r=>r.name===name)) s.deletedRoles=[...new Set([...(s.deletedRoles || []),name])];
        log(s,user.login,'删除角色','',name);
      });
    },
    saveMenu(token,id,label,order,scope='current') {
      return change(token,'admin',null,(s,user)=>{
        label=label.trim();
        const defaults=scope==='tenant-defaults';
        if((scope!=='current' && !defaults) || (defaults && s.id!==platformId))throw Error('无权修改该范围的菜单');
        const target=defaults?{}:s;
        if (((target.id===platformId || id!=='wallets') && !menus(target).some(m=>m.id===id)) || !label || label.length>32 || !Number.isInteger(order) || order<0 || order>999) throw Error('请填写菜单名称和 0 至 999 的排序值');
        const settings=defaults?(s.tenantMenuDefaults ||= {}):(s.menuSettings ||= {});
        settings[id]={label,order};
        log(s,user.login,defaults?'编辑租户菜单默认配置':'编辑菜单','',id+' · '+label);
      });
    },
    saveIpPolicy(token,enabled,entries,expected) {
      return change(token,'admin',null,(s,user)=>{
        checkPolicySnapshot(s, expected);
        const rules = normalizedRules(entries);
        setIpRules(s,enabled===true,rules);
        log(s,user.login,s.id===platformId?(enabled?'启用':'停用')+'登录 IP 白名单':'更新租户登录 IP 白名单','',rules.join('、') || '无规则');
      });
    },
    changeIpRule(token,current,replacement) {
      const deleting=replacement===null;
      return change(token,deleting?'ip.deleteRule':'ip.editRule',null,(s,user)=>{
        const policy=s.ipPolicy || defaultPolicy();
        const rules=[...policy.rules];
        const index=rules.indexOf(current);
        if (index<0) throw Error('这条规则已变更，请刷新列表');
        if (deleting) rules.splice(index,1);
        else {
          const next=replacement.trim();
          if (next===current) return;
          if (rules.includes(next)) throw Error('这条白名单规则已存在');
          rules[index]=next;
        }
        setIpRules(s,policy.enabled,rules);
        log(s,user.login,deleting?'删除登录 IP 规则':'编辑登录 IP 规则','',deleting?current:current+' → '+rules[index]);
      });
    },
    submit(token,biz,values,addressId) {
      return change(token,biz+(addressId?'.edit':'.add'),biz,(s,user)=>{
        const before=addressId && s.addresses.find(a=>a.id===addressId && a.biz===biz);
        if(addressId && !before) throw Error('未找到该业务地址');
        if(before && s.requests.some(r=>r.addressId===addressId&&r.status==='待审核')) throw Error('已有变更正在审核');
        const {name,network,address,pool,layer,sign,currency}=values;
        if(!name || !address || /\s/.test(address) || !['TRC20','ERC20','TRON','BTC'].includes(network)) throw Error('请填写名称、公链网络和完整地址');
        if(biz==='usdt' && (currency!=='USDT'||!['TRC20','ERC20'].includes(network)||!['普通池','白名单池'].includes(pool)||!s.tiers[layer-1])) throw Error('请核对公链网络、池类型和金额层级');
        if(biz==='beauty' && (!sign || !({USDT:['TRC20','ERC20'],TRX:['TRON'],BTC:['BTC']}[currency]||[]).includes(network))) throw Error('请核对币种、公链网络和地址池标识');
        if(s.addresses.some(a=>a.id!==addressId&&a.network===network&&a.address===address) || s.requests.some(r=>r.status==='待审核'&&r.after.network===network&&r.after.address===address)) throw Error('该地址已经存在或正在审核');
        const enabled=before ? values.enabled!==false : true;
        const after={id:addressId||crypto.randomUUID(),biz,name,network,address,currency,enabled,...(biz==='usdt'?{pool,layer}:{sign})};
        user.id ??= crypto.randomUUID();
        const req={id:crypto.randomUUID(),actorId:user.id,addressId:after.id,biz,before:before||null,after,actor:user.login,time:now(),status:'待审核'};
        s.requests.unshift(req); log(s,user.login,before?'申请变更地址':'申请新增地址',biz,name,req.id);
      });
    },
    decide(token,id,approved,reason) {
      return change(token,'review.decide',null,(s,user)=>{
        const r=s.requests.find(r=>r.id===id);
        if(!r||!granted(s,r.biz)||r.status!=='待审核') throw Error('申请状态或业务授权已变化');
        if(isApplicant(r,user)) throw Error('申请人不能审核自己的申请');
        if(!approved&&!reason.trim()) throw Error('请填写驳回原因');
        if(approved) {
          s.addresses=s.addresses.filter(a=>a.id!==r.addressId);
          s.addresses.push(r.after);
        }
        Object.assign(r,{status:approved?'已通过':'已驳回',reviewer:user.login,reviewedAt:now(),reason:reason.trim()});
        log(s,user.login,r.status+' · '+(r.before?'变更地址':'新增地址'),r.biz,r.after.name,r.id);
      });
    },
    saveTiers(token,tiers) {
      return change(token,'levels.save','usdt',(s,user)=>{
        if(!tiers.length||tiers.some((t,i)=>!Number.isFinite(t.lower)||t.lower!==(i?tiers[i-1].upper:0)||(t.upper===null?i!==tiers.length-1:!Number.isFinite(t.upper)||t.upper<=t.lower))) throw Error('金额区间须从零开始且连续');
        if([...s.addresses,...s.requests.filter(r=>r.status==='待审核').map(r=>r.after)].some(a=>a.biz==='usdt'&&a.layer>tiers.length)) throw Error('被地址使用的金额层级不能删除');
        s.tiers=tiers; log(s,user.login,'保存金额层级','usdt');
      });
    }
  };
})(localStorage);
