import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../surfaces/tenant/public/legacy/sources/merchants.html', import.meta.url), 'utf8');
const code = ['isForbiddenIpv4','expandIpv6','isPublicIpEntry','loginWhitelistIdentity',
  'merchantWhitelist','whitelistEntries','payoutApiIpStatus'].map(name => {
  const start = source.indexOf(`    function ${name}(`);
  assert.notEqual(start, -1, name);
  return source.slice(start, source.indexOf('\n    function ', start + 1));
}).join('\n');

function fixture() {
  const merchant = { id:'A', capabilities:['法币代付'], whitelist:'8.8.8.8', loginWhitelist:'1.1.1.1', payoutConfig:{} };
  const other = { id:'B', capabilities:['法币代付'], payoutConfig:{orderIp:'9.9.9.9'} };
  const model = {tenantId:'TEN-A'};
  const context = vm.createContext({window:{HSProviderDemo:model}, merchantProfileTenantId:model.tenantId, merchants:[merchant,other]});
  vm.runInContext(code, context);
  return {merchant, other, model, status:context.payoutApiIpStatus};
}

test('代付 API 模拟校验仅使用当前代付名单，未配置和清空均不回退历史 IP', () => {
  const {merchant, status} = fixture();
  for (const value of [undefined, '', '未配置', '待确认', '未开通']) {
    merchant.payoutConfig.orderIp = value;
    assert.equal(status(merchant).count, 0);
    assert.equal(status(merchant,'8.8.8.8').matched, false);
  }
  merchant.payoutConfig.orderIp = '8.8.8.8/0, 2606:4700::/00, invalid';
  assert.equal(status(merchant).count, 0);
  assert.equal(status(merchant,'1.1.1.1').matched, false);
  assert.equal(status(merchant,'2606:4700::1').matched, false);
  merchant.payoutConfig.orderIp = '45.61.20.41, 1.1.1.0/24, 2606:4700::/64';
  assert.equal(status(merchant).count, 3);
  for (const ip of ['45.61.20.41','1.1.1.254','2606:4700:0:0::9']) assert.equal(status(merchant,ip).matched,true,ip);
  for (const ip of ['', '45.61.20.42','1.1.2.1','1.1.1.0/24','2606:4700:0:1::9','8.8.8.8','9.9.9.9']) assert.equal(status(merchant,ip).matched,false,ip);
  merchant.payoutConfig.orderIp = '';
  assert.equal(status(merchant,'45.61.20.41').matched,false);
  assert.equal(status(merchant,'1.1.1.1').matched,false);
});

test('不同商户、不同租户和未开通代付的账号不得沿用其他名单', () => {
  const {merchant, other, model, status} = fixture();
  assert.equal(status(other,'9.9.9.9').matched,true);
  assert.equal(status(merchant,'9.9.9.9').matched,false);
  assert.equal(status({...other},'9.9.9.9').matched,false);
  model.tenantId = 'TEN-B';
  assert.equal(status(other,'9.9.9.9').matched,false);
  model.tenantId = 'TEN-A';
  other.capabilities = ['法币代收'];
  assert.equal(status(other,'9.9.9.9').matched,false);
});
