// Responsive layout adapted from SnowAdmin's default layout and drawer-aside (MIT).
import { createApp, h, onMounted, onBeforeUnmount, ref } from 'vue';
import { Drawer, Layout } from '@arco-design/web-vue';
import { IconSafe, IconFile, IconHistory, IconLink, IconList, IconLock, IconMenu } from '@arco-design/web-vue/es/icon';
import '@arco-design/web-vue/es/drawer/style/css.js';
import '@arco-design/web-vue/es/layout/style/css.js';
import './merchant-shell.css';
import { adaptBusinessPage } from './mobile-content.js';
import businessCss from './merchant-responsive.css?inline';

const routes = [
  { id: 'beauty-order-list', title: '订单列表', short: '订单', icon: IconList },
  { id: 'beauty-wallet-home', title: '首页钱包', short: '钱包', icon: IconSafe },
  { id: 'beauty-wallet-records', title: '钱包记录', short: '记录', icon: IconHistory },
  { id: 'beauty-change-password', title: '修改密码', icon: IconLock },
  { id: 'beauty-backup-site', title: '备用网址', icon: IconLink },
  { id: 'beauty-work-orders', title: '我的工单', icon: IconFile }
];
const documents = JSON.parse(document.getElementById('beauty-documents').textContent);
const beauty = window.HSBeautyDemo;
const getRoute = id => routes.find(route => route.id === id) || routes[0];

const BusinessPage = {
  props: ['route', 'tenant'],
  setup(props) {
    const frame = ref(null);
    let dispose;
    onBeforeUnmount(() => dispose?.());
    onMounted(() => {
      const doc = frame.value.contentDocument;
      const { source, boot } = documents[props.route.id];
      const page = window.prepareBeautyDocument(source, {
        surface: 'BEAUTY_MERCHANT', tenantId: props.tenant, pageId: props.route.id, boot
      });
      doc.open();
      doc.write(page.replace('</head>', () => '<style>' + businessCss + '</style></head>'));
      doc.close();
      dispose = adaptBusinessPage(doc);
    });
    return () => h('iframe', { ref: frame, title: '美人桥商户端 · ' + props.route.title });
  }
};

createApp({
  setup() {
    const viewport = matchMedia('(max-width: 680px)');
    const compact = ref(viewport.matches);
    const drawer = ref(false);
    const route = ref(getRoute(location.hash.slice(1)));
    const tenant = ref(beauty.currentTenantId);
    const enabled = ref(beauty.enabled(tenant.value));
    const onResize = () => {
      compact.value = viewport.matches;
      if (!compact.value) drawer.value = false;
    };
    const onHash = () => { route.value = getRoute(location.hash.slice(1)); drawer.value = false; };
    const onAccess = () => {
      tenant.value = beauty.currentTenantId;
      enabled.value = beauty.enabled(tenant.value);
      if (!enabled.value) drawer.value = false;
    };
    viewport.addEventListener('change', onResize);
    window.addEventListener('hashchange', onHash);
    const unsubscribe = beauty.subscribe(onAccess, window);
    onBeforeUnmount(() => {
      viewport.removeEventListener('change', onResize);
      window.removeEventListener('hashchange', onHash);
      unsubscribe?.();
    });
    function open(item) {
      route.value = item;
      drawer.value = false;
      try { history.replaceState(null, '', '#' + item.id); } catch {}
    }
    const navButton = (item, short = false) => h('button', {
      type: 'button', 'data-route': item.id, 'aria-current': route.value.id === item.id ? 'page' : undefined,
      onClick: () => open(item)
    }, [h(item.icon, { 'aria-hidden': 'true' }), h('span', short ? item.short : item.title)]);
    const menu = () => [
      h('div', { class: 'brand' }, [h('strong', '汇盛支付'), h('small', '美人桥商户端')]),
      enabled.value && h('nav', { id: 'menu', 'aria-label': '美人桥商户端导航' }, routes.map(item => navButton(item)))
    ];
    function content() {
      if (!enabled.value) return h('section', { class: 'empty' }, [
        h('h2', '当前租户未开通美人桥业务'), h('p', '请联系平台管理员开通后使用。')
      ]);
      if (!documents[route.value.id]) return h('section', { class: 'empty' }, [
        h('h2', route.value.title), h('p', '当前入口暂无可演示页面。')
      ]);
      return h(BusinessPage, { key: tenant.value + route.value.id, route: route.value, tenant: tenant.value });
    }
    return () => h(Layout, { class: ['shell', compact.value && 'compact'], hasSider: !compact.value }, () => [
      !compact.value && h('aside', menu()),
      h('main', { class: 'workspace' }, [
        h('header', [
          compact.value && enabled.value && h('button', {
            type: 'button', class: 'menu-toggle', 'aria-label': '打开导航菜单', 'aria-expanded': drawer.value,
            onClick: () => { drawer.value = true; }
          }, [h(IconMenu)]),
          h('div', [compact.value && h('small', '美人桥商户'), h('h1', route.value.title)]),
          h('span', { class: 'context' }, tenant.value)
        ]),
        !compact.value && h('div', { class: 'path' }, '美人桥商户端 / ' + route.value.title),
        h('div', { id: 'content' }, [content()]),
        compact.value && enabled.value && h('nav', { class: 'bottom-nav', 'aria-label': '常用页面' },
          routes.slice(0, 3).map(item => navButton(item, true)))
      ]),
      compact.value && h(Drawer, { visible: drawer.value, placement: 'left', width: 220,
        title: '商户导航', footer: false, unmountOnClose: true, onCancel: () => { drawer.value = false; }
      }, { default: menu })
    ]);
  }
}).mount('#merchant-portal');
