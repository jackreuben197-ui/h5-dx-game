import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { NEX_CARD_BACKS } from '../.test-build/config/AppearanceConfig.js';
import { TexasGamePersonalSettings, TABLE_FELT_COLORS, TABLE_CARD_BACKS } from '../.test-build/data/TexasGamePersonalSettings.js';

// Exercise the real event-driven view and settings with deferred asset loading.
const mocks={
  dom:`export class Node {
    constructor(tag,cls='',text=''){this.tagName=tag;this.className=cls;this.textContent=typeof text==='function'?text():text;this.children=[];this.attributes={};this.dataset={};this.hidden=false;this.style={setProperty(k,v){this[k]=v}};}
    append(...nodes){for(const node of nodes){node.parentElement=this;this.children.push(node)}}
    replaceChildren(...nodes){this.children=[];this.append(...nodes)}
    after(node){const parent=this.parentElement;node.parentElement=parent;parent.children.splice(parent.children.indexOf(this)+1,0,node)}
    hasAttribute(k){return Object.hasOwn(this.attributes,k)}
    setAttribute(k,v){this.attributes[k]=v} getAttribute(k){return this.attributes[k]??null} removeAttribute(k){delete this.attributes[k]}
    querySelector(selector){for(const child of this.children){if(child.className.split(' ').includes(selector.slice(1)))return child;const found=child.querySelector(selector);if(found)return found}return null}
    closest(){return null} remove(){} focus(){}
  }
  export function element(...args){return new Node(...args)}`,
  box:'export const componentBox=node=>node;',
  previews:`import {element} from 'qa:dom'; export class LayoutPreview{root=element('img','mx-layout-preview')} export class BettingLayoutPreview{root;constructor(mode){this.root=element('span','mx-betting-layout-preview');this.root.dataset.bettingLayout=mode}} export class DeskPreview{root=element('img','mx-settings-desk-thumb')}`,
  skin:'export const cardBacks='+JSON.stringify(Object.fromEntries([...NEX_CARD_BACKS,...TABLE_CARD_BACKS].map(back=>[back,back+'.svg'])))+';',
  sprites:'export const SpriteAtlas={paint(){}};',
  resources:'export const AppearanceResources={desk:async()=>{},cards:async()=>{}};',
  i18n:'export const i18nMgr={language:"zh_CN",Get:key=>key};',
  labels:'export const i18nLabel={bind(){}};',
};
const aliases={ComponentBox:'box',dom:'dom',TableSkin:'skin',LayoutPreview:'previews',BettingLayoutPreview:'previews',DeskPreview:'previews',SpriteAtlas:'sprites',AppearanceResources:'resources',i18nMgr:'i18n',i18nLabel:'labels'};
const built=await build({stdin:{contents:`export {PersonalSettingsView} from './src/assets/style1/table/components/PersonalSettingsView/PersonalSettingsView.ts';export {AppearanceResources} from 'qa:resources';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',loader:{'.css':'empty'},plugins:[{name:'settings-assets',setup(b){
  b.onResolve({filter:/TexasGamePersonalSettings\.js$/},()=>({path:new URL('../.test-build/data/TexasGamePersonalSettings.js',import.meta.url).href,external:true}));
  b.onResolve({filter:/^qa:|(?:ComponentBox|dom|TableSkin|LayoutPreview|BettingLayoutPreview|DeskPreview|SpriteAtlas|AppearanceResources|i18nMgr|i18nLabel)\.js$/},args=>({path:args.path.startsWith('qa:')?args.path.slice(3):aliases[args.path.split('/').at(-1).replace('.js','')],namespace:'settings-test'}));
  b.onLoad({filter:/.*/,namespace:'settings-test'},args=>({contents:mocks[args.path]}));
}}]});
const {PersonalSettingsView,AppearanceResources}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const next=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return{promise,resolve,reject}};
const find=(view,cls)=>view.root.querySelector('.'+cls);

test('DX keeps six NEX backs above the existing row with a single selection',()=>{
  const settings=new TexasGamePersonalSettings('settings-nex');
  settings.originalCardBackPreview='original.png';
  settings.setFeaturedCardBacks(NEX_CARD_BACKS);
  const view=new PersonalSettingsView(settings);
  const rows=find(view,'mx-settings-appearance-options').children.filter(n=>n.className.split(' ').includes('mx-settings-backs'));
  const visible=()=>rows.flatMap(row=>row.children.filter(b=>!b.hidden));
  const selected=()=>visible().filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.children[0].src);
  assert.deepEqual(rows.map(r=>r.children.length),[6,7]);
  assert.equal(visible().length,12);
  assert.deepEqual(selected(),['nex-red.svg']);
  rows[1].children[1].onclick();
  assert.deepEqual(selected(),['red.svg']);
  settings.updateAppearance({layout:'original'});
  assert.equal(visible().length,13);
  assert.deepEqual(selected(),['nex-red.svg']);
  rows[0].children[5].onclick();
  assert.deepEqual(selected(),['nex-gold.svg']);
  rows[1].children[0].onclick();
  assert.deepEqual(selected(),['original.png']);
  settings.updateAppearance({layout:'classic'});
  assert.deepEqual(selected(),['red.svg']);
  view.destroy();
});

test('each plain card-back choice updates selection while retaining the rest of the table appearance',()=>{
  const settings=new TexasGamePersonalSettings('settings-plain-backs');
  settings.updateAppearance({layout:'balanced',feltColor:'#3296d2',publicCardSize:110,tableTextSize:90,betButtonSize:105});
  const initial={...settings.appearance},view=new PersonalSettingsView(settings),options=find(view,'mx-settings-backs');
  for(const color of TABLE_CARD_BACKS){
    const option=options.children.find(node=>node.getAttribute('aria-label')===color);
    option.onclick();
    assert.deepEqual(settings.appearance,{...initial,cardBack:color});
    assert.equal(option.getAttribute('aria-pressed'),'true');
    assert.equal(options.children.filter(node=>node.getAttribute('aria-pressed')==='true').length,1);
    assert.equal(option.children[0].tagName,'img');
    assert.equal(option.children[0].src,color+'.svg');
  }
  view.destroy();
});

test('table settings show colors with numbered cloths and apply every color in every layout',async()=>{
  AppearanceResources.desk=async()=>{};
  const settings=new TexasGamePersonalSettings('settings-view'),view=new PersonalSettingsView(settings);
  const desks=find(view,'mx-settings-desks'),solid=find(view,'mx-settings-solid'),colors=find(view,'mx-settings-colors');
  const options=find(view,'mx-settings-appearance-options');
  assert.ok(options.children.indexOf(find(view,'mx-settings-backs'))<options.children.indexOf(find(view,'mx-settings-decks')));
  for(const layout of ['original','classic','balanced','oval']){
    settings.updateAppearance({layout});
    for(const color of TABLE_FELT_COLORS){
      desks.children.find(n=>n.dataset.deskId==='3').onclick();await next();
      assert.equal(settings.tableAppearance.style,'legacy');assert.equal(colors.hidden,false);assert.equal(solid.hidden,false);
      assert.equal(find(view,'mx-settings-color-heading').hidden,false);
      colors.children.find(n=>n.getAttribute('aria-label')===color).onclick();
      assert.equal(settings.tableAppearance.style,'solid');assert.equal(settings.tableAppearance.feltColor,color);
      assert.equal(solid.getAttribute('aria-pressed'),'true');
      assert.equal(desks.children.filter(n=>n.getAttribute('aria-pressed')==='true').length,1);
      assert.equal(colors.children.filter(n=>n.getAttribute('aria-pressed')==='true').length,1);
    }
  }
  view.destroy();
});

test('forced layout cloth keeps the picture preference through tint, brightness and re-entry', async () => {
  const { selectedSolidFelt } = await import('../.test-build/ui/TableUiConfig.js');
  const { localStorage } = globalThis;
  const store = new Map();
  if (!localStorage) Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
  }});
  const catalog = {ids:[30,31], image: id => String(id), thumbnail: id => String(id),
    solidFeltUrl:'oval.webp', forcedFeltByLayout:{oval:'oval.webp', balanced:'balanced.webp'}};
  const palette = [{shades:['#123456','#234567','#345678','#456789','#56789a']}];
  const create = () => {
    const settings = new TexasGamePersonalSettings('forced-layout-test');
    settings.setDefaultDesk(30);
    settings.setFeltPalette(palette);
    settings.setAccount(401);
    return settings;
  };
  const settings = create();
  const view = new PersonalSettingsView(settings, {staticDesks: catalog});
  try {
    settings.updateAppearance({layout:'classic'});
    find(view,'mx-settings-desks').children.find(n=>n.dataset.deskId==='31').onclick();
    await next();
    for (const layout of ['oval','balanced']) {
      settings.updateAppearance({layout});
      const visible = find(view,'mx-settings-desks').children.filter(n=>!n.hidden);
      assert.deepEqual(visible,[find(view,'mx-settings-solid')]);
      visible[0].onclick();
      find(view,'mx-felt-families').children[0].onclick();
      find(view,'mx-felt-shades').children[4].onclick();
      await next();
      const saved = create();
      assert.equal(saved.deskType,31);
      assert.equal(saved.appearance.style,'legacy');
      assert.equal(saved.appearance.feltColor,'#56789a');
      assert.equal(selectedSolidFelt(saved.appearance,catalog),catalog.forcedFeltByLayout[layout]);
      assert.equal(find(view,'mx-felt-shades').children[4].getAttribute('aria-pressed'),'true');
      assert.equal(find(view,'mx-settings-solid').getAttribute('aria-pressed'),'true');
    }
    for (const layout of ['original','classic']) {
      settings.updateAppearance({layout});
      assert.equal(selectedSolidFelt(settings.appearance,catalog),undefined);
      const desks = find(view,'mx-settings-desks').children;
      assert.ok(desks.every(n=>!n.hidden));
      assert.equal(desks.find(n=>n.dataset.deskId==='31').getAttribute('aria-pressed'),'true');
    }
    settings.updateAppearance({layout:'classic'});
    find(view,'mx-settings-solid').onclick();
    for (const layout of ['original','classic','oval','balanced']) {
      settings.updateAppearance({layout});
      assert.equal(selectedSolidFelt(settings.appearance,catalog),layout==='balanced'?'balanced.webp':'oval.webp');
    }
  } finally {
    view.destroy();
    if (!localStorage) delete globalThis.localStorage;
  }
});

test('limited layouts share eight pictures and remember their own solid selection', async () => {
  const shared = [22,21,20,19,5,7,9,11];
  const catalog = {ids:[30,...shared,31], limitedDeskIds:shared, solidAfterDeskId:30,
    solidFeltUrl:'oval.webp', forcedFeltByLayout:{oval:'oval.webp',balanced:'balanced.webp'},
    image:id=>String(id), thumbnail:id=>String(id)};
  const settings = new TexasGamePersonalSettings('limited-desk-test');
  settings.setDefaultDesk(30);
  settings.setDeskTypeToStorage(21);
  settings.updateAppearance({layout:'balanced',style:'legacy'});
  const view = new PersonalSettingsView(settings,{staticDesks:catalog});
  const buttons = find(view,'mx-settings-desks').children;
  const solid = find(view,'mx-settings-solid');
  const desk = id => buttons.find(button=>button.dataset.deskId===String(id));
  const active = () => buttons.find(button=>!button.hidden && button.getAttribute('aria-pressed')==='true');
  const layout = layout => settings.updateAppearance({layout});
  try {
    assert.deepEqual(buttons.filter(b=>!b.hidden),[solid,...shared.map(desk)]);
    assert.equal(active(),desk(21));
    for (const id of shared) {
      layout('oval'); desk(id).onclick(); await next();
      for (const mode of ['original','classic','balanced','oval']) {
        layout(mode); assert.equal(active(),desk(id));
      }
    }
    solid.onclick(); layout('balanced'); assert.equal(active(),solid);
    layout('classic'); assert.equal(active(),desk(11));
    desk(5).onclick(); await next();
    desk(31).onclick(); await next();
    layout('balanced'); assert.equal(active(),desk(5));
    assert.equal(find(view,'mx-settings-colors').hidden,true);
    layout('original'); assert.equal(active(),desk(31)); solid.onclick();
    layout('oval'); assert.equal(active(),solid);
    assert.equal(find(view,'mx-settings-colors').hidden,false);
  } finally { view.destroy(); }
});

test('color selection supersedes pending numbered cloth success or failure',async()=>{
  for(const fail of [false,true]){
    const load=deferred();AppearanceResources.desk=()=>load.promise;
    const settings=new TexasGamePersonalSettings('settings-race'),view=new PersonalSettingsView(settings);
    settings.updateAppearance({style:'legacy'});
    find(view,'mx-settings-desks').children.find(n=>n.dataset.deskId==='3').onclick();
    assert.equal(find(view,'mx-personal-settings').getAttribute('aria-busy'),'true');
    find(view,'mx-settings-colors').children.find(n=>n.getAttribute('aria-label')==='#3296d2').onclick();
    if(fail)load.reject(new Error('Old numbered cloth failed'));else load.resolve();
    await next();
    assert.equal(settings.tableAppearance.style,'solid');assert.equal(settings.tableAppearance.feltColor,'#3296d2');
    assert.equal(find(view,'mx-settings-status').textContent,'');
    assert.equal(find(view,'mx-personal-settings').getAttribute('aria-busy'),null);
    view.destroy();
  }
});

test('choosing a felt color retains a pending card face selection',async()=>{
  const load=deferred();AppearanceResources.cards=()=>load.promise;
  const settings=new TexasGamePersonalSettings('settings-cards'),view=new PersonalSettingsView(settings);
  find(view,'mx-settings-decks').children[1].onclick();
  find(view,'mx-settings-colors').children[2].onclick();
  load.resolve();await next();
  assert.equal(settings.pokerCardType,2);assert.equal(settings.tableAppearance.style,'solid');
  view.destroy();
});

test('system settings expose mute-all and power-saving switches defaulting to off across all four table layouts',t=>{
  const values=new Map(),original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;});
  const settings=new TexasGamePersonalSettings('settings-system-switches');
  settings.setAccount(101);
  const view=new PersonalSettingsView(settings);
  const system=find(view,'mx-settings-system');
  assert.equal(system.children.length,4);
  const bySetting=id=>system.children.find(row=>row.dataset.setting===id)?.querySelector('.mx-settings-switch');
  const squeeze=bySetting('cardSqueeze');
  assert.equal(squeeze.getAttribute('aria-checked'),'true');
  squeeze.onclick();
  assert.equal(settings.cardSqueeze,false);
  assert.equal(squeeze.getAttribute('aria-checked'),'false');
  const sound=bySetting('sound'),mute=bySetting('oneKeyMute'),powerSaving=bySetting('oneKeyPowerSaving');
  assert.ok(sound&&mute&&powerSaving);
  assert.equal(mute.getAttribute('aria-checked'),'false');
  assert.equal(powerSaving.getAttribute('aria-checked'),'false');
  for(const layout of ['original','classic','balanced','oval']){
    settings.updateAppearance({layout});
    assert.equal(find(view,'mx-settings-tabs').children[2].hidden,false);
    mute.onclick();
    assert.equal(settings.oneKeyMute,true);
    assert.equal(mute.getAttribute('aria-checked'),'true');
    powerSaving.onclick();
    assert.equal(settings.oneKeyPowerSaving,true);
    assert.equal(powerSaving.getAttribute('aria-checked'),'true');
    mute.onclick();
    powerSaving.onclick();
    assert.equal(settings.oneKeyMute,false);
    assert.equal(settings.oneKeyPowerSaving,false);
    assert.equal(mute.getAttribute('aria-checked'),'false');
    assert.equal(powerSaving.getAttribute('aria-checked'),'false');
  }
  mute.onclick();
  powerSaving.onclick();
  settings.setAccount(102);
  assert.equal(squeeze.getAttribute('aria-checked'),'true');
  assert.equal(mute.getAttribute('aria-checked'),'false');
  assert.equal(powerSaving.getAttribute('aria-checked'),'false');
  settings.setAccount(101);
  assert.equal(squeeze.getAttribute('aria-checked'),'false');
  assert.equal(mute.getAttribute('aria-checked'),'true');
  assert.equal(powerSaving.getAttribute('aria-checked'),'true');
  view.destroy();
});

test('betting layout options render thumbnail previews and update bettingLayout',()=>{
  const settings=new TexasGamePersonalSettings('settings-betting-previews');
  const view=new PersonalSettingsView(settings);
  const group=find(view,'mx-settings-betting-layouts');
  assert.equal(group.children.length,3);
  assert.deepEqual(group.children.map(b=>b.dataset.bettingLayout),['original','round','mixed']);
  for(const option of group.children){
    const preview=option.querySelector('.mx-betting-layout-preview');
    assert.ok(preview,'each betting layout option must include a thumbnail preview');
    assert.equal(preview.dataset.bettingLayout,option.dataset.bettingLayout);
    option.onclick();
    assert.equal(settings.appearance.bettingLayout,option.dataset.bettingLayout);
    assert.equal(option.getAttribute('aria-pressed'),'true');
    assert.equal(group.children.filter(b=>b.getAttribute('aria-pressed')==='true').length,1);
  }
  view.destroy();
});
