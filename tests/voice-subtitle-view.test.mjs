import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { EventSource } from '../.test-build/binding/EventSource.js';
import { TableMedia } from '../.test-build/media/TableMedia.js';

// Keep the real view, component config and event bindings; supply only a DOM boundary.
const built=await build({
  entryPoints:['src/assets/style1/table/components/VoiceSubtitleView/VoiceSubtitleView.ts'],
  bundle:true,write:false,format:'esm',
  plugins:[{name:'subtitle-view-test',setup(b){
    b.onResolve({filter:/TableMedia\.js$/},()=>({path:new URL('../.test-build/media/TableMedia.js',import.meta.url).href,external:true}));
    b.onResolve({filter:/\/dom\.js$/},()=>({path:'dom',namespace:'subtitle-test'}));
    b.onLoad({filter:/.*/,namespace:'subtitle-test'},()=>({contents:`
      export function element(tag,className,text='') {
        return {tag,className,textContent:text,children:[],style:{},dataset:{},hidden:false,
          append(...nodes){this.children.push(...nodes)},
          replaceChildren(...nodes){this.children=nodes},setAttribute(){},remove(){}};
      }
    `}));
  }}],
});
const {VoiceSubtitleView}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));

test('subtitle packets and media state changes independently refresh the view and detach on destroy',()=>{
  const media=Object.assign(new EventSource(),{
    joined:true,voiceTranslationActive:false,subtitleEnabled:true,subtitleHistory:[],activeSubtitles:[],
    data:{snapshot:{playersList:[{userRid:9,name:'Alice'}]}},
  });
  const view=new VoiceSubtitleView(media);
  assert.equal(view.root.hidden,true);
  const entry={speakerUid:9,sourceLang:'en-US',targetLang:'zh-CN',text:'好牌！'};
  media.voiceTranslationActive=true;media.subtitleHistory=[entry];media.activeSubtitles=[entry];
  media.emit(TableMedia.SUBTITLE);
  assert.equal(view.root.hidden,false);
  const stack=view.root.children[0].children[0];
  assert.equal(stack.children.length,1);
  assert.equal(stack.children[0].children[1].textContent,'好牌！');
  media.joined=false;media.emit(TableMedia.CHANGE);
  assert.equal(view.root.hidden,true);
  media.joined=true;media.emit(TableMedia.CHANGE);
  assert.equal(view.root.hidden,false);
  view.destroy();media.joined=false;media.activeSubtitles=[];
  media.emit(TableMedia.CHANGE);media.emit(TableMedia.SUBTITLE);
  assert.equal(view.root.hidden,false,'destroy must remove both event subscriptions');
  assert.equal(stack.children.length,1);
});
