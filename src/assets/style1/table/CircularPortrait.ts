/** Only zoom portraits whose bitmap has circular transparent corners. */
export function isCircularPortrait(image:HTMLImageElement):boolean {
  if(!image.naturalWidth||Math.abs(image.naturalWidth/image.naturalHeight-1)>.05)return false;
  try {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
    const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return false;
    context.drawImage(image,0,0,32,32);
    const pixels=context.getImageData(0,0,32,32).data;
    const alpha=(x:number,y:number)=>pixels[(y*32+x)*4+3]!;
    return [[3,3],[28,3],[3,28],[28,28]].every(([x,y])=>alpha(x!,y!)<16)
      &&[[16,1],[16,30],[1,16],[30,16],[16,16],[8,8],[23,8],[8,23],[23,23]].every(([x,y])=>alpha(x!,y!)>240);
  } catch {
    // An unreadable remote image must retain its normal framing.
    return false;
  }
}
