const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true, args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', req => /^https?:/.test(req.url()) ? req.abort() : req.continue());
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(pathToFileURL(path.resolve(process.argv[2] || path.join(__dirname, '../dist/index.html'))).href + '#platform');

    const tenant = 'HS-TEN-001', other = 'HS-TEN-017';
    const state = (id = tenant, account = 'admin@tenant.example') =>
      page.evaluate((id, account) => window.HSTenantMfa.get(id, account), id, account);
    const allowed = revision => page.evaluate((id, rev) => window.HSTenantMfa.canOperate(id, rev), tenant, revision);
    const history = () => page.evaluate(() => window.HSTenantMfa.history());
    const visible = (frame, selector) => frame.waitForSelector(selector, { visible: true });
    const fill = (frame, selector, value) => frame.$eval(selector, (el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    async function surface(id) {
      await page.click('#tab-' + id);
      return (await page.waitForSelector('#surface-panel > iframe[data-active-surface="' + id + '"]')).contentFrame();
    }
    async function moduleFrame(shell, selector, name) {
      if (name) {
        const menu = await shell.waitForFunction(label => [...document.querySelectorAll('.arco-menu-item')]
          .find(el => el.textContent.trim() === label), {}, name);
        await menu.asElement().click();
      }
      await shell.waitForFunction(sel => document.querySelector('iframe')?.contentDocument?.querySelector(sel), {}, selector);
      const frame = await (await shell.$('iframe')).contentFrame();
      await visible(frame, selector);
      return frame;
    }


    const xinghe = { id:'MCH-2031', account:'admin@xinghe' };
    const dongsheng = { id:'MCH-1188', account:'admin@dongsheng' };
    const merchantState = (merchant, id = tenant) => page.evaluate((id, { id: merchantId, account }) =>
      window.HSTenantMfa.merchant.get(id, merchantId, account), id, merchant);
    const initialMerchant = await merchantState(xinghe);
    const outsideMerchant = await merchantState(xinghe, other);
    assert.equal(initialMerchant.method, 'google');
    assert.equal(initialMerchant.code, '382641');

    async function merchantCredentials(merchant) {
      const merchantShell = await surface('merchant');
      const frame = await (await merchantShell.waitForSelector('#demoFrame')).contentFrame();
      await visible(frame, '#loginAccount');
      await fill(frame, '#loginAccount', merchant.account);
      await fill(frame, '#loginPassword', 'merchant-demo');
      await frame.click('#loginNext');
      return frame;
    }
    async function merchantCode(frame, merchant, input, oldCode) {
      await visible(frame, input);
      const policy = await merchantState(merchant);
      assert.notEqual(policy.code, oldCode);
      await fill(frame, input, oldCode);
      await frame.click('#loginNext');
      await visible(frame, input === '#loginBindOtp' ? '#loginBindError' : '#loginOtpError');
      assert.equal((await merchantState(merchant)).bound, policy.bound);
      await fill(frame, input, policy.code);
      await frame.click('#loginNext');
      await frame.waitForSelector('#loginModal', { hidden:true });
      assert.ok((await frame.$eval('#currentMerchantIdentity', el => el.textContent)).includes(merchant.id));
      assert.equal((await merchantState(merchant)).bound, true);
    }
    async function merchantShieldLogin(merchant, { retry = false } = {}) {
      const policy = await merchantState(merchant);
      assert.equal(policy.method, 'shield');
      const frame = await merchantCredentials(merchant);
      if (retry) {
        await visible(frame, '#merchantShieldScan');
        await frame.click('#merchantShieldExpire');
        await visible(frame, '#merchantShieldRetry');
        await frame.click('#merchantShieldRetry');
        await visible(frame, '#merchantShieldScan');
        await frame.click('#merchantShieldScan');
        await visible(frame, '#merchantShieldReject');
        await frame.click('#merchantShieldReject');
        await visible(frame, '#merchantShieldRetry');
        assert.equal((await merchantState(merchant)).bound, false);
        await frame.click('#merchantShieldRetry');
      }
      if (!policy.bound && !retry) {
        await visible(frame, '#merchantShieldScan');
        await frame.click('#merchantShieldScan');
      } else if (retry) {
        // 重试时允许重新扫码，或在未过期的绑定请求内再次确认。
        await frame.waitForFunction(() => ['#merchantShieldScan', '#merchantShieldAllow']
          .some(selector => document.querySelector(selector)?.offsetWidth));
        if (await frame.evaluate(() => !!document.querySelector('#merchantShieldScan')?.offsetWidth)) {
          await frame.click('#merchantShieldScan');
        }
      }
      await visible(frame, '#merchantShieldAllow');
      assert.equal(await frame.evaluate(() => !!document.querySelector('#merchantShieldScan')?.offsetWidth), false);
      await frame.click('#merchantShieldAllow');
      await merchantCode(frame, merchant, '#loginOtp', initialMerchant.code);
      await frame.click('.sidebar [data-page="access"]');
      await visible(frame, '#merchantAccountMethod');
      assert.match(await frame.$eval('#merchantAccountMethod', el => el.textContent), /安全盾.*跟随所属租户/);
      const users = await frame.$eval('#userTableBody', el => el.textContent);
      assert.ok(users.includes(merchant.account));
      assert.ok(!users.includes(merchant === xinghe ? dongsheng.account : xinghe.account));
      if (retry) {
        const form = '[data-base-manual]';
        // 账号与权限在可滚动导航底部，返回上方菜单时通过键盘定位。
        await frame.focus('.sidebar [data-baseline-route="manual"]');
        await page.keyboard.press('Enter');
        await visible(frame, form);
        await frame.select(form + ' select[name="channel"]', 'DEMO-CH-A');
        await frame.select(form + ' select[name="paymentType"]', 'alipay');
        for (const [key, val] of Object.entries({account:'demo@example.invalid', payee:'演示收款人', amount:'100.50'})) {
          await fill(frame, form + ' [data-manual-field="' + key + '"]', val);
        }
        const otp = form + ' [name="otp"]';
        assert.match(await frame.$eval(otp, el => el.getAttribute('aria-label')), /安全盾/);
        for (const [code, outcome] of [[initialMerchant.code, /验证码不匹配/], [policy.code, /校验通过/]]) {
          await fill(frame, otp, code);
          await frame.click(form + ' [type=submit]');
          assert.match(await frame.$eval(form + ' .base-feedback', el => el.textContent), outcome);
        }
        console.log('PASS 商户手动下单拒绝原 Google 码，接受当前安全盾临时码');
      }
    }

    const baseline = await state(other);
    const original = await state();
    assert.equal(original.method, 'google');
    assert.equal(original.bound, true);
    async function switchTo(method, checkCancel = false) {
      const before = await state(), logCount = (await history()).length;
      const opener = '[data-factor-open="' + tenant + '"]';
      const frame = await moduleFrame(await surface('platform'), opener, '租户管理');
      await frame.focus(opener);
      await page.keyboard.press('Enter');
      await visible(frame, '#factorChange');
      const selected = () => frame.$eval('input[name=tenantFactor]:checked', el => el.value);
      assert.equal(await selected(), before.method);
      const reason = '测试切换至 ' + method;
      async function request() {
        await frame.click('input[name=tenantFactor][value="' + method + '"]');
        await frame.click('#factorChange');
        await visible(frame, '#confirmModal.open #factorReason');
        await fill(frame, '#factorReason', reason);
      }
      if (checkCancel) {
        await request();
        await fill(frame, '#factorOperatorOtp', '000000');
        await frame.click('#confirmActionBtn');
        await visible(frame, '#confirmFormError');
        assert.match(await frame.$eval('#confirmFormError', el => el.textContent), /验证码不正确/);
        assert.deepEqual(await state(), before);
        await frame.click('#confirmModal .modal-foot [data-close-confirm]');
        assert.equal(await selected(), before.method);
        assert.equal(await frame.$eval('#factorChange', el => el.disabled), true);
        assert.equal((await history()).length, logCount);
      }
      await request();
      await fill(frame, '#factorOperatorOtp', '246810');
      await frame.click('#confirmActionBtn');
      await frame.waitForSelector('#confirmModal.open', { hidden: true });
      const current = await state(), audit = await history();
      assert.equal(current.method, method);
      assert.equal(current.bound, false);
      assert.ok(current.revision > before.revision);
      assert.equal(await allowed(before.revision), false);
      assert.equal(await allowed(current.revision), false);
      assert.equal((await state(tenant, 'merchant@tenant.example')).bound, false);
      assert.deepEqual(await state(other), baseline);
      assert.equal(audit.length, logCount + 1);
      assert.ok(JSON.stringify(audit).includes(reason));
      assert.ok(!JSON.stringify(audit).includes('246810'));
      console.log('PASS 平台切换至', current.label, '旧绑定与会话失效，租户隔离，记录操作原因');
      return current;
    }
    async function login(shell, newAccount = false) {
      const frame = await moduleFrame(shell, '#loginForm');
      await fill(frame, '#account', newAccount ? 'newadmin@tenant.example' : 'admin@tenant.example');
      await fill(frame, '#password', newAccount ? 'Bind#2026' : 'Tenant#2026');
      await frame.click('#loginButton');
      return frame;
    }

    const shield = await switchTo('shield', true);
    const shell = await surface('tenant'), frame = await login(shell);
    await visible(frame, '#shieldScan');
    for (const button of ['#shieldExpire', '#shieldRetry', '#shieldScan', '#shieldReject', '#shieldRetry', '#shieldScan', '#shieldAllow']) {
      await frame.click(button);
      assert.equal(await allowed(shield.revision), false);
    }
    await fill(frame, '#shieldCode', original.code);
    await frame.click('#shieldVerify');
    await visible(frame, '#mfaCodeError');
    assert.equal((await state()).bound, false);
    await fill(frame, '#shieldCode', '654321');
    await frame.click('#shieldVerify');
    await visible(frame, '#shieldEnter');
    assert.equal(await allowed(shield.revision), true);
    assert.equal((await state(tenant, 'merchant@tenant.example')).bound, false);
    await frame.click('#shieldEnter');
    await moduleFrame(shell, '#accountRows tr', '账户管理');
    console.log('PASS 安全盾扫码、超时、拒绝、允许、临时码校验及账户管理入口');

    {
      const editor = '[data-business-merchant-open="MCH-2031"][data-business-target="whitelist"]';
      const merchants = await moduleFrame(shell, editor, '代付商户管理');
      await merchants.click(editor);
      await visible(merchants, '#payoutWhitelistMfa');
      assert.match(await merchants.$eval('label[for="payoutWhitelistMfa"]', el=>el.textContent), /MFA.*安全盾临时码/);
      await fill(merchants, '#accessWhitelist-0', '9.9.9.9');
      const verify = async code => {
        await fill(merchants, '#payoutWhitelistMfa', code);
        await merchants.click('[data-access-save="whitelist"]');
      };
      await verify('123456');
      assert.match(await merchants.$eval('#modalError', el=>el.textContent), /安全盾临时码错误/);
      assert.equal(await merchants.$('#accessChangeConfirm'), null);
      await verify((await state()).code);
      await visible(merchants, '#accessChangeConfirm');
      assert.equal(await merchants.$('#modal [autocomplete="one-time-code"]'), null);
      await merchants.click('#accessChangeConfirm');
      await visible(merchants, '#backToAccess');
      await merchants.click('#backToAccess');
      assert.equal(await merchants.$eval('#accessWhitelist-0', el=>el.value), '9.9.9.9');
      console.log('PASS 代付白名单使用当前租户安全盾临时码，拒绝旧 Google 码，核对名单时不重复验证');
    }

    async function logout() {
      await shell.click('.shell-account-button');
      const exit = await shell.waitForFunction(() => [...document.querySelectorAll('.arco-dropdown-menu-item')]
        .find(node => node.textContent.trim() === '登出' && node.offsetWidth));
      // 等待下拉框就位，避免点击到仍在动画中的菜单外部。
      await shell.evaluate(() => Promise.allSettled(document.getAnimations()
        .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
        .map(animation => animation.finished)));
      await exit.asElement().click();
      await shell.waitForSelector('.tenant-sider', {hidden:true});
      assert.equal(await allowed(shield.revision), false);
    }
    const secondAccount = 'newadmin@tenant.example';
    await logout();
    const second = await login(shell, true);
    await visible(second, '#shieldScan');
    await second.click('#shieldScan');
    await second.click('#shieldAllow');
    await fill(second, '#shieldCode', (await state(tenant, secondAccount)).code);
    await second.click('#shieldVerify');
    await visible(second, '#shieldEnter');
    await second.click('#shieldEnter');
    await moduleFrame(shell, '#accountRows tr', '账户管理');
    assert.equal((await state(tenant, secondAccount)).bound, true);
    await logout();
    const again = await login(shell);
    await visible(again, '#shieldAllow');
    assert.equal(await again.$('#shieldScan'), null);
    await again.click('#shieldAllow');
    await fill(again, '#shieldCode', shield.code);
    await again.click('#shieldVerify');
    await visible(again, '#shieldEnter');
    await again.click('#shieldEnter');
    const accounts = await moduleFrame(shell, '#accountRows tr', '账户管理');
    const resetSelector = '[data-modal="重置 2FA ' + secondAccount + '"]';
    assert.match(await accounts.$eval('#view-accounts [data-system-mfa]', el => el.innerText), /安全盾/);
    await accounts.focus(resetSelector);
    await page.keyboard.press('Enter');
    await visible(accounts, '#accountOperatorOtp');
    await fill(accounts, '#accountActionReason', '管理员已更换手机');
    const submitReset = async code => {
      await fill(accounts, '#accountOperatorOtp', code);
      await accounts.click('[data-account-action] button[type=submit]');
    };
    await submitReset('123456');
    await visible(accounts, '[data-account-action] [data-error]');
    assert.equal((await state(tenant, secondAccount)).bound, true);
    await submitReset(shield.code);
    await accounts.waitForSelector('#accountOperatorOtp', {hidden:true});
    assert.equal((await state(tenant, secondAccount)).bound, false);
    assert.equal(await allowed(shield.revision), true);
    console.log('PASS 两人各自重绑、已绑定账号再次登录、租户端使用临时码重置其他账号');

    assert.equal((await merchantState(xinghe)).bound, false);
    await merchantShieldLogin(xinghe, { retry:true });
    assert.equal((await merchantState(dongsheng)).bound, false);
    await surface('tenant');
    await merchantShieldLogin(xinghe);
    await surface('tenant');
    await merchantShieldLogin(dongsheng);
    assert.equal((await merchantState(xinghe)).bound, true);
    assert.equal(await allowed(shield.revision), true);
    assert.deepEqual(await merchantState(xinghe, other), outsideMerchant);
    console.log('PASS 商户跟随安全盾、超时拒绝与重试、旧码拦截、已绑定免扫码、两商户独立且租户会话保留');

    const google = await switchTo('google');
    assert.notEqual(google.code, original.code);
    const googleShell = await surface('tenant');
    const bind = await login(googleShell);
    await visible(bind, '#bindPanel');
    assert.match(await bind.$eval('#brandTitle', node => node.innerText), /重新绑定/);
    async function submit(code) {
      await bind.$$eval('#bindCodeRow input', (fields, value) => fields.forEach((field, i) => {
        field.value = value[i];
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }), code);
      await bind.click('#bindBtn');
    }
    await submit(original.code);
    await visible(bind, '#bindOtpError');
    assert.equal(await allowed(google.revision), false);
    await submit(google.code);
    await visible(bind, '#bindResult');
    assert.equal(await allowed(google.revision), true);
    await bind.click('#bindRouteLink');
    await moduleFrame(googleShell, '#accountRows tr', '账户管理');
    assert.deepEqual(await state(other), baseline);
    const switchedMerchant = await merchantState(xinghe);
    assert.equal(switchedMerchant.method, 'google');
    assert.equal(switchedMerchant.bound, false);
    assert.equal((await merchantState(dongsheng)).bound, false);
    await merchantCode(await merchantCredentials(xinghe), xinghe, '#loginBindOtp', initialMerchant.code);
    assert.equal((await merchantState(dongsheng)).bound, false);
    assert.equal(await allowed(google.revision), true);
    assert.deepEqual(await merchantState(xinghe, other), outsideMerchant);
    console.log('PASS 商户回切 Google 必须重新绑定，历史验证码失效，其他商户和租户身份隔离');
    assert.deepEqual(errors, []);
    console.log('PASS 切回 Google 需重新绑定，旧验证码失效，新码通过');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
