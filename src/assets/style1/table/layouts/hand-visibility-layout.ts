import config from '../components/HandVisibilityView/config.json' with {type:'json'};

type Bounds={left:number;right:number;top:number;bottom:number;width:number;height:number};
/** Keep the local hand switch near the right edge, clear of every displayed seat. */
export function handVisibilityLayout(input:{frame:Bounds;navigation:Bounds;watch:Bounds;button:Bounds;obstacles:readonly Bounds[]}):{x:number;y:number} {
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
