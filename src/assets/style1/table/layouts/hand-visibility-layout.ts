import config from '../components/HandVisibilityView/config.json' with {type:'json'};

type Bounds={left:number;right:number;top:number;bottom:number;width:number;height:number};
type Placement={x:number;y:number;watchY?:number;compactHeight?:number};
type LayoutInput={frame:Bounds;navigation:Bounds;watch:Bounds;button:Bounds;obstacles:readonly Bounds[];dockRight?:boolean};

/** DX uses a flat right edge on both controls. Move the stack before considering another column. */
function dockHandControls({frame,navigation,watch,button,obstacles}:LayoutInput):Placement|undefined {
  const {gap}=config.layout;
  const x=frame.right-button.width;
  const limit=navigation.height?Math.min(frame.bottom,navigation.top):frame.bottom;
  const slots:{start:number;end:number}[]=[];
  let start=frame.top;
  const occupied=obstacles.filter(b=>b.width && b.height && b.right>x-gap && b.left<frame.right)
    .sort((a,b)=>a.top-b.top);
  for(const b of occupied){
    if(b.top>=limit)break;
    if(b.top>start)slots.push({start,end:b.top});
    start=Math.max(start,b.bottom);
  }
  if(limit>start)slots.push({start,end:limit});

  // Keep the purchase buttons near their normal anchor. Only compact a crowded stack.
  const anchor=watch.height?watch.bottom:button.bottom;
  const count=watch.height?1+Math.round(watch.height/button.height):1;
  const nearest=(height:number,margin:number,target:number,ceiling=limit)=>{
    let result:number|undefined;
    for(const slot of slots){
      const low=slot.start+margin,high=Math.min(slot.end,ceiling)-margin-height;
      if(high<low)continue;
      const y=Math.max(low,Math.min(high,target));
      if(result===undefined||Math.abs(y-target)<Math.abs(result-target))result=y;
    }
    return result;
  };
  const full=button.height+(watch.height?gap+watch.height:0);
  const y=nearest(full,gap,anchor-full);
  if(y!==undefined && (!watch.height || Math.abs(y+full-anchor)<=button.height+gap)){
    return {x,y,watchY:watch.height?y+button.height+gap:undefined};
  }
  if(watch.height){
    const margin=gap/2;
    const compactHeight=Math.min(button.height,36);
    const height=count*compactHeight+(count-1)*margin;
    const compact=nearest(height,margin,anchor-height);
    if(compact!==undefined && Math.abs(compact+height-anchor)<=button.height+gap){
      return {x,y:compact,watchY:compact+compactHeight+margin,compactHeight};
    }
    // A dealer badge or short screen may split the free edge into two separate slots.
    const watchY=nearest(watch.height,margin,watch.top);
    if(watchY!==undefined){
      const above=nearest(button.height,margin,watchY-gap-button.height,watchY);
      if(above!==undefined)return {x,y:above,watchY};
    }
    if(y!==undefined)return {x,y,watchY:y+button.height+gap};
  }
  return undefined;
}
/** Keep the local hand switch near the right edge, clear of every displayed seat. */
export function handVisibilityLayout(input:LayoutInput):Placement {
  if(input.dockRight && input.button.height){
    const docked=dockHandControls(input);
    if(docked)return docked;
  }
  const {frame,navigation,watch,button}=input,{gap,lowerBy}=config.layout;
  const bottom=Math.min(frame.bottom,navigation.height?navigation.top:frame.bottom)-gap;
  const top=frame.top+gap;
  const desired=watch.height?watch.top-gap-button.height:button.top+lowerBy;
  const obstacles=[...input.obstacles,...(watch.height?[watch]:[])].filter(rect=>rect.width>0&&rect.height>0);
  let best:{x:number;y:number;distance:number}|undefined;
  // Compare nearby columns as well as vertical gaps, so crowded short screens
  // do not push the switch all the way into the top toolbar.
  for(let x=button.left;x>=frame.left;x-=button.width+gap){
    let ranges:[number,number][]=[[top,bottom]];
    for(const rect of obstacles){
      if(x+button.width+gap<=rect.left||x-gap>=rect.right)continue;
      ranges=ranges.flatMap<[number,number]>(([a,b])=>rect.bottom+gap<=a||rect.top-gap>=b?[[a,b]]:
        [[a,Math.min(b,rect.top-gap)],[Math.max(a,rect.bottom+gap),b]])
        .filter(([a,b])=>b-a>=button.height);
    }
    if(ranges.length){
      const candidates=ranges.map(([a,b])=>Math.max(a,Math.min(desired,b-button.height)));
      for(const y of candidates){
        const distance=(button.left-x)**2+(desired-y)**2;
        if(!best||distance<best.distance)best={x,y,distance};
      }
    }
  }
  return best?{x:best.x,y:best.y}:{x:button.left,y:Math.max(top,bottom-button.height)};
}
