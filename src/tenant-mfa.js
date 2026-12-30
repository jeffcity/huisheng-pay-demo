// 本标签页内的演示策略。切换业务端会销毁 iframe，策略和绑定状态由统一入口持有。
(function (owner) {
  const admin = 'admin@tenant.example';
  const key = 'hs.demo.tenant-mfa.v1';
  const records = new Map(), sessions = new Map();
  const alias = login => login === 'admin@hs-pay' ? admin : login;
  const googleCode = login => login === 'newadmin@tenant.example' ? '135790' : '246810';
  const label = method => method === 'shield' ? '安全盾' : 'Google 验证器';
  try {
    for (const [id, record] of JSON.parse(owner.sessionStorage.getItem(key) || '[]')) {
      if (['google','shield'].includes(record.method) && Number.isInteger(record.revision)) records.set(id,record);
    }
  } catch { /* 本地文件不支持存储时，只在本次演示内保留。 */ }
  function persist() {
    try { owner.sessionStorage.setItem(key,JSON.stringify([...records])); } catch {}
  }
  function recordFor(id) {
    if (!records.has(id)) records.set(id,{method:'google',revision:0,sequence:0,users:[],history:[]});
    return records.get(id);
  }
  function get(id, login, originallyBound) {
    const record = recordFor(id);
    const account = alias(login || sessions.get(id)?.account || admin);
    const user = record.users.find(row => row.account === account);
    const initial = originallyBound ?? !['newadmin@tenant.example','ops_lee','tech_safe'].includes(account);
    const bound = user ? user.boundAt === record.revision : initial && !record.revision;
    const revision = Math.max(record.revision,user?.resetAt || 0);
    // 示例码用于区分首次使用和重新绑定，不生成或保存真实凭证。
    const shield = record.method === 'shield';
    const example = shield ? 654321 : 864209;
    const accountOffset = account === admin ? 0 : account === 'newadmin@tenant.example' ? 111101 : 202020;
    const code = revision
      ? String((example + accountOffset + revision - (shield ? 1 : 2)) % 1000000).padStart(6,'0')
      : googleCode(account);
    return {method:record.method, label:label(record.method), account, bound, revision, code};
  }
  function canOperate(id, revision) {
    const state = get(id);
    if (state.revision !== revision || !state.bound) return false;
    const session = sessions.get(id);
    return session ? session.revision === revision : revision === 0;
  }
  function change(id, target, revision) {
    const record=recordFor(id);
    if (!['google','shield'].includes(target) || record.method === target || get(id,admin).revision !== revision) return false;
    record.revision=++record.sequence;
    record.method=target;
    record.users=[];
    record.merchantUsers=[];
    merchantSessions.delete(id);
    sessions.delete(id);
    persist();
    return true;
  }
  function setUser(id, login, patch) {
    const record=recordFor(id),account=alias(login);
    record.users=record.users.filter(row=>row.account!==account);
    record.users.push({ account, ...patch });
    persist();
  }
  function reset(id,login=admin) {
    const record=recordFor(id);
    setUser(id,login,{resetAt:++record.sequence});
    if (sessions.get(id)?.account===alias(login)) sessions.set(id,{account:alias(login),revision:-1});
  }
  // 登录页完成首次绑定及本次登录验证后才会调用。
  function complete(id,login,revision,authorized=true) {
    const state=get(id,login);
    if (!login || state.revision!==revision) return false;
    setUser(id,login,{boundAt:recordFor(id).revision,resetAt:revision});
    sessions.set(id,{account:state.account,revision:authorized?revision:-1});
    return true;
  }
  // 两端共用租户策略。商户绑定和会话按租户、商户、账号区分。
  const merchantSessions = new Map();
  const merchantAdmins = new Map([['MCH-2031','admin@xinghe'], ['MCH-1188','admin@dongsheng']]);
  function getMerchant(id, merchantId, login, originallyBound = true) {
    const record = recordFor(id);
    const account = login === 'admin' ? merchantAdmins.get(merchantId) || login : login;
    const user = record.merchantUsers?.find(row => row.merchantId === merchantId && row.account === account);
    const revision = user?.revision ?? record.revision;
    const bound = user ? user.bound : originallyBound && record.revision === 0;
    // 示例码只用于区分界面上的账号和重绑轮次。
    const example = record.method === 'shield' ? 736250 : 915730;
    const offset = account === 'admin@xinghe' ? 0 : account === 'admin@dongsheng' ? 11500 : 27400;
    const code = revision ? String((example + offset + revision) % 1000000).padStart(6, '0') : '382641';
    return { method:record.method, label:label(record.method), account, merchantId, bound, revision, code };
  }
  function saveMerchant(id, {merchantId, account}, revision, bound) {
    const record = recordFor(id);
    record.merchantUsers = (record.merchantUsers || []).filter(row => row.merchantId !== merchantId || row.account !== account);
    record.merchantUsers.push({merchantId, account, revision, bound});
    persist();
  }
  const merchant = Object.freeze({
    get:getMerchant,
    complete(id,merchantId,login,revision,authorized=true) {
      const state = getMerchant(id,merchantId,login);
      if (!id || !merchantId || !login || state.revision !== revision) return false;
      saveMerchant(id,state,revision,true);
      if (authorized) merchantSessions.set(id,{merchantId,account:state.account,revision});
      else merchantSessions.delete(id);
      return true;
    },
    canOperate(id,merchantId,login,revision) {
      const session = merchantSessions.get(id);
      const state = getMerchant(id,merchantId,login);
      return !!session && session.merchantId === merchantId && session.account === state.account
        && session.revision === revision && state.bound && state.revision === revision;
    },
    reset(id,merchantId,login) {
      if (!id || !merchantId || !login) return false;
      const state = getMerchant(id,merchantId,login);
      const session = merchantSessions.get(id);
      if (session?.merchantId === merchantId && session.account === state.account) merchantSessions.delete(id);
      saveMerchant(id,state,++recordFor(id).sequence,false);
      return true;
    },
    logout(id) { merchantSessions.delete(id); }
  });

  function rememberAudit(id, event) {
    const record=recordFor(id);
    record.history=[event,...record.history].slice(0,100);
    persist();
  }
  owner.HSTenantMfa = Object.freeze({get,change,reset,complete,canOperate,label,rememberAudit,merchant,
    history:()=>[...records.values()].flatMap(item=>item.history),
    logout(id){sessions.set(id,{account:admin,revision:-1});}
  });
})(window);
