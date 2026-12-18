/** Hide the previous bitmap until the current resource loads; invalidate replaced requests. */
export class AsyncImage {
  private key='';
  private generation=0;
  constructor(private image:HTMLImageElement,private surface:HTMLElement=image,private options:{readPixels?:boolean}={}) {surface.hidden=true;}
  set(url:string,owner:string=''):void {
    const key=JSON.stringify([owner,url]);if(key===this.key)return;this.key=key;
    const generation=++this.generation;
    this.image.onload=this.image.onerror=null;
    this.surface.hidden=true;this.image.removeAttribute('src');
    if(!url)return;
    // Readable cross-origin portraits allow silhouette detection. Hosts without
    // CORS still display through the ordinary image path after one retry.
    if(this.options.readPixels)this.image.crossOrigin='anonymous';
    this.image.onload=()=>{if(generation===this.generation)this.surface.hidden=false;};
    this.image.onerror=()=>{
      if(generation!==this.generation)return;
      if(this.options.readPixels&&this.image.crossOrigin){this.image.crossOrigin=null;this.image.src=url;return;}
      this.surface.hidden=true;
    };
    this.image.src=url;
  }
  destroy():void {++this.generation;this.image.onload=this.image.onerror=null;this.surface.hidden=true;this.image.removeAttribute('src');}
}
