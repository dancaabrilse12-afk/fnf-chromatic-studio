// Lectura/escritura RIFF WAVE con marcadores 'cue ' + 'LIST/adtl' (labl, ltxt)
const id = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o+1), v.getUint8(o+2), v.getUint8(o+3));

export function decodeWav(buffer) {
  const v = new DataView(buffer);
  if (v.byteLength < 12 || id(v,0) !== 'RIFF' || id(v,8) !== 'WAVE') throw new Error('No es un archivo WAV válido.');
  let fmt, data; const cues = new Map(), labels = new Map(), lengths = new Map();
  for (let o = 12; o + 8 <= v.byteLength;) {
    const tag = id(v,o), size = v.getUint32(o+4, true), p = o + 8;
    const len = Math.min(size, v.byteLength - p);
    if (tag === 'fmt ') {
      let format = v.getUint16(p, true);
      if (format === 0xFFFE && len >= 26) format = v.getUint16(p+24, true);
      fmt = { format, channels: v.getUint16(p+2,true), sampleRate: v.getUint32(p+4,true), bits: v.getUint16(p+14,true) };
    } else if (tag === 'data') data = { p, len };
    else if (tag === 'cue ') {
      const n = v.getUint32(p, true);
      for (let i = 0; i < n && 4 + (i+1)*24 <= len; i++) { const q = p + 4 + i*24; cues.set(v.getUint32(q,true), v.getUint32(q+20,true)); }
    } else if (tag === 'LIST' && id(v,p) === 'adtl') {
      for (let q = p + 4; q + 8 <= p + len;) {
        const t = id(v,q), s = v.getUint32(q+4,true);
        if (t === 'labl') {
          const bytes = new Uint8Array(buffer, q+12, Math.max(0, Math.min(s-4, v.byteLength-q-12)));
          labels.set(v.getUint32(q+8,true), new TextDecoder().decode(bytes).replace(/\0.*$/s,''));
        } else if (t === 'ltxt') lengths.set(v.getUint32(q+8,true), v.getUint32(q+12,true));
        q += 8 + s + (s & 1);
      }
    }
    o = p + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('WAV sin bloque fmt o data.');
  const { format, channels, bits } = fmt, bytes = bits / 8;
  if (!channels || ![1,3].includes(format) || ![8,16,24,32,64].includes(bits)) throw new Error(`Formato WAV no soportado (formato ${format}, ${bits} bits).`);
  const frames = Math.floor(data.len / (bytes * channels));
  const ch = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let i = 0, o = data.p; i < frames; i++) for (let c = 0; c < channels; c++, o += bytes) {
    let s;
    if (format === 3) s = bits === 64 ? v.getFloat64(o,true) : v.getFloat32(o,true);
    else if (bits === 8) s = (v.getUint8(o) - 128) / 128;
    else if (bits === 16) s = v.getInt16(o,true) / 32768;
    else if (bits === 24) s = ((v.getUint8(o) | v.getUint8(o+1) << 8 | v.getInt8(o+2) << 16)) / 8388608;
    else s = v.getInt32(o,true) / 2147483648;
    ch[c][i] = s;
  }
  const markers = [...cues].map(([cid, pos]) => ({ pos, label: labels.get(cid) || '', length: lengths.get(cid) || 0 }))
    .filter(m => m.pos < frames).sort((a,b) => a.pos - b.pos);
  return { sampleRate: fmt.sampleRate, channels: ch, markers, bits };
}

export function pcmBytes(samples, bits, view, offset, stride) {
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const o = offset + i * stride, x = Math.max(-1, Math.min(1, samples[i] || 0));
    if (bits === 32) view.setFloat32(o, x, true);
    else if (bits === 16) view.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * 32768))), true);
    else { const s = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388608))); view.setUint8(o, s & 255); view.setUint8(o+1, (s >> 8) & 255); view.setUint8(o+2, (s >> 16) & 255); }
  }
}

export function encodeWav({ sampleRate, channels, markers = [] }, bits = 16) {
  const nch = channels.length, frames = channels[0].length, bytes = bits / 8;
  const dataLen = frames * nch * bytes, enc = new TextEncoder();
  const labels = markers.map(m => enc.encode((m.label || '') + '\0'));
  const cueLen = markers.length ? 4 + markers.length * 24 : 0;
  const listLen = markers.length ? 4 + labels.reduce((a,l) => a + 8 + 4 + l.length + (l.length & 1) + 28, 0) : 0;
  const total = 12 + 24 + 8 + dataLen + (dataLen & 1) + (markers.length ? 16 + cueLen + listLen : 0);
  if (total > 0xFFFFFFFF) throw new Error('El WAV supera el límite de 4 GB.');
  const buf = new ArrayBuffer(total), v = new DataView(buf), u = new Uint8Array(buf);
  let o = 0;
  const str = s => { for (const c of s) v.setUint8(o++, c.charCodeAt(0)); };
  const u32 = x => { v.setUint32(o, x, true); o += 4; };
  const u16 = x => { v.setUint16(o, x, true); o += 2; };
  str('RIFF'); u32(total - 8); str('WAVE');
  str('fmt '); u32(16); u16(bits === 32 ? 3 : 1); u16(nch); u32(sampleRate); u32(sampleRate*nch*bytes); u16(nch*bytes); u16(bits);
  str('data'); u32(dataLen);
  channels.forEach((c, i) => pcmBytes(c, bits, v, o + i*bytes, nch*bytes));
  o += dataLen + (dataLen & 1);
  if (markers.length) {
    str('cue '); u32(cueLen); u32(markers.length);
    markers.forEach((m, i) => { u32(i+1); u32(m.pos); str('data'); u32(0); u32(0); u32(m.pos); });
    str('LIST'); u32(listLen); str('adtl');
    markers.forEach((m, i) => {
      const l = labels[i];
      str('labl'); u32(4 + l.length); u32(i+1); u.set(l, o); o += l.length + (l.length & 1);
      str('ltxt'); u32(20); u32(i+1); u32(m.length || 0); str('rgn '); u32(0); u32(0);
    });
  }
  return buf;
}
