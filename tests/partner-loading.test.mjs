import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('virtual:')) {
      return {
        format: 'module',
        source: `export const resources = {
          rawImages: { 'loading/loadingbg.png': '/bg.png', 'loading/barbg.png': '/bar.png' },
          files: { 'loading/Inter.ttf': '/Inter.ttf' },
        }; export default {};`,
        shortCircuit: true,
      };
    }
    if (url.endsWith('.json')) {
      return {
        format: 'json',
        source: readFileSync(fileURLToPath(url), 'utf8'),
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const { partnerMode } = await import('../.test-build/host/PartnerMode.js');
const { i18nMgr } = await import('../.test-build/i18n/i18nMgr.js');
const { PreloadingView } = await import('../.test-build/assets/style1/table/components/PreloadingView/PreloadingView.js');

function createFakeDom() {
  const created = [];
  function makeNode(tag, ns) {
    const attrs = new Map();
    const classes = new Set();
    const styles = {};
    const node = {
      tagName: tag.toUpperCase(),
      namespaceURI: ns ?? 'http://www.w3.org/1999/xhtml',
      children: [],
      parentNode: null,
      hidden: false,
      draggable: false,
      alt: '',
      textContent: '',
      clientWidth: 390,
      clientHeight: 844,
      dataset: {},
      style: {
        ...styles,
        setProperty(k, v) { this[k] = v; },
      },
      get className() {
        return Array.from(classes).join(' ');
      },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((n) => classes.add(n));
      },
      classList: {
        add(...names) { names.forEach((n) => classes.add(n)); },
        remove(...names) { names.forEach((n) => classes.delete(n)); },
        toggle(name, force) {
          const next = force === undefined ? !classes.has(name) : Boolean(force);
          if (next) classes.add(name); else classes.delete(name);
          return next;
        },
        contains(name) { return classes.has(name); },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'class') {
          classes.clear();
          String(v).split(/\s+/).filter(Boolean).forEach((n) => classes.add(n));
        }
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) {
        attrs.delete(k);
        if (k === 'src') this.src = '';
      },
      append(...nodes) {
        for (const n of nodes) {
          if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
          n.parentNode = this;
          this.children.push(n);
        }
      },
      insertBefore(nodeToInsert, ref) {
        const idx = this.children.indexOf(ref);
        if (nodeToInsert.parentNode) {
          nodeToInsert.parentNode.children = nodeToInsert.parentNode.children.filter((c) => c !== nodeToInsert);
        }
        nodeToInsert.parentNode = this;
        if (idx < 0) this.children.push(nodeToInsert);
        else this.children.splice(idx, 0, nodeToInsert);
        return nodeToInsert;
      },
      replaceChildren(...nodes) {
        this.children.forEach((c) => { c.parentNode = null; });
        this.children = [];
        this.append(...nodes);
      },
      remove() {
        if (this.parentNode) {
          this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
          this.parentNode = null;
        }
      },
      ownerDocument: null,
      addEventListener() {},
      removeEventListener() {},
    };
    node.ownerDocument = doc;
    created.push(node);
    return node;
  }
  const doc = {
    hidden: false,
    createElement: (tag) => makeNode(tag),
    createElementNS: (ns, tag) => makeNode(tag, ns),
    createTextNode: (nodeValue) => ({ nodeValue, parentNode: null }),
    addEventListener() {},
    removeEventListener() {},
  };
  return { doc, created };
}

function findByClass(root, className) {
  if (root.classList?.contains(className)) return root;
  for (const child of root.children ?? []) {
    const found = findByClass(child, className);
    if (found) return found;
  }
  return null;
}

function withDom(fn) {
  const prevDoc = globalThis.document;
  const prevRO = globalThis.ResizeObserver;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevCAF = globalThis.cancelAnimationFrame;
  const { doc } = createFakeDom();
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      partnerMode.clear();
      i18nMgr.setLanguage('cn');
      if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
      if (prevRO === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = prevRO;
      if (prevRAF === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRAF;
      if (prevCAF === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = prevCAF;
    });
}

const sampleArt = {
  portrait: '/art/nex-game/starfield.jpg',
  wide: '/art/nex-game/starfield_pc.jpg',
  track: '/art/nex-game/barbg.png',
  fill: '/art/nex-game/progressbar.png',
  motion: {
    planet: '/art/nex-game/planet.png',
    halo: '/art/nex-game/orbit_halo.png',
    wordmarkGlow: '/art/nex-game/wordmark_glow.png',
    flare: '/art/nex-game/bar_flare.png',
  },
  partner: {
    starfield: '/art/partner/starfield.webp',
    pilot: '/art/partner/pilot.webp',
    wordmark: '/art/partner/nex-poker.png',
  },
};

test('non-partner versions keep the original NEX-GAME loading screen and never preload partner art', () =>
  withDom(async () => {
    await i18nMgr.initLanguage();
    partnerMode.clear();
    const view = new PreloadingView(() => {}, sampleArt);
    const urls = view.preloadImages();
    assert.equal(view.root.classList.contains('mx-nex-loading'), true);
    assert.equal(view.root.classList.contains('mx-nex-poker-active'), false);
    assert.equal(findByClass(view.root, 'mx-np-stage'), null);
    assert.ok(urls.includes(sampleArt.motion.planet));
    assert.ok(!urls.some((u) => u.includes('/partner/')));
    view.destroy();
  }));

test('Version D (partnerMode active) uses the NEX POKER loading screen and only preloads partner art', () =>
  withDom(async () => {
    await i18nMgr.initLanguage();
    partnerMode.set({ partnerId: 7, token: 'tok', entryMode: 1 }, () => {});
    const view = new PreloadingView(() => {}, sampleArt);
    const urls = view.preloadImages();
    assert.equal(view.root.classList.contains('mx-nex-poker-active'), true);
    assert.equal(view.root.classList.contains('mx-nex-loading'), false);
    assert.deepEqual(urls, [
      sampleArt.partner.starfield,
      sampleArt.partner.pilot,
      sampleArt.partner.wordmark,
    ]);
    const stage = findByClass(view.root, 'mx-np-stage');
    assert.ok(stage);
    assert.equal(stage.hidden, false);
    assert.equal(stage.style.backgroundImage, `url("${sampleArt.partner.starfield}")`);
    const target = { roomID: 1, matchID: 0, roomType: 0 };
    view.render({ phase: 'loading', progress: 0, target, table: null, error: null });
    assert.equal(findByClass(stage, 'mx-np-title').textContent, '正在进入牌桌');
    assert.equal(findByClass(stage, 'mx-np-hint').style.visibility, 'visible');
    view.render({ phase: 'entering', progress: 1, target, table: null, error: null });
    assert.equal(findByClass(stage, 'mx-np-pct').textContent, '100%');
    assert.equal(findByClass(stage, 'mx-np-title').textContent, '牌桌已就绪');
    assert.equal(findByClass(stage, 'mx-np-hint').style.visibility, 'hidden');
    assert.equal(findByClass(stage, 'mx-np-bar').getAttribute('aria-valuenow'), '100');
    view.render({ phase: 'table', progress: 1, target, table: {}, error: null });
    assert.equal(stage.hidden, true);
    assert.equal(stage.style.backgroundImage, 'none');
    view.destroy();
  }));

test('switching partnerMode dynamically swaps between NEX-GAME and NEX POKER loading screens', () =>
  withDom(async () => {
    await i18nMgr.initLanguage();
    const view = new PreloadingView(() => {}, sampleArt);
    const target = { roomID: 9, matchID: 0, roomType: 0 };
    view.render({ phase: 'loading', progress: 0.4, target, table: null, error: null });
    assert.equal(view.root.classList.contains('mx-nex-loading'), true);
    assert.equal(view.root.classList.contains('mx-nex-poker-active'), false);

    partnerMode.set({ partnerId: 42, token: 'p42', entryMode: 2 }, () => {});
    assert.equal(view.root.classList.contains('mx-nex-poker-active'), true);
    assert.equal(view.root.classList.contains('mx-nex-loading'), false);
    const stage = findByClass(view.root, 'mx-np-stage');
    assert.ok(stage);
    assert.equal(stage.hidden, false);

    partnerMode.clear();
    assert.equal(view.root.classList.contains('mx-nex-poker-active'), false);
    assert.equal(view.root.classList.contains('mx-nex-loading'), true);
    assert.equal(stage.hidden, true);
    view.destroy();
  }));

test('Version D loading text resolves in all four languages', async () => {
  await i18nMgr.initLanguage();
  try {
    const cases = [
      ['cn', '正在进入牌桌', '牌桌已就绪', '首次加载可能需要一点时间，请稍候'],
      ['zh', '正在進入牌桌', '牌桌已就緒', '首次載入可能需要一點時間，請稍候'],
      ['en', 'Entering table', 'Table ready', 'First load may take a moment, please wait'],
      ['pt', 'Entrando na mesa', 'Mesa pronta', 'O primeiro acesso pode levar um pouco mais de tempo.'],
    ];
    for (const [locale, entering, ready, hint] of cases) {
      i18nMgr.setLanguage(locale);
      assert.equal(i18nMgr.Get('MX_EnteringTable'), entering);
      assert.equal(i18nMgr.Get('MX_TableReady'), ready);
      assert.equal(i18nMgr.Get('MX_FirstLoadingHint'), hint);
    }
  } finally {
    i18nMgr.setLanguage('cn');
  }
});
