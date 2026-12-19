import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source = readFileSync(new URL('../surfaces/tenant/src/notification-quote-model.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../surfaces/tenant/public/legacy/sources/notifications.html', import.meta.url), 'utf8');
const band = {low:'6.50', high:'7.00', direction:'down', amount:'0.05'};
function fixture() {
  const data = {A:{}, B:{}}, logs = [];
  const model = {tenantId:'A', tenantData:id => data[id], log(...args) { logs.push(args); }};
  const window = {HSProviderDemo:model};
  runInNewContext(source, {window,structuredClone});
  const api = window.HSNotificationQuotes;
  const access = {tenantId:'A', view:true, edit:true};
  return {api, model, data, logs, access, store:api.forTenant('A', access)};
}
test('两个独立的查单机器人表单打开同一播报弹窗，不提交机器人基础配置', () => {
  assert.equal(html.match(/id="quoteDialog"/g).length, 1);
  for (const bot of ['collect','payout']) {
    const form = html.split('id="'+bot+'BotForm"')[1].split('</form>')[0];
    assert.match(form, /button type="button"[^>]*aria-controls="quoteDialog"/);
    assert.doesNotMatch(form, /id="quoteForm"/);
  }
});
test('按原价逐条匹配，保留精度，边界不重复浮动', () => {
  const {api} = fixture();
  const rules = api.compileBands([{...band,low:'6.00',high:'6.50',direction:'up'}, band]).rules;
  const quote = value => api.displayRate(api.broadcastRate(rules, api.units(value)).price);
  assert.deepEqual(['6.63','6.4999','6.50','6.63','7.00'].map(quote), ['6.58','6.5499','6.45','6.58','7.00']);
  assert.equal(api.broadcastRate([], api.units('6.63')).price, 66300);
  for (const amount of ['0','-1','6.5','1e2','0.001','']) assert.ok(api.compileBands([{...band,amount}]).error);
  for (const low of ['7.00','-1','6.51234']) assert.ok(api.compileBands([{...band,low}]).error);
  assert.match(api.compileBands([band,band]).error, /重叠/);
});
test('两入口同租户共用，来源和交易对独立，取消草稿、冲突和越权不改原值', () => {
  const {api,model,access,store,logs,data} = fixture();
  const first = store.read();
  first.bands.okx.CNY.push({...band});
  assert.equal(store.read().bands.okx.CNY.length,0);
  store.save(first.bands,first.version);
  const other = api.forTenant('A',access);
  const next = other.read();
  assert.equal(next.bands.okx.CNY[0].amount,'0.05');
  assert.equal(next.bands.okx.TRX.length + next.bands.binance.CNY.length,0);
  assert.equal(data.A.broadcastConfigs,undefined);
  next.bands.binance.TRX.push(band,band);
  const invalid = api.firstInvalidBand(next.bands);
  assert.deepEqual([invalid.id, invalid.currency, invalid.i], ['binance','TRX',1]);
  assert.throws(()=>other.save(next.bands,1), /重叠/);
  assert.equal(store.read().bands.binance.TRX.length,0);
  assert.throws(()=>store.save(first.bands,0), /已更新/);
  access.edit = false;
  assert.throws(()=>store.save(first.bands,1), /无权/);
  assert.equal(store.read().version,1);
  access.view = false;
  assert.throws(()=>store.read(), /无权/);
  access.view = access.edit = true;
  model.tenantId = 'B';
  assert.throws(()=>store.read(), /租户已切换/);
  assert.throws(()=>store.save(first.bands,1), /租户已切换/);
  assert.throws(()=>api.forTenant('B',access).read(), /租户已切换/);
  assert.equal(api.forTenant('B',{...access,tenantId:'B'}).read().bands.okx.CNY.length,0);
  assert.equal(logs.length,1);
  assert.equal(logs[0][2], 'A');
});
