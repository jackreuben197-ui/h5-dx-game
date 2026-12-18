import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveEmojiResources,findEmojiProp,emojiProtocolType} from '../.test-build/logic/EmojiResources.js';
import {normalizeResourceLocale} from '../.test-build/i18n/resourceLocale.js';
import {RemoteEmojiImage} from '../.test-build/assets/style1/effects/RemoteEmojiImage.js';
import {RemoteEmojiPlayer} from '../.test-build/assets/style1/effects/RemoteEmojiPlayer.js';

const config={default_lang:'zh_CN',resources:[
 {lang:'zh_CN',animation_url:'https://cdn.test/cn.webp',sound_url:'https://cdn.test/cn.mp3'},
 {lang:'es_ES',animation_url:'https://cdn.test/es.webp',sound_url:''},
]};
test('maps all 14 standard language codes and H5/CC aliases',()=>{
 const entries={zh_CN:['cn','zh-CN','zh_hans'],zh_TW:['zh','tw','zh-TW','zh-Hant'],en_US:['en','en-US'],pt_BR:['pt','br','pt-PT'],de_DE:['de','de-DE'],es_ES:['es','es-MX'],fr_FR:['fr','fr-FR'],hi_IN:['hi','hi-IN'],it_IT:['it','it-IT'],ja_JP:['ja','jp','ja-JP'],ko_KR:['ko','kr','ko-KR'],ru_RU:['ru','ru-RU'],th_TH:['th','th-TH'],vi_VN:['vi','vn','vi-VN']};
 for(const [expected,aliases] of Object.entries(entries)) for(const alias of [expected,...aliases]) assert.equal(normalizeResourceLocale(alias),expected,alias);
 assert.equal(normalizeResourceLocale('unsupported'),undefined);
});
test('resolves fields independently; unconfigured, malformed or local-only resources never restore built-in emoji',()=>{
 assert.deepEqual(resolveEmojiResources(config,'es'),{animationUrls:['https://cdn.test/es.webp','https://cdn.test/cn.webp'],soundUrl:'https://cdn.test/cn.mp3'});
 assert.deepEqual(resolveEmojiResources(config,'unknown'),{animationUrls:['https://cdn.test/cn.webp'],soundUrl:'https://cdn.test/cn.mp3'});
 for(const value of [null,undefined,{resources:[]},{resources:null},{default_lang:'cn',resources:[{lang:'cn',animation_url:'spine/emoji/local.skel'}]}]) assert.equal(resolveEmojiResources(value,'es'),null);
 assert.equal(findEmojiProp([], {type:710}),undefined);
 const list=[{propType:1,propCode:'smoke'},{propType:1,propCode:'brand-new'},{propType:4,propCode:'throw'}];
 assert.equal(findEmojiProp(list,{type:710}),list[0]);
 assert.equal(findEmojiProp(list,{type:0,propCode:'brand-new'}),list[1]);
 assert.equal(findEmojiProp(list,{type:710,propCode:'unknown'}),undefined);
 assert.equal(findEmojiProp(list,{type:0,propCode:'throw'}),undefined);
 assert.equal(emojiProtocolType('smoke'),710);assert.equal(emojiProtocolType('brand-new'),0);
});
function image(){return {hidden:false,src:'',style:{},removeAttribute(){this.src='';},remove(){this.removed=true;}};}
test('remote image falls back on loading failure and ignores old callbacks after replacement/destruction',()=>{
 const img=image(),view=new RemoteEmojiImage(img);let loaded=0,failed=0;
 view.load(['https://cdn.test/es.webp','https://cdn.test/cn.webp'],()=>loaded++,()=>failed++);
 const oldLoad=img.onload;assert.equal(img.hidden,true);img.onerror();assert.equal(img.src,'https://cdn.test/cn.webp');
 oldLoad();assert.equal(loaded,0);img.onload();assert.equal(loaded,1);assert.equal(img.hidden,false);
 view.load(['https://cdn.test/replacement.webp']);const stale=img.onload;view.destroy();stale();assert.equal(img.hidden,true);assert.equal(img.src,'');assert.equal(failed,0);
});
test('remote image timeouts exhaust only CMS candidates and clear the loading state',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const img=image(),view=new RemoteEmojiImage(img);let failures=0;
 view.load(['https://cdn.test/es.webp','https://cdn.test/cn.webp'],()=>assert.fail('unexpected load'),()=>failures++);
 t.mock.timers.tick(15000);assert.equal(img.src,'https://cdn.test/cn.webp');
 t.mock.timers.tick(15000);assert.equal(failures,1);assert.equal(img.hidden,true);assert.equal(img.src,'');view.destroy();
});
test('seat playback follows CSS-scaled avatars, replaces each sender and cleans sound/images on hide, leave and destroy',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const listeners=new Map(),frames=new Map(),images=[],stops=[],played=[];let frameID=0;
 const original={document:globalThis.document,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
 globalThis.document={hidden:false,createElement(){const img=image();images.push(img);return img;},addEventListener(event,fn){listeners.set(event,fn);},removeEventListener(event){listeners.delete(event);}};
 globalThis.requestAnimationFrame=callback=>{frames.set(++frameID,callback);return frameID;};
 globalThis.cancelAnimationFrame=id=>frames.delete(id);
 const layer={clientWidth:400,clientHeight:800,getBoundingClientRect:()=>({left:20,top:40,width:200,height:400}),append(){}};
 const sound={playExternalEffect(url){played.push(url);const stop=()=>stops.push(url);return stop;}};
 const player=new RemoteEmojiPlayer(layer,sound,{emojiDurationMs:3000,emojiSizeRatio:1.8,emojiAnchorY:.25});
 const resources=resolveEmojiResources(config,'es');let seated=true;
 const anchor=()=>seated?{left:60,top:120,width:40,height:40}:null;
 const draw=()=>{const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn());};
 try{
  player.play(104,resources,anchor);images[0].onload();draw();
  assert.equal(images[0].style.left,'120px');assert.equal(images[0].style.top,'180px');assert.equal(images[0].style.width,'144px');
  assert.deepEqual(played,['https://cdn.test/cn.mp3']);
  player.play(104,resources,anchor);assert.equal(images[0].removed,true);assert.equal(stops.length,1);images[1].onload();
  t.mock.timers.tick(3000);assert.equal(images[1].removed,true);assert.equal(frames.size,0);assert.equal(stops.length,2);
  player.play(105,resources,anchor);images[2].onload();seated=false;draw();assert.equal(images[2].removed,true);assert.equal(stops.length,3);
  seated=true;player.play(104,resources,anchor);images[3].onload();document.hidden=true;listeners.get('visibilitychange')();assert.equal(images[3].removed,true);assert.equal(stops.length,4);
  document.hidden=false;player.play(104,resources,anchor);const late=images[4].onload;player.destroy();late();assert.equal(played.length,4);assert.equal(listeners.size,0);assert.equal(frames.size,0);
 }finally{player.destroy();for(const [key,value] of Object.entries(original)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});

test('an in-flight seat emoji immediately reloads current receiver resources without replaying identical language settings',()=>{
 const original={document:globalThis.document,requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
 const images=[],sounds=[],stops=[];let language='es';
 globalThis.document={hidden:false,createElement(){const img=image();images.push(img);return img;},addEventListener(){},removeEventListener(){}};
 globalThis.requestAnimationFrame=()=>1;globalThis.cancelAnimationFrame=()=>{};
 const layer={append(){}};
 const player=new RemoteEmojiPlayer(layer,{playExternalEffect(url){sounds.push(url);return()=>stops.push(url);}},{emojiDurationMs:3000,emojiSizeRatio:1.8,emojiAnchorY:.25});
 try{
  const resolve=()=>resolveEmojiResources(config,language);
  player.play(104,resolve(),()=>({left:0,top:0,width:40,height:40}),resolve);images[0].onload();
  player.refreshResources();assert.equal(images.length,1);
  language='zh_CN';player.refreshResources();assert.equal(images[0].removed,true);assert.equal(stops.length,1);assert.equal(images[1].src,'https://cdn.test/cn.webp');
  images[1].onload();assert.equal(sounds.length,2);
 }finally{player.destroy();for(const [key,value] of Object.entries(original)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
