(() => {
  const tenantPortal=window.top.HSAddressPortal;
  let api=tenantPortal,example=null;
  const entry=new URL(window.top.location.href);
  const platformPage=window.frameElement?.dataset.activeSurface==='address-platform';
  const actualDomain=api.tenantForHost(entry.hostname) || entry.pathname==='/login';
  const legacyId=entry.searchParams.get('addressTenant');
  const dedicated=actualDomain || entry.searchParams.has('addressHost') || legacyId!==null;
  function entryHost(){
    if(actualDomain)return entry.hostname;
    if(entry.searchParams.has('addressHost'))return entry.searchParams.get('addressHost').toLowerCase();
    try{return new URL(api.loginDomain(legacyId ?? 'DEMO-ADDRESS')).hostname;}catch{return '';}
  }
  let tenant=null;
  const root=document.querySelector('#app'), dialog=document.querySelector('#dialog');
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const option=(v,label=v)=>'<option value="'+esc(v)+'">'+esc(label)+'</option>';
  const select=(name,values)=>'<select name="'+name+'">'+values.map(v=>option(v)).join('')+'</select>';
  const field=(label,control)=>'<label>'+label+control+'</label>';
  const input=(name,value='',extra='')=>'<input name="'+name+'" value="'+esc(value)+'" required '+extra+'>';
  const button=(action,label,id='')=>'<button type="button" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
  const brand='<div class="brand"><span class="mark">HS</span><b>'+(platformPage?'地址池平台':'地址池租户')+'</b></div>';
  const table=(heads,rows,empty)=>'<div class="table"><table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.map(c=>'<tr>'+c.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join(''):'<tr><td class="empty" colspan="'+heads.length+'">'+empty+'</td></tr>')+'</tbody></table></div>';
  const allowed=key=>v.permissions.grants.includes(key);
  const owners=()=>v.businesses.filter(biz=>allowed(biz));
  const ownerOptions=list=>list.map(biz=>option(biz,api.titles[biz])).join('');
  const tenantNavigation=catalog=>[catalog.walletMenu,...catalog.menus.filter(m=>!Object.hasOwn(api.titles,m.id))].sort((a,b)=>a.order-b.order);
  const navigation=()=>platformPage?v.menus:tenantNavigation(v);
  const settingsMenu=()=>menuScope==='tenant-defaults'?tenantNavigation(v.tenantMenuDefaults):navigation();
  let menuScope='current';
  const menuLabel=id=>esc(navigation().find(m=>m.id===id)?.label || '');
  let token=null, page='', v, query='',network='',owner='';
  let systemMenuOpen=platformPage;
  function domainNote(host){
    return '<section class="login-domain-note" aria-label="租户登录提示"><strong>租户登录域名</strong><b>'+esc(host)+'</b><small>系统根据域名识别租户。首次登录须绑定验证器，之后登录输入 2FA 验证码。</small></section>';
  }
  function loginScreen(message=''){
    systemMenuOpen=platformPage;menuScope='current';
    if(token)api.logout(token);
    api=tenantPortal;example=null;auditFilters={};auditPage=1;
    token=null; dialog.close(); page=''; query=''; network=''; owner='';
    const host=entryHost();
    tenant=platformPage?null:api.tenantForHost(host);
    if(!platformPage && !tenant){
      root.innerHTML='<div class="login"><div class="panel">'+brand+'<p>此域名未配置地址池租户，请核对登录地址。</p></div></div>';return;
    }
    const showExamples=!platformPage && !dedicated;
    const choices=showExamples?'<section class="login-examples" aria-labelledby="examples-title"><h2 id="examples-title">演示账号</h2>'+
      '<p>选择账号后点击下一步。每次演示从所选绑定状态开始，操作仅在本次演示中生效。</p>'+
      '<button type="button" data-example="bound" aria-pressed="false"><b>已绑定 2FA</b><code>demo_bound</code><small>输入验证器中的验证码</small></button>'+
      '<button type="button" data-example="unbound" aria-pressed="false"><b>未绑定 2FA</b><code>demo_unbound</code><small>首次设置验证器并验证</small></button></section>':'';
    root.innerHTML='<div class="login'+(showExamples?' with-examples':'')+'">'+choices+'<div class="login-entry"><form id="login">'+brand+'<h1>'+esc(platformPage?'平台账号登录':'租户登录')+'</h1>'+
      field('地址后台账号',input('login','','autocomplete="username"'))+field('密码',input('password','','type="password" autocomplete="current-password"'))+
      '<p role="alert" class="error">'+esc(message)+'</p><button class="primary">'+(platformPage?'登录':'下一步')+'</button>'+
      (platformPage?'<button id="preview" type="button">进入演示后台</button>':'')+'</form>'+(platformPage?'':domainNote(host))+'</div></div>';
    const f=root.querySelector('form');
    const previewButton=f.querySelector('#preview');
    if(previewButton)previewButton.onclick=()=>{
      try{token=api.openPlatformPreview();render();}catch(err){f.querySelector('.error').textContent=err.message;}
    };
    let selected='';
    const buttons=root.querySelectorAll('[data-example]');
    function selectExample(mode){
      selected=mode;
      buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.example===mode)));
    }
    buttons.forEach(b=>b.onclick=()=>{
      selectExample(b.dataset.example);f.elements.login.value='demo_'+selected;
      f.elements.password.value='address-demo';f.querySelector('.error').textContent='';
    });
    f.elements.login.oninput=()=>selectExample('');
    f.onsubmit=async e=>{
      e.preventDefault();const submit=f.querySelector('.primary');submit.disabled=true;
      try{
        if(platformPage){secondFactor(await api.loginPlatform(f.elements.login.value.trim(),f.elements.password.value),null);return;}
        api=tenantPortal;example=null;
        if(selected){
          example=await tenantPortal.loginExample(selected,host);api=example.portal;
        }else if(tenant==='DEMO-ADDRESS')await api.preparePreview();
        const result=await api.login(host,f.elements.login.value.trim(),f.elements.password.value);
        secondFactor(result,host);
      }catch(err){f.querySelector('.error').textContent=err.message;}
      finally{submit.disabled=false;}
    };
  }
  function secondFactor({challenge,setup},host){
    root.innerHTML='<div class="login"><div class="login-entry"><form id="secondFactor">'+brand+'<h1>'+(setup?'绑定 2FA':'验证 2FA')+'</h1>'+
      '<fieldset class="binding-fields"><legend>身份验证器</legend>'+
      (setup?'<p>在验证器中添加账号，选择基于时间的验证码，手动输入以下密钥。</p>'+field('绑定密钥',input('setupKey',setup,'readonly')):'')+
      field('6 位验证码',input('code','','inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"'))+'</fieldset>'+
      (example?'<button type="button" data-example-code>填入演示验证码</button>':'')+
      '<p role="alert" class="error"></p><button class="primary">'+(setup?'确认绑定并登录':'验证并登录')+'</button><button type="button" data-back>返回账号登录</button></form>'+(host?domainNote(host):'')+'</div></div>';
    const f=root.querySelector('form');
    const fill=f.querySelector('[data-example-code]');
    if(fill)fill.onclick=async()=>{f.elements.code.value=await example.code(setup);f.elements.code.focus();};
    f.elements.code.focus();f.querySelector('[data-back]').onclick=()=>loginScreen();
    f.onsubmit=async e=>{
      e.preventDefault();const submit=f.querySelector('.primary');submit.disabled=true;
      try{const verified=await api.verifyLogin(challenge,f.elements.code.value);if(f.isConnected){token=verified;render();}else api.logout(verified);}
      catch(err){f.querySelector('.error').textContent=err.message;f.elements.code.select();}
      finally{submit.disabled=false;}
    };
  }
  function modal(title,body,onSubmit,label='确认'){
    dialog.innerHTML='<form><h2>'+title+'</h2>'+body+'<p role="alert" class="error"></p><footer><button type="button" data-dismiss>关闭</button>'+(onSubmit?'<button class="primary">'+label+'</button>':'')+'</footer></form>';
    if(!dialog.open)dialog.showModal();
    dialog.querySelector('[data-dismiss]').onclick=()=>dialog.close();
    dialog.querySelector('form').onsubmit=async e=>{
      e.preventDefault();const f=e.currentTarget, submit=f.querySelector('.primary');if(!onSubmit||submit.disabled)return;
      submit.disabled=true;
      try{const result=await onSubmit(new FormData(f));if(!result?.poolId)dialog.close();render();if(result?.poolId)deliveryReceipt(result);else if(result?.password)modal('账号已创建',(result.poolId?field('地址池租户编号',input('poolId',result.poolId,'readonly')):'')+field('登录账号',input('login',result.login,'readonly'))+field('初始密码',input('password',result.password,'readonly')));}
      catch(err){f.querySelector('.error').textContent=err.message;}
      finally{submit.disabled=false;}
    };
  }
  function ipRow(value){
    return '<div class="ip-rule-row">'+input('tenantIpRule',value,'aria-label="允许登录的 IPv4 地址或 CIDR 网段" placeholder="203.0.113.24"')+button('remove-ip','删除')+'</div>';
  }
  function tenantIpFields(policy){
    const rules=policy.rules.length?policy.rules:[''];
    return '<fieldset class="binding-fields"><legend>租户登录 IP 白名单</legend>'+
      '<small>仅允许白名单中的 IPv4 地址或 CIDR 网段登录。每条填写一个地址或网段，至少保留一条。演示登录来源为 203.0.113.24。</small>'+
      '<div class="ip-rule-list">'+rules.map(ipRow).join('')+'</div>'+button('add-ip','添加 IP')+'</fieldset>';
  }
  dialog.addEventListener('click',e=>{
    const b=e.target.closest('button[data-action]');
    if(!b || !['add-ip','remove-ip'].includes(b.dataset.action))return;
    const list=b.closest('fieldset').querySelector('.ip-rule-list');
    if(b.dataset.action==='add-ip'){
      list.insertAdjacentHTML('beforeend',ipRow(''));list.lastElementChild.querySelector('input').focus();
    }else{
      b.closest('.ip-rule-row').remove();
      list.parentElement.querySelector('[data-action="add-ip"]').focus();
    }
  });
  function tenantIpValues(data){return {enabled:true,rules:data.getAll('tenantIpRule')};}
  function operatorField(){
    return field('当前操作账号 '+esc(v.login)+' 的 2FA 验证码',input('operatorCode','','inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码"'));
  }
  function deliveryReceipt(result) {
    modal(result.revision?'新密码交付':'初始管理员资料',field('地址池后台登录地址',input('domain','https://'+result.domain+'/login','readonly'))+
      field('管理员账号',input('login',result.login,'readonly'))+field(result.revision?'新密码（仅本次显示）':'初始密码（仅本次显示）',input('password',result.password,'readonly'))+
      '<label class="grant"><input type="checkbox" required>我已保存登录资料，将线下交付给用户</label>',
      ()=>api.acknowledgeDelivery(token,result.poolId,result.revision),'确认已读');
    dialog.querySelector('[data-dismiss]').hidden=true;
    dialog.oncancel=e=>e.preventDefault();
    dialog.addEventListener('close',()=>{dialog.oncancel=null;dialog.replaceChildren();},{once:true});
  }
  const allocation=a=>a.biz==='usdt'?a.pool+' · L'+a.layer:a.sign;
  function filteredAddresses(){
    return v.addresses.filter(a=>owners().includes(a.biz) && (!owner || a.biz===owner) && (!network||a.network===network) && (!query||[a.name,a.address,allocation(a)].some(x=>x.toLowerCase().includes(query.toLowerCase()))));
  }
  function addresses(){
    const data=filteredAddresses();
    return '<div class="filters"><select id="owner" aria-label="地址归属">'+option('','全部归属')+ownerOptions(owners())+'</select><input id="query" aria-label="名称或收款地址" placeholder="名称或收款地址" value="'+esc(query)+'"><select id="network" aria-label="公链网络">'+option('','全部网络')+((owner==='beauty'||(!owner&&owners().includes('beauty')))?['TRC20','ERC20','TRON','BTC']:['TRC20','ERC20']).map(n=>option(n)).join('')+'</select>'+button('search','查询')+button('reset','重置')+'</div>'+
      table(['地址归属','名称','收款地址','币种 / 网络','地址池配置','状态','操作'],data.map(a=>[esc(api.titles[a.biz]),esc(a.name),'<code>'+esc(a.address)+'</code>',esc(a.currency+' / '+a.network),esc(allocation(a)),a.enabled===false?'已停用':'启用',!allowed(a.biz+'.edit')?'—':button('edit','申请变更',a.id)]),'暂无生效地址');
  }
  function compare(r){
    const a=r.after, b=r.before;
    const fields=[['名称','name'],['币种','currency'],['公链网络','network'],['收款地址','address'],['状态','enabled'],...(r.biz==='usdt'?[['池类型','pool'],['金额层级','layer']]:[['地址池标识','sign']])];
    return '<div class="compare"><strong>字段</strong><strong>变更前</strong><strong>申请值</strong>'+fields.map(([title,k])=>'<b>'+title+'</b><span>'+esc(k==='enabled'&&b?(b.enabled===false?'停用':'启用'):(b?.[k]??'—'))+'</span><span>'+esc(k==='enabled'?(a.enabled===false?'停用':'启用'):a[k])+'</span>').join('')+'</div>';
  }
  const canReview=r=>r.status==='待审核' && allowed('review.decide') && !r.isApplicant;
  function reviews(){
    return table(['业务 / 地址','申请类型','申请人 / 时间（UTC+8）','状态','操作'],v.requests.map(r=>[
      esc(api.titles[r.biz])+'<br>'+esc(r.after.name),r.before?'变更':'新增',esc(r.actor)+'<br>'+esc(r.time),
      '<span class="badge">'+esc(r.status)+'</span>',
      '<div class="actions">'+button('review-detail','详情',r.id)+(canReview(r)?button('review','审核',r.id):'')+'</div>'
    ]),'暂无地址申请');
  }
  function addressForm(id){
    const old=v.addresses.find(a=>a.id===id);
    const choices=old?[old.biz]:owners().filter(biz=>allowed(biz+'.add'));
    if(!choices.length)return;
    const body=field('地址归属','<select name="biz" '+(old?'disabled':'')+'>'+ownerOptions(choices)+'</select>')+
      field('名称',input('name',old?.name,'maxlength="80"'))+field('币种','<select name="currency"></select>')+
      field('公链网络','<select name="network"></select>')+field('收款地址',input('address',old?.address,'maxlength="180"'))+
      '<div class="address-pool-fields"></div>';
    modal(old?'申请变更地址':'申请新增地址',body+(old?field('地址状态',select('enabled',['启用','停用'])):''),async data=>{
      const biz=old?.biz || data.get('biz');
      const values=Object.fromEntries(data);for(const k in values)values[k]=values[k].trim();
      if(biz==='usdt')values.layer=Number(values.layer);
      values.enabled=values.enabled!=='停用';
      await api.submit(token,biz,values,id);if(allowed('review'))page='review';
    },'提交审核');
    const f=dialog.querySelector('form').elements;
    f.biz.value=old?.biz || (choices.includes(owner)?owner:choices[0]);
    const syncNetwork=()=>{f.network.innerHTML=({USDT:['TRC20','ERC20'],TRX:['TRON'],BTC:['BTC']}[f.currency.value]).map(n=>option(n)).join('');};
    const syncOwner=()=>{
      const usdt=f.biz.value==='usdt';
      f.currency.innerHTML=(usdt?['USDT']:['USDT','TRX','BTC']).map(n=>option(n)).join('');
      dialog.querySelector('.address-pool-fields').innerHTML=usdt?
        field('池类型',select('pool',['普通池','白名单池']))+field('金额层级','<select name="layer">'+v.tiers.map((t,i)=>option(i+1,'L'+(i+1)+' · '+t.lower+' ≤ 金额'+(t.upper===null?'':' < '+t.upper))).join('')+'</select>'):
        field('地址池标识',input('sign',old?.sign,'maxlength="80"'));
      syncNetwork();
    };
    f.biz.onchange=syncOwner;f.currency.onchange=syncNetwork;syncOwner();
    if(old){
      f.enabled.value=old.enabled===false?'停用':'启用';f.currency.value=old.currency;syncNetwork();f.network.value=old.network;
      if(old.biz==='usdt'){f.pool.value=old.pool;f.layer.value=old.layer;}
    }
  }
  function reviewForm(id,editing){
    const r=v.requests.find(r=>r.id===id);
    if(!r || (editing && !canReview(r)))return;
    const info='<p>'+esc(api.titles[r.biz])+' · '+(r.before?'变更地址':'新增地址')+' · '+esc(r.status)+'</p>';
    const submitted='<li><strong>提交申请</strong><div>申请人 '+esc(r.actor)+' · '+esc(r.time)+'</div></li>';
    const decision=r.status==='待审核'?'':'<li><strong>'+esc(r.status)+'</strong><div>审核人 '+esc(r.reviewer || '—')+
      ' · '+esc(r.reviewedAt || '—')+'</div><div>审核意见　'+esc(r.reason || '—')+'</div></li>';
    const history='<section class="review-history"><h3>操作记录（UTC+8）</h3><ol>'+submitted+decision+'</ol></section>';
    const controls=editing?field('审核结果',select('decision',['通过','驳回']))+field('审核意见（驳回必填）','<textarea name="reason" rows="3"></textarea>'):'';
    modal(editing?'审核地址申请':'地址申请详情',info+compare(r)+history+controls,
      editing?data=>api.decide(token,id,data.get('decision')==='通过',data.get('reason')):null,'提交审核结果');
  }
  function registryTable(){
    return '<p>创建时绑定汇盛租户。可编辑登录域名、管理员账号和租户登录 IP 白名单。</p>'+table(['租户名称','汇盛租户编号','登录域名','初始管理员','操作'],api.bindings(token).map(r=>[esc(r.name),esc(r.boundTenant),esc(r.domain),esc(r.admin || '—'),allowed('tenants.manage')?button('edit-pool','编辑',r.id):'—']),'暂无租户');
  }
  function downloadCsv(filename,rows){
      const csv=rows.map(row=>row.map(value=>{
        const text=String(value).replace(/^[=+@\-\t\r]/,ch=>"'"+ch);
        return '"'+text.replaceAll('"','""')+'"';
      }).join(',')).join('\r\n');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
      link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  const auditColumns=['日志编号','操作人','操作模块','操作名','操作内容','操作时间（UTC+8）','业务编号','操作 IP'];
  const auditValues=r=>[r.id,r.actor,r.module,r.event,r.ref || r.event,r.time,r.objectId || '—',r.sourceIp || '—'];
  let auditFilters={},auditPage=1,auditSize=10;
  function auditResults(){
    const {account='',surface='',ip='',from='',to='',tenant=''}=auditFilters;
    const start=from.replace('T',' '),end=to.replace('T',' ');
    return v.log.filter(r=>r.actor.toLowerCase().includes(account.toLowerCase()) && (!surface || surface===r.surface) &&
      (!ip || ip===r.sourceIp) && (!start || r.time>=start) && (!end || r.time<=(end.length===16?end+':59':end)) &&
      (!tenant || (r.tenantId+' '+r.businessTenantId+' '+r.tenantName).toLowerCase().includes(tenant.toLowerCase())));
  }
  function auditPanel(){
    const rows=auditResults(),pages=Math.max(1,Math.ceil(rows.length/auditSize));auditPage=Math.min(auditPage,pages);
    const searchField=(name,label,type='text')=>field(label,'<input name="'+name+'" type="'+type+'" '+(type==='datetime-local'?'step="1" ':'')+'value="'+esc(auditFilters[name])+'">');
    return '<small class="platform-note">本次调整 · 按操作账号、来源 IP 和发生时间查询记录，点击详情查看关联租户。</small>'+
      '<form id="poolAuditSearch" class="filters audit-filters">'+searchField('from','开始时间（UTC+8）','datetime-local')+
      searchField('to','结束时间（UTC+8）','datetime-local')+searchField('account','操作账号')+
      field('操作端','<select name="surface"><option value="">全部</option>'+['平台','租户'].map(x=>'<option'+(auditFilters.surface===x?' selected':'')+'>'+x+'</option>').join('')+'</select>')+
      searchField('ip','来源 IP（完整地址）')+(platformPage?searchField('tenant','租户名称／编号'):'')+
      '<div class="actions"><button class="primary">查询</button>'+button('audit-reset','重置')+'</div><p class="error" role="alert"></p></form>'+
      table([...auditColumns,'操作'],rows.slice((auditPage-1)*auditSize,auditPage*auditSize).map(r=>[...auditValues(r).map(esc),button('audit-detail','详情',r.id)]),'暂无符合条件的记录')+
      '<div class="audit-pager"><span>共 '+rows.length+' 条</span><button data-action="audit-prev" '+(auditPage===1?'disabled':'')+'>上一页</button>'+
      '<span>'+auditPage+' / '+pages+'</span><button data-action="audit-next" '+(auditPage===pages?'disabled':'')+'>下一页</button>'+
      '<select id="auditSize" aria-label="每页条数">'+[10,20,50].map(n=>'<option value="'+n+'" '+(auditSize===n?'selected':'')+'>'+n+' 条/页</option>').join('')+'</select></div>';
  }
  function auditDetail(id){
    const row=api.view(token).log.find(r=>r.id===id);
    if(!row){render();return;}
    const pairs=auditColumns.map((name,i)=>[name,auditValues(row)[i]]);
    pairs.push(['操作端',row.surface],['关联租户',[row.tenantName,row.businessTenantId].filter(Boolean).join(' / ') || '—'],
      ['请求方法',row.requestMethod || '—'],['请求地址',row.requestUrl || '—'],['Trace ID',row.traceId || '—'],['扩展信息',row.extra || '—']);
    modal('操作日志详情','<dl class="audit-detail">'+pairs.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>');
  }
  function render(){
    try{v=api.view(token);}catch(err){loginScreen(err.message);return;}
    if(owner && !owners().includes(owner))owner='';
    const visibleMenus=navigation().filter(m=>m.id==='wallets'?owners().length>0:
      allowed(m.id) && (m.id!=='levels' || v.businesses.includes('usdt')));
    const businessPages=visibleMenus.filter(m=>!m.system).map(m=>m.id);
    const systemPages=visibleMenus.filter(m=>m.system).map(m=>m.id);
    if(![...businessPages,...systemPages].includes(page)) {
      page=businessPages[0] || systemPages[0] || '';
      if(systemPages.includes(page))systemMenuOpen=true;
    }
    const navItem=k=>'<button '+(k==='audit'?'class="audit-review" ':'')+'data-page="'+k+'" '+(page===k?'aria-current="page"':'')+'>'+menuLabel(k)+'</button>';
    const systemGroup='<div class="system-nav"><button type="button" data-action="toggle-system" aria-controls="systemNavItems" aria-expanded="'+systemMenuOpen+'">系统管理</button>'+
      '<div id="systemNavItems" role="group" aria-label="系统管理" '+(systemMenuOpen?'':'hidden')+'>'+systemPages.map(navItem).join('')+'</div></div>';
    const nav=businessPages.map(navItem).join('')+(systemPages.length?systemGroup:'');
    let body='', action='';
    if(page==='tenants'){
      body=registryTable();
      if(allowed('tenants.manage'))action=button('create-pool','创建地址池租户');
    }
    if(page==='wallets'){
      body=addresses();
      if(owners().some(biz=>allowed(biz+'.add')))action=button('add','新增地址');
      if(owners().some(biz=>(!owner||owner===biz)&&allowed(biz+'.export')))action+=button('export','导出地址');
    }
    if(page==='levels')body='<iframe class="levels" title="USDT 金额层级与目标池"></iframe>';
    if(page==='review')body=reviews();
    if(page==='accounts'){action=button('account','新增账号');body=table(['登录账号','账号名称','角色','操作'],v.accounts.map(a=>[esc(a.login),esc(a.displayName || '—'),esc(a.role),'<div class="actions">'+button('edit-account','编辑',a.login)+(a.role==='管理员'?'':button('delete-account','删除',a.login))+'</div>']),'暂无账号');}
    if(page==='roles'){
      action=button('new-role','新增角色');
      body=table(['角色','页面权限','按钮权限','账号数','操作'],v.roles.map(r=>[
        esc(r.name),new Set(r.grants.filter(k=>!k.includes('.')).map(k=>Object.hasOwn(api.titles,k)?'wallets':k)).size+' 个页面',r.grants.filter(k=>k.includes('.')).length+' 个按钮',r.members,
        r.name==='管理员'?button('view-role','查看权限',r.name):'<div class="actions">'+button('edit-role','编辑',r.name)+button('delete-role','删除',r.name)+'</div>'
      ]),'暂无角色');
    }
    if(page==='menus'){
      const groups=platformPage?'<div class="menu-scopes" role="group" aria-label="菜单范围">'+
        ['current','tenant-defaults'].map((scope,i)=>'<button data-menu-scope="'+scope+'" aria-pressed="'+(menuScope===scope)+'">'+['平台菜单','租户菜单'][i]+'</button>').join('')+'</div>':'';
      const hint=platformPage?'<p class="policy-info">'+(menuScope==='current'?'配置地址池平台的导航名称与排序。':'配置地址池租户的默认导航；租户单独设置的菜单沿用其名称与排序。')+'</p>':'';
      const catalog=menuScope==='tenant-defaults'?v.tenantMenuDefaults:v;
      body=groups+hint+table(['所属导航','菜单名称 / 标识','按钮权限标识','排序','操作'],settingsMenu().map(m=>[
        m.system?'系统管理':'一级导航',esc(m.label)+'<br><code>'+esc(m.id)+'</code>',
        (m.id==='wallets'?catalog.menus.filter(n=>Object.hasOwn(api.titles,n.id)):[m]).flatMap(n=>Object.entries(n.buttons).map(([key,label])=>esc(label)+' <code>'+esc(n.id+'.'+key)+'</code>')).join('<br>') || '—',
        m.order,button('edit-menu','编辑',m.id)
      ]),'暂无菜单');
    }
    if(page==='ip'){
      action=button('ip-settings','编辑白名单');
      body='<p class="policy-info"><strong>'+ (platformPage?(v.ipPolicy.enabled?'已启用':'未启用'):'仅允许白名单来源登录') +'</strong> · 当前来源 IP（演示） <code>'+esc(v.ipPolicy.sourceIp)+'</code></p>'+
        table(['允许登录的 IPv4 地址 / CIDR 网段','操作'],v.ipPolicy.rules.map(rule=>[
          '<code>'+esc(rule)+'</code>',
          '<div class="actions">'+button('edit-ip-rule','编辑',rule)+button('delete-ip-rule','删除',rule)+'</div>'
        ]),'尚未配置允许的 IP');
    }
    if(page==='audit'){
      action=allowed('audit.export')?button('audit-export','导出审计日志'):'';
      body=auditPanel();
    }
    root.innerHTML='<div class="shell'+(platformPage?' platform-shell':'')+'"><aside>'+brand+'<nav>'+nav+'</nav>'+(platformPage?'<small class="platform-note">本次调整 · 租户管理包含汇盛租户绑定，系统管理配置本平台的账号与登录规则。</small>':'')+'</aside><main><header class="bar"><b>'+esc(v.name)+'</b><div class="actions"><span>'+esc(v.login)+' · '+esc(v.role)+'</span>'+button('logout','退出登录')+'</div></header><section class="panel"><div class="head"><h1>'+(page?menuLabel(page):'暂无可访问页面')+'</h1>'+action+'</div>'+body+'</section></main></div>';
    if(page==='audit'){
      const f=root.querySelector('#poolAuditSearch');
      f.onsubmit=e=>{
        e.preventDefault();const values=Object.fromEntries(new FormData(f));
        if(values.from && values.to && values.from>values.to){f.querySelector('.error').textContent='开始时间不能晚于结束时间';return;}
        auditFilters=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,v.trim()]));
        auditPage=1;render();
      };
      root.querySelector('#auditSize').onchange=e=>{auditSize=Number(e.target.value);auditPage=1;render();};
    }
    if(page==='wallets'){
      const ownerSelect=root.querySelector('#owner');
      ownerSelect.value=owner;
      ownerSelect.onchange=()=>{owner=ownerSelect.value;network='';query=root.querySelector('#query').value.trim();render();};
      root.querySelector('#network').value=network;
    }
    if(page==='levels'){
      const frame=root.querySelector('iframe');
      frame.contentWindow.addressLevels={
        tiers:v.tiers,addresses:v.addresses.filter(a=>a.biz==='usdt'),editable:allowed('levels.save'),
        save:tiers=>api.saveTiers(token,tiers)
      };
      const doc=frame.contentDocument;doc.open();doc.write(JSON.parse(document.querySelector('#address-documents').textContent)['amount-level']);doc.close();
    }
  }
  root.onclick=e=>{
    const b=e.target.closest('button');if(!b||!token)return;
    if(page==='audit' && b.dataset.action?.startsWith('audit-')){
      const action=b.dataset.action;
      if(action==='audit-detail'){auditDetail(b.dataset.id);return;}
      if(action==='audit-export'){
        modal('导出审计日志','<p>导出当前筛选范围内的全部记录？文件包含导出账号和时间。</p>',()=>{
          v=api.view(token);if(!allowed('audit.export'))throw Error('当前账号没有导出权限');
          const time=new Date().toISOString();
          downloadCsv('地址池操作审计.csv',[[...auditColumns,'操作端','租户','导出账号','导出时间（UTC）'],...auditResults().map(r=>[...auditValues(r),r.surface,r.businessTenantId,v.login,time])]);
        },'确认导出');return;
      }
      if(action==='audit-reset'){auditFilters={};auditPage=1;}
      else if(action==='audit-prev')auditPage=Math.max(1,auditPage-1);
      else if(action==='audit-next')auditPage++;
      render();return;
    }
    if(platformPage && b.dataset.menuScope){
      menuScope=b.dataset.menuScope;render();
      root.querySelector('[data-menu-scope="'+menuScope+'"]')?.focus();
      return;
    }
    if(platformPage && b.dataset.action==='edit-pool'){
      const row=api.bindings(token).find(r=>r.id===b.dataset.id);
      if(!row){render();return;}
      const ipPolicy=api.tenantIpPolicy(token,row.id);
      modal('编辑地址池租户',field('汇盛租户',input('business',row.name+' · '+row.boundTenant,'readonly'))+
        field('地址池后台登录域名',input('domain',row.domain))+
        '<fieldset class="binding-fields tenant-login-security"><legend>登录与安全</legend>'+
        '<div class="admin-login-field"><label for="poolAdminLogin">初始管理员账号</label><div class="ip-rule-row">'+
        input('admin',row.admin,'id="poolAdminLogin" readonly autocomplete="off"')+button('modify-admin','修改')+'</div></div>'+
        '<div class="security-setting"><div><strong>登录密码</strong><small>重置后显示一次新密码，由运营人员线下交付。</small></div>'+
        button('reset-admin-password','重置密码')+'</div>'+
        '<div class="security-setting"><div><strong>2FA 验证器</strong><span class="badge">'+(row.mfaBound?'已绑定':'未绑定')+'</span>'+
        '<small>管理员在租户登录时绑定验证器。</small></div>'+
        '<button type="button" data-action="reset-admin-factor"'+(row.mfaBound?'':' disabled')+'>重置 2FA 绑定</button></div>'+
        tenantIpFields(ipPolicy)+'</fieldset>'+operatorField(),
        data=>api.updateTenantSettings(token,row.id,{
          domain:data.get('domain'),ipPolicy:tenantIpValues(data),admin:adminInput.readOnly?undefined:data.get('admin')
        },{domain:row.domain,ipPolicy,admin:row.admin},data.get('operatorCode')),'保存');
      const adminInput=dialog.querySelector('[name=admin]');
      const modify=dialog.querySelector('[data-action="modify-admin"]');
      modify.onclick=()=>{
        adminInput.readOnly=!adminInput.readOnly;
        modify.textContent=adminInput.readOnly?'修改':'撤销修改';
        if(adminInput.readOnly){adminInput.value=row.admin;modify.focus();}
        else{adminInput.focus();adminInput.select();}
      };
      dialog.querySelector('[data-action="reset-admin-password"]').onclick=()=>{
        modal('重置初始管理员密码','<p>确认重置 '+esc(row.admin)+' 的密码？原密码将立即失效，已绑定的验证器继续有效。</p>'+operatorField(),
          data=>api.resetAdminPassword(token,row.id,data.get('operatorCode')),'确认重置');
      };
      dialog.querySelector('[data-action="reset-admin-factor"]').onclick=()=>{
        modal('重置 2FA 绑定','<p>确认重置 '+esc(row.admin)+' 的验证器？现有登录会话将失效。管理员下次使用原密码登录时，须重新绑定验证器。</p>'+operatorField(),
          data=>api.resetAdminFactor(token,row.id,row.factorVersion,data.get('operatorCode')),'确认重置绑定');
      };
      return;
    }
    if(platformPage && b.dataset.action==='create-pool'){
      const choices=api.businessTenants(token);
      const business='<select name="business" required><option value="">请选择汇盛租户</option>'+choices.map(t=>
        '<option value="'+esc(t.id)+'"'+(t.bound?' disabled':'')+'>'+esc(t.name+' · '+t.id+(t.bound?'（已绑定）':''))+'</option>').join('')+'</select>';
      modal('创建并绑定地址池租户',
        '<fieldset class="binding-fields"><legend>汇盛租户映射</legend>'+field('汇盛租户',business)+
        '<small>租户编号与名称沿用所选汇盛租户资料。</small>'+
        field('地址池后台登录域名',input('domain','','placeholder="pool-002.example.com"'))+
          field('初始管理员账号',input('admin','','readonly placeholder="选择汇盛租户后自动生成"'))+
          '<small>创建后显示一次初始密码，请保存管理员资料并确认已读。</small></fieldset>'+tenantIpFields({rules:[]})+operatorField(),
        data=>api.configureTenant(token,data.get('business'),{domain:data.get('domain'),ipPolicy:tenantIpValues(data),operatorCode:data.get('operatorCode')}));
      const form=dialog.querySelector('form');
      form.querySelector('.primary').disabled=!choices.some(t=>!t.bound);
      form.elements.business.onchange=()=>{
        const code=form.elements.business.value;
        form.elements.admin.value=code?'addr_'+code.slice(7).toLowerCase():'';
      };
      return;
    }
    if(b.dataset.action==='toggle-system'){
      systemMenuOpen=!systemMenuOpen;
      b.setAttribute('aria-expanded',String(systemMenuOpen));
      root.querySelector('#systemNavItems').hidden=!systemMenuOpen;
      return;
    }
    if(b.dataset.page){page=b.dataset.page;query='';network='';owner='';render();return;}
    if(b.dataset.action==='logout'){if(platformPage)sessionStorage.setItem('hs.address.platform.login','required');loginScreen();return;}
    if(['add','edit'].includes(b.dataset.action))addressForm(b.dataset.id);
    if(b.dataset.action==='export'){
      v=api.view(token);
      if(page!=='wallets'||!owners().some(biz=>allowed(biz+'.export')))return;
      const rows=[['地址归属','名称','币种','公链网络','收款地址','池配置','状态'],...filteredAddresses().filter(a=>allowed(a.biz+'.export')).map(a=>[api.titles[a.biz],a.name,a.currency,a.network,a.address,allocation(a),a.enabled===false?'停用':'启用'])];
      downloadCsv(tenant+'-'+page+'-地址.csv',rows);
    }
    if(b.dataset.action==='review-detail' || b.dataset.action==='review')reviewForm(b.dataset.id,b.dataset.action==='review');
    if(['search','reset'].includes(b.dataset.action)){const search=b.dataset.action==='search';if(!search)owner='';query=search?root.querySelector('#query').value.trim():'';network=search?root.querySelector('#network').value:'';render();}
    const assignable=v.roles.filter(r=>r.name!=='管理员').map(r=>r.name);
    if(b.dataset.action==='account')modal(platformPage?'新增平台账号':'新增地址后台账号',field('登录账号',input('login','','maxlength="32"'))+field('角色',select('role',assignable)),data=>api.addAccount(token,data.get('login').trim(),data.get('role')),'创建账号');
    if(b.dataset.action==='edit-account'){
      const account=v.accounts.find(a=>a.login===b.dataset.id);
      const fixedRole=account.role==='管理员';
      const roleControl=select('role',fixedRole?[account.role]:assignable);
      modal('编辑账号',field('登录账号',input('login',account.login,'readonly'))+
        field('账号名称','<input name="displayName" maxlength="32" value="'+esc(account.displayName)+'">')+
        field('角色',roleControl),data=>api.updateAccount(token,account.login,{displayName:data.get('displayName'),role:fixedRole?account.role:data.get('role')}),'保存');
      const roleSelect=dialog.querySelector('select[name=role]');
      roleSelect.value=account.role;
      roleSelect.disabled=fixedRole;
    }
    if(b.dataset.action==='delete-account'){
      const login=b.dataset.id;
      modal('删除账号','<p>确认删除 <strong>'+esc(login)+'</strong>？该账号将失去地址后台访问权限，历史操作记录会保留。</p>',
        ()=>api.deleteAccount(token,login),'确认删除');
    }
    if(['new-role','edit-role','view-role'].includes(b.dataset.action)){
      const role=v.roles.find(r=>r.name===b.dataset.id);
      const readonly=b.dataset.action==='view-role';
      const check=(key,label,disabled)=>'<label class="grant"><input type="checkbox" name="grant" value="'+esc(key)+'" '+
        (role?.grants.includes(key)?'checked ':'')+(disabled?'disabled':'')+'>'+esc(label)+'</label>';
      const matrix=v.menus.filter(m=>readonly || !m.adminOnly).map(m=>'<div class="grant-row">'+check(m.id,Object.hasOwn(api.titles,m.id)?v.walletMenu.label+' · '+api.titles[m.id]:m.label,readonly)+
        '<div class="grant-buttons">'+Object.entries(m.buttons).map(([key,label])=>check(m.id+'.'+key,label,readonly || !role?.grants.includes(m.id))).join('')+'</div></div>').join('');
      modal(readonly?'查看权限':role?'编辑角色':'新增角色',field('角色名称',input('name',role?.name,'maxlength="32" '+(role?'readonly':'')))+
        '<fieldset class="grants"><legend>页面与按钮权限</legend><div class="grant-row grant-head"><b>可访问页面</b><b>可用按钮</b></div>'+matrix+'</fieldset>',
        readonly?null:data=>api.saveRole(token,data.get('name'),{grants:data.getAll('grant')},!!role),'保存');
      dialog.querySelectorAll('.grant-row > label input').forEach(box=>box.onchange=()=>{
        box.closest('.grant-row').querySelectorAll('.grant-buttons input').forEach(child=>{
          child.disabled=!box.checked;if(!box.checked)child.checked=false;
        });
      });
    }
    if(b.dataset.action==='delete-role'){
      const role=v.roles.find(r=>r.name===b.dataset.id);
      if(role.members)modal('角色使用中','<p>请先为使用「'+esc(role.name)+'」的 '+role.members+' 个账号分配其他角色，再删除。</p>');
      else modal('删除角色','<p>确认删除「'+esc(role.name)+'」？</p>',()=>api.deleteRole(token,role.name),'确认删除');
    }
    if(b.dataset.action==='edit-menu'){
      const m=settingsMenu().find(item=>item.id===b.dataset.id);
      modal(platformPage?(menuScope==='current'?'编辑平台菜单':'编辑租户菜单默认配置'):'编辑菜单',field('页面标识',input('key',m.id,'readonly'))+field('菜单名称',input('label',m.label,'maxlength="32"'))+
        field('导航排序',input('order',m.order,'type="number" min="0" max="999"')),
        data=>api.saveMenu(token,m.id,data.get('label'),Number(data.get('order')),menuScope),'保存');
    }
    if(b.dataset.action==='edit-ip-rule'){
      const current=b.dataset.id;
      modal('编辑白名单规则',field('IPv4 地址或 CIDR 网段',input('rule',current)),
        data=>api.changeIpRule(token,current,data.get('rule')),'保存');
    }
    if(b.dataset.action==='delete-ip-rule'){
      const current=b.dataset.id;
      modal('删除白名单规则','<p>确认删除 <code>'+esc(current)+'</code>？</p>',
        ()=>api.changeIpRule(token,current,null),'确认删除');
    }
    if(b.dataset.action==='ip-settings'){
      const originalPolicy = v.ipPolicy;
      if(!platformPage){
        modal('编辑登录 IP 白名单',tenantIpFields(originalPolicy),data=>api.saveIpPolicy(token,true,tenantIpValues(data).rules,originalPolicy),'保存');
        return;
      }
      modal('编辑登录 IP 白名单',field('白名单状态',select('enabled',['未启用','已启用']))+
        field('允许的 IPv4 地址或 CIDR 网段（每行一条）','<textarea name="rules" rows="5" placeholder="203.0.113.24">'+esc(v.ipPolicy.rules.join('\n'))+'</textarea>')+
        '<p class="muted">当前来源 IP（演示） '+esc(v.ipPolicy.sourceIp)+'。启用后，'+(platformPage?'地址池平台':'本租户地址后台')+'的所有账号共用此规则。</p>',
        data=>api.saveIpPolicy(token,data.get('enabled')==='已启用',data.get('rules').split(/\r?\n/),originalPolicy),'保存');
      dialog.querySelector('[name=enabled]').value=v.ipPolicy.enabled?'已启用':'未启用';
    }
  };
  window.top.addEventListener('storage',e=>{
    if(platformPage){
      if(token && (e.key===null || e.key==='huisheng.address.platform.v1' || e.key.startsWith('huisheng.address.portal.v1.'))){
        try{api.view(token);}catch(err){loginScreen(err.message);return;}
        if(!dialog.open)render();
      }
      return;
    }
    if(token && e.key==='huisheng.address.platform.v1'){if(!dialog.open)render();return;}
    if(token && (e.key===null||e.key==='huisheng.address.portal.v1.'+tenant||e.key==='huisheng.beauty.authorization.v1')){
      dialog.close();render();
    }
  });
  if(platformPage && !sessionStorage.getItem('hs.address.platform.login')){
    try{token=api.openPlatformPreview();render();}catch(err){loginScreen(err.message);}
  }else loginScreen();
})();
