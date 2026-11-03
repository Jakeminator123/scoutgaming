// Synthetic uncompressed samples; no source media, provider or executable.
export function backgroundWav({codec=1,bits=16,channels=1,rate=8000,seconds=.25}={}){
  const align=channels*bits/8,length=rate*seconds*align,bytes=Buffer.alloc(44+length);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(codec,20);bytes.writeUInt16LE(channels,22);bytes.writeUInt32LE(rate,24);
  bytes.writeUInt32LE(rate*align,28);bytes.writeUInt16LE(align,32);bytes.writeUInt16LE(bits,34);
  bytes.write('data',36);bytes.writeUInt32LE(length,40);return bytes;
}
