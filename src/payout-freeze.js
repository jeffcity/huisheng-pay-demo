// 统一 Demo 内存数据。以租户、商户、代付币种为边界。切换页面共享，刷新统一入口后还原。
((owner) => {
  const digits = { CNY:2, USDT:6, TRX:6 };
  const currencies = Object.freeze(Object.keys(digits));
  const names = { 'MCH-2031':'星河游戏', 'MCH-1188':'东盛电商', 'MCH-2209':'北辰游戏', 'MCH-4116':'百胜聚合', 'MCH-3110':'澜海商服' };
  const books = new Map();
  let sequence = 0;
  const fail = error => ({ok:false,error,orders:[]});
  const valid = n => Number.isSafeInteger(n) && n > 0;
  const now = () => new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace('T',' ');

  function parse(text, currency='CNY') {
    const input = String(text).trim();
    if (!currencies.includes(currency) || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(input)) return NaN;
    const [whole,decimals=''] = input.replaceAll(',','').split('.');
    if (decimals.length > digits[currency]) return NaN;
    const n = Number(whole + decimals.padEnd(digits[currency],'0'));
    return Number.isSafeInteger(n) ? n : NaN;
  }
  function money(units,currency='CNY') {
    if (!Number.isSafeInteger(units) || !currencies.includes(currency)) return '—';
    const d=digits[currency], str=String(Math.abs(units)).padStart(d+1,'0');
    return (units<0?'-':'') + str.slice(0,-d).replace(/\B(?=(\d{3})+(?!\d))/g,',') + '.' + str.slice(-d);
  }
  // 演示通道费率。按笔计算，用最小单位四舍五入，受理后保留原费用。
  function fee(amount,currency='CNY') {
    if(!valid(amount) || !currencies.includes(currency)) return NaN;
    const divisor = currency==='CNY'?500n:100n;
    return Number((BigInt(amount)+divisor/2n)/divisor) + (currency==='CNY'?200:0);
  }
  function book(tenantId, merchantId, currency) {
    if (!tenantId || !merchantId || !currencies.includes(currency)) throw Error('请核对租户、商户和代付币种');
    const key=JSON.stringify([tenantId,merchantId,currency]);
    if (!books.has(key)) books.set(key,{tenantId,merchantId,currency,merchant:names[merchantId]||merchantId,
      total:0,paid:0,frozen:0,orders:[],ledger:[],requests:new Map()});
    return books.get(key);
  }
  function snapshot(b) {
    const {total,paid,frozen}=b, remaining=total-paid;
    return {total,paid,remaining,frozen,available:remaining-frozen};
  }
  const balance = (tenantId,merchantId,currency='CNY') => snapshot(book(tenantId,merchantId,currency));
  function log(b,order,type,at,remark) {
    const prev=snapshot(b);
    const change = type==='代付解冻' ? -order.total : order.total;
    if (type==='代付') b.paid+=change;
    else b.frozen+=change;
    const next=snapshot(b);
    b.ledger.unshift({id:++sequence,orderId:order.id,merchantOrder:order.merchantOrder,merchantId:b.merchantId,
      merchant:b.merchant,type,at,currency:b.currency,fee:order.fee,change,remark,
      before:prev.paid,after:next.paid,frozenBefore:prev.frozen,frozenAfter:next.frozen,
      availableBefore:prev.available,availableAfter:next.available});
  }
  function hold(b,order,at) {
    Object.assign(order,{status:'处理中',freezeStatus:'已冻结',held:order.total,end:'',paidAt:'',heldAt:at});
    log(b,order,'代付冻结',at,'下单占用本金及手续费，剩余预付不变');
  }
  function close(b,o,success,at) {
    log(b,o,'代付解冻',at,success?'出款成功，原冻结转扣款':'出款失败或驳回，释放占用');
    if(success) log(b,o,'代付',at,'出款成功，按原订单金额及手续费入账');
    Object.assign(o,{held:0,status:success?'已打款':'已驳回',freezeStatus:success?'已扣款':'已解冻',end:at,paidAt:success?at:''});
  }
  function createOrder(b,line,at) {
    const seq=String(++sequence).padStart(4,'0');
    const ref=(b.currency==='CNY'?'62':'64') + at.replace(/\D/g,'') + seq;
    const o={id:line.id||ref, merchantOrder:line.merchantOrder||('DEMO-'+ref),merchantId:b.merchantId,
      merchant:b.merchant,currency:b.currency,amount:line.amount,fee:line.fee,total:line.amount+line.fee,
      at,payee:line.payee||'演示收款人',account:line.account||'—',channel:line.channel||'演示通道',
      method:line.method|| (b.currency==='CNY'?'bank':'crypto'),historical:!!line.id,sample:!!line.sample};
    b.orders.unshift(o);
    return o;
  }
  function add(b,line,at) {
    const o=createOrder(b,line,at);
    hold(b,o,at);
    return o;
  }
  function submit(tenantId,merchantId,items,requestId,currency='CNY') {
    if(!tenantId || !merchantId || !currencies.includes(currency) || !Array.isArray(items) || !items.length || items.length>50 || !requestId) return fail('请核对下单信息');
    const b=book(tenantId,merchantId,currency), key=String(requestId);
    const refs=new Set(), lines=[];
    let total=0;
    for (const item of items) {
      if (!valid(item?.amount)) return fail('金额须大于 0 且符合币种精度');
      const merchantOrder=String(item.merchantOrder||'').trim();
      if (merchantOrder && (!/^[A-Za-z0-9_-]{1,64}$/.test(merchantOrder) || refs.has(merchantOrder))) return fail('请核对商户订单号，不能重复');
      if (merchantOrder) refs.add(merchantOrder);
      const cost=fee(item.amount,currency);
      total+=item.amount+cost;
      // 只保留脱敏后的演示收款资料。
      lines.push({amount:item.amount,fee:cost,merchantOrder,method:item.method,channel:item.channel,
        account:item.account ? '**** '+String(item.account).slice(-4) : '—',
        payee:item.payee ? String(item.payee).slice(0,1)+'**':'演示收款人'});
    }
    // 幂等比较限于本页内存，必须区分不同的收款资料，不能按尾号判重。
    const signature=JSON.stringify(items.map(({amount,payee,account,channel,method,merchantOrder})=>
      [amount,payee,account,channel,method,merchantOrder])), earlier=b.requests.get(key);
    const result=orders=>({ok:true,orders:orders.map(o=>({...o})),balance:snapshot(b)});
    if(earlier) return earlier.signature===signature ? result(earlier.orders) : fail('同一请求不能更改订单参数');
    if (b.orders.some(o=>refs.has(o.merchantOrder))) return fail('商户订单号已存在');
    // 同一 JS 任务内校验并占用，批量先汇总，整批不足不产生订单或冻结流水。
    if (!valid(total) || total>snapshot(b).available) return fail('商户余额不足，当前可用额度为 '+money(snapshot(b).available,currency)+' '+currency);
    const at=now(), orders=lines.map(line=>add(b,line,at));
    b.requests.set(key,{signature,orders});
    return result(orders);
  }
  function settle(tenantId,merchantId,orderId,outcome,currency='CNY') {
    const b=book(tenantId,merchantId,currency), o=b.orders.find(row=>row.id===orderId);
    if(!o || !['success','failure','retry'].includes(outcome)) return fail('订单或处理结果无效');
    if(outcome==='retry'){
      if (o.status!=='已驳回' || o.held) return fail('原单仍在处理或已经扣款，不可重复下单');
      if (snapshot(b).available<o.total) return fail('商户余额不足，无法重新冻结');
      hold(b,o,now());
    } else {
      if(!o.held) return fail('订单已处理，请勿重复操作');
      close(b,o,outcome==='success',now());
    }
    o.reprocessed=true;
    return {ok:true,order:{...o},balance:snapshot(b)};
  }
  function adjust(tenantId,merchantId,delta,currency='CNY') {
    const b=book(tenantId,merchantId,currency);
    if(!Number.isSafeInteger(delta)||!delta||!Number.isSafeInteger(b.total+delta)) return fail('请核对调整金额');
    if(snapshot(b).available+delta<0) return fail('扣款不能占用已冻结额度');
    b.total+=delta;
    return {ok:true,balance:snapshot(b)};
  }
  const rows = source => (tenantId,merchantId,currency='CNY') => [...books.values()]
    .filter(b=>b.tenantId===tenantId && (!merchantId||merchantId===b.merchantId) && currency===b.currency)
    .flatMap(b=>b[source].map(row=>({...row})))
    .sort((a,b)=>b.at.localeCompare(a.at)||(source==='ledger'?b.id-a.id:b.id.localeCompare(a.id)));

  // 旧单沿用订单快照中的手续费。异常待查订单继续占用，确认失败的订单已释放。
  function seed(merchantId,currency,remaining,paid,held) {
    const b=book('HS-TEN-001',merchantId,currency), units=n=>parse(n,currency);
    b.total=units(remaining)+units(paid);
    b.paid=units(paid);
    if(currency==='CNY' && merchantId==='MCH-2031'){
      const completed=[
        ['HS-P-260715-000172','WD-M-0715-0172',49950,'2026-07-15 10:24:18','2026-07-15 10:28:20'],
        ['HS-P-260717-000336','PO-M-0717-2806',32500,'2026-07-17 10:29:40','2026-07-17 10:31:04'],
        ['HS-P-260717-000298','PO-M-0717-2760',9800,'2026-07-17 12:41:05','2026-07-17 12:43:00']
      ];
      b.paid=0;
      for(const [id,merchantOrder,n,at,end] of completed) close(b,add(b,{id,merchantOrder,amount:units(n),fee:0},at),true,end);
      add(b,{id:'HS-P-260717-000251',merchantOrder:'PO-M-0717-2702',amount:units(42000),fee:0},'2026-07-17 15:02:20');
      close(b,add(b,{id:'HS-P-260717-002134',merchantOrder:'PO-M-0717-2134',amount:units(8000),fee:0},'2026-07-17 15:38:12'),false,'2026-07-17 15:42:08');
    } else {
      if(currency==='CNY' && merchantId==='MCH-1188'){
        // 历史未受理记录仅供查询。余额不足时没有冻结、解冻或扣款流水。
        const rejected=createOrder(b,{id:'HS-P-260717-000219',merchantOrder:'PO-M-0717-2196',amount:units(5000),fee:0},'2026-07-17 15:18:14');
        Object.assign(rejected,{status:'已驳回',freezeStatus:'—',held:0,heldAt:'',end:'2026-07-17 15:18:40',paidAt:''});
      }
      if(held) {
        const amount=units(held);
        const cost=fee(amount,currency);
        add(b,{amount,fee:cost,sample:true},'2026-11-02 11:00:00');
      }
    }
  }
  seed('MCH-2031','CNY',571390,92250);
  seed('MCH-1188','CNY',75820,50400,50297.41);
  seed('MCH-2209','CNY',12340,12600,1000);
  seed('MCH-2031','USDT',10000,1250,1000);
  seed('MCH-1188','USDT',10000,0); // 东盛电商用于核对 1,000 本金加 10 手续费的完整流程。
  seed('MCH-2031','TRX',28000,2000,200);
  seed('MCH-1188','TRX',1000,400,0);
  for(const currency of currencies){
    const b=book('HS-TEN-001','MCH-2031',currency),amount=parse(60,currency);
    close(b,add(b,{amount,fee:fee(amount,currency),sample:true},'2026-11-02 12:18:10'),false,'2026-11-02 12:20:12');
  }
  owner.HSPayoutFreeze=Object.freeze({currencies,parse,money,fee,balance,adjust,submit,settle,
    orders:rows('orders'),ledger:rows('ledger')});
})(window);
