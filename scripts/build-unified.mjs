import { prepareBeautyDocument } from '../src/beauty-document.js';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile, readdir, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The dev-server watcher inherits NODE_ENV=development; embedded delivery bundles must stay production.
process.env.NODE_ENV = 'production';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const script = value => value.replace(/<\/script/gi, '<\\/script');

async function bundleSurface(directory, title) {
  const result = await build({
    root: directory,
    configFile: false,
    publicDir: false,
    plugins: [react()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
      write: false,
      cssCodeSplit: false,
      minify: true,
      lib: { entry: path.join(directory, 'src/main.jsx'), name: 'HuishengDemo', formats: ['iife'] }
    }
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap(bundle => bundle.output);
  const chunks = output.filter(item => item.type === 'chunk');
  if (chunks.length !== 1 || chunks[0].imports.length || chunks[0].dynamicImports.length) {
    throw new Error(`${title} 存在未内联的脚本依赖`);
  }
  const assets = output.filter(item => item.type === 'asset');
  if (assets.some(item => !item.fileName.endsWith('.css'))) throw new Error(`${title} 存在未内联的资源`);
  const sourceDirectory = path.join(directory, 'public/legacy/sources');
  const sources = {};
  for (const file of (await readdir(sourceDirectory)).filter(file => file.endsWith('.html') && file !== 'beauty-risk.html').sort()) {
    sources[file.slice(0, -5)] = await readFile(path.join(sourceDirectory, file), 'utf8');
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${assets.map(item => item.source).join('\n')}</style></head><body><div id="root"></div><script>window.__HS_EMBEDDED_SOURCES__=${json(sources)};</script><script>${script(chunks[0].code)}</script></body></html>`;
}

// Business source stays readable; only the delivery build embeds the document.
const merchantSource = await readFile(path.join(root, 'surfaces/merchant/demo.html'), 'utf8');
const merchantModels = (await Promise.all(['provider-model','settlement-model','tenant-fee-wallet-model'].map(name=>readFile(path.join(root,'src',name+'.js'),'utf8')))).join('\n');
const merchantDocument = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>汇盛支付商户端</title><style>html,body{height:100%;margin:0}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe id="demoFrame" title="汇盛支付商户端页面" referrerpolicy="no-referrer"></iframe><script id="merchant-source" type="application/json">${json(merchantSource)}</script><script>${script(merchantModels)}</script><script>const embedded=document.getElementById('demoFrame').contentDocument;embedded.open();embedded.write(JSON.parse(document.getElementById('merchant-source').textContent));embedded.close();</script></body></html>`;
const beautySource = await readFile(path.join(root, 'surfaces/beauty/demo.html'), 'utf8');
const beautyRoutes = {
  'beauty-order-list': ['beauty-merchant-orders', ''],
  'beauty-wallet-home': ['beauty-wallet', 'home'],
  'beauty-wallet-records': ['beauty-wallet', 'records']
};
const beautyDocuments = {};
for (const [id, [key, boot]] of Object.entries(beautyRoutes)) {
  const source = await readFile(path.join(root, 'surfaces/tenant/public/legacy/sources', key + '.html'), 'utf8');
  beautyDocuments[id] = { source, boot, pageId: id };
}
const beautyModel = await readFile(path.join(root, 'src/beauty-model.js'), 'utf8');
const beautyLayout = await build({
  root, configFile: false, publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false, __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false },
  build: { write: false, cssCodeSplit: false, lib: {
    entry: path.join(root, 'surfaces/beauty/merchant-shell.js'), name: 'BeautyMerchant', formats: ['iife']
  } }
});
const layoutFiles = beautyLayout[0].output;
const layoutJs = layoutFiles.find(file => file.type === 'chunk');
const layoutCss = layoutFiles.find(file => file.fileName.endsWith('.css'));
const layoutLicense = await readFile(path.join(root, 'surfaces/beauty/LICENSE-SnowAdmin'), 'utf8');
const beautyDocument = beautySource
  .replace('<!-- BEAUTY_LAYOUT -->', () => `<style>${layoutCss.source}</style><script>/*! SnowAdmin
${layoutLicense} */
${script(layoutJs.code)}</script>`)
  .replace('<!-- BEAUTY_PAYLOAD -->', () => `<script>${script(beautyModel)};window.prepareBeautyDocument=${script(prepareBeautyDocument.toString())};</script><script id="beauty-documents" type="application/json">${json(beautyDocuments)}</script>`);
const addressDocuments = {};
for (const key of ['amount-level']) {
  addressDocuments[key] = await readFile(path.join(root, 'surfaces/address/sources', key + '.html'), 'utf8');
}
const addressUi = await readFile(path.join(root, 'surfaces/address/portal-ui.js'), 'utf8');
const tenantDirectoryModel = await readFile(path.join(root, 'src/settlement-model.js'), 'utf8');
const cryptoFixtures = await readFile(path.join(root, 'surfaces/tenant/src/crypto-order-fixtures.js'), 'utf8');
const orderModel = await readFile(path.join(root, 'src/usdt-orders.js'), 'utf8');
const payoutFreeze = await readFile(path.join(root, 'src/payout-freeze.js'), 'utf8');
const tenantMfa = await readFile(path.join(root, 'src/tenant-mfa.js'), 'utf8');
const addressModel = await readFile(path.join(root, 'src/address-portal.js'), 'utf8');
const addressDocument = (await readFile(path.join(root, 'surfaces/address/demo.html'), 'utf8'))
  .replace('<!-- ADDRESS_PAYLOAD -->', () => `<script id="address-documents" type="application/json">${json(addressDocuments)}</script>`)
  .replace('<!-- ADDRESS_UI -->', () => `<script>${script(addressUi)}</script>`);
const documents = {
  platform: await bundleSurface(root, '汇盛支付平台端'),
  tenant: await bundleSurface(path.join(root, 'surfaces/tenant'), '汇盛支付租户端'),
  merchant: merchantDocument,
  address: addressDocument,
  beauty: beautyDocument
};
const template = await readFile(path.join(root, 'src/unified.html'), 'utf8');
const payload = Object.entries(documents).map(([id, html]) =>
  `<script id="surface-${id}" type="application/json">${json(html)}</script>`).join('\n');
const demoCashier = await readFile(path.join(root, 'surfaces/tenant/src/recharge-cashier-demo.html'), 'utf8');
const html = template.replace('<!-- CASHIER_DOCUMENT -->', () => `<script id="demo-recharge-cashier" type="application/json">${json(demoCashier)}</script>`).replace('<!-- ADDRESS_MODEL -->', () => `<script>${script(tenantMfa)}</script><script>${script(payoutFreeze)}</script><script>${script(tenantDirectoryModel)}</script><script>${script(cryptoFixtures)}</script><script>${script(addressModel)}</script><script>${script(orderModel)}</script>`).replace('<!-- SURFACE_DOCUMENTS -->', () => payload);
// dist 只保存生成物，清理旧多文件构建资源。
await rm(path.join(root, 'dist'), { recursive: true, force: true });
await mkdir(path.join(root, 'dist'), { recursive: true });
await writeFile(path.join(root, 'index.html'), html);
await writeFile(path.join(root, 'dist/index.html'), html);
console.log(`统一 Demo：各端已打包到一个 index.html（${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB），运行时仅挂载当前端。`);
