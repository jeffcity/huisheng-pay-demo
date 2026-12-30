import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/tenant-mfa.js', import.meta.url), 'utf8');
const tenant = 'HS-TEN-001';
const other = 'HS-TEN-018';
const admin = 'admin@tenant.example';
const finance = 'finance01';
const newUser = 'newadmin@tenant.example';

function model(storage = new Map()) {
  const window = {
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    }
  };
  runInNewContext(source, { window }, { filename: 'tenant-mfa.js' });
  return window.HSTenantMfa;
}

function pending(state, method) {
  assert.equal(state.method, method);
  assert.equal(state.bound, false);
  assert.equal(state.previous ?? null, null, '旧验证方式不再参与绑定');
  assert.equal(state.previousCode ?? null, null, '旧验证码不再可用');
}

test('切换安全盾立即作废全员绑定、旧登录和旧会话，重新绑定仅对本人有效', () => {
  const mfa = model();
  const initial = mfa.get(tenant, admin);
  assert.equal(initial.method, 'google');
  assert.equal(initial.code, '246810');
  assert.equal(initial.bound, true);
  assert.equal(mfa.get(tenant, newUser).bound, false);
  assert.equal(mfa.complete(tenant, admin, initial.revision), true);
  assert.equal(mfa.canOperate(tenant, initial.revision), true);

  assert.equal(mfa.change(tenant, 'shield', initial.revision), true);
  const current = mfa.get(tenant, admin);
  assert.notEqual(current.revision, initial.revision);
  for (const account of [admin, 'admin@hs-pay', finance, newUser]) {
    pending(mfa.get(tenant, account), 'shield');
    assert.equal(mfa.complete(tenant, account, initial.revision), false);
  }
  assert.equal(mfa.canOperate(tenant, initial.revision), false);
  assert.equal(mfa.canOperate(tenant, current.revision), false);
  assert.equal(mfa.complete(tenant, admin, current.revision), true);
  assert.equal(mfa.get(tenant, 'admin@hs-pay').bound, true);
  assert.equal(mfa.canOperate(tenant, current.revision), true);
  pending(mfa.get(tenant, finance), 'shield');
  pending(mfa.get(tenant, newUser), 'shield');
});

test('反向切回 Google 和再次启用安全盾均须重绑，同名方式不恢复历史授权', () => {
  const mfa = model();
  const original = mfa.get(tenant, admin);
  const revisions = [original.revision];
  const codes = new Set([original.code]);
  for (const target of ['shield', 'google', 'shield']) {
    assert.equal(mfa.change(tenant, target, mfa.get(tenant, admin).revision), true);
    const user = mfa.get(tenant, admin);
    pending(user, target);
    pending(mfa.get(tenant, finance), target);
    assert.match(user.code, /^\d{6}$/);
    assert.ok(!codes.has(user.code), '来回切换后旧示例码不可复用');
    codes.add(user.code);
    assert.notEqual(user.code, mfa.get(tenant, newUser).code);
    for (const rev of revisions) {
      assert.equal(mfa.canOperate(tenant, rev), false);
      assert.equal(mfa.complete(tenant, admin, rev), false);
    }
    assert.equal(mfa.complete(tenant, finance, user.revision), true);
    pending(mfa.get(tenant, admin), target);
    assert.equal(mfa.complete(tenant, admin, user.revision), true);
    assert.equal(mfa.canOperate(tenant, user.revision), true);
    revisions.push(user.revision);
  }
});

test('重复提交、未知方式和过期切换请求不影响已完成的新绑定', () => {
  const mfa = model();
  const old = mfa.get(tenant, admin).revision;
  assert.equal(mfa.change(tenant, 'shield', old), true);
  const revision = mfa.get(tenant, admin).revision;
  assert.equal(mfa.complete(tenant, admin, revision), true);
  assert.equal(mfa.change(tenant, 'shield', revision), false);
  assert.equal(mfa.change(tenant, 'sms', revision), false);
  assert.equal(mfa.change(tenant, 'google', old), false);
  assert.equal(mfa.get(tenant, admin).method, 'shield');
  assert.equal(mfa.canOperate(tenant, revision), true);
});

test('重置仅影响指定账号，旧绑定步骤失效，其他账号仍可继续操作', () => {
  const mfa = model();
  const initial = mfa.get(tenant, admin).revision;
  assert.equal(mfa.change(tenant, 'shield', initial), true);
  const rev = mfa.get(tenant, admin).revision;
  assert.equal(mfa.complete(tenant, admin, rev), true);
  assert.equal(mfa.complete(tenant, finance, rev), true);
  mfa.reset(tenant, 'admin@hs-pay');
  pending(mfa.get(tenant, admin), 'shield');
  assert.equal(mfa.complete(tenant, admin, rev), false);
  assert.equal(mfa.get(tenant, finance).bound, true);
  assert.equal(mfa.canOperate(tenant, rev), true);
  mfa.reset(tenant, finance);
  pending(mfa.get(tenant, finance), 'shield');
  assert.equal(mfa.canOperate(tenant, rev), false);
  const next = mfa.get(tenant, finance).revision;
  assert.equal(mfa.complete(tenant, finance, next), true);
  assert.equal(mfa.canOperate(tenant, next), true);
  pending(mfa.get(tenant, admin), 'shield');
});

test('首次策略切换前重置当前普通账号，不能退回默认管理员会话', () => {
  const mfa = model();
  const revision = mfa.get(tenant, finance).revision;
  assert.equal(mfa.complete(tenant, finance, revision), true);
  mfa.reset(tenant, finance);
  assert.equal(mfa.canOperate(tenant, revision), false);
  assert.equal(mfa.complete(tenant, finance, revision), false);
  assert.equal(mfa.get(tenant, admin).bound, true);
});

test('同名账号按租户独立管理，刷新后保留各自的策略和绑定状态', () => {
  const storage = new Map();
  const mfa = model(storage);
  const otherRev = mfa.get(other, admin).revision;
  assert.equal(mfa.complete(other, admin, otherRev), true);
  assert.equal(mfa.change(tenant, 'shield', mfa.get(tenant, admin).revision), true);
  const rev = mfa.get(tenant, admin).revision;
  assert.equal(mfa.complete(tenant, admin, rev), true);
  mfa.reset(tenant, finance);
  assert.equal(mfa.canOperate(other, otherRev), true);
  const fresh = model(storage);
  assert.equal(fresh.get(other, admin).method, 'google');
  assert.equal(fresh.get(other, admin).bound, true);
  assert.equal(fresh.get(other, finance).bound, true);
  assert.equal(fresh.get(tenant, admin).method, 'shield');
  assert.equal(fresh.get(tenant, admin).bound, true);
  pending(fresh.get(tenant, finance), 'shield');
});

const xinghe = 'MCH-2031';
const dongsheng = 'MCH-1188';
const xingheAdmin = 'admin@xinghe';
const dongshengAdmin = 'admin@dongsheng';

test('两端即使登录名相同也分别绑定，登录、退出和重置各自独立', () => {
  const mfa = model(), merchant = mfa.merchant;
  assert.equal(mfa.change(tenant, 'shield', 0), true);
  const rev = mfa.get(tenant, finance).revision;
  assert.equal(merchant.complete(tenant, xinghe, finance, rev), true);
  pending(mfa.get(tenant, finance), 'shield');
  assert.equal(mfa.canOperate(tenant, rev), false);
  assert.equal(mfa.complete(tenant, finance, rev), true);
  assert.equal(merchant.canOperate(tenant, xinghe, finance, rev), true);
  merchant.logout(tenant);
  assert.equal(merchant.canOperate(tenant, xinghe, finance, rev), false);
  assert.equal(mfa.canOperate(tenant, rev), true);
  assert.equal(merchant.complete(tenant, xinghe, finance, rev), true);
  mfa.reset(tenant, finance);
  assert.equal(mfa.canOperate(tenant, rev), false);
  assert.equal(merchant.canOperate(tenant, xinghe, finance, rev), true);
  assert.equal(merchant.get(tenant, xinghe, finance).bound, true);
});

test('平台双向切换同时撤销租户和所有商户的旧绑定、会话及在途请求', () => {
  const mfa = model(), merchant = mfa.merchant;
  const accounts = [[xinghe, xingheAdmin], [xinghe, 'ops.zhao'], [dongsheng, dongshengAdmin]];
  const initial = merchant.get(tenant, xinghe, xingheAdmin);
  assert.equal(initial.code, '382641');
  pending(merchant.get(tenant, xinghe, 'ops.zhao', false), 'google');
  const seen = new Set([initial.code]);
  for (const method of ['shield', 'google', 'shield']) {
    const rev = mfa.get(tenant, admin).revision;
    assert.equal(mfa.complete(tenant, admin, rev), true);
    for (const [id, login] of accounts) assert.equal(merchant.complete(tenant, id, login, rev), true);
    assert.equal(merchant.canOperate(tenant, dongsheng, dongshengAdmin, rev), true);
    assert.equal(mfa.change(tenant, method, rev), true);
    assert.equal(mfa.canOperate(tenant, rev), false);
    assert.equal(mfa.complete(tenant, admin, rev), false);
    for (const [id, login] of accounts) {
      const state = merchant.get(tenant, id, login);
      pending(state, method);
      assert.equal(state.revision, mfa.get(tenant).revision);
      assert.equal(merchant.canOperate(tenant, id, login, rev), false);
      assert.equal(merchant.complete(tenant, id, login, rev), false);
      assert.equal(merchant.canOperate(tenant, id, login, state.revision), false);
    }
    const next = merchant.get(tenant, xinghe, xingheAdmin);
    assert.match(next.code, /^\d{6}$/);
    assert.ok(!seen.has(next.code));
    seen.add(next.code);
  }
});

test('同名商户用户按租户和商户隔离，另一个租户的策略、绑定和会话保持有效', () => {
  const mfa = model(), merchant = mfa.merchant;
  assert.equal(merchant.complete(other, xinghe, finance, 0), true);
  assert.equal(merchant.canOperate(tenant, xinghe, finance, 0), false);
  assert.equal(mfa.change(tenant, 'shield', 0), true);
  const rev = mfa.get(tenant).revision;
  assert.equal(merchant.complete(tenant, xinghe, finance, rev), true);
  pending(merchant.get(tenant, dongsheng, finance), 'shield');
  assert.equal(merchant.canOperate(tenant, dongsheng, finance, rev), false);
  assert.equal(merchant.reset(tenant, dongsheng, finance), true);
  assert.equal(merchant.canOperate(tenant, xinghe, finance, rev), true);
  assert.equal(merchant.get(other, xinghe, finance).method, 'google');
  assert.equal(merchant.canOperate(other, xinghe, finance, 0), true);
});

test('租户使用管理员别名重置时只解除指定商户管理员，旧码与旧请求失效', () => {
  const mfa = model(), merchant = mfa.merchant;
  assert.equal(merchant.get(tenant, xinghe, 'admin').account, xingheAdmin);
  assert.equal(merchant.get(tenant, dongsheng, 'admin').account, dongshengAdmin);
  assert.equal(mfa.complete(tenant, admin, 0), true);
  assert.equal(merchant.complete(tenant, xinghe, xingheAdmin, 0), true);
  assert.equal(merchant.canOperate(tenant, xinghe, 'admin', 0), true);
  assert.equal(merchant.reset(tenant, xinghe, 'admin'), true);
  const next = merchant.get(tenant, xinghe, xingheAdmin);
  pending(next, 'google');
  assert.notEqual(next.code, '382641');
  assert.equal(merchant.canOperate(tenant, xinghe, xingheAdmin, 0), false);
  assert.equal(merchant.complete(tenant, xinghe, xingheAdmin, 0), false);
  assert.equal(mfa.canOperate(tenant, 0), true);
  assert.equal(merchant.get(tenant, xinghe, finance).bound, true);
  assert.equal(merchant.get(tenant, dongsheng, 'admin').bound, true);
  assert.equal(merchant.complete(tenant, xinghe, xingheAdmin, next.revision), true);
  assert.equal(merchant.get(tenant, xinghe, 'admin').bound, true);
});

test('刷新只保留商户绑定与待重绑状态，无权限账号完成验证也不能恢复会话', () => {
  const storage = new Map(), mfa = model(storage);
  assert.equal(mfa.change(tenant, 'shield', 0), true);
  const rev = mfa.get(tenant).revision;
  assert.equal(mfa.complete(tenant, admin, rev), true);
  assert.equal(mfa.merchant.complete(tenant, xinghe, xingheAdmin, rev), true);
  assert.equal(mfa.merchant.reset(tenant, dongsheng, 'admin'), true);
  const fresh = model(storage);
  assert.equal(fresh.canOperate(tenant, rev), false);
  assert.equal(fresh.merchant.get(tenant, xinghe, 'admin').bound, true);
  pending(fresh.merchant.get(tenant, dongsheng, dongshengAdmin), 'shield');
  assert.equal(fresh.merchant.canOperate(tenant, xinghe, xingheAdmin, rev), false);
  assert.equal(fresh.merchant.complete(tenant, xinghe, xingheAdmin, rev, false), true);
  assert.equal(fresh.merchant.canOperate(tenant, xinghe, xingheAdmin, rev), false);
});
