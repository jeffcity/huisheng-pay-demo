import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/payout-freeze.js', import.meta.url), 'utf8');
function fixture() {
  const window = {};
  vm.runInNewContext(source, { window });
  return window.HSPayoutFreeze;
}

const tenant = 'TENANT-A', merchant = 'MERCHANT-A';
const cases = [
  // Fees for 1,000 units under the demo rates. Use explicit expectations, not the model's own fee function.
  { currency: 'CNY', scale: 100, fee: 400 },
  { currency: 'USDT', scale: 1_000_000, fee: 10_000_000 },
  { currency: 'TRX', scale: 1_000_000, fee: 10_000_000 },
];

function wallet(model, currency, tenantId = tenant, merchantId = merchant) {
  return {
    adjust: delta => model.adjust(tenantId, merchantId, delta, currency),
    balance: () => ({ ...model.balance(tenantId, merchantId, currency) }),
    submit: (items, key) => model.submit(tenantId, merchantId, items, key, currency),
    settle: (id, result) => model.settle(tenantId, merchantId, id, result, currency),
    orders: () => model.orders(tenantId, merchantId, currency),
    ledger: () => model.ledger(tenantId, merchantId, currency),
  };
}

for (const { currency, scale, fee } of cases) {
  const amount = 1000 * scale, cost = amount + fee;
  const initial = { total: cost, remaining: cost, paid: 0, frozen: 0, available: cost };

  test(currency + ' 同一轮四笔争用仅受理一笔，包含手续费且不动总预付与跑量', async () => {
    const w = wallet(fixture(), currency);
    assert.ok(w.adjust(cost).ok);
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) =>
      Promise.resolve().then(() => w.submit([{ amount }], 'order-' + i))));
    assert.equal(results.filter(result => result.ok).length, 1);
    for (const result of results.filter(item => !item.ok)) assert.match(result.error, /余额不足/);
    assert.deepEqual(w.balance(), { ...initial, available: 0, frozen: cost });
    assert.equal(w.orders().length, 1);
    assert.equal(w.ledger().length, 1);
    const [hold] = w.ledger();
    assert.equal(hold.type, '代付冻结');
    assert.equal(hold.fee, fee);
    assert.equal(hold.change, cost);
    assert.equal(hold.before, hold.after);
    assert.equal(hold.frozenAfter, cost);
    assert.equal(hold.availableAfter, 0);
  });

  test(currency + ' 批量差一个最小单位时全部拒绝，足额后逐笔冻结', () => {
    const w = wallet(fixture(), currency);
    const items = [{ amount, merchantOrder: 'one' }, { amount, merchantOrder: 'two' }];
    assert.ok(w.adjust(2 * cost - 1).ok);
    const before = w.balance();
    assert.equal(w.submit(items, 'batch').ok, false);
    assert.deepEqual(w.balance(), before);
    assert.equal(w.ledger().length, 0);
    assert.equal(w.orders().length, 0);
    assert.ok(w.adjust(1).ok);
    assert.equal(w.submit([items[0], items[0]], 'duplicate').ok, false);
    const result = w.submit(items, 'batch');
    assert.ok(result.ok);
    assert.equal(w.balance().frozen, 2 * cost);
    assert.ok(w.settle(result.orders[0].id, 'failure').ok);
    assert.equal(w.balance().frozen, cost);
    assert.ok(w.settle(result.orders[1].id, 'success').ok);
    assert.deepEqual(w.balance(), { ...initial, total: 2 * cost, paid: cost });
  });

  test(currency + ' 失败解冻，重试重验额度，成功实扣一次，重复通知无副作用', () => {
    const w = wallet(fixture(), currency);
    w.adjust(cost);
    const { id } = w.submit([{ amount }], 'request').orders[0];
    assert.equal(w.adjust(-1).ok, false);
    assert.equal(w.settle(id, 'retry').ok, false);
    assert.equal(w.settle(id, 'unknown').ok, false);
    assert.equal(w.balance().frozen, cost);
    assert.ok(w.settle(id, 'failure').ok);
    assert.deepEqual(w.balance(), initial);
    assert.equal(w.settle(id, 'failure').ok, false);
    assert.ok(w.adjust(-1).ok);
    assert.equal(w.settle(id, 'retry').ok, false);
    assert.equal(w.ledger().length, 2);
    assert.ok(w.adjust(1).ok);
    assert.equal(w.settle(id, 'retry').order.held, cost);
    assert.equal(w.settle(id, 'success').order.held, 0);
    for (const result of ['success', 'failure', 'retry']) assert.equal(w.settle(id, result).ok, false);
    assert.deepEqual(w.balance(), { total: cost, remaining: 0, paid: cost, frozen: 0, available: 0 });
    const events = Array.from(w.ledger()).reverse();
    assert.deepEqual(events.map(row => row.type), ['代付冻结', '代付解冻', '代付冻结', '代付解冻', '代付']);
    assert.deepEqual(events.map(row => row.change), [cost, -cost, cost, -cost, cost]);
    assert.ok(events.every(row => row.orderId === id && row.currency === currency));
    assert.equal(events.at(-1).availableAfter, events[2].availableAfter);
    assert.equal(events.at(-1).after, cost);
  });

  test(currency + ' 精度与手续费按最小单位计，拒绝超精度、非正数及溢出', () => {
    const m = fixture(), w = wallet(m, currency), decimals = currency === 'CNY' ? 2 : 6;
    const formatted = '1,234.' + '0'.repeat(decimals - 1) + '1';
    assert.equal(m.parse(formatted, currency), 1234 * scale + 1);
    assert.equal(m.money(1234 * scale + 1, currency), formatted);
    assert.equal(m.fee(decimals === 2 ? 250 : 50, currency), decimals === 2 ? 201 : 1);
    for (const value of [formatted + '1', '1e3', '-1', '1,23', '9007199254740992'])
      assert.ok(Number.isNaN(m.parse(value, currency)));
    w.adjust(cost);
    for (const value of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])
      assert.equal(w.submit([{ amount: value }], 'invalid').ok, false);
    assert.deepEqual(w.balance(), initial);
  });
}

test('同请求幂等，换金额或更改同尾号的收款人不能复用请求，订单不能重复提交', () => {
  const w = wallet(fixture(), 'CNY');
  w.adjust(1_000_000);
  const item = { amount: 1000, merchantOrder: 'one', account: '11112222', payee: '林甲' };
  const first = w.submit([item], 'same').orders[0];
  assert.equal(w.submit([item], 'same').orders[0].id, first.id);
  assert.equal(w.submit([{ ...item, amount: 1200 }], 'same').ok, false);
  assert.equal(w.submit([{ ...item, account: '33332222', payee: '林乙' }], 'same').ok, false);
  assert.equal(w.submit([item], 'other').ok, false);
  assert.equal(w.orders().length, 1);
  assert.equal(w.ledger().length, 1);
  assert.doesNotMatch(JSON.stringify(w.orders()), /11112222|林甲/);
});

test('相同请求号及商户订单号按租户、商户和代付币种隔离', () => {
  const m = fixture();
  const all = [wallet(m, 'CNY'), wallet(m, 'CNY', 'TENANT-B'), wallet(m, 'CNY', tenant, 'MERCHANT-B'),
    wallet(m, 'TRX'), wallet(m, 'USDT')];
  const ids = all.map(w => {
    w.adjust(100000);
    return w.submit([{ amount: 1000, merchantOrder: 'same' }], 'same').orders[0].id;
  });
  assert.equal(new Set(ids).size, all.length);
  assert.ok(all[0].settle(ids[0], 'success').ok);
  for (const w of all.slice(1)) {
    assert.equal(w.settle(ids[0], 'success').ok, false);
    assert.equal(w.ledger().length, 1);
    assert.equal(w.balance().paid, 0);
    assert.ok(w.balance().frozen > 0);
  }
  assert.equal(m.ledger(tenant, null, 'CNY').length, 4);
  assert.equal(m.submit(tenant, merchant, [{ amount: 1 }], 'x', 'UNKNOWN').ok, false);
});


test('余额不足的历史未受理订单从未冻结，重新下单时才占用', () => {
  const w = wallet(fixture(), 'CNY', 'HS-TEN-001', 'MCH-1188');
  const id = 'HS-P-260717-000219';
  const rejected = w.orders().find(o=>o.id===id);
  assert.equal(rejected.held, 0);
  assert.equal(rejected.heldAt, '');
  assert.equal(w.ledger().some(row=>row.orderId===id),false);
  assert.equal(w.settle(id,'retry').order.held,500000);
  assert.equal(w.ledger().filter(row=>row.orderId===id).length,1);
});

for(const result of ['success','failure']) {
  test('USDT 预付 10,000，受理时冻结 1,000 + 10，核对全部额度及流水 ' + result, () => {
    const w = wallet(fixture(),'USDT','HS-TEN-001','MCH-1188');
    const unit=1_000_000, cost=1010*unit;
    const initial={total:10000*unit,remaining:10000*unit,frozen:0,available:10000*unit,paid:0};
    assert.deepEqual(w.balance(),initial);
    const {orders:[order]}=w.submit([{amount:1000*unit}],'first');
    assert.equal(order.fee,10*unit);
    assert.equal(order.held,cost);
    const pending={...initial,frozen:cost,available:8990*unit};
    assert.deepEqual(w.balance(),pending);
    assert.equal(w.submit([{amount:9000*unit}],'exceeds-available').ok,false);
    assert.equal(w.settle(order.id,'unknown').ok,false);
    assert.deepEqual(w.balance(),pending);
    assert.equal(w.ledger().length,1);
    assert.equal(w.settle(order.id,result).order.held,0);
    const final=result==='success'?{...initial,paid:cost,remaining:8990*unit,available:8990*unit}:initial;
    assert.deepEqual(w.balance(),final);
    assert.equal(w.settle(order.id,result).ok,false);
    assert.deepEqual(w.balance(),final);
    const changes=Array.from(w.ledger()).reverse().map(row=>[row.type,row.change]);
    const expected=[['代付冻结',cost],['代付解冻',-cost]];
    if(result==='success') expected.push(['代付',cost]);
    assert.deepEqual(changes,expected);
  });
}
