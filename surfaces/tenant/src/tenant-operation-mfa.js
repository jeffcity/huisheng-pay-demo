// 仅由租户端业务页加载。每个页面绑定打开时的租户、验证方式和版本。
(() => {
  const tenantId = window.frameElement?.dataset.tenantId || 'HS-TEN-001';
  const policy = window.top.HSTenantMfa;
  const snapshot = policy?.get(tenantId);
  const account = snapshot?.account;
  const method = snapshot?.method;
  const revision = snapshot?.revision;
  const shield = method === 'shield';
  // 初始 Google 演示沿用原业务示例，策略切换或重绑后使用本账号新示例。
  const demoCode = !shield && revision === 0 ? '123456' : snapshot?.code;
  const label = shield ? '安全盾临时码' : 'Google 2FA 验证码';

  function active() {
    const current = policy?.get(tenantId);
    return !!current && (method === 'google' || shield)
      && current.account === account && current.method === method && current.revision === revision
      && (window.frameElement?.dataset.tenantId || 'HS-TEN-001') === tenantId
      && policy.canOperate(tenantId, revision);
  }

  window.HSTenantOperationMfa = Object.freeze({
    active, account, demoCode, label,
    name: shield ? '安全盾' : 'Google 2FA',
    placeholder: `请输入 6 位${shield ? '临时码' : '验证码'}（演示 ${demoCode}）`,
    verify(value) { return active() && /^\d{6}$/.test(demoCode) && String(value ?? '').trim() === demoCode; },
    get error() {
      if (!active()) return '当前验证已失效，请重新登录';
      return shield ? '安全盾临时码错误或已过期' : 'Google 2FA 验证失败';
    }
  });
})();
