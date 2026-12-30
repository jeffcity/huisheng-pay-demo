const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox', '--allow-file-access-from-files'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 1124, height: 968 });
    const url = require('node:url').pathToFileURL(require('node:path').resolve(process.argv[2] || 'dist/index.html')).href;
    await page.goto(url + '#tenant');
    const shell = await (await page.waitForSelector('#surface-panel > iframe')).contentFrame();
    await shell.waitForSelector('.arco-menu-item');
    await shell.evaluate(() => [...document.querySelectorAll('.arco-menu-item')].find(item => item.textContent.trim() === '商户管理').click());
    let frame = await (await shell.waitForSelector('iframe')).contentFrame();
    await frame.waitForSelector('[data-detail="MCH-1188"]');
    assert.equal(await frame.$('#merchantType'),null,'商户列表不再按弃置类型筛选');
    assert.deepEqual(await frame.$$eval('#merchantListTable thead th', els=>els.map(el=>el.textContent.trim())),['','商户','今日跑量','状态','业务资金','创建时间','操作']);
    assert.equal(await frame.$$eval('#merchantRows tr', els=>els.every(row=>row.cells.length===7)),true,'所有商户行与表头对齐');
    const securityTab = () => frame.waitForSelector("#loginWhitelistInput",{visible:true});
    const merchantPages = {main:'商户管理', collect:'代收商户管理', payout:'代付商户管理'};
    const merchantPage = async (mode = 'main') => {
      const label = merchantPages[mode], title = `汇盛支付租户端 · ${label}`;
      if (await shell.$eval('iframe', el => el.title) !== title) {
        await shell.evaluate(label => [...document.querySelectorAll('.arco-menu-item')].find(el => el.textContent.trim() === label).click(), label);
        frame = await (await shell.waitForSelector(`iframe[title="${title}"]`)).contentFrame();
      }
      await frame.waitForSelector(mode === 'main' ? '#merchantRows' : `[data-business-page="${mode}"]`);
    };
    const openMerchant = async id => {await merchantPage(); await frame.click(`[data-detail="${id}"]`);};
    const openTab = async tab => {
      const id = await frame.$eval('#modal', el => el.dataset.merchantId);
      if (tab === '代收配置' || tab === '代付配置') {
        const mode = tab === '代收配置' ? 'collect' : 'payout';
        await merchantPage(mode);
        if(await frame.$('#modalClose')) await frame.click('#modalClose');
        await frame.click(`[data-business-merchant-open="${id}"][data-business-target="integration"]`);
      } else {
        await merchantPage();
        if (!await frame.$(`[data-tab="${tab}"]`)) await frame.click(`[data-detail="${id}"]`);
        await frame.click(`[data-tab="${tab}"]`);
      }
    };

    assert.equal(await frame.$('#businessView'), null);
    assert.equal(await frame.$$eval('#merchantRows tr', rows => rows.length), 5);
    await frame.type('#keyword', '东盛');
    assert.equal(await frame.$$eval('#merchantRows tr', rows => rows.length), 1);
    await frame.$eval('#keyword', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await frame.$$eval('#merchantRows tr', rows => rows.length), 5);
    await openMerchant('MCH-1188');
    // 详情卡片不能被 flex 压缩后由 overflow:hidden 静默裁切。
    for (const [width, height] of [[1440, 900], [1124, 968], [1024, 768], [768, 800], [1124, 550]]) {
      await page.setViewport({ width, height });
      const clipped = await frame.$$eval('.modal-body > .sub-panel', panels => panels
        .filter(el => el.scrollHeight > el.clientHeight + 2)
        .map(el => ({ title: el.querySelector('h3')?.textContent, height: el.clientHeight, content: el.scrollHeight })));
      assert.deepEqual(clipped, [], `详情卡片内容裁切 at ${width}x${height}`);
      assert.equal(await frame.$eval('.modal-tabs', el => el.clientHeight > 0 && (innerWidth > 640 ? el.getBoundingClientRect().right <= document.querySelector("#modal .modal-body").getBoundingClientRect().left+1 : el.getBoundingClientRect().bottom <= document.querySelector("#modal .modal-body").getBoundingClientRect().top+1)), true, '详情页签宽屏居左、窄屏置顶');
      assert.equal(await frame.$eval('.modal-body', el => {
        el.scrollTop = el.scrollHeight;
        const last = el.lastElementChild.getBoundingClientRect();
        const body = el.getBoundingClientRect();
        return last.bottom <= body.bottom + 1;
      }), true, '必须能滚动到最后一张卡片底部');
    }
    await page.setViewport({ width: 1124, height: 968 });
    console.log('MERCHANT_LAYOUT_PASS 详情卡片完整、页签不压缩、不同高度下可滚动到底部');
    await openTab('管理员安全');
    assert.doesNotMatch(await frame.$eval('.merchant-admin-security', el => el.textContent), /在线会话/);
    for (const width of [1124, 768, 375]) {
      await page.setViewport({ width, height: 968 });
      assert.equal(await frame.$eval('.merchant-admin-security', el => el.scrollWidth <= el.clientWidth), true, `admin security overflow at ${width}`);
      const adminButtons = await frame.$$eval('.admin-security-row > button', els => els.map(el => ({ height: el.offsetHeight })));
      assert(adminButtons.every(el => el.height >= 44), JSON.stringify({width, adminButtons}));
      const fields = await frame.$$eval('.admin-security-fields input', els => els.map(el => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y}; }));
      if (width === 1124) assert(Math.abs(fields[0].y-fields[1].y)<1, '宽容器验证字段并排');
      if (width === 375) assert(fields[1].y>fields[0].y, '窄容器验证字段纵向');
    }
    await page.setViewport({ width: 1124, height: 968 });
    await frame.click('[data-admin-reset="password"]');
    assert.match(await frame.$eval('#modalError', el => el.textContent), /密码错误/);
    assert.equal(await frame.$('#adminResetConfirm'), null, '验证失败不进入重置确认');
    await openTab('商户资料');
    console.log('MERCHANT_ADMIN_LAYOUT_PASS 移除会话展示、状态与重置就近、宽窄容器及验证拦截');

    assert.equal(await frame.$('[data-tab="业务权限"]'), null, '不再有独立业务权限页签');
    assert.equal(await frame.$('[data-capability-toggle]'), null, '概览不重复展示业务能力');
    assert.equal(await frame.$eval('.modal-body h3', el => el.textContent), '基础资料', '概览直接显示基础资料');
    await openTab('业务能力');
    assert.equal(await frame.$eval('[data-tab="业务能力"]', el => el.getAttribute('aria-selected')), 'true');
    await openTab('代收配置');
    assert.equal(await frame.$eval('#access-collect-order', el => el.textContent.endsWith('/collect/create')), true);
    await openTab('代付配置');
    assert.equal(await frame.$eval('#access-payout-order', el => el.textContent.endsWith('/payout/create')), true);
    for (const [mode, tab] of [['collect', '代收配置'], ['payout', '代付配置']]) {
      await openTab(tab);
    await frame.evaluate(() => {
      window.integrationCopyResults = [];
      window.integrationClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.integrationCopyResults.push(text); } } });
    });

      await frame.click(`[data-integration-copy="${mode}"]`);
      const summary = await frame.evaluate(() => window.integrationCopyResults.at(-1));
      assert.match(summary, /商户名称：东盛电商\n商户号：MCH-1188/);
      assert(summary.includes(`https://gateway.huisheng.example/${mode}/create`));
      assert(!summary.includes(`/${mode === 'collect' ? 'payout' : 'collect'}/create`), '复制资料不得混入另一方向接口');
      assert(summary.includes(await frame.$eval(`#access-${mode}-key`, el => el.textContent)));
      await frame.click(`[data-copy-label="商户号"]`);
      assert.equal(await frame.evaluate(() => window.integrationCopyResults.at(-1)), 'MCH-1188');
      for (const width of [1124, 375]) {
        await page.setViewport({width, height: 968});
        assert.equal(await frame.$eval('.merchant-integration-panel', el => el.scrollWidth <= el.clientWidth), true, `对接信息复制按钮不溢出 ${width}: ${await frame.$eval(".merchant-integration-panel", el => JSON.stringify({width:el.clientWidth, scroll:el.scrollWidth, overflow:[...el.querySelectorAll("*")].filter(n => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(n => ({tag:n.tagName,cls:n.className,w:n.getBoundingClientRect().width,text:n.textContent.slice(0,30)}))}))}`);
      }
      await page.setViewport({width:1124, height:968});
    await frame.evaluate(() => {
      if(window.integrationClipboardDescriptor) Object.defineProperty(navigator, 'clipboard', window.integrationClipboardDescriptor);
      else delete navigator.clipboard;
      delete window.integrationCopyResults; delete window.integrationClipboardDescriptor;
    });
    }
    console.log('MERCHANT_INTEGRATION_COPY_PASS 两业务整组及单项复制、当前密钥、方向隔离和窄屏布局');
    await openTab('安全配置');
    for (const width of [1124, 768, 375]) {
      await page.setViewport({width, height: 968});
      assert.equal(await frame.$eval('.merchant-security-settings', el => el.scrollWidth <= el.clientWidth), true, `security overflow at ${width}`);
      const layout = await frame.$eval('.merchant-security-row', el => ({ row: el.offsetHeight, fields: el.querySelector('.merchant-security-fields').offsetWidth }));
      if(width === 1124) { assert(layout.row < 380, '访问设置完整呈现'); assert(layout.fields <= 560, '单项设置限制宽度'); }
    }
    await page.setViewport({width: 1124, height: 968});
    assert.deepEqual(await frame.$$eval('[data-security-tab]', els=>els.map(el=>el.textContent.trim())), []);
    for(const selector of ['#security-tab-callbacks','#security-tab-key','#accessCallback-shared','#resetMerchantApiKey'])assert.equal(await frame.$(selector),null,'安全配置不再提供回调或密钥入口');
    await securityTab();
    await frame.$eval('#loginWhitelistInput', el => { el.value = '9.9.9.9'; });
    await openTab('业务能力'); await openTab('安全配置');
    assert.equal(await frame.$eval('#merchantEditPanel2', el => el.hidden), false);
    assert.equal(await frame.$eval('#loginWhitelistInput', el => el.value), '9.9.9.9', '单项访问控制键盘操作保留草稿');
    await frame.$eval('#loginWhitelistInput', el => { el.value = ''; });
    for (const [id, group] of [['loginWhitelistInput', 'access']]) {
      await securityTab(group);
      const editor = `[data-ip-editor="${id}"]`;
      const before = await frame.$$eval(`${editor} input`, els => els.map(el => el.value));
      await frame.click(`${editor} [data-ip-add]`);
      assert.equal(await frame.$$eval(`${editor} input`, els => els.length), before.length + 1);
      assert.equal(await frame.$eval(`${editor} .access-whitelist-row:last-child input`, el => el === document.activeElement), true, `${id}增加后聚焦新行`);
      await frame.click(`${editor} .access-whitelist-row:last-child [data-ip-remove]`);
      assert.deepEqual(await frame.$$eval(`${editor} input`, els => els.map(el => el.value)), before, `${id}删除仅影响本组`);
    }
    await securityTab('access');
    assert.equal(await frame.$('#access-collect-order'), null);
    assert.equal(await frame.$('#access-payout-order'), null);
    assert.equal(await frame.$('#accessWhitelistList, #moreEditApiIp'), null, '商户详情不提供下单IP设置');
    assert.equal(await frame.$$eval('#accessCallback-shared', els => els.length), 0);
    const originalCallbacks=await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188');return [m.callback,m.collectConfig.callbackIp,m.payoutConfig.callbackIp];});
    const values = () => frame.evaluate(() => {const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188');return (m.payoutConfig.orderIp ?? '').split(/[,\n]+/).map(v=>v.trim()).filter(Boolean);});
    const openOrderWhitelist = async (mode, id='MCH-1188') => {await merchantPage(mode);if(await frame.$('#modalClose'))await frame.click('#modalClose');await frame.click(`[data-business-merchant-open="${id}"][data-business-target="whitelist"]`);};
    const uiValues = () => frame.$$eval('[data-whitelist-entry]', els => els.map(el=>el.value));
    const payoutIpStatus = () => frame.$eval('[data-business-merchant-row="MCH-1188"]', row => row.querySelector('.payout-ip-state').textContent.replace(/\s/g,''));
    const set = (selector, value) => frame.$eval(selector, (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
    const save = () => frame.click('[data-access-save="whitelist"]');
    const verifyPayoutIp = async (code='123456') => { await set('#payoutWhitelistMfa',code); await save(); };
    const error = () => frame.$eval('#modalError', el => el.textContent);
    assert.deepEqual(await values(), ['45.61.20.41']);
    assert.equal(await frame.$eval('#loginWhitelistInput', el => el.value), '', '登录白名单不沿用API白名单');
    await set('#loginWhitelistInput', '999.1.1.1');
    await securityTab('access');
    await frame.click('#saveLoginWhitelist');
    assert.match(await frame.$eval('#loginWhitelistError', el => el.textContent), /有效/);
    await set('#loginWhitelistInput', '8.8.8.8, 8.8.8.8');
    await securityTab('access');
    await frame.click('#saveLoginWhitelist');
    assert.match(await frame.$eval('#loginWhitelistError', el => el.textContent), /重复/);
    assert.equal(await frame.$('#loginWhitelist2fa'), null, '主表单不显示验证码');
    await set('#loginWhitelistInput', '9.9.9.9');
    await securityTab('access');
    await frame.click('#saveLoginWhitelist');
    await set('#loginWhitelist2fa', '000000');
    await frame.click('#loginWhitelistConfirm');
    assert.match(await error(), /2FA/);
    assert.equal(await frame.$eval('#loginWhitelist2fa', el => el.value), '');
    await frame.click('#loginWhitelistCancel');
    assert.equal(await frame.$eval('#loginWhitelistInput', el => el.value), '', '取消不保存登录白名单');
    await set('#loginWhitelistInput', '9.9.9.9');
    await securityTab('access');
    await frame.click('#saveLoginWhitelist');
    await set('#loginWhitelist2fa', '123456');
    await frame.click('#loginWhitelistConfirm');
    assert.equal(await frame.$eval('#loginWhitelistInput', el => el.value), '9.9.9.9');
    assert.deepEqual(await values(), ['45.61.20.41'], '保存登录白名单不改API白名单');
    for (const mode of ['payout']) {
      await openOrderWhitelist(mode);
      assert.match(await frame.$eval('label[for="payoutWhitelistMfa"]', el=>el.textContent),/当前操作人 MFA.*Google 2FA/);
      assert.equal(await frame.$eval('#payoutWhitelistMfa',el=>el.required && !!el.offsetWidth),true);
      await save(); assert.match(await error(),/没有变化/);
      assert.equal(await frame.$('#loginWhitelistInput'),null,'业务页不重复设置后台登录IP');
      assert.equal(await frame.$eval('.merchant-security-row h3',el=>el.textContent),`${mode==='collect'?'代收':'代付'}下单 IP 白名单`);
      assert.deepEqual(await uiValues(),['45.61.20.41']);
      assert.match(await payoutIpStatus(), /已配置（1）/);
      await frame.click('#addAccessWhitelist');await frame.click('#addAccessWhitelist');
      await set('#accessWhitelist-1','999.1.1.1');await save();assert.match(await error(),/有效/);
      await set('#accessWhitelist-1','8.8.8.8/0');await save();assert.match(await error(),/覆盖全部 IP/);
      await set('#accessWhitelist-1','45.61.20.41');await save();assert.match(await error(),/重复/);
      await set('#accessWhitelist-1','8.8.8.8');await set('#accessWhitelist-2','1.1.1.0/24');await save();
      assert.match(await error(),/请输入.*Google 2FA/);
      assert.equal(await frame.$('#accessChangeConfirm'),null);
      assert.deepEqual(await values(),['45.61.20.41']);
      await verifyPayoutIp();
      assert.equal(await frame.$('#modal [autocomplete="one-time-code"]'),null,'核对时不重复验证');
      assert.match(await frame.$eval('#modal', el=>el.textContent),/MFA 验证已通过/);
      await frame.click('#accessChangeCancel');assert.deepEqual(await uiValues(),['45.61.20.41'],'取消不保存');
      await frame.click('#addAccessWhitelist');await frame.click('#addAccessWhitelist');
      await set('#accessWhitelist-1','8.8.8.8');await set('#accessWhitelist-2','1.1.1.0/24');await verifyPayoutIp();
      await frame.click('#accessChangeConfirm');await frame.waitForSelector('#backToAccess');await frame.click('#backToAccess');
      assert.deepEqual(await uiValues(),['45.61.20.41','8.8.8.8','1.1.1.0/24']);
      assert.match(await payoutIpStatus(), /已配置（3）/);
      for(const width of [1124,768,375]) {await page.setViewport({width,height:968});assert.equal(await frame.$eval('#accessWhitelistList',el=>el.scrollWidth<=el.clientWidth),true,`${mode} IP窄屏无溢出`);}
      await page.setViewport({width:1124,height:968});
      for(let i=0;i<3;i++)await frame.click('[data-ip-remove]');
      assert.deepEqual(await uiValues(),['']);
      await verifyPayoutIp('000000');
      assert.match(await error(), /2FA/);
      assert.equal(await frame.$eval('#payoutWhitelistMfa',el=>el.value),'');
      assert.deepEqual(await uiValues(),[''],'保留编辑草稿');
      assert.deepEqual(await values(), ['45.61.20.41','8.8.8.8','1.1.1.0/24'], '验证失败保留现有名单');
      await verifyPayoutIp();
      const clearPrompt = await frame.$eval('#modal', el => el.textContent);
      assert.match(clearPrompt, /清空后.*无法.*API.*代付/);
      assert.doesNotMatch(clearPrompt, /不限制/);
      await frame.click('#accessChangeConfirm');
      await frame.waitForSelector('#backToAccess'); await frame.click('#backToAccess');
      assert.match(await payoutIpStatus(), /未配置.*禁止(?:代付)?API下单/);
      assert.deepEqual(await uiValues(),[''],'清空后不回退到旧共享白名单');
      await openOrderWhitelist(mode);assert.deepEqual(await uiValues(),[''],'重开保留清空');
      const opposite=await frame.evaluate(mode=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188'),c=mode==='collect'?m.payoutConfig:m.collectConfig;return c.orderIp??m.whitelist;},mode);
      assert.equal(opposite,'45.61.20.41','代收旧数据不变');
      await set('#accessWhitelist-0','45.61.20.41, 8.8.8.8, 1.1.1.0/24');await verifyPayoutIp();await frame.click('#accessChangeConfirm');await frame.waitForSelector('#backToAccess');await frame.click('#backToAccess');
    }
    await openMerchant('MCH-1188');await openTab('安全配置');await securityTab('access');
    assert.equal(await frame.$eval('#loginWhitelistInput',el=>el.value),'9.9.9.9','代付保存不改后台登录IP');
    await set('#loginWhitelistInput', '');
    await securityTab('access');
    await frame.click('#saveLoginWhitelist');
    await frame.click('#loginWhitelistConfirm');
    assert.match(await error(), /2FA/);
    await set('#loginWhitelist2fa', '123456');
    assert.match(await frame.$eval('#modal', el => el.textContent), /不限制商户后台登录 IP/);
    await frame.click('#loginWhitelistConfirm');
    assert.equal(await frame.$eval('#loginWhitelistInput', el => el.value), '');
    assert.deepEqual(await values(), ['45.61.20.41', '8.8.8.8', '1.1.1.0/24']);
    console.log('MERCHANT_COMMON_WHITELISTS_PASS 登录/API独立、格式/重复/MFA、确认取消、清空及回显');
    await openTab('代收配置');
    const currentKey=await frame.$eval('#access-collect-key', el=>el.textContent);
    assert.match(currentKey,/^demo_[a-f0-9]{32}$/);
    for (const selector of ['#access-collect-order', '#access-collect-query', '#access-collect-doc', '#access-collect-key']) {
      for (const width of [1124,768,375]) {
        await page.setViewport({width,height:968});
        assert.equal(await frame.$eval(selector,el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),true,'保留业务页对接资料完整显示');
      }
    }
    await page.setViewport({width:1124,height:968});
    await openTab('代付配置');
    assert.equal(await frame.$eval('#access-payout-key',el=>el.textContent),currentKey,'既有业务对接密钥仍一致');
    await openOrderWhitelist('payout');await frame.click('[aria-label="删除允许请求的 IP 2"]');await verifyPayoutIp();await frame.click('#accessChangeConfirm');await frame.waitForSelector('#backToAccess');await frame.click('#backToAccess');
    assert.deepEqual(await uiValues(),['45.61.20.41','1.1.1.0/24']);
    assert.deepEqual(await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188');return [m.callback,m.collectConfig.callbackIp,m.payoutConfig.callbackIp];}),originalCallbacks,'登录/API名单保存不覆盖已有回调资料');
    await openMerchant('MCH-1188');await openTab('安全配置');
    assert.equal(await frame.$('#security-tab-callbacks'),null);assert.equal(await frame.$('#security-tab-key'),null);assert(await frame.$('#loginWhitelistInput'));
    console.log('MERCHANT_SECURITY_SCOPE_PASS 仅保留登录访问控制、名单隔离保存、业务对接与既有密钥保留');
    await frame.click('#modalClose');
    assert.equal(await frame.$('[data-wallet-detail]'),null,'列表不提供业务资金快捷入口');
    await openMerchant('MCH-1188');
    await openTab('业务能力');
    assert.equal(await frame.$eval('[data-tab="业务能力"]',el=>el.getAttribute('aria-selected')),'true');
    assert.equal(await frame.$$eval('#modal [data-fund-help]', els=>els.length),8);
    assert.doesNotMatch(await frame.$eval('#modal .merchant-business-funds',el=>el.textContent),/已开通|未开通/);
    assert.equal(await frame.$('#modal [data-wallet-adjust]'),null);
    assert.match(await frame.$eval('[data-fund-field="collect-prepaid"]',el=>el.textContent),/1,498,400.00/);
    assert.match(await frame.$eval('[data-fund-field="payout-balance"]',el=>el.textContent),/50,400.00/);
    assert.doesNotMatch(await frame.$eval('#modal',el=>el.textContent),/待同步/);
    assert.equal(await frame.$$eval('#modal [data-fund-currency]',els=>els.length),5);
    for (const currency of ['CNY','USDT','TRX']) {
      const values=await frame.$$eval(`[data-fund-currency="payout-${currency}"] td:not(:first-child)`,els=>els.map(el=>Number(el.textContent.replaceAll(',',''))));
      assert.equal(values.length,5);
      const [paid,total,remaining,frozen,available]=values;
      assert.equal(total-paid,remaining);
      assert.equal(remaining-frozen,available);
    }
    assert.match(await frame.$eval('[data-fund-currency="collect-USDT"]',el=>el.textContent),/21,000.00/);
    await frame.hover('[data-fund-business="payout"] thead [aria-label="代付剩余预付说明"]');
    assert.match(await frame.$eval('#merchantFundTooltip',el=>el.textContent),/包含处理中的冻结额度[\s\S]*代付商户管理/);
    await frame.focus('[data-fund-business="collect"] thead [aria-label="代收剩余预付说明"]');
    assert.match(await frame.$eval('#merchantFundTooltip',el=>el.textContent),/我们先付给商户的钱[\s\S]*代收商户管理/);
    await page.keyboard.press('Escape');
    assert.equal(await frame.$eval('#merchantFundTooltip',el=>el.hidden),true);
    assert.equal(await frame.$eval('#modal',el=>el.classList.contains('open')),true,'Escape先关闭说明，保留弹窗');
    for (const width of [966,375]) {
      await page.setViewport({width,height:960});
      assert.equal(await frame.$eval('#modal',el=>el.scrollWidth<=el.clientWidth+1),true,'资金弹窗窄屏不溢出');
    }
    await page.setViewport({width:1124,height:968});
    await frame.click('#modalClose');
    await openMerchant('MCH-1188');
    await openTab('业务能力');
    assert.equal(await frame.$eval('[data-tab="业务能力"]',el=>el.getAttribute('aria-selected')),'true');
    assert.equal(await frame.$$eval('#modal [data-fund-help]',els=>els.length),8);
    assert.equal(await frame.$$eval('[data-funding-history-merchant]',els=>els.length),0);
    console.log('MERCHANT_BUSINESS_FUNDS_PASS 业务分区、字段同值、悬停及聚焦说明、窄屏布局');
    await openTab('安全配置');
    assert(await frame.$('#loginWhitelistInput'));
    assert.equal(await frame.$('#merchantCollectCallbackIp'),null);assert.equal(await frame.$('#merchantPayoutCallbackIp'),null);
    await openTab('代付配置');
    await frame.click('#modalClose');
    await frame.click('[data-business-merchant-open="MCH-1188"][data-business-target="rates"]');
    assert.equal(await frame.$('[data-payout-tab]'), null, '费率独立窗口没有额外页签');
    assert.equal(await frame.$('.merchant-bound-channels'), null, '移除重复绑定通道展示');
    assert.equal(await frame.$('[data-merchant-payout-rates]'), null);
    assert.equal(await frame.$$eval('.merchant-rate-product', els => els.length), 2, '列出当前商户全部绑定产品');
    assert.equal(await frame.$eval('#merchantRate-1', el => el.value), '0.002');
    const rateError = () => frame.$eval('#merchantRateError', el => el.textContent);
    await set('#merchantRate-0', '-1');
    await frame.click('#merchantRateSave');
    assert.match(await rateError(), /0至1/);
    await set('#merchantRate-0', '0.0025');
    await set('#merchantDaily-0', '1000000.00');
    await set('#merchantFee-0', '3.25');
    await set('#merchantFee-1', '1.75');
    await set('#merchantRateReason', '设置当前商户费率');
    await frame.click('#merchantRateSave');
    await set('#merchantRate2fa', '000000');
    await frame.click('#merchantRateConfirm');
    assert.match(await error(), /2FA/);
    await frame.click('#merchantRateBack');
    assert.equal(await frame.$eval('#merchantRate-0', el => el.value), '0.0025');
    await frame.click('#merchantRateSave');
    await set('#merchantRate2fa', '123456');
    await frame.click('#merchantRateConfirm');
    assert.equal(await frame.$eval('#merchantRate-0', el => el.value), '0.0025');
    assert.equal(await frame.$eval('#merchantFee-0', el => el.value), '3.25');
    assert.equal(await frame.$eval('#merchantFee-1', el => el.value), '1.75');
    console.log('MERCHANT_PAYOUT_RATES_PASS 独立费率窗口、无额外页签、校验/确认/MFA/返回修改和保存回显');
    await openTab('商户资料');
    assert.equal(await frame.$('[data-capability-toggle]'), null);
    await frame.click('#modalClose');
    await merchantPage();
    assert.equal(await frame.$('[data-list-capability]'), null, '商户管理不再维护业务开关');
    assert.equal(await frame.$('#capabilityFilter'), null, '能力筛选随业务设置移出');
    assert.doesNotMatch(await frame.$eval('#merchantRows',el=>el.parentElement.querySelector('thead').textContent), /业务能力/);
    await merchantPage('payout');
    {
      const lab = '#payoutFreezeLab ';
      await frame.click(lab+'summary');
      await frame.select(lab+'[data-merchant-select]', 'MCH-1188');
      await frame.select(lab+'[data-currency-select]', 'USDT');
      const amounts = () => frame.$$eval('#payoutFreezeLab .hold-figures strong', nodes=>nodes.map(el=>Number(el.textContent.replaceAll(',',''))));
      const start = [10000,0,10000,0,10000];
      assert.deepEqual(await amounts(),start);
      for(const outcome of ['failure','success']){
        await set(lab+'[data-order-amount]','1000');
        await frame.click(lab+'[data-send="1"]');
        assert.deepEqual(await amounts(),[10000,0,10000,1010,8990]);
        await set(lab+'[data-order-amount]','9000');
        await frame.click(lab+'[data-send="1"]');
        assert.match(await frame.$eval(lab+'output',el=>el.textContent),/余额不足/);
        assert.deepEqual(await amounts(),[10000,0,10000,1010,8990]);
        await frame.click(lab+'[data-result="'+outcome+'"]');
        assert.deepEqual(await amounts(),outcome==='failure'?start:[10000,1010,8990,0,8990]);
      }
      await frame.click(lab+'summary');
      console.log('PAYOUT_LAB_USDT_PASS 东盛电商 10,000 预付、1,000 本金、10 手续费，受理、余额不足、失败解冻与成功扣款');
    }
    const listPayoutSwitch = '[data-capability-merchant="MCH-1188"][data-business-capability="法币代付"]';
    assert.equal(await frame.$$eval('[data-business-capability]',els=>els.length), 5, '全部商户可在对应业务列表维护开关');
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el.checked),true);
    await frame.click(listPayoutSwitch); await frame.click('#capabilityCancel');
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el.checked),true,'取消不改变开关');
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el===document.activeElement),true);
    await frame.click(listPayoutSwitch); await frame.click('#capabilityConfirm');
    assert.match(await error(), /调整原因/);
    await set('#capabilityReason','代付列表关闭能力'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el.checked),false);
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el===document.activeElement),true);
    assert(await frame.$('[data-business-merchant-row="MCH-1188"]'),'关闭后仍保留商户，方便重新开启');
    assert.equal(await frame.$$eval('[data-business-merchant-open="MCH-1188"]',els=>els.every(el=>el.disabled)),true);
    assert.equal(await frame.$eval('[data-capability-merchant="MCH-2031"][data-business-capability="法币代付"]',el=>el.checked),true,'其他商户不变');
    await merchantPage('collect');
    assert.equal(await frame.$eval('[data-capability-merchant="MCH-1188"][data-business-capability="法币代收"]',el=>el.checked),true,'另一方向不变');
    await merchantPage('payout');
    await frame.click(listPayoutSwitch); await set('#capabilityReason','重新开通代付'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    assert.equal(await frame.$eval(listPayoutSwitch,el=>el.checked),true);
    await frame.click('[data-business-merchant-open="MCH-1188"][data-business-target="rates"]');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188').payoutConfig.status),'开启','列表开关直接开启业务');
    await frame.click('#modalClose');
    await frame.select('#businessMerchantStatus','开启'); await frame.click('#businessMerchantFilters [type="submit"]');
    await frame.click(listPayoutSwitch); await set('#capabilityReason','筛选内关闭代付'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    assert.equal(await frame.$(listPayoutSwitch),null,'状态筛选中目标行移除');
    assert.equal(await frame.$eval('#businessMerchantStatus',el=>el===document.activeElement),true,'筛选结果变化后焦点返回状态框');
    await frame.click('#businessMerchantFilters [type="reset"]');
    await frame.click(listPayoutSwitch); await set('#capabilityReason','恢复代付'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    await merchantPage('collect');
    const offCollect = '[data-capability-merchant="MCH-2209"][data-business-capability="法币代收"]';
    assert.equal(await frame.$eval(offCollect,el=>el.checked),false,'从未开通商户在列表可见');
    await frame.select('#businessMerchantStatus','未开通'); await frame.click('#businessMerchantFilters [type="submit"]');
    await frame.click(offCollect); await set('#capabilityReason','代收页面开通原未开通商户'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    assert.equal(await frame.$(offCollect),null,'开通后退出未开通筛选');
    await frame.click('#businessMerchantFilters [type="reset"]');
    assert.equal(await frame.$eval(offCollect,el=>el.checked),true);
    await frame.click(offCollect); await set('#capabilityReason','恢复原未开通状态'); await frame.click('#capabilityConfirm');
    await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    console.log('MERCHANT_BUSINESS_CAPABILITY_SWITCH_PASS 主列表移除、业务页全商户开关、取消/原因/焦点、关闭保留行与禁用操作、跨页和方向隔离、筛选回退');
    await openMerchant('MCH-2031');
    await openTab('代付配置');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').payoutConfig.singleFee),'CNY 2.00','其他商户单笔费用不变');
    await openTab('代收配置');
    await openTab('安全配置');
    assert.equal(await frame.$('#merchantCollectCallbackIp'),null);
    for (const width of [1124, 768, 375]) {
      await page.setViewport({ width, height: 968 });
      assert.equal(await frame.$eval('#loginWhitelistInput', el => el.getBoundingClientRect().width <= el.parentElement.clientWidth), true);
    }
    await page.setViewport({ width: 1124, height: 968 });
    await frame.click('#modalClose');
    await frame.click('#newMerchantBtn');
    assert.equal(await frame.$('#createMerchantType'), null, '新增商户不提供商户类型');
    assert.equal(await frame.$('#createMerchantParent'), null, '新增商户不提供上级联动');
    assert.equal(await frame.$eval('#createMerchant2fa', el => el.closest('.sub-panel') === [...document.querySelectorAll('#modal .modal-body > .sub-panel')].at(-1)), true);
    assert.match(await frame.$eval('label[for="createMerchant2fa"]', el => el.textContent), /当前操作人/);
    assert.equal(await frame.$('#createMerchantWhitelist'), null, '新增商户不重复配置API白名单');
    assert.doesNotMatch(await frame.$eval('#modal', el => el.textContent), /接入信息|统一回调 URL|对接密钥|平台配置，一户一把/);
    assert.equal(await frame.$('#createUnifiedCallback'),null);
    assert(await frame.$('#createMerchantLoginWhitelist'),'保留商户后台登录IP配置');
    await set('#createMerchantLoginWhitelist','127.0.0.1');
    await frame.click('#createMerchantSubmit');assert.match(await error(),/公网/);
    await set('#createMerchantLoginWhitelist','8.8.8.8');
    await frame.click('[data-ip-editor="createMerchantLoginWhitelist"] [data-ip-add]');
    await set('#createMerchantLoginWhitelist-1','1.1.1.0/24');
    await frame.click('#createMerchantSubmit');assert.match(await error(),/2FA 验证失败/);
    await set('#createMerchant2fa', '000000');
    await frame.click('#createMerchantSubmit');
    assert.match(await error(), /2FA 验证失败/);
    await set('#createMerchant2fa', '123456');
    await frame.click('#createMerchantSubmit');
    await frame.waitForSelector('#createdMerchantOtp');
    const createdRelation = await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.name==='新加坡聚合支付');return {type:m.type,parent:m.parentMerchantId};});
    assert.deepEqual(createdRelation,{type:'独立商户',parent:''},'无需类型控件可创建，且不建立上级关系');
    const createdIps=await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.name==='新加坡聚合支付');return {login:m.loginWhitelist,payout:m.payoutConfig.orderIp,legacy:m.whitelist,callback:m.callback};});
    assert.deepEqual(createdIps,{login:'8.8.8.8\n1.1.1.0/24',payout:'未配置',legacy:'未配置',callback:'未配置'},'登录IP独立保存，不污染代付API或回调');
    assert.ok(await frame.$eval('#createdMerchantOtp', el => el.textContent.trim()));
    assert.doesNotMatch(await frame.$eval('#modal', el => el.textContent), /有效期|24 小时|创建商户不会生成独立域名|一次性密码仅在本次结果中展示/);
    await frame.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copiedMerchantResult = text; } } }));
    await frame.click('#copyCreatedMerchant');
    await frame.waitForFunction(() => Boolean(window.__copiedMerchantResult));
    assert.match(await frame.evaluate(() => window.__copiedMerchantResult), /一次性密码：/);
    assert.doesNotMatch(await frame.evaluate(() => window.__copiedMerchantResult), /有效期|24 小时/);
    const createdId = await frame.evaluate(() => window.__copiedMerchantResult.match(/商户编号：([^\n]+)/)[1]);
    await frame.click('#createdMerchantDone');
    for (const mode of ['collect', 'payout']) {
      await merchantPage(mode);
      assert.equal(await frame.$('#newMerchantBtn'), null, '业务页面没有新增商户入口');
      assert(await frame.$(`[data-business-merchant-row="${createdId}"]`), '商户管理新增后自动出现在对应业务页面');
      await set('#businessMerchantKeyword', createdId);
      await frame.click('#businessMerchantFilters [type="submit"]');
      assert.equal(await frame.$$eval('#businessMerchantRows tr[data-business-merchant-row]', els => els.length), 1);
      await frame.click('#businessMerchantFilters [type="reset"]');
      await frame.click(`[data-business-merchant-open="${createdId}"][data-business-target="integration"]`);
      assert.equal(await frame.$('[data-tab="商户资料"]'), null, '业务配置不混入通用详情');
      assert(await frame.$(`[data-integration-copy="${mode}"]`));
      await frame.click('#modalClose');
      assert.equal(await frame.evaluate(() => document.activeElement?.dataset.businessMerchantOpen), createdId, '关闭业务配置后焦点回到原商户按钮');
    }
    await merchantPage();
    assert(await frame.$(`[data-detail="${createdId}"]`));
    await frame.click(`[data-detail="${createdId}"]`);
    await openTab('安全配置');
    assert.deepEqual(await frame.$$eval('[data-ip-entry="loginWhitelistInput"]',els=>els.map(el=>el.value)),['8.8.8.8','1.1.1.0/24'],'创建的登录白名单在详情可回显维护');
    await openTab('商户资料');
    assert.equal(await frame.$('[data-tab="代收配置"]'), null);
    assert.equal(await frame.$('[data-tab="代付配置"]'), null);
    console.log('MERCHANT_BUSINESS_PAGES_PASS 两个独立页面无新增入口、创建联动、查询重置、配置隔离、共享资料');
    await frame.click('#modalClose');
    await frame.evaluate(() => { window.HSProviderDemo.tenantId = 'HS-TEN-017'; });
    await merchantPage('collect');
    assert.equal(await frame.$$eval('[data-business-merchant-row]', els => els.length), 0, '新租户不读取其他租户商户');
    await merchantPage();
    for (const index of [1, 2]) {
      await frame.click('#newMerchantBtn');
      await set('#createMerchantName', `隔离租户商户${index}`);
      await set('#createMerchantAccount', `isolated-${index}`);
      await frame.click('#createMerchantSubmit');
      await frame.waitForSelector('#createdMerchantOtp');
      assert.equal(await frame.$eval('#createdMerchantOtp', el => el.textContent.trim()), `Hs!${String(index).padStart(4, '0')}A9`);
      await frame.click('#createdMerchantDone');
      assert(await frame.$(`[data-detail="MCH-${index}"]`), '空租户创建有限且递增的商户号');
    }
    for (const mode of ['collect', 'payout']) {
      await merchantPage(mode);
      assert.deepEqual(await frame.$$eval('[data-business-merchant-row]', els => els.map(el => el.dataset.businessMerchantRow)), ['MCH-1', 'MCH-2']);
    }
    await frame.evaluate(() => { window.HSProviderDemo.tenantId = 'HS-TEN-001'; });
    await merchantPage();
    assert(await frame.$(`[data-detail="${createdId}"]`), '回到原租户仍保留自己的商户');
    assert.equal(await frame.$('[data-detail="MCH-1"]'), null, '隔离租户新建商户不泄漏');
    console.log('MERCHANT_EMPTY_TENANT_PASS 空租户连续创建、跨业务页面同步、租户隔离');
    await merchantPage('collect');
    const businessActions = id => `[data-business-merchant-open="${id}"]`;
    assert.deepEqual(await frame.$$eval(businessActions('MCH-2031'), els => els.map(el => el.textContent.trim())), ['代收产品', '测试下单', '对接']);
    await frame.click(`${businessActions('MCH-2031')}[data-business-target="products"]`);
    assert.equal(await frame.$$eval('[data-collect-product]', els => els.length), 2, '按本期CNY列出租户产品');
    assert.equal(await frame.$('[data-collect-panel]'),null,'代收产品没有基础设置或其他额外页签');
    assert.equal(await frame.$('#merchantCollectStatus'),null);
    await frame.click('[data-collect-bind-all="true"]');
    assert.equal(await frame.$$eval('[data-collect-bind]',els=>els.every(el=>el.checked)),true);
    const price = '[data-collect-product-id="PROD-IN-001"][data-collect-price="rate"]';
    await frame.click(price, {clickCount:2});
    await set('.collect-price-input', '1.1');
    await frame.focus('.collect-price-input'); await page.keyboard.press('Enter');
    assert.match(await frame.$eval('#collectProductError', el => el.textContent), /0至1/);
    assert.equal(await frame.evaluate(() => window.HSProviderDemo.tenantData().products.find(p => p.id === 'PROD-IN-001').merchantBindings['MCH-2031'].rate), '0.0060');
    await set('.collect-price-input', '0.0125');
    await frame.focus('.collect-price-input'); await page.keyboard.press('Enter');
    assert.equal(await frame.$eval(price, el => el.textContent.trim()), '0.0125');
    await frame.focus(price); await page.keyboard.press('Enter');
    await set('.collect-price-input', '0.5'); await page.keyboard.press('Escape');
    assert.equal(await frame.$eval(price, el => el.textContent.trim()), '0.0125', 'Esc取消不写入');
    const bindingBefore = await frame.evaluate(() => JSON.stringify(window.HSProviderDemo.tenantData().products.find(p=>p.id==='PROD-IN-001').merchantBindings));
    await frame.evaluate(() => {window.HSProviderDemo.tenantId='HS-TEN-017';});
    await frame.click('[data-collect-bind="PROD-IN-001"]');
    assert.match(await frame.$eval('#collectProductError', el=>el.textContent), /已变化/);
    await frame.evaluate(() => {window.HSProviderDemo.tenantId='HS-TEN-001';});
    assert.equal(await frame.evaluate(() => JSON.stringify(window.HSProviderDemo.tenantData().products.find(p=>p.id==='PROD-IN-001').merchantBindings)), bindingBefore);
    await frame.click('#modalClose');
    await frame.click(`${businessActions('MCH-2031')}[data-business-target="test"]`);
    assert.equal(await frame.$$eval('#collectTestProduct option', els=>els.length), 3);
    await frame.select('#collectTestProduct','PROD-IN-001');
    const walletsBeforeTest = await frame.evaluate(() => JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').wallets));
    await set('#collectTestAmount','0'); await frame.click('#collectTestOrderForm [type="submit"]');
    assert.match(await frame.$eval('#modalError',el=>el.textContent), /大于0/);
    await set('#collectTestAmount','10.25'); await frame.click('#collectTestOrderForm [type="submit"]');
    assert.match(await frame.$eval('#collectTestStatus',el=>el.textContent), /模拟成功.*10.25/);
    assert.match(await frame.$eval('#collectTestPayUrl',el=>el.value), /^blob:/);
    const popupPromise = new Promise(resolve=>page.once('popup',resolve));
    await frame.click('#collectTestOpenPay');
    const popup = await popupPromise;
    await popup.waitForFunction(()=>document.body.textContent.includes('10.25'));
    assert.match(await popup.$eval('body',el=>el.textContent), /Demo测试收银台/); await popup.close();
    assert.equal(await frame.evaluate(() => JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').wallets)), walletsBeforeTest);
    await frame.click('#modalClose');
    await frame.click(`${businessActions('MCH-2031')}[data-business-target="integration"]`);
    assert(await frame.$('[data-integration-copy="collect"]'));
    assert.equal(await frame.$('#collectProductSearch'),null);
    await frame.click('#modalClose');
    for (const width of [1060,768,375]) {
      await page.setViewport({width,height:960});
      assert.equal(await frame.$eval('.business-merchant-page',el=>el.scrollWidth<=el.clientWidth),true);
      assert.equal(await frame.$eval('.business-merchant-table td:last-child .ops',el=>{const a=el.getBoundingClientRect();const container=el.closest('.merchant-table-scroll').getBoundingClientRect();return a.right<=container.right+1 && a.left>=container.left;}),true,'代收操作均在可见容器内');
    }
    await page.setViewport({width:1124,height:968});
    console.log('MERCHANT_COLLECT_ACTIONS_PASS 三入口（无IP白名单）、产品绑定与行内费率、移除基础设置、租户校验、测试模拟与收银台、不改钱包、对接及窄屏');
    await merchantPage('payout');
    const payoutAction = target => `[data-business-merchant-open="MCH-2031"][data-business-target="${target}"]`;
    assert.deepEqual(await frame.$$eval('[data-business-merchant-open="MCH-2031"]',els=>els.map(el=>el.textContent.trim())),['IP白名单','绑定代付通道','设置代付费率','对接信息','单独清算','USDT下单测试']);
    assert.equal(await frame.$('[data-business-target="settings"]'),null,'没有通用配置入口');
    assert(!(await frame.$$eval('.business-merchant-table thead th',els=>els.map(el=>el.textContent.trim()))).includes('通道驳回通知'));
    assert.equal(await frame.$('[data-payout-inline="rejectNotice"]'),null,'列表不提供无效通知开关');
    const manual='[data-payout-inline="manualOrder"][data-merchant="MCH-2031"]';
    await frame.click(manual);
    assert.equal(await frame.$('#payoutInlineMfa'),null,'普通开关不追加MFA');
    await set('#payoutInlineReason','代付列表关闭手动下单'); await frame.click('#payoutInlineSave');
    assert.equal(await frame.$eval(manual,el=>el.checked),false);
    await frame.click(manual);await frame.click('#modalClose');
    assert.equal(await frame.$eval(manual,el=>el.checked),false,'取消保留原配置');
    await frame.click('[data-payout-inline="singleFee"][data-merchant="MCH-2031"]');
    await set('#payoutInlineValue','-1');await set('#payoutInlineReason','修改单笔费');await frame.click('#payoutInlineSave');assert.match(await error(),/非负金额/);
    await set('#payoutInlineValue','2.75');await set('#payoutInlineMfa','000000');await frame.click('#payoutInlineSave');assert.match(await error(),/2FA/);
    await set('#payoutInlineMfa','123456');await frame.click('#payoutInlineSave');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').payoutConfig.singleFee),'CNY 2.75');
    await frame.click(payoutAction('whitelist'));
    assert.equal(await frame.$('#loginWhitelistInput'),null);assert(await frame.$('#accessWhitelist-0'));assert.equal(await frame.$('[data-security-tab]'),null);
    await set('#accessWhitelist-0','9.9.9.9');await verifyPayoutIp();
    const apiBefore=await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').payoutConfig.orderIp);
    await frame.click('#accessChangeConfirm');await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-017';});
    await frame.waitForFunction(()=>document.querySelector('#modalError')?.textContent.includes('已变化'));
    await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-001';});
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').payoutConfig.orderIp),apiBefore);
    await frame.click('#modalClose');await frame.click(payoutAction('channels'));
    assert(await frame.$('#payoutChannelForm'));assert.equal(await frame.$('[data-payout-tab]'),null);
    const bindingsBefore=await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().products.map(p=>p.merchantBindings)));
    await set('[data-payout-channel-weight]','0');await frame.click('#payoutChannelsSave');assert.match(await error(),/权重/);
    assert.equal(await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().products.map(p=>p.merchantBindings))),bindingsBefore,'校验失败不部分更新');
    await set('[data-payout-channel-weight]','5');await frame.click('[data-payout-channels-all="true"]');
    await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-017';});await frame.click('#payoutChannelsSave');assert.match(await error(),/已变化/);await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-001';});
    await frame.click('#payoutChannelsSave');
    assert.equal(await frame.$eval('[data-payout-channel-weight]',el=>el.value),'5');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().products.find(p=>p.id==='PROD-OUT-003').merchantBindings['MCH-2031'].bound),true);
    await frame.click('#modalClose');
    const agentSnapshot=await frame.evaluate(()=>{const p=window.HSProviderDemo.tenantData().products.find(p=>p.direction==='代付'&&p.merchantBindings?.['MCH-2031']?.bound),c=p.merchantBindings['MCH-2031'];c.agentRate='0.03';c.agentProfit='0.01';return {id:p.id,agentRate:c.agentRate,agentProfit:c.agentProfit};});
    await frame.click(payoutAction('rates'));
    assert.deepEqual(await frame.$$eval('.payout-direct-rate-table thead th',els=>els.map(el=>el.textContent.trim())),['商户费率','限额/日','单笔费用']);
    assert.equal(await frame.$('[id^="merchantAgent-"], [id^="merchantProfit-"]'),null);
    assert.doesNotMatch(await frame.$eval('#modal',el=>el.textContent),/代理/);
    await set('#merchantRate-0','0.0042');await set('#merchantRateReason','设置商户费率');await frame.click('#merchantRateSave');await frame.click('#merchantRateBack');
    assert.equal(await frame.$eval('#merchantRate-0',el=>el.value),'0.0042','返回修改保留可见字段');
    await frame.click('#merchantRateSave');await set('#merchantRate2fa','123456');await frame.click('#merchantRateConfirm');
    assert.equal(await frame.$eval('#merchantRate-0',el=>el.value),'0.0042');
    assert.deepEqual(await frame.evaluate(id=>{const c=window.HSProviderDemo.tenantData().products.find(p=>p.id===id).merchantBindings['MCH-2031'];return {id,agentRate:c.agentRate,agentProfit:c.agentProfit};},agentSnapshot.id),agentSnapshot,'保存商户费率不覆盖隐藏代理字段');
    await frame.click('#modalClose');
    const walletSnapshot=await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').wallets));
    await frame.click(payoutAction('settle'));await frame.click('#payoutSettlementPreview');assert.match(await frame.$eval('#payoutSettlementResult',el=>el.textContent),/钱包未发生变动/);await frame.click('#modalClose');
    await frame.click(payoutAction('test'));await frame.select('#payoutTestProduct','PROD-OUT-003');await set('#payoutTestAmount','1.1234567');await set('#payoutTestAddress','T'+'1'.repeat(33));await frame.click('#payoutUsdtTestForm [type="submit"]');assert.match(await error(),/最多6位/);
    await set('#payoutTestAmount','1.123456');await set('#payoutTestExtra','[]');await frame.click('#payoutUsdtTestForm [type="submit"]');assert.match(await error(),/JSON对象/);
    await set('#payoutTestExtra','{}');await frame.click('#payoutUsdtTestForm [type="submit"]');assert.match(await frame.$eval('#payoutTestResult',el=>el.textContent),/模拟测试请求成功/);
    assert.equal(await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').wallets)),walletSnapshot,'清算预览及测试都不动钱包');
    await frame.click('#modalClose');await frame.click(payoutAction('integration'));assert(await frame.$('[data-integration-copy="payout"]'));assert.equal(await frame.$('[data-payout-tab]'),null);await frame.click('#modalClose');
    await frame.$eval('[data-business-wallet-adjust="MCH-2031"]',el=>{const container=el.closest('.merchant-table-scroll'),r=el.getBoundingClientRect(),c=container.getBoundingClientRect();container.scrollLeft+=r.left-c.left-140;});
    await frame.click('[data-business-wallet-adjust="MCH-2031"]');await frame.waitForSelector('#walletAdjustAmount');await set('#walletAdjustAmount','1.25');await set('#walletAdjustReason','代付列表资金回显');await set('#walletAdjust2fa','123456');await frame.click('#walletAdjustSubmit');await frame.click('#walletAdjustSubmit');
    const sharedWallet=await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-2031').wallets.find(w=>w[1]==='代付钱包'));
    assert.equal(await frame.$eval('[data-business-merchant-row="MCH-2031"]',el=>el.querySelector('[data-business-wallet-adjust]').closest('td').querySelector('.mono').textContent),sharedWallet[4]);
    console.log('MERCHANT_PAYOUT_BLUE_ACTIONS_PASS 六入口、列内开关及单笔费用、IP最终复验、通道权重和原子保存、三列费率（隐藏代理字段）、清算/USDT模拟与钱包回显');
    console.log('MERCHANT_CREATE_PASS 新增无类型及上级选择、默认无上级关系、操作人2FA置底与验证、一次性密码及交付内容');
    await merchantPage('main');
    const moreAction = async (action,id='MCH-1188') => {
      const trigger = `[data-merchant-more="${id}"]`;
      const item = `#merchantMoreMenu [data-merchant-more-action="${action}"]`;
      // A resize of the nested frame dismisses the menu. Reopen only when
      // Puppeteer lost its target before dispatching the menu-item click.
      for (let attempt = 1; ; attempt++) {
        await frame.locator(trigger).click();
        try {
          await frame.click(item);
          return;
        } catch (error) {
          const lostTarget = /Node is detached from document|No element found for selector/.test(error.message);
          if (!lostTarget || attempt >= 3 || await frame.$('#merchantMoreMenu')) throw error;
        }
      }
    };
    await frame.click('[data-merchant-more="MCH-1188"]');
    assert.deepEqual(await frame.$$eval('#merchantMoreMenu button',els=>els.map(el=>el.textContent)),['修改','服务费配置','编辑密码','查看密钥','设置汇率','通道测试','调整预付服务费','解绑','删除']);
    await page.keyboard.press('End');assert.equal(await frame.$eval('#merchantMoreMenu button:last-child',el=>el===document.activeElement),true);
    await page.keyboard.press('Escape');assert.equal(await frame.$('#merchantMoreMenu'),null);assert.equal(await frame.$eval('[data-merchant-more="MCH-1188"]',el=>el===document.activeElement),true);
    await moreAction('edit');assert(await frame.$('#moreEditName'));assert.equal(await frame.$('#moreEditApiIp'),null,'修改商户不再维护 API IP 白名单');assert.equal(await frame.$('#moreEditReminderOn'),null);assert.equal(await frame.$('#moreEditAddTier'),null);assert.equal(await frame.$('#moreEditProtocol'),null);assert.equal(await frame.$('#moreEditAddress'),null);assert.equal(await frame.$('#merchantBasicName'),null);assert.equal(await frame.$('#merchantBasicType'),null);assert.equal(await frame.$('#merchantBasicParent'),null);
    assert.equal(await frame.$$eval('#merchantEditForm [role="tab"]',els=>els.length),5);
    await set('#moreEditEmail','draft@example.test');await frame.click('#merchantEditTab3');await set('#moreEditDeposit','12.50');await frame.click('#merchantEditTab0');assert.equal(await frame.$eval('#moreEditEmail',el=>el.value),'draft@example.test','切Tab保留草稿');
    await frame.click('#merchantEditTab2');await set('#moreEditLoginIp','invalid');await frame.click('#merchantEditTab0');await frame.click('#moreEditSave');assert.equal(await frame.$eval('#merchantEditTab2',el=>el.getAttribute('aria-selected')),'true','错误跳到对应页');
    await frame.click('#merchantMoreCancel');await moreAction('edit');assert.equal(await frame.$eval('#moreEditDeposit',el=>el.value),'0','取消不保存');await frame.click('#modalClose');
    await moreAction('serviceFee');await set('#moreServiceValue','-1');await frame.click('#moreServiceSave');assert.match(await error(),/非负/);
    await frame.select('#moreServiceMode','percent');await set('#moreServiceValue','1.25');await set('#moreServiceTrial','1000');await frame.click('#moreServiceCalculate');assert.match(await frame.$eval('#moreServiceResult',el=>el.textContent),/12\.5000 USDT/);
    await frame.click('#moreServiceSave');await moreAction('serviceFee');assert.equal(await frame.$eval('#moreServiceValue',el=>el.value),'1.250000');await frame.click('#modalClose');
    await moreAction('exchange');await set('#moreFixedRate','0');await frame.click('#moreRateSave');assert.match(await error(),/大于0/);await set('#moreFixedRate','7.123456');await set('#moreRateNote','测试固定汇率');await frame.click('#moreRateSave');
    await moreAction('exchange');assert.equal(await frame.$eval('#moreFixedRate',el=>el.value),'7.123456');await frame.click('#moreRateDefault');
    await moreAction('key');assert.match(await frame.$eval('#merchantMoreKey',el=>el.textContent),/^demo_[a-f0-9]{32}$/);await frame.click('#modalClose');
    await moreAction('password');await frame.click('#morePasswordSave');assert.match(await error(),/至少填写/);await set('#moreLoginPassword','DemoLogin#2026');await set('#morePaymentPassword','DemoPayment#2026');await set('#morePassword2fa','000000');await frame.click('#morePasswordSave');assert.match(await error(),/2FA/);await set('#morePassword2fa','123456');await frame.click('#morePasswordSave');await frame.waitForFunction(()=>!document.querySelector('#modal').classList.contains('open'));
    const credentialState=await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188').moreSettings.credentials);assert.match(credentialState.login,/^[a-f0-9]{64}$/);assert.notEqual(credentialState.login,credentialState.payment);
    const walletsBeforeMore=await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.map(m=>[m.id,m.wallets])));
    await moreAction('prepaid');await set('#morePrepaidAmount','10.25');await frame.click('#morePrepaidSave');
    await moreAction('prepaid');assert.match(await frame.$eval('.merchant-more-body',el=>el.textContent),/10\.25 CNY/);await frame.select('#morePrepaidDirection','subtract');await set('#morePrepaidAmount','10.26');await frame.click('#morePrepaidSave');assert.match(await error(),/范围/);await frame.click('#modalClose');
    await moreAction('prepaid');await set('#morePrepaidAmount','1');await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-017';});await frame.click('#morePrepaidSave');assert.match(await error(),/已变化/);await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-001';});await frame.click('#modalClose');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-1188').moreSettings.prepaidCny),'10.25');
    await moreAction('test','MCH-2031');
    const initialOrder = await frame.$eval('#moreTestOrder',el=>({value:el.value,readonly:el.readOnly}));
    assert.match(initialOrder.value,/^TEST[0-9]+$/);assert.equal(initialOrder.readonly,true);
    await frame.click('#moreTestGenerateOrder');
    const regeneratedOrder=await frame.$eval('#moreTestOrder',el=>el.value);
    assert.notEqual(regeneratedOrder,initialOrder.value);
    assert.equal(await frame.$eval('#moreChannelTestResult',el=>el.textContent),'');
    await frame.click('#moreTestGenerateOrder');
    assert.notEqual(await frame.$eval('#moreTestOrder',el=>el.value),regeneratedOrder);
    await frame.click('#moreChannelTestForm [type="submit"]');assert.match(await error(),/产品编码/);await frame.select('#moreTestDirection','collect');
    const testCode=await frame.$eval('#moreTestProductOptions option',el=>el.value);await set('#moreTestProduct',testCode);await frame.click('#moreChannelTestForm [type="submit"]');assert.match(await frame.$eval('#moreChannelTestResult',el=>el.textContent),/模拟测试成功/);await frame.click('#modalClose');
    assert.equal(await frame.evaluate(()=>JSON.stringify(window.HSProviderDemo.tenantData().merchantProfiles.map(m=>[m.id,m.wallets]))),walletsBeforeMore,'服务费预付和通道模拟不修改收付钱包');
    const relationBefore=await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-4116');return {parent:m.parentMerchantId,wallets:JSON.stringify(m.wallets),capabilities:JSON.stringify(m.capabilities)};});
    await moreAction('unbind','MCH-4116');await frame.click('#merchantMoreCancel');
    assert.equal(await frame.evaluate(()=>window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-4116').parentMerchantId),relationBefore.parent,'取消保留关系');
    await moreAction('unbind','MCH-4116');await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-017';});await frame.click('#moreUnbindConfirm');assert.match(await error(),/已变化/);await frame.evaluate(()=>{window.HSProviderDemo.tenantId='HS-TEN-001';});await frame.click('#modalClose');
    await moreAction('unbind','MCH-4116');await frame.click('#moreUnbindConfirm');
    const relationAfter=await frame.evaluate(()=>{const m=window.HSProviderDemo.tenantData().merchantProfiles.find(m=>m.id==='MCH-4116');return {type:m.type,parent:m.parentMerchantId,wallets:JSON.stringify(m.wallets),capabilities:JSON.stringify(m.capabilities)};});
    assert.equal(relationAfter.type,'独立商户');assert.equal(relationAfter.parent,'');assert.equal(relationAfter.wallets,relationBefore.wallets);assert.equal(relationAfter.capabilities,relationBefore.capabilities);
    await frame.click('[data-merchant-more="MCH-4116"]');assert.equal(await frame.$eval('[data-merchant-more-action="unbind"]',el=>el.disabled),true);await page.keyboard.press('Escape');
    await moreAction('delete');assert.equal(await frame.$eval('#moreDeleteConfirm',el=>el.disabled),true,'非零余额不能删除');await frame.click('#modalClose');
    await moreAction('prepaid','MCH-3110');await set('#morePrepaidAmount','1');await frame.click('#morePrepaidSave');
    await moreAction('delete','MCH-3110');assert.equal(await frame.$eval('#moreDeleteConfirm',el=>el.disabled),true,'独立预付余额非零也不可删除');await frame.click('#modalClose');
    await moreAction('prepaid','MCH-3110');await frame.select('#morePrepaidDirection','subtract');await set('#morePrepaidAmount','1');await frame.click('#morePrepaidSave');
    await moreAction('delete','MCH-3110');await frame.click('#moreDeleteConfirm');assert.equal(await frame.$('[data-merchant-more="MCH-3110"]'),null);await frame.click('#moreDeleteUndo');assert(await frame.$('[data-merchant-more="MCH-3110"]'));
    await moreAction('serviceFee');await set('#moreServiceValue','2');await frame.click('#merchantMoreCancel');await moreAction('serviceFee');assert.equal(await frame.$eval('#moreServiceValue',el=>el.value),'1.250000','取消不保存');await frame.click('#modalClose');
    for(const width of [1124,768,375]){await page.setViewport({width,height:968});await frame.click('[data-merchant-more="MCH-1188"]');assert.equal(await frame.$eval('#merchantMoreMenu',el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;}),true,`菜单不被表格或窄屏裁切 ${width}`);await page.keyboard.press('Escape');}
    await page.setViewport({width:1124,height:968});
    console.log('MERCHANT_MORE_ACTIONS_PASS 开发环境菜单、快捷编辑、服务费试算、密码脱敏、汇率、密钥、预付隔离、模拟测试、删除撤销及窄屏键盘');
    // Shared notification groups: real controls, footer validation, cancel, and bot backfill.
    await moreAction('edit');await frame.click('#merchantEditTab4');
    assert.equal(await frame.$eval('#moreEditMfa',el=>el.closest('.modal-footer')!==null&&el.form.id==='merchantEditForm'),true);
    assert.equal(await frame.$eval('#moreEditSave',el=>el.textContent),'保存');
    await frame.$eval('#moreEditNotifyGroups input',el=>{el.value='-1009001001';});
    await frame.click('#moreEditNotifyGroups .tg-group-add');
    await frame.$eval('#moreEditNotifyGroups .tg-group-row:last-child input',el=>{el.value='-1009001001';});
    await set('#moreEditMfa','123456');await frame.click('#moreEditSave');assert.match(await error(),/重复/);
    await frame.click('#merchantMoreCancel');await moreAction('edit');await frame.click('#merchantEditTab4');
    assert.equal(await frame.$eval('#moreEditNotifyGroups input',el=>el.value),'','取消不写群');
    await frame.$eval('#moreEditNotifyGroups input',el=>{el.value='-1009001001';});
    await frame.click('#moreEditNotifyGroups .tg-group-add');await frame.$eval('#moreEditNotifyGroups .tg-group-row:last-child input',el=>{el.value='-1009001002';});
    await set('#moreEditMfa','000000');await frame.click('#moreEditSave');assert.match(await error(),/2FA/);
    assert.equal(await frame.$eval('#merchantEditTab4',el=>el.getAttribute('aria-selected')),'true','底部错误不切分类');
    await set('#moreEditMfa','123456');await frame.click('#moreEditSave');await moreAction('edit');await frame.click('#merchantEditTab4');
    assert.deepEqual(await frame.$$eval('#moreEditNotifyGroups input',els=>els.map(el=>el.value)),['-1009001001','-1009001002']);
    for(const width of [1124,768,600]){await page.setViewport({width,height:968});assert.equal(await frame.$eval('.modal-footer',el=>el.scrollWidth<=el.clientWidth+1),true,'底部操作不撑宽');assert.equal(await frame.$eval('#moreEditMfa',el=>el.offsetHeight>0),true);}
    await page.setViewport({width:1124,height:968});await frame.click('#modalClose');
    const goTenantPage=async label=>{await shell.evaluate(label=>[...document.querySelectorAll('.arco-menu-item')].find(el=>el.textContent.trim()===label).click(),label);frame=await(await shell.waitForSelector(`iframe[title="汇盛支付租户端 · ${label}"]`)).contentFrame();};
    await goTenantPage('通知中心');await frame.waitForSelector('#messageRows tr');
    assert.deepEqual(await frame.$$eval('.push-table thead th',els=>els.map(el=>el.textContent.trim())),['推送时间（UTC+8）','推送事件','推送内容'],'原三列表头保留');
    assert.equal(await frame.$('#messageOperator, #messageResult, #messageEndDate, #messagePageSize'),null,'不新增筛选及分页控件');
    assert.equal(await frame.$eval('#messageCount',el=>el.textContent),'共 9 条');
    assert.equal(await frame.$eval('#messageTabCount',el=>el.textContent),'9');
    assert.equal(await frame.$('#messageDetailMask, [data-message-detail]'),null,'指令群发及详情入口不在推送记录中');
    assert.doesNotMatch(await frame.$eval('#messageRows',el=>el.textContent),/群发通知商户|群发通知通道|维护通知|额度核对/);
    assert.doesNotMatch((await frame.$$eval('#messageEvent option',els=>els.map(el=>el.textContent))).join(','),/群发通知/);
    await frame.click('#refreshMessages');assert.equal(await frame.$eval('#messageCount',el=>el.textContent),'共 9 条');
    await set('#messageDate','2026-11-12');await frame.click('#searchMessages');assert.match(await frame.$eval('#messageRows',el=>el.textContent),/暂无符合条件/);
    await frame.click('#resetMessages');await set('#messageGroup','-1009001002');await frame.click('#searchMessages');assert.match(await frame.$eval('#messageRows',el=>el.textContent),/暂无符合条件/);
    await frame.click('#resetMessages');await frame.select('#messageEvent','代付通道商结算通知');await frame.click('#searchMessages');assert.equal(await frame.$$eval('#messageRows tr',els=>els.length),2);assert.match(await frame.$eval('#messageRows .push-content',el=>el.textContent),/共 4 家[\s\S]*通道响应异常/,'原通知保留全文');
    const exportPushHistory = async () => {
      await frame.evaluate(() => {
        const original = URL.createObjectURL;
        window.__csvRestore = () => { URL.createObjectURL = original; };
        URL.createObjectURL = blob => {
          window.__messageCsv = blob.text();
          return original(blob);
        };
      });
      try {
        await frame.click('#exportMessages');
        return await frame.evaluate(() => window.__messageCsv);
      } finally {
        await frame.evaluate(() => window.__csvRestore());
      }
    };
    const filteredCsv = await exportPushHistory();
    assert.equal((filteredCsv.match(/^"\d{4}-\d{2}-\d{2} /gm) || []).length, 2);
    assert.match(filteredCsv, /代付通道商结算通知/);
    assert.doesNotMatch(filteredCsv, /商户资金划转|群发通知/);
    await frame.click('#resetMessages');
    const allCsv = await exportPushHistory();
    assert.match(allCsv, /"推送时间","推送事件","推送内容"/);
    assert.equal((allCsv.match(/^"\d{4}-\d{2}-\d{2} /gm) || []).length, 9);
    assert.match(allCsv, /商户资金划转/);
    assert.doesNotMatch(allCsv, /群发通知商户|群发通知通道|反馈内容|反馈接收群|维护通知|额度核对/);
    console.log('BROADCAST_RECORD_REMOVAL_PASS 9条原通知保留、指令群发及详情移除、刷新筛选导出一致');
    await frame.click('#queryBotsTab');
    assert.equal(await frame.$eval('#collectBotBroadcastEnabled',el=>el.getAttribute('aria-checked')),'false');
    assert.equal(await frame.$eval('#payoutBotBroadcastEnabled',el=>el.getAttribute('aria-checked')),'false');
    await frame.click('#collectBotBroadcastEnabled');await frame.click('#collectBotForm .bot-form-actions [type="submit"]');assert.match(await frame.$eval('#collectBotBroadcastGroupError',el=>el.textContent),/填写/);
    assert.equal(await frame.evaluate(()=>window.HSNotificationBroadcast.read('HS-TEN-001','collect').enabled),false,'空群不保存');
    await set('#collectBotBroadcastGroup','-1009005001');await frame.click('#collectBotForm .bot-form-actions [type="submit"]');assert.equal(await frame.$eval('#collectBotStatus',el=>el.textContent),'已保存');
    assert.equal(await frame.$eval('#payoutBotBroadcastEnabled',el=>el.getAttribute('aria-checked')),'false','不影响另一机器人');
    assert.equal(await frame.$('.broadcast-check-demo, .bot-binding-demo'),null,'正式原型不展示测试工具');
    assert.equal(await frame.$eval('#collectBotForm .bot-form-actions',el=>parseFloat(getComputedStyle(el).paddingTop)>=20),true,'保存区与设置有独立间距');
    for(const width of [1010,768,600]){await page.setViewport({width,height:968});assert.equal(await frame.$eval('#queryBotsPanel',el=>el.scrollWidth<=el.clientWidth+1),true,'机器人设置不撑宽');}
    await page.setViewport({width:1124,height:968});
    await frame.click('#collectBotBroadcastEnabled');await frame.click('#collectBotForm .bot-form-actions [type="submit"]');
    await frame.click('#payoutBotBroadcastEnabled');await set('#payoutBotBroadcastGroup','-1009006001');await frame.click('#payoutBotForm .bot-form-actions [type="submit"]');
    assert.equal(await frame.evaluate(()=>window.HSNotificationBroadcast.read('HS-TEN-001','payout').chatId),'-1009006001');
    console.log('BOT_BROADCAST_SETTINGS_PASS 双机器人独立开关与群号、必填、关闭保留、移除测试入口、设置区间距与窄屏布局');
    assert.match(await frame.$eval('#collectCommandGuide',el=>el.textContent),/关联商户=你的商户名/);assert.match(await frame.$eval('#payoutCommandGuide',el=>el.textContent),/自动结算=开或关/);
    // Exercise the binding model as test setup, without adding test tools to the product UI.
    const bindingResult=await frame.evaluate(()=>{const operator=window.HSProviderDemo.tenantData('HS-TEN-001').tgOperators.find(row=>row.on&&row.businesses.includes('collect')&&row.permissions.collect.includes('绑定商户'));return window.HSNotificationGroups.bind({tenantId:'HS-TEN-001',business:'collect',operatorId:operator.id,chatId:'-1009001003',command:'/关联商户=东盛电商'});});
    assert.match(bindingResult.message,/后台通知群列表已同步/);
    await goTenantPage('商户管理');await frame.waitForSelector('[data-merchant-more="MCH-1188"]');await moreAction('edit');await frame.click('#merchantEditTab4');assert.deepEqual(await frame.$$eval('#moreEditNotifyGroups input',els=>els.map(el=>el.value)),['-1009001001','-1009001002','-1009001003']);assert.match(await frame.$eval('#moreEditNotifyGroups',el=>el.textContent),/代收机器人/);await frame.click('#modalClose');
    for(const [label,groupId,selector,saveAction] of [['代收通道管理','-1009002001','#ccGroups','saveCollectionChannel'],['代付通道管理','-1009003001','#pcGroups','savePayoutChannel']]){
      await goTenantPage(label);await frame.waitForSelector('#tableBody [data-action="channel"]');
      const channelId=await frame.$eval('#tableBody [data-action="channel"]',el=>el.dataset.id);
      await frame.click(`#tableBody [data-action="channel"][data-id="${channelId}"]`);await frame.waitForSelector(selector+' input');await frame.$eval(selector+' input',(el,id)=>{el.value=id;},groupId);
      await frame.click(selector+' .tg-group-add');await frame.$eval(selector+' .tg-group-row:last-child input',(el,id)=>{el.value=id+'1';},groupId);
      await frame.click(`[data-action="${saveAction}"]`);await frame.click(`#tableBody [data-action="channel"][data-id="${channelId}"]`);assert.deepEqual(await frame.$$eval(selector+' input',els=>els.map(el=>el.value)),[groupId,groupId+'1']);await page.keyboard.press('Escape');
    }
    await goTenantPage('通知中心');await frame.waitForSelector('#queryBotsTab');await frame.click('#queryBotsTab');
    assert.equal(await frame.$eval('#collectBotBroadcastEnabled',el=>el.getAttribute('aria-checked')),'false');assert.equal(await frame.$eval('#collectBotBroadcastGroup',el=>el.value),'-1009005001');
    assert.equal(await frame.$eval('#payoutBotBroadcastEnabled',el=>el.getAttribute('aria-checked')),'true');assert.equal(await frame.$eval('#payoutBotBroadcastGroup',el=>el.value),'-1009006001');
    console.log('NOTIFICATION_GROUPS_PASS 三处多群维护/取消/去重、底部2FA、多Tab草稿、查单命令指南及机器人绑定回显');
    assert.deepEqual(errors, []);
    console.log('MERCHANT_ACCESS_PASS 文案、页签、多 IP 新增/删除/保存回显、格式/重复/2FA 校验、窄屏布局');
    console.log('MERCHANT_FUNDS_VIEW_PASS 商户管理业务资金分区、字段来源说明、完整模拟金额与只读展示；业务页调额入口保留');
    console.log('MERCHANT_CONFIG_PASS 申请记录入口移除、代收/代付资金调整和余额同步、登录白名单保留、代付API名单隔离、业务对接资料与商户隔离');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
