// 原型专属交互，与正式商户配置及真实代付通道分开。
window.mountPayoutFreezeLab = function () {
  const root = document.getElementById('payoutFreezeLab');
  const model = window.top.HSPayoutFreeze;
  if(!root || !model || root.hasChildNodes()) return;
  const tenant = merchantProfileTenantId;
  const eligible = () => merchants.filter(item=>!item.deletedAt && item.status==='正常' && payoutMerchantContext(item) && item.payoutConfig.status==='开启');
  if(!eligible().length) return;
  root.innerHTML = `
    <style>
    #payoutFreezeLab {margin:14px 0; color:#334952;font-size:13px}
    #payoutFreezeLab details {border:2px solid #16a34a;border-radius:9px;background:#fff}
    #payoutFreezeLab summary {cursor:pointer; padding:12px 15px;background:#f2fbf6;border-radius:8px;font-weight:600;color:#176445}
    #payoutFreezeLab summary span {color:#516f65;margin-left:12px;font-size:12px;font-weight:400}
    #payoutFreezeLab .hold-body {padding:14px 16px}
    #payoutFreezeLab :is(.hold-row,.hold-orders>div) {display:flex;flex-wrap:wrap;align-items:center;gap:8px}
    #payoutFreezeLab :is(input,select,button){font:inherit;border:1px solid #cedce0;background:white;color:#245665;padding:7px 10px;border-radius:6px;max-width:100%}
    #payoutFreezeLab button{cursor:pointer;font-weight:600} #payoutFreezeLab button:hover{background:#edf4f5}
    #payoutFreezeLab button[data-send="4"]{color:white;background:#245665;border-color:#245665}
    #payoutFreezeLab .hold-figures{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,162px),1fr));gap:8px;margin:14px 0;background:#f5f8f9;padding:12px;border-radius:6px}
    #payoutFreezeLab strong{display:block;overflow-wrap:anywhere;font-size:16px;color:#173b47;margin-top:5px;font-variant-numeric:tabular-nums}
    #payoutFreezeLab .hold-figures div:last-child strong {color:#08754c}
    #payoutFreezeLab p{line-height:1.6;margin:7px 0;color:#536b77;font-size:12px}
    #payoutFreezeLab .hold-orders>div{border-top:1px solid #e5ecef;padding:7px 0}
    #payoutFreezeLab .hold-orders span{flex:1;min-width:170px;font-variant-numeric:tabular-nums}
    #payoutFreezeLab output{display:block;margin:10px 0;font-weight:600}
    </style>
    <details><summary>代付冻结演示<span>模拟下单、并发校验和出款结果</span></summary>
      <div class="hold-body">
        <div class="hold-row"><select aria-label="演示商户" data-merchant-select>${eligible().map(m=>' <option value="'+escapeHtml(m.id)+'">'+escapeHtml(m.name)+' · '+escapeHtml(m.id)+'</option>').join('')}</select>
        <select aria-label="演示代付币种" data-currency-select>${model.currencies.map(c=>'<option>'+c+'</option>').join('')}</select></div>
        <div class="hold-figures"></div>
        <div class="hold-row">
          <label>每笔金额 <input inputmode="decimal" value="1000" size="12" data-order-amount></label>
          <button type="button" data-max>填入可下单上限</button>
          <button type="button" data-send="1">模拟下单</button>
          <button type="button" data-send="4">模拟 4 笔并发</button>
        </div>
        <p data-quote></p>
        <output aria-live="polite"></output>
        <div class="hold-orders"></div>
        <p>只影响本次演示数据。可在商户端及商户代付流水记录中核对，刷新整个 Demo 后还原。</p>
      </div>
    </details>`;
  const $ = sel=>root.querySelector(sel);
  const merchant=()=> $('[data-merchant-select]').value, currency=()=> $('[data-currency-select]').value;
  const amount=$('[data-order-amount]'), feedback=$('output');
  const fmt = n=>model.money(n,currency());
  const balance=()=>model.balance(tenant,merchant(),currency());
  function quote() {
    const n=model.parse(amount.value,currency()), fee=model.fee(n,currency());
    $('[data-quote]').textContent=Number.isSafeInteger(fee) ? '演示手续费 '+fmt(fee)+' · 每笔占用 '+fmt(n+fee)+' '+currency()+' · 受理后立即冻结，结果未明确时保持冻结。' : '请输入有效的订单金额。';
  }
  function draw(){
    const b=balance();
    $('.hold-figures').innerHTML=[['总预付',b.total],['代付额度（累计跑量）',b.paid],['剩余预付',b.remaining],['冻结额度',b.frozen],['可用额度',b.available]].map(([k,v])=>'<div>'+k+' · '+currency()+'<strong>'+fmt(v)+'</strong></div>').join('');
    const pending=model.orders(tenant,merchant(),currency()).filter(o=>o.held);
    $('.hold-orders').innerHTML=pending.map(o=>`<div><span>${escapeHtml(o.id)}</span><span>冻结金额 ${fmt(o.held)} ${currency()}</span><button type="button" data-result="success" data-ref="${escapeHtml(o.id)}">模拟成功</button><button type="button" data-result="failure" data-ref="${escapeHtml(o.id)}">模拟失败</button></div>`).join('')||'<p>当前币种暂无冻结订单。</p>';
    quote();
  }
  amount.oninput=()=>{ feedback.textContent='';quote(); };
  root.querySelectorAll('select').forEach(sel=>sel.onchange=()=>{feedback.textContent='';draw();});
  $('details').ontoggle = () => {if($('details').open)draw();};
  let counter=0;
  const runId=Date.now().toString(36);
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button) return;
    if(!eligible().some(m=>m.id===merchant())){feedback.textContent='商户代付状态已变更，请重新选择商户。';return;}
    const c=currency(),id=merchant(), {send,result,ref}=button.dataset;
    if(button.hasAttribute('data-max')){
      let lo=0,hi=balance().available;
      while(lo<hi){const n=lo+Math.ceil((hi-lo)/2); if(n+model.fee(n,c)<=balance().available)lo=n;else hi=n-1;}
      amount.value=fmt(lo).replaceAll(',',''); feedback.textContent='';quote();return;
    }
    if(send){
      const n=model.parse(amount.value,c);
      if(!Number.isSafeInteger(n)||n<=0){feedback.textContent='请核对下单金额及小数位数。';return;}
      const results=Array.from({length:Number(send)},()=>model.submit(tenant,id,[{amount:n}],runId+'-'+(++counter),c));
      const accepted=results.filter(r=>r.ok).length;
      feedback.textContent='共 '+send+' 笔，受理 '+accepted+' 笔，冻结 '+fmt(accepted*(n+model.fee(n,c)))+' '+c+'。'+(accepted<results.length?'其余 '+(results.length-accepted)+' 笔未受理，'+results.find(r=>!r.ok).error+'。':'');
    }else if(result){
      const done=model.settle(tenant,id,ref,result,c);
      feedback.textContent=done.ok ? ref+(result==='success'?' 已出款，冻结转为实际扣款。':' 已失败，冻结额度已释放。') : done.error;
    }else return;
    draw();
    renderBusinessMerchantRows();
  });
  draw();
};
