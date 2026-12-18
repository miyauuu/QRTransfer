'use strict';
const el=id=>document.getElementById(id);
const pick=el('pick'), groups=new Map();
el('choose').onclick=()=>pick.click();
const hex=a=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
function ingest(a){
  const size=a.length-44, capacity=size*11;
  if(![368,953,2287].includes(size) || a[0]!==75 || a[1]!==81 || a[2]!==82 || (a[3]!==51 && a[3]!== (size===368?49:50)))return false;
  const v=new DataView(a.buffer,a.byteOffset,a.length);
  const n=v.getUint32(36), p=v.getUint16(40), s=v.getUint16(42);
  if(!n || n>capacity*20 || !p || p>Math.ceil(n/capacity) || !s || s>12 ||
    (s!==12 && (p-1)*capacity+(s-1)*size>=n))return false;
  const id=hex(a.slice(4,36));
  const groupKey=id+":"+size+":"+a[3];
  if(!groups.has(groupKey)){
    if(groups.size>=20)throw Error('転送が20件に達しました。保存後に画面を更新してください。');
    groups.set(groupKey,{n,id,size,capacity,named:a[3]===51,chunks:new Map()});
  }
  const g=groups.get(groupKey), key=p*12+s, bytes=a.slice(44);
  const prev=g.chunks.get(key);
  if(n!==g.n || (prev && prev.some((x,i)=>x!==bytes[i])))g.conflict=true;
  else g.chunks.set(key,bytes);
  return true;
}
async function verify(g){
  const {size,capacity}=g;
  const out=new Uint8Array(g.n), missing=[], recovered=[];
  for(let p=1;p<=Math.ceil(g.n/capacity);p++){
    const base=(p-1)*capacity;
    const parity=g.chunks.get(p*12+12)?.slice();
    const absent=[];
    for(let s=1;s<=11;s++){
      const offset=base+(s-1)*size;
      if(offset>=g.n)break;
      const chunk=g.chunks.get(p*12+s);
      if(!chunk){absent.push(s);continue}
      out.set(chunk.subarray(0,g.n-offset),offset);
      if(parity)for(let i=0;i<size;i++)parity[i]^=chunk[i];
    }
    if(absent.length===1 && parity){
      const offset=base+(absent[0]-1)*size;
      out.set(parity.subarray(0,g.n-offset),offset);
      recovered.push(p+'枚目の枠'+absent[0]);
    }else if(absent.length)missing.push(p+'枚目（枠 '+absent.join(', ')+'）');
  }
  if(g.conflict)return {msg:'同じ番号に異なる内容があります。紙を確認し、画面を更新して再読してください。'};
  if(missing.length)return {msg:'不足　'+missing.join('、')+' を追加してください。'};
  if(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',out)))!==g.id)
    return {msg:'検証失敗。画面を更新して正しい紙を読み直してください。'};
  const fallback='KQR-'+g.id.slice(0,12)+'.bin';
  let name=fallback, start=0, notice='（旧形式・名前情報なし）';
  if(g.named){
    const length=out[0]*256+out[1];
    start=2+length;
    if(!length || length>1024 || start>=out.length)return {msg:'ファイル名情報が不正です。'};
    let original;
    try{original=new TextDecoder('utf-8',{fatal:true}).decode(out.subarray(2,start))}
    catch{return {msg:'ファイル名情報が不正です。'}}
    if(!/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(original)){
      name=original;
      notice='';
    }else notice='（安全のため名前を変更）';
  }
  return {out:out.subarray(start),name,msg:'検証済み　'+name+notice+(recovered.length?'　復旧　'+recovered.join('、'):'')};
}
async function render(){
  const results=el('results');
  results.replaceChildren();
  for(const g of groups.values()){
    const {out,name,msg}=await verify(g);
    const card=document.createElement('article'), title=document.createElement('h3');
    title.textContent=g.id.slice(0,12)+'　'+(out?out.length+' B':'転送量 '+g.n+' B')+'　｜　全'+Math.ceil(g.n/g.capacity)+'枚　｜　読取 '+g.chunks.size+' QR';
    card.append(title,msg);
    if(out){
      const btn=document.createElement('button');
      btn.textContent='復元ファイルを保存';
      btn.onclick=()=>{
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([out],{type:'application/octet-stream'}));
        link.download=name;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      };
      card.append(document.createElement('br'),btn);
    }
    results.append(card);
  }
}
async function scan(file){
  if(!['image/jpeg','image/png'].includes(file.type)||file.size>64000000)throw Error('64 MB以下のPNG・JPEGを選んでください。');
  return decodePage(await createImageBitmap(file));
}
async function readPdf(file,errors){
  if(file.size>256000000)throw Error('PDFは256 MB以下にしてください。');
  const task=pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWasm:false,useWorkerFetch:false,maxImageSize:50000000,disableFontFace:true});
  try{
    const doc=await task.promise;
    if(doc.numPages>100)throw Error('PDFは100ページ以下にしてください。');
    for(let num=1;num<=doc.numPages;num++){
      el('status').textContent='PDF読み取り中　'+num+' / '+doc.numPages;
      const canvas=document.createElement('canvas');
      let page;
      try{
        page=await doc.getPage(num);
        const bounds=page.getViewport({scale:1});
        const longest=Math.max(bounds.width,bounds.height);
        if(!Number.isFinite(longest)||longest<=0)throw Error('ページサイズが不正です。');
        const viewport=page.getViewport({scale:4752/longest});
        canvas.width=Math.round(viewport.width);
        canvas.height=Math.round(viewport.height);
        await page.render({canvasContext:canvas.getContext('2d'),viewport,annotationMode:0}).promise;
        if(!await decodePage(canvas))throw Error('QRを検出できません。');
      }catch(e){errors.push(file.name+' '+num+'ページ目　'+e.message)}
      finally{canvas.width=0;page?.cleanup()}
      await render();
    }
  }finally{await task.destroy()}
}
async function decodePage(image){
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  try{
    const w=image.width,h=image.height;
    if(w*h>50000000 || Math.abs(Math.min(w,h)/Math.max(w,h)-210/297)>.07)
      throw Error('A4全体を600 dpiで読み込んでください。');
    canvas.width=3360;canvas.height=4752;
    let hits=0;
    for(let flip=0;flip<2;flip++){
      ctx.setTransform(1,0,0,1,1680,2376);
      ctx.rotate((w>h?Math.PI/2:0)+flip*Math.PI);
      ctx.drawImage(image,w>h?-2376:-1680,w>h?-1680:-2376,w>h?4752:3360,w>h?3360:4752);
      for(let i=0;i<12;i++){
        const x=192+i%3*992, y=432+Math.floor(i/3)*992;
        const retry=document.createElement('canvas');
        const local=retry.getContext('2d',{willReadFrequently:true});
        for(const side of [992,840,1120,730,940]){
          let tile;
          if(side===992)tile=ctx.getImageData(x,y,side,side);
          else{
            retry.width=retry.height=side;
            local.drawImage(canvas,x,y,992,992,0,0,side,side);
            tile=local.getImageData(0,0,side,side);
          }
          const qr=jsQR(tile.data,side,side,{inversionAttempts:'dontInvert'});
          if(qr && qr.binaryData[43]===i+1 && ingest(Uint8Array.from(qr.binaryData))){
            hits++;
            break;
          }
          if(qr || (side===992 && !tile.data.some((v,k)=>k%4===0 && v<100)))break;
        }
        retry.width=0;
        if(i%3===2)await new Promise(r=>setTimeout(r,0));
      }
      if(hits)break;
    }
    return hits;
  }finally{image.close?.();canvas.width=0}
}
pick.onchange=async()=>{
  const files=Array.from(pick.files);
  pick.value='';
  const status=el('status'), errors=[];
  el('choose').disabled=true;
  el('results').inert=true;
  try{
    for(const [i,file] of files.entries()){
      status.textContent='読み取り中　'+(i+1)+' / '+files.length;
      try{if(file.type==='application/pdf'||/\.pdf$/i.test(file.name))await readPdf(file,errors);
      else if(!await scan(file))errors.push(file.name+'　QRを検出できません。向きと倍率を確認してください。')}
      catch(e){errors.push(file.name+'　'+(e.name==='PasswordException'?'パスワード付きPDFは非対応です。':e.message))}
      await render();
    }
    status.textContent='今回のファイル　'+files.length+'件　'+errors.join('　');
  }catch(e){status.textContent='処理失敗　'+e.message}
  finally{el('choose').disabled=false;el('results').inert=false}
};
