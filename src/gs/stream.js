// Restore the packed AtlasGS records and their trailing uint16 instance IDs.
// A response with automatic HTTP gzip decoding is accepted as well as raw gzip.
export async function unpack(buffer, count) {
  const payload = new Uint8Array(buffer);
  if (payload.length !== count * 18) {
    if (payload[0] !== 31 || payload[1] !== 139)
      throw Error('Invalid Gaussian tile. Reload the atlas.');
    const raw = new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(raw).arrayBuffer();
  }
  if (buffer.byteLength !== count * 18)
    throw Error('Incomplete Gaussian tile. Reload the atlas.');
  const planar = new Uint8Array(buffer);
  const out = new Uint8Array(planar.length);
  for (let j=0; j<16; ++j) {
    for (let i=0, k=j, pos=j*count; i<count; ++i,k+=16) out[k]=planar[pos+i];
  }
  const xyz = new Uint16Array(out.buffer, 0, count*8);
  for(let i=0; i<count; ++i) {
    const h = 8*i, b = 16*i;
    if(i>0) {
      xyz[h]   += xyz[h-8];
      xyz[h+1] += xyz[h-7];
      xyz[h+2] += xyz[h-6];
    }
    out[b+9]  += out[b+10];
    out[b+11] += out[b+10];
  }
  out.set(planar.subarray(16*count),16*count);
  return out.buffer;
}
