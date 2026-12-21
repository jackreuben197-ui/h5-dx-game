import { partnerMode } from '../../../../../host/PartnerMode.js';
import { resourceURL } from '../../ResourcePath.js';
import config from './config.json';
import { ChatEmojiView } from '../ChatEmojiView/ChatEmojiView.js';
import type { RoomRecords } from '../../../../../core/RoomRecords.js';
import Chat, { type TexasChatMessage } from '../../../../../data/TexasGameRoomDataChat.js';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { element } from '../../dom.js';
import { SpriteAtlas } from '../../SpriteAtlas.js';
import { RecordDialogView } from '../RecordDialogView/RecordDialogView.js';
import { DanmuView } from '../DanmuView/DanmuView.js';
import '../../chat.css';
const WINDOW_SIZE=50;
const PAGE_STEP=20;
/** CC UIChatDlg: cached history, incremental rows, top paging, fixed composer. */
export class TableChatView {
  readonly button=element('button','mx-chat-button');
  readonly support=element('button','mx-support-button mx-table-tool-button');
  readonly dialog:RecordDialogView;
  readonly danmu=new DanmuView();
  private emoji:ChatEmojiView;
  private list=element('div','mx-chat-list');
  private welcome=element('p','mx-chat-welcome');
  private input=element('input','mx-chat-input');
  private send=element('button','mx-chat-send');
  private quick=element('div','mx-chat-quick');
  private quickButton=element('button','mx-chat-quick-button');
  private sending=false;
  private bindings=new BindingScope(this);
  private rows=new Map<TexasChatMessage,HTMLElement>();
  private visible:readonly TexasChatMessage[]=[];
  private archivePages:{before:number;newest:number}[]=[];
  private archiveEnd?:number;
  private archiveCursor?:number;
  private pageRequest?:object;
  private offPartner: () => void;
  private dead=false;private quickData:unknown=[];
  constructor(private records:RoomRecords,private error:(e:unknown)=>void, private art?: import('../../../../../ui/TableEffectArt.js').TableEffectArt){
    this.offPartner=partnerMode.subscribe(()=>{this.support.hidden=partnerMode.isHidden('customer_service');});
    this.support.hidden=partnerMode.isHidden('customer_service');
    const data=records.data;
    window.visualViewport?.addEventListener('resize',this.fitKeyboard);
    window.visualViewport?.addEventListener('scroll',this.fitKeyboard);
    window.addEventListener('h5:viewport-stable',this.fitKeyboard);
    const assets = {send:resourceURL(config.paths.send),quick:resourceURL(config.paths.quick),panel:resourceURL(config.paths.panel)};
    this.dialog=new RecordDialogView(()=>`${data.record?.name??''}\n#${records.target.roomID}`,()=>this.close(),'left',config.layout.dockTop);
    this.dialog.root.classList.add('mx-chat-dialog');
    this.emoji=new ChatEmojiView(this.dialog.body, data.emoji);this.dialog.panel.append(this.emoji.root);
    for(const [key,url] of Object.entries(assets))this.dialog.root.style.setProperty(`--chat-${key}`,`url("${url}")`);
    SpriteAtlas.paint(this.button,config.paths.chat);this.button.append(element('span','',()=>i18nMgr.Get('MX_Chat')));
    this.button.hidden=!!data.mtt;this.button.onclick=()=>this.open();
    this.support.type='button';
    this.support.style.setProperty('--mx-tool-background',`url("${resourceURL(config.paths.toolBackground)}")`);
    const supportBackground=element('span','mx-table-tool-background');supportBackground.setAttribute('aria-hidden','true');
    const supportIcon=element('img','mx-table-tool-icon mx-support-icon');supportIcon.alt='';supportIcon.draggable=false;
    supportIcon.src=resourceURL(config.paths.support);
    this.support.append(supportBackground,element('span','mx-support-label',()=>i18nMgr.Get('MX_Support')),supportIcon);
    this.support.onclick=()=>void records.supportChat?.().catch(error);
    this.input.maxLength=80;
    i18nLabel.bind(this.input,()=>i18nMgr.Get(data.chat.sendBlockedKey??'UIWallet_Text10'),'placeholder');
    i18nLabel.bind(this.input,()=>i18nMgr.Get('MX_Chat'),'aria-label');
    this.send.setAttribute('aria-label',i18nMgr.Get('MX_ChatSend'));
    this.send.onclick=()=>void this.submit();this.input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void this.submit();}};
    this.quickButton.type='button';
    this.quickButton.setAttribute('aria-label',i18nMgr.Get('MX_ChatQuick'));
    this.setQuickOpen(false);
    this.quickButton.onclick=()=>{this.syncPermissions();if(!this.quickButton.disabled)this.setQuickOpen(this.quick.hidden);};
    const inputField=element('div','mx-chat-input-field');inputField.append(this.input);
    const composer=element('div','mx-chat-composer');composer.append(inputField,this.quickButton,this.send);
    this.dialog.body.append(this.welcome,this.list);this.dialog.footer.append(this.quick,composer);
    this.dialog.body.onscroll=()=>this.onScroll();
    this.bindings.bind({chat:data.chat});
    this.syncPermissions();
  }
  open():void{
    if(this.records.data.mtt)return;
    this.syncPermissions();this.records.data.chat.setChatDialogOpen(true);this.input.value='';this.dialog.show(true);this.fitKeyboard();this.showLatest();
    void this.records.chatHistory?.(false,this.records.data.chat.needsLatestHistorySync).catch(this.error);
    void this.records.chatQuickMessages?.().then(raw=>{if(!this.dead){this.quickData=raw;this.renderQuick();}}).catch(this.error);
  }
  close():void{this.records.data.chat.setChatDialogOpen(false);this.dialog.show(false);this.setQuickOpen(false);this.clearRows();}
  private async submit(text=this.input.value,clearInput=true):Promise<void>{
    this.syncPermissions();
    if(this.dead||this.send.disabled||!text.trim())return;this.sending=true;this.syncPermissions();
    try{await this.records.sendChat?.(text,true);if(!this.dead&&clearInput&&this.input.value===text)this.input.value='';}
    catch(e){this.error(e);}finally{this.sending=false;if(!this.dead)this.syncPermissions();}
  }
  syncPermissions():void{
    const key=this.records.data.chat.sendBlockedKey,blocked=key!==null;
    if(blocked&&!this.input.disabled)this.input.blur();
    this.input.disabled=blocked;this.send.disabled=blocked||this.sending;this.quickButton.disabled=blocked||this.sending;
    this.input.placeholder=i18nMgr.Get(key??'UIWallet_Text10');
    if(blocked)this.setQuickOpen(false);
  }
  @bindEvent(Chat.NEW_MESSAGE_ALERT_CHANGED,'chat')
  private alert():void{this.button.classList.toggle('mx-chat-unread',this.records.data.chat.hasNewMessageAlert);}
  private clearRows():void{
    this.pageRequest=undefined;
    this.archivePages.length=0;
    this.archiveEnd=undefined;
    this.archiveCursor=undefined;
    this.emoji.clear();
    this.list.replaceChildren();
    this.rows.clear();
    this.visible=[];
    this.welcome.textContent='';
    this.welcome.hidden=true;
  }

  private showLatest():void{
    if(this.dead||this.dialog.root.hidden)return;
    this.drawRows(this.records.data.chat.messages.slice(-WINDOW_SIZE),true);
  }

  // Reuse overlapping rows. Measure in layout pixels so the scaled table and the
  // sliding panel do not change the scroll correction for variable-height messages.
  private drawRows(messages:readonly TexasChatMessage[],bottom=false):void{
    if(this.dead||this.dialog.root.hidden)return;
    const body=this.dialog.body,chat=this.records.data.chat;
    this.pageRequest=undefined;
    if(messages[0]!==this.visible[0])this.archiveCursor=undefined;
    if(bottom||messages[0]===chat.messages[0])this.archivePages.length=0;
    const keep=new Set(messages);
    const anchor=bottom?undefined:this.visible.find(message=>keep.has(message));
    const node=anchor&&this.rows.get(anchor);
    const offset=node?node.offsetTop-body.scrollTop:0;
    for(const [message,row] of this.rows){
      if(!keep.has(message)){row.remove();this.rows.delete(message);}
    }
    let cursor=this.list.firstElementChild;
    for(const message of messages){
      let row=this.rows.get(message);
      if(!row){row=this.message(message);this.rows.set(message,row);}
      if(row!==cursor)this.list.insertBefore(row,cursor);
      cursor=row.nextElementSibling;
    }
    this.visible=messages;
    this.welcome.textContent=chat.prologue??'';
    this.welcome.hidden=!chat.prologue||messages[0]!==chat.messages[0];
    this.emoji.sync();
    if(bottom)this.scrollBottom();
    else if(node)body.scrollTop=node.offsetTop-offset;
  }

  private nearBottom():boolean{
    const body=this.dialog.body;
    return body.scrollHeight-body.scrollTop-body.clientHeight<=80;
  }

  @bindEvent(Chat.MESSAGE_ADDED,'chat')
  private messageAdded():void{
    if(this.dead||this.dialog.root.hidden)return;
    const messages=this.records.data.chat.messages;
    if(!this.visible.length||(this.visible.at(-1)===messages.at(-2)&&this.nearBottom()))this.showLatest();
  }

  @bindEvent(Chat.HISTORY_PAGE_MERGED,'chat')
  private historyChanged(added:TexasChatMessage[],initial:boolean):void{
    if(this.dead||this.dialog.root.hidden)return;
    const messages=this.records.data.chat.messages;
    if(!this.visible.length){this.showLatest();return;}
    const first=messages.indexOf(this.visible[0]!);
    if(first<0)return;
    if(initial&&this.nearBottom()&&messages.length-first<=this.visible.length+added.length){
      this.showLatest();
    }else if(!initial&&this.dialog.body.scrollTop<20&&first>0){
      this.drawRows(messages.slice(0,WINDOW_SIZE));
    }else if(initial){
      this.drawRows(messages.slice(first,first+WINDOW_SIZE));
    }
  }

  @bindEvent(Chat.HISTORY_RESET,'chat')
  private historyReset():void{this.clearRows();}

  private onScroll():void{
    const body=this.dialog.body,chat=this.records.data.chat;
    if(this.dead||this.dialog.root.hidden||!this.visible.length||this.pageRequest)return;
    const messages=chat.messages;
    if(body.scrollTop<20){
      const first=messages.indexOf(this.visible[0]!);
      if(first>0){
        const start=Math.max(0,first-PAGE_STEP);
        this.drawRows(messages.slice(start,start+WINDOW_SIZE));
      }else if(!chat.historyLoading){
        if(first<0||messages.length===Chat.CACHE_LIMIT){
          const before=this.archiveCursor??this.visible[0]!.id??chat.oldestHistoryID;
          if(before!==null&&before!==this.archiveEnd)void this.readArchive(before,true);
        }else if(chat.hasMoreHistory){
          void this.records.chatHistory?.(true).catch(this.error);
        }
      }
    }else if(body.scrollHeight-body.scrollTop-body.clientHeight<20){
      const last=this.visible.at(-1)!;
      const index=messages.indexOf(last);
      if(index>=0){
        if(index===messages.length-1)return;
        const end=Math.min(messages.length,index+1+PAGE_STEP);
        this.drawRows(messages.slice(Math.max(0,end-WINDOW_SIZE),end));
      }else{
        // The server supports before_id only. Re-read the next newer page by
        // cursor instead of retaining message bodies outside the recent cache.
        const edge=last.id??0;
        while(this.archivePages.length&&this.archivePages.at(-1)!.newest<=edge)this.archivePages.pop();
        const page=this.archivePages.at(-1);
        if(page)void this.readArchive(page.before,false);
        else this.drawRows([...this.visible,...messages.slice(0,PAGE_STEP)].slice(-WINDOW_SIZE));
      }
    }
  }

  private async readArchive(before:number,older:boolean):Promise<void>{
    if(!this.records.chatHistoryPage)return;
    const request=this.pageRequest={};
    try{
      const page=await this.records.chatHistoryPage(before);
      if(this.pageRequest!==request)return;
      const current=this.visible;
      const first=current[0]!;
      const body=this.dialog.body;
      if(older?body.scrollTop>=20:body.scrollHeight-body.scrollTop-body.clientHeight>=20)return;
      const edge=current.at(-1)?.id??0;
      const seen=new Set(current.map(message=>message.id));
      const rows=page.messages.filter(message=>{
        const id=message.id;
        if(id===undefined||id>=before||seen.has(id)||(!older&&id<=edge))return false;
        // An unsynced live row has no ID. Its fallback cursor can overlap the cache.
        if(older&&first.id===undefined&&message.timestamp>=first.timestamp)return false;
        seen.add(id);
        return true;
      }).sort((a,b)=>a.id!-b.id!);
      if(older){
        if(!rows.length){
          if(page.hasMore&&page.oldest!==null&&page.oldest<before)this.archiveCursor=page.oldest;
          else this.archiveEnd=before;
          return;
        }
        if(!page.hasMore)this.archiveEnd=rows[0]!.id;
        const newest=rows.at(-1)!.id!;
        while(this.archivePages.length&&this.archivePages.at(-1)!.newest<=newest)this.archivePages.pop();
        this.archivePages.push({before,newest});
        this.drawRows([...rows,...current].slice(0,WINDOW_SIZE));
      }else if(rows.length){
        this.drawRows([...current,...rows].slice(-WINDOW_SIZE));
      }
    }catch(error){if(this.pageRequest===request)this.error(error);}
    finally{if(this.pageRequest===request)this.pageRequest=undefined;}
  }
  private message(m:TexasChatMessage):HTMLElement{
    const row=element('article','mx-chat-message'),avatar=element('img','mx-chat-avatar');avatar.alt='';avatar.src=m.headUrl;avatar.onerror=()=>{avatar.hidden=true;};
    const content=element('div','mx-chat-content'),meta=element('div','mx-chat-meta');meta.append(element('span','',m.name),element('time','',m.time));
    const bubble=element('div','mx-chat-bubble',m.emojiType===undefined?m.content:i18nMgr.Get('UITexas_mainmenu_emoji'));
    const picker=!m.emojiPropCode && m.emojiType!==undefined && this.art?.emoji(m.emojiType);
    if(picker){const image=element('img','mx-picker-thumb');image.src=picker.thumbnail;image.alt=bubble.textContent??'';bubble.className='mx-chat-emoji-slot';bubble.replaceChildren(image);}
    else if(m.emojiType!==undefined){bubble.className='mx-chat-emoji-slot';bubble.textContent='';bubble.dataset.chatEmoji=String(m.emojiType);if(m.emojiPropCode)bubble.dataset.chatEmojiCode=m.emojiPropCode;}
    content.append(meta,bubble);row.append(avatar,content);return row;
  }
  private scrollBottom():void{this.dialog.body.scrollTop=this.dialog.body.scrollHeight;}
  @bindEvent(Chat.DANMU_ADDED,{dataSource:'chat',initIgnore:true})
  private onDanmu(message:{name:string;content:string}):void{if(!this.records.data.mtt)this.danmu.play(`${message.name}: ${message.content}`);}
  private setQuickOpen(open:boolean):void{
    if(open)this.renderQuick();
    this.quick.hidden=!open;
    this.quickButton.setAttribute('aria-expanded',String(open));
  }
  private sendQuick(text:string):void{
    if(this.dead||this.send.disabled||this.quick.hidden||!text.trim())return;
    this.setQuickOpen(false);
    void this.submit(text,false);
  }
  private renderQuick():void{
    const parse=(raw:unknown):string[]=>{if(typeof raw==='string'){try{return parse(JSON.parse(raw));}catch{return raw.trim()?[raw]:[];}}if(Array.isArray(raw))return raw.flatMap(v=>typeof v==='string'?[v]:parse(v));if(raw&&typeof raw==='object'){const v=raw as Record<string,any>;if(v.data||v.list)return parse(v.data??v.list);const item=v.multi_language??v;const locale=i18nMgr.language;return [String(item[locale==='en'?'us_name':locale==='pt'?'br_name':'cn_name']??item.us_name??'')].filter(Boolean);}return [];};
    this.quick.replaceChildren(...parse(this.quickData).map(text=>{
      const b=element('button','',text);b.type='button';
      b.onpointerdown=e=>{if(e.isPrimary&&e.button===0&&!this.send.disabled)b.classList.add('mx-chat-quick-pressed');};
      const release=()=>b.classList.remove('mx-chat-quick-pressed');
      b.onpointerup=release;b.onpointercancel=release;b.onpointerleave=release;
      b.onclick=()=>this.sendQuick(text);return b;
    }));
  }
  private fitKeyboard=():void=>{
    const viewport=window.visualViewport;if(!viewport||this.dialog.root.hidden)return;
    const host=window as Window&{__H5_KEYBOARD_OPEN__?:boolean;__H5_KEYBOARD_CLOSING__?:boolean};
    const keyboard=host.__H5_KEYBOARD_OPEN__||host.__H5_KEYBOARD_CLOSING__||window.innerHeight-viewport.height>config.layout.keyboardMinInset;
    // Home Screen's visual viewport can be shorter than H5's full-screen surface.
    // Restrict the panel to it only while a keyboard is actually covering content.
    if(!keyboard){this.dialog.panel.style.removeProperty('max-height');return;}
    const top=this.dialog.panel.getBoundingClientRect().top;
    this.dialog.panel.style.maxHeight=`${Math.max(0,viewport.offsetTop+viewport.height-top)}px`;
  };
  resize(width:number,height:number):void{this.dialog.onFrameResize(width,height);const unit=Math.min(width/config.layout.screenWidth,width>height?config.layout.desktopWidth/config.layout.panelWidth:Infinity);this.dialog.root.style.setProperty('--record-unit',`${unit}px`);this.dialog.root.style.setProperty('--chat-width',`${config.layout.panelWidth*unit}px`);this.fitKeyboard();}
  destroy():void{this.offPartner();window.visualViewport?.removeEventListener('resize',this.fitKeyboard);window.visualViewport?.removeEventListener('scroll',this.fitKeyboard);window.removeEventListener('h5:viewport-stable',this.fitKeyboard);this.dead=true;this.close();this.bindings.destroy();this.dialog.destroy();this.danmu.destroy();this.emoji.destroy();this.button.remove();this.support.remove();}
}
