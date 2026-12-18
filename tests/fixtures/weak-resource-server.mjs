// Local-only resource bottleneck for the offline performance fixture.
// JS/CSS modules are forwarded normally; binary image/font/Spine responses share
// the configured bandwidth. This does not emulate WebSocket latency or loss.
import http from 'node:http';
const port=Number(process.env.MX_WEAK_PORT||4182);
const bytesPerSecond=Number(process.env.MX_WEAK_KBPS||512)*1024;
const latency=Number(process.env.MX_WEAK_LATENCY_MS||400);
let nextSlot=0;
const server=http.createServer((req,res)=>{
  const upstream=http.request({hostname:'127.0.0.1',port:4181,path:req.url,method:req.method,
    headers:{...req.headers,host:'127.0.0.1:4181'}},response=>{
    const headers={...response.headers,'cache-control':'no-store'};
    delete headers.etag;delete headers['last-modified'];
    res.writeHead(response.statusCode||502,headers);
    const binary=/^(image\/|font\/|application\/(octet-stream|font|x-font))/.test(String(headers['content-type']||''));
    if(!binary){response.pipe(res);return;}
    const chunks=[];
    response.on('data',chunk=>chunks.push(chunk));
    response.on('end',()=>{
      const data=Buffer.concat(chunks);let offset=0;
      let timer;
      res.once('close',()=>clearTimeout(timer));
      const send=()=>{
        if(res.destroyed)return;
        if(offset===data.length){res.end();return;}
        const chunk=data.subarray(offset,offset+16384);offset+=chunk.length;
        const now=Date.now();nextSlot=Math.max(nextSlot,now)+chunk.length/bytesPerSecond*1000;
        timer=setTimeout(()=>{if(!res.destroyed){res.write(chunk);send();}},Math.max(0,nextSlot-now));
      };
      timer=setTimeout(send,latency);
    });
    response.on('error',()=>res.destroy());
  });
  upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  req.pipe(upstream);
  res.on('close',()=>upstream.destroy());
});
// Keep Vite's development socket working; no game sockets use this proxy.
server.on('upgrade',(req,socket,head)=>{
  const upstream=http.request({hostname:'127.0.0.1',port:4181,path:req.url,headers:{...req.headers,host:'127.0.0.1:4181'}});
  upstream.on('upgrade',(response,peer,peerHead)=>{
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers).map(([key,value])=>`${key}: ${value}\r\n`).join('')}\r\n`);
    if(head.length)peer.write(head);if(peerHead.length)socket.write(peerHead);
    socket.pipe(peer);peer.pipe(socket);
    socket.on('error',()=>peer.destroy());peer.on('error',()=>socket.destroy());
  });
  upstream.on('error',()=>socket.destroy());upstream.end();
});
server.listen(port,'127.0.0.1',()=>console.log(`Binary resources: ${bytesPerSecond/1024} KiB/s aggregate + ${latency}ms, http://127.0.0.1:${port}`));
