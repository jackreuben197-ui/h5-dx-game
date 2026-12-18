import test from 'node:test';
import assert from 'node:assert/strict';
import {AsyncImage} from '../.test-build/assets/style1/table/AsyncImage.js';
test('seat image hides old bitmap and ignores late load/error after replacement, leave and destroy',()=>{
 const image={hidden:false,src:'old',removeAttribute(){this.src='';}};
 const view=new AsyncImage(image);
 view.set('/old.png','1');image.onload();assert.equal(image.hidden,false);
 const oldLoad=image.onload,oldError=image.onerror;
 view.set('/new.png','2');assert.equal(image.hidden,true);oldLoad();assert.equal(image.hidden,true);
 image.onload();assert.equal(image.hidden,false);oldError();assert.equal(image.hidden,false);
 const newLoad=image.onload;view.set('');newLoad();assert.equal(image.hidden,true);assert.equal(image.src,'');
 view.set('/new.png','3');assert.equal(image.hidden,true);const afterDestroy=image.onload;view.destroy();afterDestroy();assert.equal(image.hidden,true);
});
test('framed portraits expose the fallback until the current bitmap loads',()=>{
 const image={src:'',removeAttribute(){this.src='';}},surface={hidden:false};
 const view=new AsyncImage(image,surface);
 assert.equal(surface.hidden,true);
 view.set('/portrait.png','1');image.onload();assert.equal(surface.hidden,false);
 const staleLoad=image.onload;
 view.set('/broken.png','2');assert.equal(surface.hidden,true);
 image.onerror();staleLoad();assert.equal(surface.hidden,true);
 view.set('/next.png','3');image.onload();assert.equal(surface.hidden,false);
 view.set('');assert.equal(surface.hidden,true);
 view.destroy();assert.equal(image.src,'');
});
test('pixel inspection retries a non-CORS host once and rejects stale retries',()=>{
 const image={src:'',crossOrigin:null,removeAttribute(){this.src='';}},surface={hidden:false};
 const view=new AsyncImage(image,surface,{readPixels:true});
 view.set('https://portraits.invalid/one.png');assert.equal(image.crossOrigin,'anonymous');
 const staleError=image.onerror;
 image.onerror();assert.equal(image.crossOrigin,null);assert.equal(surface.hidden,true);
 image.onload();assert.equal(surface.hidden,false);
 view.set('https://portraits.invalid/two.png');assert.equal(image.crossOrigin,'anonymous');
 staleError();assert.equal(image.crossOrigin,'anonymous');
 image.onerror();assert.equal(image.crossOrigin,null);
 image.onerror();assert.equal(surface.hidden,true);
 view.destroy();
});
