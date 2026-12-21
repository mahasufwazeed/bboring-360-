/** Portable ZIP (stored entries) header generation; files are streamed by the exporter. */
const table = new Uint32Array(256);
for (let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0;}
export function crcUpdate(crc:number,bytes:Uint8Array) { for(const b of bytes) crc=table[(crc^b)&255]^(crc>>>8);return crc>>>0; }
export const crc32=(bytes:Uint8Array)=>(crcUpdate(0xffffffff,bytes)^0xffffffff)>>>0;
function header(size:number, signature:number){const b=new Uint8Array(size),d=new DataView(b.buffer);d.setUint32(0,signature,true);return {b,d};}
export function zipLocal(name:Uint8Array,size:number,crc:number){const {b,d}=header(30+name.length,0x04034b50);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,33,true);d.setUint32(14,crc,true);d.setUint32(18,size,true);d.setUint32(22,size,true);d.setUint16(26,name.length,true);b.set(name,30);return b;}
export function zipCentral(name:Uint8Array,size:number,crc:number,offset:number){const {b,d}=header(46+name.length,0x02014b50);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);b.set(name,46);return b;}
export function zipEnd(count:number,size:number,offset:number){const {b,d}=header(22,0x06054b50);d.setUint16(8,count,true);d.setUint16(10,count,true);d.setUint32(12,size,true);d.setUint32(16,offset,true);return b;}
