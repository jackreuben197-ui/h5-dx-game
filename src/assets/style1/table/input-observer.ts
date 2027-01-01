import { InputJournal, inputKind, observeWrite, step, type Ticket } from '../../../core/InputDiagnostics.js';
import type { Action } from '../../../core/types.js';

// Observe the original event target in capture phase, including a disabled
// button or a sibling layer. No pointer capture, preventDefault or move polling.
export function observeInput(root:HTMLElement, buttons:Map<Action,HTMLButtonElement>, state:()=>number) {
  const journal=new InputJournal();
  const doc=root.ownerDocument;
  const abort=new AbortController();
  const opts={capture:true,passive:true,signal:abort.signal};
  let pointer:number|undefined;
  let press:Ticket|undefined;
  const visible=(b:HTMLElement)=>!b.hidden && b.isConnected;
  function target(e:MouseEvent) {
    if(!root.isConnected || !(e.target instanceof Element))return;
    const el=e.target;
    const table=root.closest('.mx-table');
    if(!table)return;
    const button=el.closest('button');
    if(button && root.contains(button)) {
      for(const [a,b] of buttons)if(button===b)return {kind:inputKind(a),hit:1,button};
      if(button.matches('.mx-quick-bet,.mx-raise-confirm'))
        return {kind:button.matches('.mx-quick-bet')?10:11,hit:1,button};
      return;
    }
    if(table.contains(el) && el.closest('.mx-mtt-cancel,.mx-return-game') && table.querySelector('.mx-mtt-cancel'))
      return {kind:7,hit:1,button};
    if(el.closest('button,a,input,textarea,select,[role="button"],.mx-raise-editor'))return;
    // Only examine geometry on a miss. A coincident panel is evidence of
    // overlap, not proof of an intended bet or a stale overlay.
    const over=(b:HTMLElement)=>{
      if(!visible(b))return false;
      const r=b.getBoundingClientRect();
      return r.width>0 && r.height>0 && e.clientX>=r.left && e.clientX<=r.right &&
        e.clientY>=r.top && e.clientY<=r.bottom;
    };
    const hit=el.closest('.mx-record-panel,.mx-dialog-glass,.mx-mtt-report,[role="dialog"]')?2:
      el.closest('.mx-overlay,.mx-mask,[class*="-overlay"],[class*="backdrop"],[class*="-mask"]')?3:
      table.contains(el)?4:5;
    if(!root.hidden && root.dataset.mode!=='raise'){
      for(const [a,b] of buttons)if(over(b))return {kind:inputKind(a),hit,button:b};
    }
    const back=table.querySelector<HTMLButtonElement>('.mx-mtt-cancel');
    if(back && over(back))return {kind:7,hit,button:back};
  }
  function down(e:PointerEvent) {
    if(!e.isPrimary || e.button!==0)return;
    const found=target(e);
    if(!found)return;
    pointer=e.pointerId;
    press=journal.down(found.kind,found.hit,state() | (found.button?.disabled?1:0));
  }
  function up(e:PointerEvent) {
    if(!press || pointer!==e.pointerId)return;
    const t=press;
    press=undefined;
    if(e.type==='pointercancel'){t.mark(step.cancel);t.finish(2);return;}
    t.mark(step.up);
    t.wait(750,(t.state&1)?4:t.hit!==1?3:1);
  }
  function click(e:MouseEvent) {
    const t=journal.tap();
    if(!t || !(t.flags&step.up) || e.detail===0)return;
    const found=target(e);
    if(found?.kind!==t.kind || found.hit!==1)return;
    t.mark(step.click);
    t.wait(50,5);
  }
  doc.addEventListener('pointerdown',down,opts);
  doc.addEventListener('pointerup',up,opts);
  doc.addEventListener('pointercancel',up,opts);
  doc.addEventListener('click',click,opts);
  doc.defaultView?.addEventListener('h5:table-write',observeWrite,opts);
  return {journal,destroy(){abort.abort();journal.destroy();}};
}
