import '../../../src/beauty-model.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { mountFrameDocument } from '../../../src/frame-document.js';
import { Layout, Menu, Breadcrumb, Spin, Result, Tag, Button } from '@arco-design/web-react';
import AccountMenu from '../../../src/AccountMenu.jsx';
import { createOwnAccountSession } from '../../../src/own-account-session.js';
import { MODULES, NAV_GROUPS, UTILITY_ITEMS } from './modules.js';
import { prepareEmbeddedDocument } from './embed.js';

const beauty = window.HSBeautyDemo;

// The platform owns the grant in the top document. Storage events reach the tenant iframe
// for both same-tab platform changes and changes made in a different browser tab.
const hasUsdtGrant = id => window.top.HSAddressPortal?.info(id).usdt === true;

const accountSession = createOwnAccountSession({ account: 'admin@tenant.example', baselinePassword: 'Tenant#2026', otp: '246810' });
window.__HSOwnAccountDemo = accountSession;

const Sider = Layout.Sider;
const Header = Layout.Header;
const Content = Layout.Content;
const MenuItem = Menu.Item;
const ItemGroup = Menu.ItemGroup;
const SubMenu = Menu.SubMenu;

function reviewNote(id, usdt) {
  const module = MODULES[id]?.module;
  if (id === 'settings') return '访问域名新增本租户的地址池后台入口。';
  if (id === 'merchantList') return '商户详情可直接编辑配置，并区分各后台登录白名单。';
  if (!usdt) return '';
  if (module === 'reports') return '日终统计新增 USDT、TRX 币种分页。';
  if (module === 'channel-records') return '账户记录新增 USDT、TRX 币种分页。';
  return ({
    merchantCollect:'代收跑量和钱包金额按 CNY、USDT 分行展示。',
    'usdt-recharge-orders':'订单详情默认展示全部字段，可按分类查看。',
    'usdt-merchant-withdrawals':'查看商户下分记录和收款钱包余额。',
    'usdt-merchant-fees':'配置本租户商户的手续费。',
    'usdt-merchant-rates':'维护租户与商户之间的业务汇率。',
    'order-tracking':'可按币种追踪数字货币订单。'
  })[id] || '';
}

const PREPAY_REPORT_IDS = new Set(["channel-collect-prepay-change", "channel-payout-receipt-change"]);
const NAV_ICONS = { home:0, merchantList:1, merchantCollect:1, merchantPayout:1, channels:2, collect:4, payout:4, wallets:4, "order-tracking":5, notifications:4, settings:6, accounts:1, roles:3, security:3, audit:5, "collection-channels":5, "payout-channels":5, "collection-products":2, "payout-products":2 };
const NAV_PATHS = [
  'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M17 4a4 4 0 0 1 0 8M23 21v-2a4 4 0 0 0-3-3.87M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  'm12 3 9 5-9 5-9-5 9-5Zm-9 5v9l9 5 9-5V8M12 13v9',
  'M12 3 3 7v6c0 5 9 9 9 9s9-4 9-9V7l-9-4Zm-4 9 3 3 5-6',
  'M4 5h16v15H4zM4 9h16M8 13h3M8 16h7',
  'M5 3v18M5 6h15M5 12h15M5 18h15M9 4v4M16 10v4M11 16v4',
  'm9 3-1 3-3 1 1 4-2 2 2 3 3-1 3 2 3-2 3 1 2-3-2-2 1-4-3-1-1-3Zm6 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'
];
function NavIcon({ index = 0, small = false }) {
  return <span className={'tenant-nav-icon tone-' + index % 7 + (small ? ' is-small' : '')} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={NAV_PATHS[index % NAV_PATHS.length]} /></svg></span>;
}


// Retired report links resolve to the current merchant collection report.
const resolvePageId = id => id === 'reports' ? 'merchant-collect-daily' : id === 'reconciliation' ? 'home' : id === 'ledger' ? 'wallets' : id;

export default function App() {
  const [activePage, setActivePage] = useState(() => {
    if (new URLSearchParams(window.top.location.search).get('preview') === 'usdt') return 'usdt-recharge-orders';
    const fromHash = resolvePageId(window.location.hash.slice(1));
    return MODULES[fromHash] ? fromHash : 'home';
  });
  const [beautyEnabled, setBeautyEnabled] = useState(() => beauty.enabled(beauty.currentTenantId));
  const [usdtEnabled, setUsdtEnabled] = useState(() => hasUsdtGrant(beauty.currentTenantId));
  const [openKeys, setOpenKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const frameRef = useRef(null);
  const frameHostRef = useRef(null);
  const requestRef = useRef(0);
  const loadingRef = useRef(true);

  const openPage = useCallback(async (pageId, { updateHash = true } = {}) => {
    const request = ++requestRef.current;
    const tenantId = beauty.currentTenantId;
    pageId = resolvePageId(pageId);
    const config = MODULES[pageId] || MODULES.home;
    const resolved = MODULES[pageId] ? pageId : 'home';
    setActivePage(resolved);
    if (config.module === 'usdt' && !hasUsdtGrant(tenantId)) {
      frameHostRef.current?.replaceChildren();
      frameRef.current = null;
      setLoading(false); loadingRef.current = false;
      setError('当前租户未开通 USDT 代收，请联系平台管理员。');
      return;
    }
    if (config.module === 'beauty' && !beauty.enabled(beauty.currentTenantId)) {
      frameHostRef.current?.replaceChildren();
      setLoading(false); loadingRef.current = false;
      setError('当前租户未开通美人桥业务，请联系平台管理员。');
      return;
    }
    if (config.module === 'beauty' || config.module === 'usdt') { frameHostRef.current?.replaceChildren(); frameRef.current=null; }
    setLoading(true);
    loadingRef.current = true;
    setError('');
    try {
      const doc = await prepareEmbeddedDocument(config.sourceKey, config.module, { ...config, id: resolved, tenantId });
      if (config.module === 'usdt' && (tenantId !== beauty.currentTenantId || !hasUsdtGrant(tenantId))) {
        throw new Error('当前租户未开通 USDT 代收，或租户上下文已变化。');
      }
      if (config.module === 'beauty' && tenantId !== beauty.currentTenantId) throw new Error('租户上下文已变化，请重新打开页面。');
      if (config.module === 'beauty' && !beauty.enabled(beauty.currentTenantId)) throw new Error('当前租户未开通美人桥业务，请联系平台管理员。');
      const host = frameHostRef.current;
      if (!host || request !== requestRef.current) return;
      mountFrameDocument(host, doc, { title: '汇盛支付租户端 · ' + config.label, frameRef, dataset: { initialHash: config.initialHash || '', tenantId }, onLoad: () => {
        if (request !== requestRef.current) return;
        if (loadingRef.current) { loadingRef.current = false; setLoading(false); }
      }});
      if (updateHash) {
        // 内页路由由 activePage 管理，不让内页改写外壳地址。
        try { window.history.replaceState(null, '', '#' + resolved); } catch {}
      }
    } catch (err) {
      if (request !== requestRef.current) return;
      setError(String(err?.message || err));
      setLoading(false);
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const page = MODULES[activePage];
    if (page?.module === 'usdt') document.querySelector('.usdt-review-item.arco-menu-selected')?.scrollIntoView({block:'nearest'});
    if (!page?.subgroup) return;
    const key = `${page.group}/${page.subgroup}`;
    setOpenKeys(keys => keys.includes(key) ? keys : [...keys, key]);
  }, [activePage]);

  useEffect(() => beauty.subscribe(id => {
    if (id !== beauty.currentTenantId) return;
    setBeautyEnabled(beauty.enabled(id));
    if (MODULES[activePage]?.module === 'beauty') openPage(activePage);
  }, window), [activePage, openPage]);

  useEffect(() => {
    let previousTenant, previousGrant;
    function sync() {
      const id = beauty.currentTenantId;
      const granted = hasUsdtGrant(id);
      if (previousTenant === id && previousGrant === granted) return;
      const changed = previousTenant !== undefined;
      previousTenant = id; previousGrant = granted;
      setUsdtEnabled(granted);
      if (changed && (['usdt','reports','channel-records','merchants'].includes(MODULES[activePage]?.module) || activePage === 'order-tracking')) openPage(activePage, { updateHash:false });
    }
    sync();
    window.addEventListener('storage', sync);
    const unsubscribe = beauty.subscribe(sync, window);
    return () => { window.removeEventListener('storage', sync); unsubscribe(); };
  }, [activePage, openPage]);

  useEffect(() => () => { requestRef.current++; }, []);

  useEffect(() => { openPage(activePage, { updateHash: false }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 旧壳对外的 postMessage API：内页跨页导航用 hs-unified-open-page（口径不变）
  useEffect(() => {
    const onMessage = (event) => {
      const data = event.data;
      if (data?.type === 'hs-unified-open-page' && MODULES[resolvePageId(data.pageId)]) openPage(data.pageId);
    };
    const onHashChange = () => openPage(window.location.hash.slice(1), { updateHash: false });
    window.addEventListener('message', onMessage);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [openPage]);

  const config = MODULES[activePage] || MODULES.home;
  const isAuthenticationEntry = activePage === 'login';

  return (
    <Layout className={'tenant-shell' + (isAuthenticationEntry ? ' authentication-entry-shell' : '')} style={{ height: '100vh' }}>
      {!isAuthenticationEntry && <Sider className="tenant-sider" width={220} style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="tenant-brand">
          <Tag color="arcoblue" style={{ fontWeight: 600 }}>HS</Tag>
          <span><strong>汇盛支付</strong><br /><small style={{ color: 'var(--color-text-3)' }}>{beauty.currentTenantId === 'HS-TEN-001' ? '汇盛东南亚 · 租户端控制台' : '租户端控制台'}</small></span>
        </div>
        <Menu
          style={{ flex: 1, overflowY: 'auto' }}
          selectedKeys={[MODULES[activePage]?.navId || activePage]}
          openKeys={openKeys}
          onClickSubMenu={(_, keys) => setOpenKeys(keys)}
          onClickMenuItem={(key) => openPage(key)}
        >
          {NAV_GROUPS.filter(group => group.title !== '美人桥业务' || beautyEnabled).map((group) => (
            <ItemGroup key={group.title} title={<span className="tenant-nav-group">{group.title}</span>}>
              {group.subgroups.map(title => (
                <SubMenu key={`${group.title}/${title}`} title={title} className={'tenant-nav-submenu' + (group.items.some(item => item.subgroup === title && reviewNote(item.id,usdtEnabled)) ? ' review-parent' : '')}>
                  {group.items.filter(item => item.subgroup === title).map(item => (
                    <MenuItem key={item.id} className={"tenant-nav-leaf" + (reviewNote(item.id,usdtEnabled) ? " review-leaf" : "") + (PREPAY_REPORT_IDS.has(item.id) ? " tenant-prepay-leaf" : "")}>{PREPAY_REPORT_IDS.has(item.id) && <NavIcon index={4} small />}<span>{item.label}</span></MenuItem>
                  ))}
                </SubMenu>
              ))}
              {group.items.filter(item => !item.subgroup && (MODULES[item.id].module !== 'usdt' || usdtEnabled)).map((item) => (
                <MenuItem key={item.id} className={MODULES[item.id].module === 'usdt' ? 'usdt-review-item' : reviewNote(item.id,usdtEnabled) ? 'review-leaf' : undefined}><NavIcon index={NAV_ICONS[item.id] ?? 4} small /><span>{item.label}</span></MenuItem>
              ))}
            </ItemGroup>
          ))}
        </Menu>
        <div className="tenant-utilities">
          {UTILITY_ITEMS.map(item => (
            <Button
              key={item.id}
              type={activePage === item.id ? 'primary' : 'text'}
              size="small"
              style={{ display: 'block', width: '100%', textAlign: 'left' }}
              onClick={() => openPage(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </Sider>}
      <Layout>
        {!isAuthenticationEntry && <>
          <Header className="tenant-header">
            <h1>{config.label}</h1>
            <div className="tenant-review-actions">
              {usdtEnabled && config.module !== 'usdt' && <Button className="usdt-review-entry" onClick={() => openPage('usdt-recharge-orders')}>查看 USDT 代收</Button>}
              <AccountMenu session={accountSession} onLogout={() => openPage('login')} />
            </div>
          </Header>
          <div className="tenant-pagebar">
            <Breadcrumb>
              <Breadcrumb.Item>租户端</Breadcrumb.Item>
              <Breadcrumb.Item>{config.group}</Breadcrumb.Item>
              {config.subgroup && <Breadcrumb.Item>{config.subgroup}</Breadcrumb.Item>}
              <Breadcrumb.Item>{config.label}</Breadcrumb.Item>
            </Breadcrumb>
            {reviewNote(activePage,usdtEnabled) && <small className="page-review-note">本次调整 · {reviewNote(activePage,usdtEnabled)}</small>}
          </div>
        </>}
        <Content style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          {loading && !error && (
            <div className="frame-overlay"><Spin tip="正在加载专项页面" /></div>
          )}
          {error && (
            <div className="frame-overlay">
              <Result status="error" title={config.module === 'usdt' ? '无法访问此页面' : '页面来源缺失'} subTitle={error} />
            </div>
          )}
          <div ref={frameHostRef} className="embedded-frame-host" />
        </Content>
      </Layout>
    </Layout>
  );
}
