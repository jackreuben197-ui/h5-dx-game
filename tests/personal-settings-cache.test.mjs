import test from 'node:test';
import assert from 'node:assert/strict';
import { TexasGamePersonalSettings } from '../.test-build/data/TexasGamePersonalSettings.js';
import { NEX_CARD_BACKS, TABLE_CARD_BACKS } from '../.test-build/config/AppearanceConfig.js';

function storage(t) {
  const values=new Map();
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;});
  return values;
}

test('DX starts with NEX red on all layouts and restores new, legacy and original backs', t => {
  const values = storage(t);
  const open = id => {
    const settings = new TexasGamePersonalSettings('fishbase');
    settings.originalCardBackPreview = 'original.png';
    settings.setFeaturedCardBacks(NEX_CARD_BACKS);
    settings.setAccount(id);
    return settings;
  };
  const settings = open(1);
  for (const layout of ['balanced', 'classic', 'oval', 'original']) {
    settings.updateAppearance({layout});
    assert.equal(settings.selectedCardBack, 'nex-red');
    assert.equal(settings.tableAppearance.cardBack, 'nex-red');
  }
  for (const back of [...NEX_CARD_BACKS, ...TABLE_CARD_BACKS]) {
    settings.updateAppearance({layout:'original', originalLayoutCardBack:back, cardBack:'gold'});
    assert.equal(open(1).tableAppearance.cardBack, back);
    settings.updateAppearance({layout:'classic', cardBack:back, originalLayoutCardBack:'original'});
    assert.equal(open(1).tableAppearance.cardBack, back);
  }
  values.set('moyu_TABLE_PREFERENCES:v1:fishbase:2', JSON.stringify({
    TABLE_APPEARANCE: {layout:'classic', cardBack:'red', originalLayoutCardBack:'original'}
  }));
  settings.setAccount(2);
  assert.equal(settings.selectedCardBack, 'red');
  settings.updateAppearance({layout:'original'});
  assert.equal(settings.tableAppearance.cardBack, 'original');
  settings.setAccount(3);
  assert.equal(settings.selectedCardBack, 'nex-red');
});

test('skins without featured backs start red, migrate hidden defaults and preserve explicit choices', t => {
  const values = storage(t);
  const settings = new TexasGamePersonalSettings('fishbase');
  settings.originalCardBackPreview = 'original.png';
  settings.setAccount(1);
  for (const layout of ['balanced', 'classic', 'oval', 'original']) {
    settings.updateAppearance({layout});
    assert.equal(settings.selectedCardBack, 'red');
    assert.equal(settings.tableAppearance.cardBack, 'red');
  }
  values.set('moyu_TABLE_PREFERENCES:v1:fishbase:2', JSON.stringify({
    TABLE_APPEARANCE: {layout:'classic', cardBack:'original'}
  }));
  settings.setAccount(2);
  assert.equal(settings.selectedCardBack, 'red');
  settings.updateAppearance({cardBack:'blue', originalLayoutCardBack:'original'});
  settings.setAccount(1);
  assert.equal(settings.selectedCardBack, 'red');
  settings.setAccount(2);
  assert.equal(settings.tableAppearance.cardBack, 'blue');
  settings.updateAppearance({layout:'original'});
  assert.equal(settings.tableAppearance.cardBack, 'original');
});

test('remote playback choices default off and persist separately per account',t=>{
  storage(t);
  const prefs=new TexasGamePersonalSettings('fishbase');
  prefs.setAccount(1);prefs.setMuteRemoteAudio(true);prefs.setHideRemoteVideo(true);
  prefs.setAccount(2);assert.deepEqual([prefs.muteRemoteAudio,prefs.hideRemoteVideo],[false,false]);
  const restored=new TexasGamePersonalSettings('fishbase');restored.setAccount(1);
  assert.deepEqual([restored.muteRemoteAudio,restored.hideRemoteVideo],[true,true]);
});

function configure(settings) {
  settings.updateAppearance({layout:'oval',style:'solid',feltColor:'#3296d2',cardBack:'gold',publicCardSize:110,tableTextSize:90,betButtonSize:105});
  settings.setShowBBToStorage(true);
  settings.setDeskTypeToStorage(12);
  settings.setPokerCardTypeToStorage(2);
  settings.setSoundOnToStorage(false);
  settings.setOneKeyMuteToStorage(true);
  settings.setOneKeyPowerSavingToStorage(true);
  settings.setSliderSubmit('release');
  settings.shortCut3ActionsIndex=[1,2,9];
  settings.shortCut5ActionsIndex=[0,1,5,6,9];
  [10,53,98].forEach((value,index)=>settings.setCustomPotRatio(index,value));
  settings.shortCutMode=2;
  [23,47,61,79,100].forEach((value,index)=>settings.setCustomPotRatio(index,value));
}

test('limited layout desk survives re-entry independently of the general desk', async t => {
  storage(t);
  const { effectiveDeskId, selectedSolidFelt } = await import('../.test-build/ui/TableUiConfig.js');
  const catalog = { ids:[30,21], limitedDeskIds:[21], solidFeltUrl:'oval',
    forcedFeltByLayout:{balanced:'ring',oval:'oval'} };
  const open = () => {
    const settings = new TexasGamePersonalSettings('fishbase');
    settings.setDefaultDesk(30);
    settings.setAccount(12);
    return settings;
  };
  const prefs = open();
  prefs.setDeskTypeToStorage(30);
  prefs.updateAppearance({layout:'balanced',style:'legacy',limitedDeskId:21});
  const restored = open();
  assert.equal(effectiveDeskId(restored.appearance,restored.deskType,catalog),21);
  assert.equal(selectedSolidFelt(restored.appearance,catalog,restored.deskType),undefined);
  restored.updateAppearance({limitedDeskId:0});
  const solid = open();
  assert.equal(selectedSolidFelt(solid.appearance,catalog,solid.deskType),'ring');
  solid.updateAppearance({layout:'classic'});
  assert.equal(effectiveDeskId(solid.appearance,solid.deskType,catalog),30);
});

test('fishbase default desk respects legacy choices, solid colors and account switches', t => {
  const saved = storage(t);
  const key = id => 'moyu_TABLE_PREFERENCES:v1:desk-test:' + id;
  saved.set(key(2), JSON.stringify({TABLE_APPEARANCE:{style:'legacy'}}));
  saved.set(key(3), JSON.stringify({TEXAS_DESKTYPE:12}));
  saved.set(key(4), JSON.stringify({TABLE_APPEARANCE:{style:'solid',feltColor:'#3296d2'}}));
  const settings = new TexasGamePersonalSettings('desk-test');
  settings.setDefaultDesk(30);
  settings.setAccount(1);
  assert.equal(settings.appearance.style, 'legacy');
  assert.equal(settings.deskType, 30);
  settings.updateAppearance({cardBack:'gold'});
  settings.setAccount(2);
  assert.equal(settings.deskType, 1);
  settings.setAccount(3);
  assert.equal(settings.deskType, 12);
  assert.equal(settings.appearance.style, 'legacy');
  settings.setAccount(4);
  assert.equal(settings.appearance.style, 'solid');
  assert.equal(settings.appearance.feltColor, '#3296d2');
  settings.setAccount(1);
  assert.equal(settings.deskType, 30);
  assert.equal(settings.appearance.cardBack, 'gold');
});

function snapshot(settings) {
  return {
    appearance:settings.appearance,showBB:settings.showBB,deskType:settings.deskType,
    pokerCardType:settings.pokerCardType,soundOn:settings.soundOn,
    oneKeyMute:settings.oneKeyMute,oneKeyPowerSaving:settings.oneKeyPowerSaving,
    sliderSubmit:settings.sliderSubmit,
    mode:settings.shortCutMode,presets3:settings.shortCut3ActionsIndex,presets5:settings.shortCut5ActionsIndex,
    shortcuts:settings.tableShortcuts,
  };
}

test('all table preferences survive reload and stay isolated by account and brand',t=>{
  storage(t);
  const original=new TexasGamePersonalSettings('mx');original.setAccount(101);
  assert.equal(original.hasSavedSoundPreference,false);
  configure(original);
  const expected=snapshot(original);
  const reloaded=new TexasGamePersonalSettings('mx');reloaded.setAccount(101);
  assert.deepEqual(snapshot(reloaded),expected);
  assert.equal(reloaded.hasSavedSoundPreference,true);
  reloaded.shortCutMode=1;
  assert.deepEqual(reloaded.tableShortcuts.map(cut=>cut.name),['10%','53%','98%']);
  reloaded.shortCutMode=2;
  reloaded.setAccount(102);
  const defaults=snapshot(reloaded);
  assert.equal(defaults.mode,1);assert.equal(defaults.shortcuts.length,3);
  assert.equal(defaults.showBB,false);assert.equal(defaults.soundOn,true);
  assert.equal(defaults.oneKeyMute,false);assert.equal(defaults.oneKeyPowerSaving,false);
  assert.equal(reloaded.hasSavedSoundPreference,false);
  reloaded.setAccount(101);assert.deepEqual(snapshot(reloaded),expected);
  const otherBrand=new TexasGamePersonalSettings('midnight');otherBrand.setAccount(101);
  assert.deepEqual(snapshot(otherBrand),defaults);
  reloaded.setAccount(0);assert.deepEqual(snapshot(reloaded),defaults);
  reloaded.setAccount(101);assert.deepEqual(snapshot(reloaded),expected);
});

test('legacy migration retains appearance and both custom ratio modes without leaking to another account',t=>{
  storage(t);
  const legacy=new TexasGamePersonalSettings();configure(legacy);
  const expected=snapshot(legacy);
  const migrated=new TexasGamePersonalSettings('mx');migrated.setAccount(101);
  assert.deepEqual(snapshot(migrated),expected);
  migrated.shortCutMode=1;
  assert.deepEqual(migrated.tableShortcuts.map(cut=>cut.name),['10%','53%','98%']);
  const reloaded=new TexasGamePersonalSettings('mx');reloaded.setAccount(101);
  assert.deepEqual(reloaded.tableShortcuts,migrated.tableShortcuts);
  reloaded.setAccount(102);
  assert.equal(reloaded.appearance.layout,'balanced');
  assert.equal(reloaded.tableShortcuts[0].name,'1/2');
});

test('reset quick settings persists across reload while keeping the rest of the table preferences',t=>{
  storage(t);
  const settings=new TexasGamePersonalSettings('mx');settings.setAccount(101);configure(settings);
  const appearance=settings.appearance;
  settings.resetQuickSettings();
  const reloaded=new TexasGamePersonalSettings('mx');reloaded.setAccount(101);
  assert.deepEqual(reloaded.appearance,appearance);
  assert.equal(reloaded.showBB,true);assert.equal(reloaded.deskType,12);
  assert.equal(reloaded.pokerCardType,2);assert.equal(reloaded.soundOn,false);
  assert.equal(reloaded.oneKeyMute,true);assert.equal(reloaded.oneKeyPowerSaving,true);
  assert.equal(reloaded.sliderSubmit,'confirm');assert.equal(reloaded.shortCutMode,1);
  assert.deepEqual(reloaded.tableShortcuts.map(cut=>cut.name),['1/2','1.0','1.2']);
  reloaded.shortCutMode=2;
  assert.deepEqual(reloaded.tableShortcuts.map(cut=>cut.name),['1/3','1/2','2/3','1.0','1.2']);
});
