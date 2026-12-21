import { componentBox } from '../../ComponentBox.js';
import { cancelTracedAnimation, SpecialTrace, traceAnimation } from '../../../../../core/SpecialTrace.js';
import { usesReducedTableRendering } from '../../layouts/stage-scaling.js';
import { resourceURL } from '../../ResourcePath.js';
import viewConfig from './config.json';
import { BindingScope } from '../../../../../binding/BindingScope.js';
import { bindEvent } from '../../../../../binding/bindEvent.js';
import type { SpecialOperations } from '../../../../../core/RoomRecords.js';
import type { SeatingActions } from '../../../../../core/Seating.js';
import { SquidData } from '../../../../../data/SquidData.js';
import { StringHelper } from '../../../../../logic/StringHelper.js';
import { i18nMgr } from '../../../../../i18n/i18nMgr.js';
import { i18nLabel } from '../../../../../i18n/i18nLabel.js';
import { element } from '../../dom.js';
import { dialogConfirmButton } from '../DialogConfirmButton/DialogConfirmButton.js';
import { DialogSurface } from '../DialogSurface/DialogSurface.js';
import { RoundCheckbox } from '../RoundCheckbox/RoundCheckbox.js';
import { TableConfirmDialog } from '../TableConfirmDialog/TableConfirmDialog.js';
import type { TableUiConfig } from '../../../../../ui/TableUiConfig.js';
const url=(name:string)=>resourceURL((viewConfig.paths as Record<string,string>)[name]!);
export class SquidView {
 readonly root=componentBox(element('div','mx-squid'),viewConfig);
 readonly result=new DialogSurface('mx-squid-result',viewConfig.layout.resultWidth,viewConfig.layout.resultReferenceWidth);
 readonly intro=new DialogSurface('mx-squid-intro',390);
 private bindings=new BindingScope(this);
 private readonly reduced = usesReducedTableRendering(document);
 private count=element('button','mx-squid-count');
 private join=element('button','mx-squid-join');
 private stand=element('button','mx-squid-stand');
 private start=element('img','mx-squid-start');
 private started=0;private resultSerial=0;private noticeSerial=0;
 private closeTimer?:ReturnType<typeof setTimeout>;private loop?:ReturnType<typeof setInterval>;
 private animation?:Animation;private pending=false;
 private settlement?:SpecialTrace;
 constructor(private records:SpecialOperations,private actions:SeatingActions,private confirm:TableConfirmDialog,private failed:(error:unknown)=>void,private opening?: import('../../../effects/OpeningSpineEffect.js').OpeningSpineEffect, private guideArt?: TableUiConfig['guideArt'], private entryChanged:()=>void=()=>{}){
  for(const name of ['squid_bg_red','squid_end_bg','squid_reward_bg']){this.root.style.setProperty(`--${name}`,`url("${url(name)}")`);this.result.root.style.setProperty(`--${name}`,`url("${url(name)}")`);}
  this.result.panel.classList.add('mx-dialog-glass');
  if(this.reduced)this.result.panel.classList.add('mx-squid-result-light');
  this.count.style.backgroundImage=`url("${url('table_icon_squid')}")`;
  if(!this.opening)this.start.src=url('squid_start');
  this.start.hidden=true;
  i18nLabel.bind(this.join,()=>i18nMgr.Get('UICowboy_JoinGame'));
  i18nLabel.bind(this.stand,()=>i18nMgr.Get('MX_SquidStand'));
  this.join.style.backgroundImage=`url("${this.guideArt?.squidJoin ?? url('table_bg_jkp_pool')}")`;
  this.stand.style.backgroundImage=`url("${this.guideArt?.squidStand ?? url('table_bg_stand_up')}")`;
  this.join.onclick=()=>{if(this.pending)return;this.pending=true;this.join.disabled=true;void this.actions.joinSquid?.().catch(this.failed).finally(()=>{this.pending=false;this.join.disabled=false;});};
  this.result.root.onclick=event=>{if(event.target===this.result.root)this.closeResult();};
  this.count.onclick=()=>this.showIntro();this.stand.onclick=()=>this.standup();
  this.root.append(this.count,this.join,this.stand,this.start);
  this.bindings.bind({squid:records.data.squid});
  const room=records.data.record;if(room&&(room.squidBase>0||room.subConfigsList.some(c=>c.squidBase>0))&&localStorage.getItem('mx-squid-intro-hidden')!=='true')queueMicrotask(()=>{if(this.root.isConnected)this.showIntro();});
 }
 private closeResult():void {
  clearTimeout(this.closeTimer);
  this.closeTimer=undefined;
  this.result.show(false);
  for(const animation of this.result.content.getAnimations({subtree:true}))animation.cancel();
  this.result.content.replaceChildren();
  this.settlement?.release();
  this.settlement=undefined;
 }
 @bindEvent(SquidData.CHANGE,'squid')
 private render():void {
  const s=this.records.data.squid.state;
  this.count.hidden=!s.enabled;this.count.textContent=String(s.remaining);this.count.dataset.count=String(s.remaining);this.count.setAttribute('aria-label',`${i18nMgr.Get('UISquid')} ${s.remaining}`);
  this.join.hidden=!s.showJoin;this.stand.hidden=!s.enabled||!s.seat;
  this.entryChanged();
  if(s.notice&&s.noticeSerial!==this.noticeSerial)this.failed(i18nMgr.Get(s.notice));this.noticeSerial=s.noticeSerial;
  if(s.start!==this.started){
   this.started=s.start;
   if(this.opening){if(s.start)this.opening.play('squid');else this.opening.stop('squid');}
   else if(s.start){
    cancelTracedAnimation(this.animation);this.start.hidden=false;
    this.animation=this.start.animate(viewConfig.layout.startAnimation.frames,{duration:viewConfig.layout.startAnimation.duration});
    traceAnimation('squid',this.animation);
    this.animation.onfinish=()=>{this.start.hidden=true;};
   }
  }
  if(s.resultSerial!==this.resultSerial){this.resultSerial=s.resultSerial;this.closeResult();
   if(s.results.length)this.settlement=new SpecialTrace('settlement','dom');
   let fade:Animation|undefined;
   if(s.results.length){this.result.content.append(element('h2','mx-squid-result-title',()=>i18nMgr.Get('MX_SquidRoundEnded')));const card=element('div','mx-squid-result-card'),header=element('div','mx-squid-result-header'),title=element('img','mx-squid-over');title.src=this.guideArt?.squidResult ?? url('resultSquid');header.append(title);const list=element('div','mx-squid-result-list');card.append(header,list);this.result.content.append(card);
    s.results.forEach((v,index)=>{const row=element('div','mx-squid-result-row'),avatar=element('img',''),identity=element('div',''),score=element('strong','');
     avatar.src=v.avatar;const id=element('small','');id.append(element('span','mx-squid-id-label','ID'),document.createTextNode(String(v.userID)));identity.append(element('div','',()=>StringHelper.LengthNick(v.nick||'-')),id);score.textContent=StringHelper.GetSignedLongString(v.money);score.dataset.sign=v.money>0?'positive':v.money<0?'negative':'zero';row.append(avatar,identity,score);
     if(!v.isPunish&&v.rate>0)row.append(element('span','mx-squid-reward',()=>`${v.rate}X ${i18nMgr.Get('UISquidEndReward')}`));
     if(!this.reduced)fade=row.animate([{opacity:0},{opacity:1}],{duration:66,delay:index*66,fill:'backwards'});
     list.append(row);});
    if(this.reduced)fade=list.animate([{opacity:0},{opacity:1}],{duration:150});
    const trace=this.settlement;
    trace?.playing();
    fade?.addEventListener('finish',()=>trace?.finish(),{once:true});
    this.result.show(true);this.closeTimer=setTimeout(()=>this.closeResult(),5000);
   }
  }
 }
 get joinVisible():boolean { return !this.join.hidden; }
 resize(suggest:number):void {
  // MorePlayTypeInfo.onFrameResize: bottom-anchored children in 390/450-high container.
  const offset=suggest<1?0:60;
  this.count.style.top=`${viewConfig.layout.countY+offset}px`;
  this.stand.style.top=`${viewConfig.layout.standY+offset}px`;
  this.join.style.bottom=`${suggest<1?640*suggest:200*suggest+520}px`;
 }
 infoLines():string[]{
  const data=this.records.data,room=data.record,s=data.squid.state;if(!room)return [];
  const config=room.subConfigsList.find(c=>c.squidBase>0);if(!config&&!room.squidBase)return [];
  const base=config?.squidBase??room.squidBase,count=config?.playingPlayerCountLimit??room.squidPlayerCount;
  return [`${i18nMgr.Get(s.enabled?'UISquidOpen':'UISquidWaitOpen')}:${s.enabled?'1/1':`${s.round}/${config?room.rounds:(room.subConfigsList[0]?.rounds??room.rounds)}`}`,`${i18nMgr.Get('UIGameTableSquidShow')}:${StringHelper.GetLongString(base)}`,`${i18nMgr.Get('UISquidOpenPeopleNumber')}:${count}/${room.seatCount}`];
 }
 standup():void {
  const s=this.records.data.squid.state,mine=this.records.data.snapshot?.playersList.find(p=>p.seatId===s.seat);
  const perform=()=>{void (mine?.keepSeatReason?this.actions.keepSeat?.(false):this.actions.standup())?.catch(this.failed);};
  if(s.enabled&&mine?.inSquid&&s.mode===1){this.confirm.open({owner:'squid-standup',title:()=>mine.squidCount<=0?i18nMgr.Get('UIGuild_TipsTitle'):'',message:()=>i18nMgr.Get(mine.squidCount<=0?'UISquid_Tips3':'UIDelayLeaveTips'),cancel:()=>i18nMgr.Get(mine.squidCount<=0?'adaptation10013':'UIPause_sdXLZk7S'),commit:()=>i18nMgr.Get(mine.squidCount<=0?'adaptation10012':'UILeave'),onCancel:()=>{},onCommit:perform});}else perform();
 }
 showIntro():void {
  clearInterval(this.loop);
  let page=0;
  const mode=this.records.data.squid.state.mode;
  const title=element('h2','',()=>`${i18nMgr.Get('UIDialogSquid_BloodyTip')} ${i18nMgr.Get('UIDialogSquid_SoonStartTip')}`);
  const picture=element('img','mx-squid-page');
  const text=element('p','');
  const bar=element('div','mx-squid-pages');
  const left=element('button','mx-squid-prev');
  const right=element('button','mx-squid-next');
  left.type=right.type='button';
  i18nLabel.bind(left,()=>i18nMgr.Get('MX_PreviousPage'),'aria-label');
  i18nLabel.bind(right,()=>i18nMgr.Get('UITableSetting_nextPage'),'aria-label');
  left.style.backgroundImage=`url("${this.guideArt?.previous ?? url('icon_lelft_arrow')}")`;
  right.style.backgroundImage=`url("${this.guideArt?.next ?? url('icon_right_arrow')}")`;
  const toggle=new RoundCheckbox(()=>i18nMgr.Get('UIGuild_NoticeNoShow'),true);
  const footer=element('div','mx-squid-intro-footer');
  const commit=dialogConfirmButton(()=>i18nMgr.Get('adaptation10012'),()=>{
   clearInterval(this.loop);
   localStorage.setItem('mx-squid-intro-hidden',String(toggle.input.checked));
   this.intro.show(false);
  });
  footer.append(commit);
  const render=()=>{picture.src=this.guideArt?.squidPages[page] ?? url(`squid_dialog_page_${page+1}`);i18nLabel.bind(text,()=>i18nMgr.Get(page===0?(mode===1?'UIDialogSquid_BloodyPage1':'UIDialogSquid_NormalPage1'):page===1?(mode===1?'UIDialogSquid_Tips1':'UIDialogSquid_Tips2'):'UIDialogSquid_BloodyPage3'));bar.replaceChildren(...[0,1,2].map(i=>{const dot=element('span','');dot.classList.toggle('selected',i===page);return dot;}));};
  left.onclick=()=>{clearInterval(this.loop);page=(page+2)%3;render();};right.onclick=()=>{clearInterval(this.loop);page=(page+1)%3;render();};
  this.intro.content.replaceChildren(title,bar,picture,text,left,right,toggle.root,footer);render();this.intro.show(true);this.loop=setInterval(()=>{page=(page+1)%3;render();},2000);
 }
 destroy():void{this.closeResult();clearInterval(this.loop);cancelTracedAnimation(this.animation);this.bindings.destroy();this.result.destroy();this.intro.destroy();this.root.remove();}
}
