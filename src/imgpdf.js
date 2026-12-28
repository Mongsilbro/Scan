// 그림 파일(JPG·PNG·TIFF·BMP·WebP)을 PDF 로 감싸는 함수들. 감싼 뒤에는 PDF 와 똑같이 읽고 찾고 저장함
// JPG, 흔한 PNG, 팩스 압축 TIFF 는 압축된 자료를 그대로 옮겨 담아 화질이 바뀌지 않고 빠름. 같은 그림이면 늘 같은 PDF(저장된 결과를 다시 찾는 데 씀)
function makeImgPdf({ PDFLib: P, fflate, pdfjsLib }) {
  const latin = (u, a, n) => String.fromCharCode(...u.subarray(a, a + n));
  const TURN = { 3: 180, 6: 90, 8: 270 };       // 사진 방향(EXIF·TIFF Orientation) → 쪽 회전
  // TIFF 꼴의 항목 읽기(TIFF 파일, JPG 안의 EXIF). off: 시작 위치
  function tiffReader(u, off) {
    const v = new DataView(u.buffer, u.byteOffset + off, u.byteLength - off), le = v.getUint16(0) === 0x4949;
    if (!le && v.getUint16(0) !== 0x4d4d || v.getUint16(2, le) !== 42) throw new Error('TIFF 형식이 아님');
    const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
    const ifd = at => {
      const n = v.getUint16(at, le), tags = new Map();
      for (let i = 0; i < n; i++) {
        const e = at + 2 + i * 12, type = v.getUint16(e + 2, le), cnt = v.getUint32(e + 4, le), sz = SIZE[type]; if (!sz) continue;
        const p = sz * cnt > 4 ? v.getUint32(e + 8, le) : e + 8; if (p + sz * cnt > v.byteLength) continue;
        tags.set(v.getUint16(e, le), () => { const a = []; for (let k = 0; k < cnt; k++) { const q = p + k * sz;
          a.push(type === 3 ? v.getUint16(q, le) : type === 4 ? v.getUint32(q, le) : type === 5 ? v.getUint32(q, le) / (v.getUint32(q + 4, le) || 1) : v.getUint8(q)); } return a; });
      }
      return { get: (t, d) => tags.has(t) ? tags.get(t)()[0] : d, all: t => tags.has(t) ? tags.get(t)() : null, next: v.getUint32(at + 2 + n * 12, le) };
    };
    const pages = () => { const out = [], seen = new Set(); let at = v.getUint32(4, le);
      while (at && !seen.has(at) && at + 2 <= v.byteLength) { seen.add(at); const d = ifd(at); if (!(d.get(254, 0) & 1)) out.push(d); at = d.next; }     // 작은 미리보기 그림은 뺌
      return out; };
    return { le, pages };
  }
  const tiffDpi = d => d.get(282, 0) * (d.get(296, 2) === 3 ? 2.54 : d.get(296, 2) === 2 ? 1 : 0);
  // 적힌 해상도가 그럴듯하면(96 초과, 긴 변 17인치 = A3 까지) 그대로, 아니면 화면 그림은 96dpi, 큰 그림은 A4 한 장으로 봄
  const inches = (w, h, dpi) => { const L = Math.max(w, h); return dpi > 96 && L / dpi <= 17 ? L / dpi : Math.min(L / 96, 11.69); };

  // ---- 그림 한 장 → { w, h, dpi, turn, dict, data } (PDF 그림 개체로 바로 넣을 수 있는 꼴) ----
  function jpeg(u) {
    let w = 0, h = 0, nc = 0, dpi = 0, turn = 0, adobe = false;
    for (let i = 2; i + 9 < u.length;) {
      if (u[i] !== 0xff) { i++; continue; }
      const m = u[i + 1]; if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m === 0xda || m === 0xd9) break;
      const len = u[i + 2] << 8 | u[i + 3], p = i + 4;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = u[p + 1] << 8 | u[p + 2]; w = u[p + 3] << 8 | u[p + 4]; nc = u[p + 5]; }
      else if (m === 0xe0 && latin(u, p, 4) === 'JFIF') { const x = u[p + 8] << 8 | u[p + 9]; if (u[p + 7]) dpi = x * (u[p + 7] === 2 ? 2.54 : 1); }
      else if (m === 0xe1 && latin(u, p, 4) === 'Exif') { try { const d = tiffReader(u, p + 6).pages()[0]; turn = TURN[d.get(274, 1)] || 0; if (!dpi) dpi = tiffDpi(d); } catch (e) {} }
      else if (m === 0xee && latin(u, p, 5) === 'Adobe') adobe = true;
      i += 2 + len;
    }
    if (!w || !h || ![1, 3, 4].includes(nc)) throw new Error('읽을 수 없는 JPG');
    return { w, h, dpi, turn, data: u, dict: Object.assign({ BitsPerComponent: 8, ColorSpace: { 1: 'DeviceGray', 3: 'DeviceRGB', 4: 'DeviceCMYK' }[nc], Filter: 'DCTDecode' }, nc === 4 && adobe ? { Decode: [1, 0, 1, 0, 1, 0, 1, 0] } : {}) };
  }
  // 투명하지 않고 비월(interlace)이 아닌 PNG 는 압축된 자료를 그대로. 나머지는 null(브라우저로 그려서)
  function png(u) {
    const v = new DataView(u.buffer, u.byteOffset, u.byteLength), idat = []; let w = 0, h = 0, bits = 0, ct = 0, il = 0, plte = null, trns = false, dpi = 0;
    for (let i = 8; i + 12 <= u.length;) {
      const n = v.getUint32(i), t = latin(u, i + 4, 4), p = i + 8;
      if (t === 'IHDR') { w = v.getUint32(p); h = v.getUint32(p + 4); bits = u[p + 8]; ct = u[p + 9]; il = u[p + 12]; }
      else if (t === 'PLTE') plte = u.subarray(p, p + n); else if (t === 'tRNS') trns = true; else if (t === 'IDAT') idat.push(u.subarray(p, p + n));
      else if (t === 'pHYs' && u[p + 8] === 1) dpi = v.getUint32(p) * 0.0254;
      else if (t === 'IEND') break;
      i = p + n + 4;
    }
    if (il || trns || ![0, 2, 3].includes(ct) || !idat.length) return { dpi };
    return { w, h, dpi, turn: 0, data: join(idat), dict: { BitsPerComponent: bits, Filter: 'FlateDecode', ColorSpace: ct === 3 ? { pal: plte } : ct === 2 ? 'DeviceRGB' : 'DeviceGray',
      DecodeParms: { Predictor: 15, Colors: ct === 2 ? 3 : 1, BitsPerComponent: bits, Columns: w } } };
  }
  const join = a => { if (a.length === 1) return a[0]; const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  function fromCanvas(c, color) {        // 그린 그림 → 화질 손실 없는 그림 개체
    const w = c.width, h = c.height, g = c.getContext('2d'), n = color ? 3 : 1, out = new Uint8Array(w * h * n);
    for (let y = 0; y < h; y += 512) { const H = Math.min(512, h - y), px = g.getImageData(0, y, w, H).data; let o = y * w * n; for (let i = 0; i < px.length; i += 4) for (let k = 0; k < n; k++) out[o++] = px[i + k]; }
    c.width = c.height = 0;
    return { w, h, data: fflate.zlibSync(out, { level: 1 }), dict: { BitsPerComponent: 8, ColorSpace: color ? 'DeviceRGB' : 'DeviceGray', Filter: 'FlateDecode' } };
  }
  async function drawn(blob, dpi) {     // 브라우저가 읽을 수 있는 다른 그림: 흰 바탕에 그려서
    const bm = await createImageBitmap(blob), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, 0, 0); bm.close();
    return Object.assign(fromCanvas(c, true), { dpi, turn: 0 });
  }

  // ---- TIFF ----
  function lzw(s, max) {
    const out = new Uint8Array(max), pre = new Uint16Array(4097), ch = new Uint8Array(4097), len = new Uint16Array(4097); let o = 0, n = 258, bits = 9, acc = 0, nb = 0, prev = -1;
    for (let i = 0; i < 256; i++) { ch[i] = i; len[i] = 1; }
    for (let i = 0; i < s.length && o < max;) {
      while (nb < bits && i < s.length) { acc = (acc << 8 | s[i++]) & 0xffffff; nb += 8; }
      if (nb < bits) break;
      const code = acc >> (nb - bits) & ((1 << bits) - 1); nb -= bits;
      if (code === 257) break;
      if (code === 256) { n = 258; bits = 9; prev = -1; continue; }
      if (code > n || (prev < 0 && code > 255)) throw new Error('깨진 TIFF 압축');
      const add = prev >= 0 && n < 4096; if (add) { pre[n] = prev; len[n] = len[prev] + 1; }
      const L = code === n && add ? len[n] : len[code]; let k = o + L - 1, c = code;
      if (code === n && add) { let r = prev; while (r > 257) r = pre[r]; ch[n] = ch[r]; }
      for (let j = 0; j < L; j++, k--) { if (k < max) out[k] = ch[c]; if (j < L - 1) c = pre[c]; }
      if (add) { ch[n] = ch[c]; n++; }
      o += L; prev = code; if (n >= (1 << bits) - 1 && bits < 12) bits++;
    }
    return out;
  }
  function packbits(s, max) {
    const out = new Uint8Array(max); let o = 0;
    for (let i = 0; i < s.length && o < max;) { const c = s[i++]; if (c < 128) { const b = s.subarray(i, Math.min(i + c + 1, i + max - o)); out.set(b, o); o += c + 1; i += c + 1; } else if (c > 128) { out.fill(s[i++], o, o + 257 - c); o += 257 - c; } }
    return out;
  }
  const flip8 = Uint8Array.from({ length: 256 }, (_, b) => { let r = 0; for (let i = 0; i < 8; i++) r |= (b >> i & 1) << (7 - i); return r; });
  async function tiffPage(u, T, d) {
    const w = d.get(256, 0), h = d.get(257, 0), comp = d.get(259, 1), ph = d.get(262, 0), bits = d.get(258, 1), spp = d.get(277, 1), tiled = d.all(322);
    const offs = d.all(tiled ? 324 : 273), cnts = d.all(tiled ? 325 : 279) || (offs && offs.length === 1 ? [u.length - offs[0]] : null);
    if (!w || !h || w * h > 4e8 || !offs || !cnts || (d.get(284, 1) === 2 && spp > 1)) throw new Error('지원하지 않는 TIFF');
    const pw = tiled ? d.get(322) : w, rh = tiled ? d.get(323) : Math.min(h, d.get(278, h)) || h, across = Math.ceil(w / pw);
    const base = { w, h, dpi: tiffDpi(d), turn: TURN[d.get(274, 1)] || 0 };
    const piece = i => { let s = u.subarray(offs[i], offs[i] + cnts[i]); if (d.get(266, 1) === 2 && comp !== 7) s = s.map(b => flip8[b]); return s; };
    const place = i => [i % across * pw, Math.floor(i / across) * rh], hOf = i => tiled ? rh : Math.min(rh, h - place(i)[1]);
    if ([2, 3, 4, 7].includes(comp)) {        // 팩스 압축(G3·G4)·JPG 압축: 자료 그대로 옮김
      const t4 = d.get(292, 0), tab = comp === 7 && d.all(347);
      const parts = offs.map((_, i) => {
        if (comp === 7) { let s = piece(i); if (tab && tab.length > 4) s = join([Uint8Array.from(tab.slice(0, -2)), s.subarray(2)]);
          const j = jpeg(s); if (ph === 2) j.dict.DecodeParms = { ColorTransform: 0 }; return j; }
        return { w: pw, h: hOf(i), data: piece(i), dict: { BitsPerComponent: 1, ColorSpace: 'DeviceGray', Filter: 'CCITTFaxDecode',
          DecodeParms: { K: comp === 4 ? -1 : comp === 3 && t4 & 1 ? 4 : 0, Columns: pw, Rows: hOf(i), BlackIs1: ph === 1, EncodedByteAlign: comp === 2, EndOfBlock: false } } };
      });
      if (parts.length === 1 && !tiled) return Object.assign(parts[0], base);
      return Object.assign(await merged(w, h, parts, place), base);      // 띠로 나뉜 그림은 이음새가 생기지 않게 한 장으로
    }
    if (![1, 5, 8, 32946, 32773].includes(comp) || ![1, 2, 4, 8, 16].includes(bits) || ![0, 1, 2, 3, 5].includes(ph)) throw new Error('지원하지 않는 TIFF 압축');
    const nc = ph === 2 ? 3 : ph === 5 ? 4 : 1; if (spp < nc || (bits < 8 && spp > 1)) throw new Error('지원하지 않는 TIFF');
    const row = Math.ceil(pw * spp * bits / 8), outRow = bits < 8 ? Math.ceil(w * bits / 8) : w * nc, out = new Uint8Array(outRow * h), by = bits / 8, hi = T.le ? by - 1 : 0;
    for (let i = 0; i < offs.length; i++) {
      const [x0, y0] = place(i), H = hOf(i); if (y0 >= h) break;
      let s = piece(i); const need = row * H;
      s = comp === 5 ? lzw(s, need) : comp === 32773 ? packbits(s, need) : comp === 1 ? s : fflate.unzlibSync(s);
      if (d.get(317, 1) === 2) { if (bits < 8) throw new Error('지원하지 않는 TIFF'); s = s.slice();
        for (let y = 0; y < H; y++) for (let x = y * row + spp * by; x < (y + 1) * row; x += by) {
          if (by === 1) s[x] += s[x - spp];
          else { const lo = x + by - 1 - hi, up = x + hi, q = spp * by, v = (s[up] << 8 | s[lo]) + (s[up - q] << 8 | s[lo - q]); s[up] = v >> 8; s[lo] = v; }
        } }
      for (let y = 0; y < H && y0 + y < h; y++) {
        const o = (y0 + y) * outRow;
        if (bits < 8) { out.set(s.subarray(y * row, y * row + Math.min(row, outRow - (x0 * bits >> 3))), o + (x0 * bits >> 3)); continue; }      // 칸 너비는 16의 배수라 바이트 경계에 맞음
        for (let x = 0; x < pw && x0 + x < w; x++) for (let c = 0; c < nc; c++) out[o + (x0 + x) * nc + c] = s[y * row + (x * spp + c) * by + hi];
      }
    }
    const b = Math.min(bits, 8), cm = ph === 3 && d.all(320); let cs = { 2: 'DeviceRGB', 5: 'DeviceCMYK' }[ph] || 'DeviceGray';
    if (cm) { const n = 1 << b, wide = cm.some(x => x > 255), pal = new Uint8Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) pal[i * 3 + c] = wide ? cm[c * n + i] >> 8 : cm[c * n + i]; cs = { pal }; }
    return Object.assign({ data: fflate.zlibSync(out, { level: 1 }), dict: Object.assign({ BitsPerComponent: b, ColorSpace: cs, Filter: 'FlateDecode' }, ph === 0 ? { Decode: [1, 0] } : {}) }, base);
  }
  // 조각들을 1픽셀 = 1 크기 쪽에 놓고 그려 한 장으로 합침
  async function merged(w, h, parts, place) {
    const doc = await P.PDFDocument.create({ updateMetadata: false }), pg = doc.addPage([w, h]);
    parts.forEach((q, i) => { const [x, y] = place(i); put(doc, pg, q, 'P' + i, [q.w, 0, 0, q.h, x, h - y - q.h]); });
    const task = pdfjsLib.getDocument({ data: await doc.save() }), pdf = await task.promise;
    try {
      const page = await pdf.getPage(1), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
      await page.render({ canvasContext: g, viewport: page.getViewport({ scale: 1 }) }).promise;
      return fromCanvas(c, parts[0].dict.ColorSpace !== 'DeviceGray');
    } finally { await task.destroy(); }
  }

  function put(doc, pg, im, name, cm) {
    const ctx = doc.context, dict = Object.assign({ Type: 'XObject', Subtype: 'Image', Width: im.w, Height: im.h }, im.dict);
    if (dict.ColorSpace.pal) dict.ColorSpace = ['Indexed', 'DeviceRGB', dict.ColorSpace.pal.length / 3 - 1, P.PDFHexString.of([...dict.ColorSpace.pal].map(b => b.toString(16).padStart(2, '0')).join(''))];
    pg.node.setXObject(P.PDFName.of(name), ctx.register(ctx.stream(im.data, dict)));
    pg.pushOperators(P.pushGraphicsState(), P.concatTransformationMatrix(...cm), P.drawObject(name), P.popGraphicsState());
  }
  const isTiff = u => u.length > 8 && ((u[0] === 0x49 && u[1] === 0x49 && u[2] === 42) || (u[0] === 0x4d && u[1] === 0x4d && u[3] === 42));
  async function imagesOf(f) {
    const u = new Uint8Array(await f.arrayBuffer());
    if (isTiff(u)) { const T = tiffReader(u, 0), out = []; for (const d of T.pages()) out.push(await tiffPage(u, T, d)); return out; }
    if (u[0] === 0xff && u[1] === 0xd8) return [jpeg(u)];
    if (latin(u, 0, 4) === '\x89PNG') { const p = png(u); return [p.data ? p : await drawn(f, p.dpi)]; }
    return [await drawn(f, 0)];
  }
  // 그림 파일들 → { bytes, names: 쪽마다 원래 파일 이름, bad: 못 읽은 파일 이름 }
  async function build(files) {
    const doc = await P.PDFDocument.create({ updateMetadata: false }), names = [], bad = [];
    for (const f of files) {
      let ims; try { ims = await imagesOf(f); if (!ims.length) throw new Error('빈 그림'); } catch (e) { console.warn(f.name, e); bad.push(f.name); continue; }
      ims.forEach((im, i) => {
        const k = inches(im.w, im.h, im.dpi) * 72 / Math.max(im.w, im.h), W = im.w * k, H = im.h * k, pg = doc.addPage([W, H]);
        put(doc, pg, im, 'Im', [W, 0, 0, H, 0, 0]); if (im.turn) pg.setRotation(P.degrees(im.turn));
        names.push(f.name + (ims.length > 1 ? ` (${i + 1})` : ''));
      });
    }
    return { bytes: names.length ? await doc.save() : null, names, bad };
  }
  return { build };
}
// TIFF 안의 쪽 수(앞부분 항목만 읽음). TIFF 가 아니면 1
async function tiffPages(f) {
  try {
    const rd = async (a, n) => new DataView(await f.slice(a, a + n).arrayBuffer()), h = await rd(0, 8), le = h.getUint16(0) === 0x4949; if (h.getUint16(2, le) !== 42) return 1;
    let at = h.getUint32(4, le), n = 0;
    for (; at && n < 5000; n++) { const c = (await rd(at, 2)).getUint16(0, le); at = (await rd(at + 2 + c * 12, 4)).getUint32(0, le); }
    return n;
  } catch (e) { return 1; }
}
