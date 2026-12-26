// Only the two known, non-interlaced 8-bit RGB(A) schedule formats are supported.
const crcTable=Uint32Array.from({length:256},(_,value)=>{
  for (let bit=0;bit<8;bit++) value=(value>>>1)^((value&1)?0xedb88320:0);
  return value;
});

export async function boundedBytes(stream,limit) {
  const reader=stream.getReader();
  const bytes=new Uint8Array(limit);
  let n=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return bytes.subarray(0,n);
    if (n+value.length>limit) {
      await reader.cancel();
      throw Error('Oversized schedule image');
    }
    bytes.set(value,n);
    n+=value.length;
  }
}

export async function sha256(data) {
  const digest=await crypto.subtle.digest('SHA-256',data);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}

function paeth(a,b,c) {
  const da=Math.abs(b-c),db=Math.abs(a-c),dc=Math.abs(a+b-2*c);
  return da<=db && da<=dc ? a : db<=dc ? b : c;
}

export async function decodePng(bytes,width,height) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (bytes.length<57 || view.getUint32(0)!==0x89504e47 || view.getUint32(4)!==0x0d0a1a0a ||
      view.getUint32(8)!==13 || view.getUint32(12)!==0x49484452 ||
      view.getUint32(16)!==width || view.getUint32(20)!==height ||
      bytes[24]!==8 || ![2,6].includes(bytes[25]) || bytes[26] || bytes[27] || bytes[28])
    throw Error('Unexpected schedule image format');
  const chunks=[];
  let complete=false;
  for (let p=8,count=0;p+12<=bytes.length && count<4096;count++) {
    const size=view.getUint32(p),end=p+8+size;
    if (end+4>bytes.length) break;
    let crc=-1;
    for (let j=p+4;j<end;j++) crc=(crc>>>8)^crcTable[(crc^bytes[j])&255];
    if ((~crc>>>0)!==view.getUint32(end)) throw Error('Damaged PNG');
    const type=String.fromCharCode(...bytes.subarray(p+4,p+8));
    if (type==='IDAT') chunks.push(bytes.subarray(p+8,end));
    else if (type==='IEND') {
      complete=size===0 && end+4===bytes.length;
      break;
    } else if (p!==8 && (/^[A-Z]/.test(type) || type==='tRNS' || type==='acTL')) throw Error('Unsupported PNG');
    p=end+4;
  }
  if (!complete || !chunks.length) throw Error('Incomplete PNG');
  const channels=bytes[25]===2?3:4;
  const stride=width*channels,limit=(stride+1)*height;
  const raw=await boundedBytes(new Blob(chunks).stream().pipeThrough(new DecompressionStream('deflate')),limit);
  if (raw.length!==limit) throw Error('Missing scanlines');
  const data=new Uint8Array(width*height*4);
  let dst=0;
  for (let row=0;row<height;row++) {
    const p=row*(stride+1),filter=raw[p],prev=p-stride-1;
    if (filter>4) throw Error('Invalid PNG filter');
    for (let i=1;i<=stride;i++) {
      const a=i>channels?raw[p+i-channels]:0;
      const b=row?raw[prev+i]:0;
      const c=row && i>channels?raw[prev+i-channels]:0;
      raw[p+i]+=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:paeth(a,b,c);
    }
    for (let i=p+1;i<=p+stride;i+=channels) {
      if (channels===4 && raw[i+3]!==255) throw Error('Transparent schedule');
      data[dst++]=raw[i]; data[dst++]=raw[i+1]; data[dst++]=raw[i+2]; data[dst++]=255;
    }
  }
  return {width,height,data,pixels:new DataView(data.buffer)};
}
