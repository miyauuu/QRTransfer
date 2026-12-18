'use strict';
const el=id=>document.getElementById(id);
const pick=el('pick'), pages=el('pages');
el('choose').onclick=()=>pick.click();
el('print').onclick=()=>window.print();

const mode=el('mode');
const sizes={40:2287,25:953,15:368};
let selected;
function symbol(bytes, slot, version){
  const side=version*4+17;
  const qr=qrcode(version,'M');
  qr.addData(String.fromCharCode(...bytes),'Byte');
  qr.make();
  let d='';
  for(let y=0;y<side;y++){
    for(let x=0;x<side;){
      if(!qr.isDark(y,x)){x++;continue}
      let start=x++;
      while(x<side && qr.isDark(y,x))x++;
      d+='M'+(start+4)+' '+(y+4)+'h'+(x-start)+'v1H'+(start+4)+'z';
    }
  }
  return '<svg style="grid-area:'+Math.ceil(slot/3)+'/'+((slot-1)%3+1)+'" viewBox="0 0 '+(side+8)+' '+(side+8)+'" shape-rendering="crispEdges"><path d="'+d+'"/></svg>';
}

async function generate(file){
  const version=Number(mode.value), size=sizes[version], capacity=size*11;
  const name=new TextEncoder().encode(file.name);
  if(!name.length || name.length>1024)throw Error('ファイル名が長すぎます。');
  const max=capacity*20-name.length-2;
  if(!file.size || file.size>max)throw Error('この名前では1〜'+max.toLocaleString()+' B のファイルを選択してください。');
  const data=new Uint8Array(2+name.length+file.size);
  new DataView(data.buffer).setUint16(0,name.length);
  data.set(name,2);
  data.set(new Uint8Array(await file.arrayBuffer()),2+name.length);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  const id=Array.from(hash.slice(0,6),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
  const count=Math.ceil(data.length/capacity);
  const packet=new Uint8Array(size+44), v=new DataView(packet.buffer);
  packet.set([75,81,82,51]);
  packet.set(hash,4);
  v.setUint32(36,data.length);
  for(let p=1;p<=count;p++){
    el('status').textContent='紙面を作成中　'+p+' / '+count;
    await new Promise(r=>setTimeout(r,10));
    const sheet=document.createElement('div');
    sheet.className='sheet';
    v.setUint16(40,p);
    const parity=new Uint8Array(size);
    let grid='';
    for(let s=1;s<=12;s++){
      const offset=(p-1)*capacity+(s-1)*size;
      if(s===12)packet.set(parity,44);
      else{
        if(offset>=data.length)continue;
        packet.fill(0,44);
        packet.set(data.subarray(offset,offset+size),44);
        for(let j=0;j<size;j++)parity[j]^=packet[44+j];
      }
      v.setUint16(42,s);
      grid+=symbol(packet,s,version);
    }
    sheet.innerHTML='<div class="top"><div>KQR3 V'+version+' / '+id+'</div><div>'+p+' / '+count+'</div></div><div class="grid">'+grid+'</div>';
    pages.append(sheet);
  }
  el('status').textContent=file.name+'　'+file.size+' B　｜　A4 × '+count+' 枚　｜　'+id;
  el('print').hidden=false;
}
pick.onchange=()=>{selected=pick.files[0];update()};
mode.onchange=update;
async function update(){
  const file=selected;
  el('limit').textContent='最大 '+(sizes[mode.value]*220).toLocaleString()+' B（20枚・名前情報込み）';
  if(!file)return;
  pick.value='';
  mode.disabled=el('choose').disabled=true;
  pages.replaceChildren();
  el('print').hidden=true;
  try{await generate(file)}
  catch(e){pages.replaceChildren();el('status').textContent='作成失敗　'+e.message}
  finally{mode.disabled=el('choose').disabled=false}
};
update();
