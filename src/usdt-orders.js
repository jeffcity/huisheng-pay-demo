// Offline order and entitlement data belong to Huisheng, scoped by tenant.
(() => {
  const grantKey = id => 'huisheng.usdt.grant.v1.' + id;
  const orderKey = id => 'huisheng.usdt.orders.v1.' + id;
  // Import existing demo grants once, independently of any subsequent pool changes.
  const migrated = 'huisheng.usdt.grants-migrated.v1';
  if (!localStorage.getItem(migrated)) {
    for (const key of Object.keys(localStorage)) {
      const match = /^huisheng\.address\.portal\.v1\.(HS-TEN-[A-Z0-9-]+)$/.exec(key);
      if (!match || localStorage.getItem(grantKey(match[1])) !== null) continue;
      const old = JSON.parse(localStorage.getItem(key));
      if (typeof old?.usdt === 'boolean') localStorage.setItem(grantKey(match[1]), String(old.usdt));
    }
    localStorage.setItem(migrated,'1');
  }
  function enabled(id) {
    const flag = localStorage.getItem(grantKey(id));
    return flag === null ? id === 'HS-TEN-001' : flag === 'true';
  }
  const list = id => JSON.parse(localStorage.getItem(orderKey(id)) || '[]');
  function statistics(id,from,to) {
    const samples=id==='HS-TEN-001' ? window.HSTenantCryptoOrders || [] : [];
    const orders=new Map([...samples,...list(id)].map(o=>[o.plat,o]));
    let amount=0n, pendingCount=0;
    for(const order of orders.values()){
      if(order.cur!=='USDT' || order.status!=='支付成功') continue;
      const date=order.payTime.slice(0,10).replaceAll('/','-');
      if(date<from || date>to) continue;
      const [units,fraction='']=order.amt.replaceAll(',','').split('.');
      amount+=BigInt(units+fraction.padEnd(6,'0'));
      // These offline USDT orders have no posted platform system-fee snapshot.
      pendingCount++;
    }
    const fraction=String(amount%1000000n).padStart(6,'0').replace(/0+$/,'').padEnd(2,'0');
    return {amount:String(amount/1000000n)+'.'+fraction,pendingCount,visible:enabled(id)||pendingCount>0};
  }
  async function create(account, input) {
    const {tenantId,merchantId,merchantName,authenticated,permissionCodes} = account;
    if (!authenticated || !tenantId || !merchantId || !permissionCodes.has('merchant.collect.create')) throw Error('当前账号无权下单');
    const merch = input.order.trim(), protocol = input.network, amt = input.amount.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(merch)) throw Error('请填写有效的商户订单号');
    if (!['TRC20','ERC20'].includes(protocol) || !/^\d{1,12}(\.\d{1,6})?$/.test(amt) || Number(amt)<=0) throw Error('请核对金额和公链网络');
    return navigator.locks.request(orderKey(tenantId), async () => {
      if (!enabled(tenantId)) throw Error('当前租户未开通 USDT 代收');
      const rows=list(tenantId);
      const old=rows.find(r=>r.merchantNo===merchantId && r.merch===merch);
      if (old) {
        if(old.protocol!==protocol || Number(old.amt)!==Number(amt)) throw Error('该商户订单号已用于其他下单参数');
        return old;
      }
      const allocation = await window.HSAddressPortal.allocate(tenantId,merchantId,merch,protocol,amt);
      const row={plat:allocation.orderId,merch,name:merchantId,merchantNo:merchantId,merchantName,
        cur:'USDT',amt,protocol,addr:allocation.address,pool:allocation.pool,time:allocation.time,
        status:'待支付',cls:'warning',notify:'未通知',real:'—',channel:'—',fee:'—',rate:'—',
        floatRate:'—',floatAmount:'—',ipWhite:'—',payAddr:'—',hash:'—',payTime:'—',callbackTime:'—',remark:'',ip:'—'};
      rows.unshift(row);
      localStorage.setItem(orderKey(tenantId),JSON.stringify(rows));
      return row;
    });
  }
  window.HSUsdtOrders={enabled,list,statistics,create,setEnabled(id,value){localStorage.setItem(grantKey(id),String(value));}};
})();
