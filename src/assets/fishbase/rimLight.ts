/** Match the rail bounds in the red WebP artwork, including background-size: cover. */
export function updateRimLight(table: HTMLElement, id: number, wide: boolean, actor: HTMLElement | null, mine: boolean) {
  let light = table.querySelector<HTMLElement>(':scope > .fish-rim-light');
  if (!actor || actor.classList.contains('mx-empty-seat') || ![17,18,29].includes(id)) {
    if (light) light.hidden = true;
    return;
  }
  const avatar = actor.querySelector('.mx-avatar-hit')?.getBoundingClientRect();
  const bounds = table.getBoundingClientRect();
  if (!avatar?.width || !bounds.width || !bounds.height) { if (light) light.hidden = true; return; }
  const oval = id === 17;
  const w = wide ? 540 * 2160 / 1536 : 429, h = wide ? 540 : w * 1299 / 600;
  const width = wide ? w*.84 : w-(oval?12:24), height = wide ? h*.81 : h*(oval?600:614)/844;
  const x0 = (w-width)/2, y0 = h*(wide?.08:94/844);
  const scale = Math.max(table.clientWidth/w, table.clientHeight/h);
  if (!scale) return;
  const left = (table.clientWidth-w*scale)/2+x0*scale, top = (table.clientHeight-h*scale)/2+y0*scale;
  const a=width/2, b=height/2, radius=Math.min(a,b,wide?230:192);
  const dx=((avatar.left+avatar.width/2-bounds.left)*table.clientWidth/bounds.width-left)/scale-a;
  const dy=((avatar.top+avatar.height/2-bounds.top)*table.clientHeight/bounds.height-top)/scale-b;
  // Intersect the seat direction with the outline even when an avatar sits outside the artwork.
  const angle=Math.atan2(dy,dx), ux=Math.cos(angle), uy=Math.sin(angle);
  let lo=0, hi=Math.hypot(a,b)+1;
  for(let i=0;i<18;i++){
    const d=(lo+hi)/2, x=Math.abs(d*ux), y=Math.abs(d*uy);
    const inside=oval ? (x/a)**2+(y/b)**2<=1
      : Math.hypot(Math.max(0,x-a+radius),Math.max(0,y-b+radius))<=radius;
    if(inside)lo=d;else hi=d;
  }
  if(!light){light=document.createElement('div');light.className='fish-rim-light';light.setAttribute('aria-hidden','true');table.prepend(light);}
  const px=(n:number)=>n*scale+'px';
  const rail=id===18?21:23;
  Object.assign(light.style,{left:left+'px',top:top+'px',width:px(width),height:px(height),
    borderRadius:oval?'50%':px(radius),padding:oval?[4,9,18,9].map(px).join(' '):px(rail),
    backgroundImage:`radial-gradient(${px(mine?140:110)} at ${px(a+ux*lo)} ${px(b+uy*lo)}, #fff8de, rgba(255,230,160,.92) 30%, rgba(255,214,130,0))`});
  light.hidden=false;
}
