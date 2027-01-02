(async () => {
  const $ = id => document.getElementById(id);
  const drop = $('drop'), fileInput = $('file'), bar = $('bar'), statusEl = $('status');
  const qEl = $('q'), hitsEl = $('hits'), chipsEl = $('chips'), summaryEl = $('summary');
  $('pv').setAttribute('role', 'img'); $('pv').setAttribute('aria-label', '쪽 그림');
  const announcer = document.createElement('div'); announcer.className = 'sr-only'; announcer.setAttribute('role', 'status'); document.body.appendChild(announcer);
  function setStatus(msg, cls) { statusEl.textContent = msg; statusEl.className = cls || ''; if (cls) announcer.textContent = msg; }   // 완료·오류만 화면 읽기 프로그램에 알림
  let early = null;                     // 준비가 끝나기 전에 고른 파일·폴더는 기억했다가 준비되면 분석
  fileInput.onchange = () => { early = { files: [...fileInput.files] }; };
  $('dirIn').onchange = () => { early = { files: [...$('dirIn').files], dir: true }; };
  // 끌어다 놓은 항목은 놓는 순간에만 읽을 수 있어 바로 붙잡아 둠(폴더 항목 포함)
  const grab = dt => ({ files: [...(dt.files || [])], ents: [...(dt.items || [])].map(it => it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null) });
  let onDrop = g => { early = g; };
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => { e.preventDefault(); onDrop(grab(e.dataTransfer)); });
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- 내장 자원 ----------
  const b64 = t => { const bin = atob(t); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  async function asset(id, gunzip) {
    const u = b64($(id).textContent);
    if (!gunzip) return u;
    const st = new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(st).arrayBuffer());
  }
  const jsUrl = async id => URL.createObjectURL(new Blob([await asset(id, true)], { type: 'text/javascript' }));
  const loadScript = async id => { const el = document.createElement('script'); el.src = await jsUrl(id);
    await new Promise((ok, no) => { el.onload = ok; el.onerror = no; document.head.appendChild(el); }); };

  // ---------- 설정 (주소 뒤에 ?dpi=250&workers=2 처럼 붙여 조정 가능) ----------
  const Q = new URLSearchParams(location.search);
  const cores = navigator.hardwareConcurrency || 4;
  // 동시 처리 수: 8코어까지는 코어 수만큼. 코어가 더 많고 메모리가 8GB 이상이면 화면 쪽 일·브라우저 몫으로 4개를 남기고 최대 16개
  let autoWorkers = Math.max(1, Math.min(8, cores));
  if (cores > 8 && (navigator.deviceMemory || 8) >= 8) autoWorkers = Math.min(16, Math.max(8, cores - 4));
  if (navigator.deviceMemory && navigator.deviceMemory <= 4) autoWorkers = Math.min(autoWorkers, 2);
  const CFG = {
    prog: +(Q.get('prog') || 10),         // 분석 중 중간 저장 간격(초)
    dpi: +Q.get('dpi') || 200,
    dpi1: +Q.get('dpi1') || +Q.get('dpi') || 170,   // 1차 판독(Tesseract) 해상도            // OCR용 렌더링 해상도
    psm: Q.get('psm') || '3',             // 3 = 자동 레이아웃 분석(다단·표), 6 = 한 덩어리
    workers: +Q.get('workers') || autoWorkers,
    prep: Q.get('prep') !== '0',          // 배경 제거·대비 보정
    white: Q.has('white') ? +Q.get('white') : 235,   // 배경 밝기가 이 값 이상(흰 종이)이면 대비 늘리기 생략. 0 = 늘 늘림
    psm2: Q.get('psm2') || '3',           // 정밀 인식 2차 판독의 레이아웃 방식
    engine: Q.get('engine') || 'nn',      // nn = 신경망(PP-OCRv5), tess = Tesseract
    gap: +Q.get('gap') || 1.1,            // 글줄 찾기: 같은 줄로 이어 붙일 최대 간격(글자 높이의 배수)
    thin: +Q.get('thin') || 0, pad: +Q.get('pad') || 0.3,
    squeeze: +Q.get('squeeze') || 1,
    skip2: +Q.get('skip2') || 100,          // 1차 신뢰도가 이 값 이상인 쪽은 2차 판독 생략   // 신경망 입력의 가로 압축(작을수록 빠름)
    table: Q.get('table') !== '0',        // 표 칸 단위 인식
    psmc: Q.get('psmc') || '6',           // 표 칸을 읽을 때의 방식
    rot: Q.get('rot') === '1',            // Tesseract 자체 방향 자동 보정
    smooth: Q.get('smooth') !== '0',      // 낮은 해상도 그림을 키울 때 부드럽게 (팩스급 2값 스캔)
    deskew: Q.has('deskew') ? +Q.get('deskew') : 0.8,   // 쪽 전체가 이 각도(도) 이상 기울었으면 바로 세운 뒤 읽음. 0 = 끔
    shade: Q.get('shade') !== '0',        // 음영 칸·반전 칸(어두운 바탕에 흰 글씨)의 바탕을 희게 되돌린 뒤 읽음
    dots: Q.get('dots') !== '0',          // 망점(점무늬)으로 바뀐 음영 칸의 점을 지운 뒤 읽음
    stamp: Q.get('stamp') !== '0',        // 글자를 덮은 빨강·파랑 도장의 색을 걷어낸 뒤 읽음
    title: Q.get('title') !== '0',        // 큰 제목 글자의 긴 획을 표 선으로 지우지 않음
    chunk: +Q.get('chunk') || 8,          // 2차 판독에서 작업자에게 한 번에 넘기는 글줄 수
    ahead: Q.has('ahead') ? +Q.get('ahead') : 1,   // 2차에서 신경망 작업자 수보다 몇 쪽 더 미리 준비할지
    overlap: Q.get('overlap') !== '0',    // 1차 판독이 끝난 작업자부터 바로 2차 판독 시작
    warm: Q.get('warm') !== '0',          // 페이지를 열 때 판독 엔진 미리 준비
    prepw: Q.get('prepw') !== '0',        // 전처리·표/글줄 찾기·글줄 자르기를 준비 작업자에게 맡김
    gpu: Q.get('gpu') || 'auto',          // 그래픽카드(WebGPU) 판독: auto(인텔 내장 그래픽은 안 씀) | 1(내장 그래픽도 사용) | 0(끄기) | force(느려도·소프트웨어 그래픽이어도 사용, 시험용)
    gpuBatch: +Q.get('gpuBatch') || 16,   // 그래픽카드 작업자가 한 번에 가져가는 최대 글줄 수
    maxPx: 3800
  };

  try {
    await loadScript('a-pdf'); await loadScript('a-tess');
    pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(await jsUrl('a-pdfworker'));
  } catch (e) {
    console.error(e);
    setStatus('프로그램을 시작하지 못했습니다. 최신 버전의 크롬·엣지·파이어폭스·사파리에서 열어주세요.', 'err');
    return;
  }
  let cmaps = null;
  class EmbeddedCMaps {
    async fetch({ name }) {
      if (!cmaps) cmaps = JSON.parse(new TextDecoder().decode(await asset('a-cmaps', true)));
      if (!cmaps[name]) throw new Error('CMap 없음: ' + name);
      return { cMapData: b64(cmaps[name]), compressionType: pdfjsLib.CMapCompressionType.BINARY };
    }
  }

  let analyzedLang = '';
  let pdf = null, curFile = null, pages = [], total = 0, runId = 0, running = false;
  // 여러 파일: 차례로 분석하고, 검색은 모든 파일에서. 파일마다 { file, name, pdf, pages, total, state: wait|run|done|stop|err, note }
  const docs = [], queue = []; let curDoc = null;

  // 그림 파일로 만든 문서(d.imgs: 쪽마다 원래 파일 이름)면 그 쪽의 파일 이름. 파일 하나짜리는 문서 이름과 같으므로 빈 글
  const FILE_EXT = /\.(pdf|jpe?g|jfif|png|tiff?|bmp|webp)$/i, IMG_EXT = /\.(jpe?g|jfif|png|tiff?|bmp|webp)$/i;
  const imgOf = (d, n) => { const a = d.imgs; if (!a) return '';
    if (d.__imgs !== a) { d.__imgs = a; d.__many = new Set(a.map(x => x.replace(/ \(\d+\)$/, ''))).size > 1; }
    return d.__many && a[n - 1] || ''; };
  const fileOf = (d, n) => { const g = imgOf(d, n); return g ? `${d.name} / ${g}` : d.name; };      // CSV '파일' 칸

  // ---------- 글자 정규화 ----------
  // 공백 제거 + 소문자화. map[i] = 정규화된 i번째 글자의 원문 위치
  // jamo=true 이면 한글을 자모 단위로 풀어서(비슷한 글자 찾기용) 반환
  const KEEP = /[\p{L}\p{N}]/u;
  function normalize(s, jamo) {
    let out = ''; const map = [];
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (!KEEP.test(c)) continue;      // 공백·문장부호·기호는 무시 (인식 잡티에 강해짐)
      const l = (jamo ? c.normalize('NFD') : c.normalize('NFC')).toLowerCase();
      for (let k = 0; k < l.length; k++) { out += l[k]; map.push(i); }
    }
    return { out, map };
  }

  // ---------- OCR 작업자 풀 ----------
  let pool = [], poolLang = '', tessUrlP = null; const langData = {};
  function makeWorker(lang) {
    return (async () => {
      if (!tessUrlP) tessUrlP = (async () => URL.createObjectURL(new Blob(
        [await asset('a-core', true), '\n;', await asset('a-tessworker', true)], { type: 'text/javascript' })))();
      const url = await tessUrlP;
      const langs = [];
      for (const code of lang.split('+')) {
        if (!langData[code]) langData[code] = await asset('a-lang-' + code, false);
        langs.push({ code, data: langData[code] });
      }
      const w = await Tesseract.createWorker(langs, 1, { workerPath: url, workerBlobURL: false, cacheMethod: 'none' });
      // debug_file: Tesseract 내부 진단 문구(아주 작은 얼룩 줄을 건너뛸 때의 'Image too small to scale' 등)를 콘솔 오류로 내보내지 않음 — 판독 결과와 무관
      await w.setParameters({ tessedit_pageseg_mode: CFG.psm, user_defined_dpi: String(CFG.dpi), debug_file: '/dev/null' });
      w.__psm = CFG.psm;
      // 중지하고 곧바로 다시 분석하면 멈춘 분석이 이미 끝낸 엔진에 일을 보낼 수 있음. 라이브러리는 이때 오류만 내고 답을 주지 않으므로 여기서 바로 돌려줌
      const end = w.terminate;
      for (const f of ['recognize', 'setParameters']) { const run = w[f]; w[f] = (...a) => w.__dead ? Promise.reject(new Error('중지됨')) : run(...a); }
      w.terminate = () => { w.__dead = true; return new Promise(ok => setTimeout(() => ok(end()), 500)); };     // 방금 맡긴 일(그림을 읽는 중)이 전해진 뒤에 끝냄
      return w;
    })();
  }
  async function resetPool(lang) {
    if (poolLang === lang) return;
    const old = pool; pool = []; poolLang = lang;
    for (const p of old) p.then(w => w.terminate()).catch(() => {});
  }

  // ---------- 렌더링과 전처리 ----------
  async function renderToCanvas(page, scale, maxPx) {
    const base = page.getViewport({ scale: 1 });
    scale = Math.max(1, Math.min(scale, maxPx / Math.max(base.width, base.height)));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    // 쪽 해상도보다 낮은 그림(100dpi 팩스 등)을 pdf.js 는 키울 때 계단 모양(최근접)으로 그림 → 흑백 2값 글자 획이 들쭉날쭉해져 판독이 무너짐.
    // 키우는 그림만 부드럽게(쌍선형) 키움. 줄이는 그림은 pdf.js 그대로. ?smooth=0 이면 예전대로
    if (CFG.smooth) { const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'imageSmoothingEnabled');
      if (d && d.set) Object.defineProperty(ctx, 'imageSmoothingEnabled', { get: () => d.get.call(ctx), set: () => d.set.call(ctx, true), configurable: true }); }
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas;
  }
  const IP = makeImgProc(CFG, () => document.createElement('canvas'), { line: (g, wout, flip, lineCv) => {
    if (Q.get('dumpg') && !flip) (window.__g = window.__g || []).push({ w: wout, g: g.slice() });   // 시험용: 신경망에 넣은 글줄 그림 저장
    if (Q.get('crops') && (window.__crops = window.__crops || []).length < +Q.get('crops')) { const c = document.createElement('canvas'); c.width = wout; c.height = 48; c.getContext('2d').drawImage(lineCv, 0, 0); window.__crops.push(c.toDataURL()); }
  } });
  const { enhance, rotated, deskew, linesAreVertical, segment, tableImages } = IP;
  // 바로 세운 그림의 상자(픽셀) → 원래 쪽의 상자: 가운데 점을 되돌려 옮기고 크기는 그대로(노란 상자가 글줄 높이를 유지하도록)
  function unskew(a, W, H, x0, y0, x1, y1) {
    if (!a) return [x0, y0, x1, y1];
    const c = Math.cos(a), s = Math.sin(a), mx = (x0 + x1) / 2 - W / 2, my = (y0 + y1) / 2 - H / 2;
    const dx = W / 2 + mx * c - my * s - (x0 + x1) / 2, dy = H / 2 + mx * s + my * c - (y0 + y1) / 2;
    const fx = Math.max(-x0 - dx, Math.min(0, W - x1 - dx)), fy = Math.max(-y0 - dy, Math.min(0, H - y1 - dy));   // 쪽 밖으로 나가지 않게
    return [x0 + dx + fx, y0 + dy + fy, x1 + dx + fx, y1 + dy + fy];
  }
  // 원래 쪽의 점(0~1) → 바로 세운 그림의 점(0~1)
  function skewFwd(a, W, H, x, y) {
    if (!a) return [x, y];
    const c = Math.cos(a), s = Math.sin(a), mx = x * W - W / 2, my = y * H - H / 2;
    return [(W / 2 + mx * c + my * s) / W, (H / 2 - mx * s + my * c) / H];
  }
  const OUT = { text: true, blocks: false, hocr: false, tsv: true };   // tsv: 낱말 위치 (미리보기 노란 상자·검색되는 PDF 에 씀)
  // Tesseract TSV → 글줄 [{ t, x0, y0, x1, y1 }] (그림 픽셀 좌표)
  function tsvLines(tsv) {
    const lines = new Map();
    for (const row of (tsv || '').split('\n')) {
      const c = row.split('\t'); if (c[0] !== '5' || c.length < 12) continue;
      const t = c.slice(11).join('\t').trim(); if (!t) continue;
      const k = c[2] + '.' + c[3] + '.' + c[4], x = +c[6], y = +c[7], x1 = x + +c[8], y1 = y + +c[9];
      const L = lines.get(k); if (!L) lines.set(k, { t, x0: x, y0: y, x1, y1 });
      else { L.t += ' ' + t; L.x0 = Math.min(L.x0, x); L.y0 = Math.min(L.y0, y); L.x1 = Math.max(L.x1, x1); L.y1 = Math.max(L.y1, y1); }
    }
    return [...lines.values()];
  }
  // 그림을 압축 없는 회색 PGM 으로 넘김: 캔버스를 넘기면 PNG 로 압축(화면 쪽)하고 작업자가 다시 푸느라 시간이 듦. 픽셀은 같음
  // 그림은 캔버스이거나, 준비 작업자가 보낸 회색 값 { width, height, gray, vertical }
  function toPGM(img) {
    const W = img.width, H = img.height, head = new TextEncoder().encode(`P5\n${W} ${H}\n255\n`);
    if (img.gray) return new Blob([head, img.gray]);
    const d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
    return new Blob([head, out]);
  }
  const asCanvas = img => img.gray ? (img.cv || (img.cv = IP.canvasOf(img))) : img;
  const free = img => { if (img.gray) { if (img.cv) img.cv.width = img.cv.height = 0; img.gray = img.cv = null; } else img.width = img.height = 0; };
  async function recog(w, img, deg) {
    const c = deg ? rotated(asCanvas(img), deg) : img;
    const r = (await w.recognize(toPGM(c), { rotateAuto: CFG.rot }, OUT)).data;
    if (deg) c.width = c.height = 0;
    const text = r.text || '', conf = r.confidence || 0;
    // 품질 점수: 신뢰도 × 제대로 된 글자(한글 음절·영문자) 비율. 뒤집힌 글자는 숫자·기호로 읽혀 점수가 낮아짐
    const body = text.replace(/\s/g, ''), letters = (body.match(/[가-힣A-Za-z]/g) || []).length;
    const ratio = body.length ? letters / body.length : 0;
    if (Q.get('debug')) console.log('recog', deg, 'conf', conf, 'ratio', ratio.toFixed(2), 'len', body.length, JSON.stringify(text.slice(0, 60)));
    return { text, conf, deg, ratio, len: body.length, score: conf * (0.2 + ratio), lines: deg ? null : tsvLines(r.tsv) };
  }
  // 반환: { text, deg } — deg 는 글자가 바로 서는 회전 각도
  async function ocrCanvas(w, canvas, knownDeg) {
    if (knownDeg !== undefined) return recog(w, canvas, knownDeg);
    const better = (a, b) => (b.score > a.score * 1.1 ? b : a);
    let best;
    const vertical = canvas.vertical !== undefined ? canvas.vertical : linesAreVertical(asCanvas(canvas));
    if (Q.get('debug')) console.log('linesAreVertical', vertical);
    if (vertical) {          // 옆으로 누운 쪽: 두 방향을 모두 읽어 더 잘 읽힌 쪽 선택
      // 방향 판별은 한 덩어리 방식이 안정적이라 그 방식으로 먼저 가늠한 뒤, 정해진 방향으로 본 판독
      const psm = w.__psm; await setPsm(w, '6');
      const r90 = await recog(w, canvas, 90), r270 = await recog(w, canvas, 270), probe = r270.score > r90.score ? r270 : r90;
      await setPsm(w, psm);
      best = psm === '6' ? probe : await recog(w, canvas, probe.deg);
      if (probe.len * probe.ratio > best.len * best.ratio * 1.3) best = probe;
      if (best.conf < 50 && best.ratio < 0.35) best = better(best, await recog(w, canvas, 0));
    } else {
      best = await recog(w, canvas, 0);
      if (best.len >= 10) {
        // 글자다운 글자가 적으면 위아래가 뒤집힌 스캔일 수 있으므로 돌려서 다시 시도
        if (best.conf < 50 || best.ratio < 0.35) best = better(best, await recog(w, canvas, 180));
        if (best.conf < 50) for (const deg of [90, 270]) { best = better(best, await recog(w, canvas, deg)); if (best.conf >= 75) break; }
      }
    }
    return best;
  }

  async function setPsm(w, v) { if (w.__psm !== v) { await w.setParameters({ tessedit_pageseg_mode: v }); w.__psm = v; } }
  // 표가 있는 쪽: 칸 밖은 일반 방식으로, 칸 안은 칸 단위로 읽음. 잘 안 읽히면 null (일반 방식으로 되돌아감)
  async function ocrTable(w, t, psm) {
    const parts = [], lines = []; let conf = 0, n = 0;
    if (t.restInk > 80 * t.sc * t.sc) { await setPsm(w, psm); const r = await recog(w, t.rest, 0); parts.push(r.text); lines.push(...(r.lines || [])); }
    await setPsm(w, CFG.psmc);
    let ratio = 0;
    for (let si = 0; si < t.strips.length; si++) {
      const s = t.strips[si], r = await recog(w, s, 0); parts.push(r.text); conf += r.conf; ratio += r.ratio; n++; free(s);
      for (const L of r.lines || []) {      // 칸 그림 위치 → 쪽 위치
        const cy = (L.y0 + L.y1) / 2, pl = (t.places[si] || []).find(p => cy >= p.ty && cy < p.ty + p.h + 1);
        if (pl) lines.push({ t: L.t, x0: L.x0 + pl.dx, x1: L.x1 + pl.dx, y0: L.y0 - pl.ty + pl.dy, y1: L.y1 - pl.ty + pl.dy });
      }
    }
    free(t.rest);
    if (!n || conf / n < 45 || ratio / n < 0.35) return null;
    return { text: parts.join('\n'), deg: 0, table: true, conf: conf / n, lines };
  }
  // 한 쪽을 그려서 읽음. 그린 뒤 전처리·표 찾기는 준비 작업자가 하고(있으면) 화면 쪽은 그리기만 함
  async function ocrPage(w, page, dpi, psm, knownDeg) {
    if (PREP.on) try { return await ocrPageWith(true, w, page, dpi, psm, knownDeg); } catch (e) { if (w.__dead) throw e; prepFail(e); }
    return ocrPageWith(false, w, page, dpi, psm, knownDeg);
  }
  async function ocrPageWith(remote, w, page, dpi, psm, knownDeg) {
    const P0 = performance.now();
    const canvas = await renderToCanvas(page, dpi / 72, CFG.maxPx);
    const P1 = performance.now();
    let pr;     // { img: 정리한 쪽 그림, table: { rest, strips, restInk, sc } | null }
    if (remote) pr = await PREP.call('p1', canvas, { dpi, prep: CFG.prep, table: CFG.table, useTable: !knownDeg });
    else {
      if (CFG.prep) enhance(canvas, dpi);
      let c = canvas, skew = 0; const vertical = linesAreVertical(c);
      if (!vertical) { const r = deskew(c); if (r.a) { c.width = c.height = 0; c = r.c; skew = r.a; } }
      c.vertical = vertical;
      const seg = CFG.table ? segment(c, dpi) : null;
      pr = { img: c, skew, table: seg && seg.cells.length && !knownDeg ? Object.assign(tableImages(seg), { sc: seg.sc }) : null };
    }
    if (Q.get('debug')) console.log(`1차 render ${(P1 - P0) | 0}ms 전처리·표 찾기${remote ? '(작업자)' : ''} ${(performance.now() - P1) | 0}ms`);
    const W1 = pr.img.width, H1 = pr.img.height;
    let res = pr.table ? await ocrTable(w, pr.table, psm) : null;
    if (!res) { await setPsm(w, psm); res = await ocrCanvas(w, pr.img, knownDeg); res.canvas = pr.img; }
    else free(pr.img);
    res.W = W1; res.H = H1; res.skew = pr.skew || 0;
    return res;
  }

  // ---------- 준비 작업자: 그린 쪽의 전처리·표/글줄 찾기·글줄 자르기를 화면 쪽 대신 함 ----------
  // 코어가 많은 컴퓨터에서 화면 쪽(메인 스레드)이 막혀 작업자들이 기다리는 것을 막음
  const PREP = { on: CFG.prepw && typeof OffscreenCanvas !== 'undefined' && !Q.get('dumpg') && !Q.get('crops'), ws: [], seq: 0, src: null };
  function prepFail(e) { console.warn('준비 작업자를 쓸 수 없어 화면 쪽에서 처리:', e); PREP.on = false; PREP.ws.forEach(x => x.w.terminate()); PREP.ws = []; }
  PREP.get = async () => {    // 할 일이 가장 적은 작업자 (처음 부를 때 만듦)
    if (!PREP.ws.length) {
      if (!PREP.src) PREP.src = new TextDecoder().decode(await asset('a-prepworker', true));
      if (PREP.ws.length) return PREP.ws.reduce((a, b) => b.load < a.load ? b : a);
      const url = URL.createObjectURL(new Blob(['const makeImgProc = ' + makeImgProc.toString() + ';\n', PREP.src], { type: 'text/javascript' }));
      for (let i = 0; i < Math.max(1, Math.round(CFG.workers / 6)); i++) {
        const w = new Worker(url), x = { w, load: 0, pend: new Map() };
        w.onmessage = e => { const p = x.pend.get(e.data.id); if (!p) return; x.pend.delete(e.data.id); x.load--; e.data.error ? p.no(new Error(e.data.error)) : p.ok(e.data); };
        w.onerror = e => { for (const p of x.pend.values()) p.no(new Error(e.message || '준비 작업자 오류')); x.pend.clear(); };
        w.postMessage({ type: 'init', cfg: CFG });
        PREP.ws.push(x);
      }
    }
    return PREP.ws.reduce((a, b) => b.load < a.load ? b : a);
  };
  PREP.send = (x, m, tr) => new Promise((ok, no) => { m.id = ++PREP.seq; x.load++; x.pend.set(m.id, { ok, no }); x.w.postMessage(m, tr || []); });
  // 그린 캔버스의 픽셀을 작업자로 넘기고(캔버스는 비움) 결과를 받음
  PREP.call = async (type, canvas, extra) => {
    const x = await PREP.get();
    const W = canvas.width, H = canvas.height, buf = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data.buffer;
    canvas.width = canvas.height = 0;
    const r = await PREP.send(x, Object.assign({ type, W, H, buf }, extra), [buf]);
    r.x = x; return r;
  };

  // ---------- 신경망 인식 (PP-OCRv5 한국어) ----------
  // 메인 스레드가 바빴던 시간(50ms 넘게 막힌 일의 합). 코어가 많은 컴퓨터에서 병목인지 보려고 잼
  let mainBusy = 0;
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) mainBusy += e.duration; }).observe({ type: 'longtask', buffered: false }); } catch (e) {}
  const NN = { ok: !!$('a-ort') && CFG.engine !== 'tess', pool: [], res: null };
  const GPU = { state: CFG.gpu === '0' ? 'off' : 'idle', why: CFG.gpu === '0' ? '주소에 ?gpu=0 을 붙여 꺼 둠' : '', w: null, p: null, name: '', speed: 0 };
  const gpuEl = document.createElement('div'); gpuEl.id = 'gpuNote';
  gpuEl.style.cssText = 'font-size:.85rem;color:var(--muted);margin-top:4px';
  statusEl.insertAdjacentElement('afterend', gpuEl);
  const nnRes = () => NN.res || (NN.res = (async () => { const T = performance.now(); const R = {
        url: URL.createObjectURL(new Blob([await asset('a-ort', true), '\n;', await asset('a-recworker', true)], { type: 'text/javascript' })),
        mjs: new TextDecoder().decode(await asset('a-ortmjs', true)),
        wasm: await asset('a-ortwasm', true), model: await asset('a-recmodel', true), weights: await asset('a-recw', true),
        dict: new TextDecoder().decode(await asset('a-recdict', true))
      }; if (Q.get('debug')) console.log('NN 자원 ' + ((performance.now() - T) | 0) + 'ms'); return R; })());
  // ep: 'wasm'(CPU) | 'webgpu'(그래픽카드)
  function nnWorker(ep = 'wasm') {
    return (async () => {
      const R = await nnRes(), gpu = ep === 'webgpu';
      if (gpu) {        // 그래픽카드가 보일 때만 그래픽카드용 엔진을 풀어 씀
        const a = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
        const ai = (a && a.info) || {};
        // 인텔 내장 그래픽은 CPU와 전력·메모리를 나눠 써서 분석 중엔 오히려 느려짐(사용자 컴퓨터에서 확인). 인텔 독립형(Arc, …hpg)은 사용
        if (a && CFG.gpu === 'auto' && /intel/i.test(ai.vendor || '') && !/hpg/i.test(ai.architecture || ''))
          throw new Error(`내장 그래픽(${ai.architecture || 'intel'})은 CPU와 전력을 나눠 써서 오히려 느려짐 — 켜려면 주소 끝에 ?gpu=1`);
        if (!a) throw new Error(navigator.gpu ? '브라우저가 그래픽카드를 내주지 않음 — 주소창에 chrome://gpu (엣지는 edge://gpu) 를 열어 WebGPU 항목 확인' : '이 브라우저는 WebGPU를 지원하지 않음');
        if (!NN.gres) NN.gres = (async () => ({
          url: URL.createObjectURL(new Blob([await asset('a-ortgpu', true), '\n;', await asset('a-recworker', true)], { type: 'text/javascript' })),
          mjs: new TextDecoder().decode(await asset('a-ortgpumjs', true)), wasm: await asset('a-ortgpuwasm', true), model: await asset('a-recgpu', true) }))();
      }
      const G = gpu ? await NN.gres : R, model = G.model;
      const w = new Worker(G.url); let seq = 0; const pend = new Map();
      w.onmessage = e => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.type === 'error' ? p.no(new Error(e.data.message)) : p.ok(e.data); };
      w.onerror = e => { for (const p of pend.values()) p.no(new Error(e.message || '인식 작업자 오류')); pend.clear(); };
      const call = (m, tr) => new Promise((ok, no) => { m.id = ++seq; pend.set(m.id, { ok, no }); w.postMessage(m, tr || []); });
      const Ti = performance.now();
      let ready;
      try { ready = await call({ type: 'init', ep, force: CFG.gpu === 'force', mjs: G.mjs, wasm: G.wasm, model, weights: R.weights, dict: R.dict }); }
      catch (e) { w.terminate(); throw e; }
      if (Q.get('debug')) console.log(ep + ' init ' + ((performance.now() - Ti) | 0) + 'ms' + (gpu ? `, 글줄 너비 1픽셀당 ${ready.msPerCol.toFixed(4)}ms` : ''));
      // 그래픽카드 작업자는 실패하면 같은 글줄을 CPU가 다시 읽어야 하므로 자료를 넘기지 않고 복사해서 보냄
      return { gpu, msPerCol: ready.msPerCol, name: ready.gpuName || '', rec: lines => call({ type: 'rec', lines }, gpu ? [] : lines.map(l => l.data.buffer)), terminate: () => w.terminate() };
    })();
  }

  // 신경망 작업자 묶음: 한 쪽의 글줄을 몇 줄씩 나눠 쉬는 작업자가 바로 가져가 읽음 → 마지막 쪽도 모든 코어가 함께 읽음
  // 그래픽카드 작업자가 있으면 여러 묶음을 한 번에 가져감. 실패하거나 CPU보다 느리면 빼고 CPU로 계속
  function nnPool(live) {
    const idle = [], q = [], all = []; let size = 0, closed = false, failed = null;
    const st = { cpuMs: 0, cpuN: 0, cpuCols: 0, gpuMs: 0, gpuN: 0, gpuCols: 0, gpuRuns: 0, gpuWhy: '' };
    // CPU 작업자 하나의 글줄 너비 1픽셀당 시간 (아직 잰 것이 없으면 4코어 시험 컴퓨터에서 잰 값)
    const cpuPerCol = () => st.cpuCols >= 4000 ? st.cpuMs / st.cpuCols : 0.26;
    const retire = (w, why) => { const i = all.indexOf(w); if (i >= 0) all.splice(i, 1); size--; w.terminate(); st.gpuWhy = why; console.warn('그래픽카드 판독 중단:', why);
      if (w === GPU.w) { GPU.w = null; GPU.state = 'off'; GPU.why = why; gpuShow(); } };
    const pump = () => {
      while (idle.length && q.length) {
        const w = idle.pop(), jobs = [q.shift()];
        if (!live()) { jobs[0].no(new Error('중지됨')); idle.push(w); continue; }
        if (w.gpu) { let n = jobs[0].lines.length; while (q.length && n + q[0].lines.length <= CFG.gpuBatch) { n += q[0].lines.length; jobs.push(q.shift()); } }
        const lines = jobs.flatMap(j => j.lines), t0 = performance.now(), cols = lines.reduce((a, l) => a + l.w, 0);
        w.rec(lines).then(r => {
          const ms = performance.now() - t0;
          if (w.gpu) { st.gpuMs += ms; st.gpuN += lines.length; st.gpuCols += cols; st.gpuRuns++; } else { st.cpuMs += ms; st.cpuN += lines.length; st.cpuCols += cols; }
          let k = 0; for (const j of jobs) { const n = j.lines.length; j.ok({ texts: r.texts.slice(k, k + n), confs: r.confs.slice(k, k + n) }); k += n; }
          if (closed) return;
          // 그래픽카드가 CPU 작업자 하나보다 느리면 빼냄 (처음 몇 번은 모양별 준비 시간이 섞여 있어 기다림)
          if (w.gpu && CFG.gpu !== 'force' && st.gpuRuns >= 4 && st.gpuMs / st.gpuCols > cpuPerCol()) return retire(w, 'CPU보다 느림');
          idle.push(w); pump();
        }, e => {
          if (w.gpu) { q.unshift(...jobs); if (!closed) { retire(w, String(e && e.message || e)); pump(); } return; }
          jobs.forEach(j => j.no(e)); if (!closed) { idle.push(w); pump(); }
        });
      }
    };
    return {
      st,
      get size() { return size; },
      add(wp, optional) {
        size++;
        wp.then(w => { if (closed) { if (!w.keep) w.terminate(); return; } all.push(w); idle.push(w); pump(); },
          e => { size--; if (optional) { st.gpuWhy = String(e && e.message || e); if (Q.get('debug')) console.log('그래픽카드 사용 안 함:', st.gpuWhy); }
            else if (!size && !all.length) { failed = e; q.splice(0).forEach(j => j.no(e)); } });   // 그래픽카드 실패는 CPU 작업자에 영향 없음
      },
      async rec(lines) {
        if (failed) throw failed;
        const parts = [];
        for (let i = 0; i < lines.length; i += CFG.chunk) parts.push(lines.slice(i, i + CFG.chunk));
        const rs = await Promise.all(parts.map(l => new Promise((ok, no) => { q.push({ lines: l, ok, no }); pump(); })));
        return { texts: rs.flatMap(r => r.texts), confs: rs.flatMap(r => r.confs) };
      },
      close() { closed = true; q.splice(0).forEach(j => j.no(new Error('중지됨'))); all.forEach(w => { if (!w.keep) w.terminate(); }); }   // 그래픽카드 작업자는 다음 파일에도 씀
    };
  }

  // 쪽 하나(돌린 상태 그대로)를 읽음. sample 을 주면 긴 줄 몇 개만 읽어 방향 판별용 신뢰도만 구함
  async function nnRead(nw, h, sample) {
    const T0 = performance.now();
    const pr = await h.read(sample); if (!pr) return null;
    const T1 = performance.now();
    if (sample) {
      const up = await nw.rec(pr.up), dn = await nw.rec(pr.dn);
      const avg = r => r.confs.reduce((s, v, i) => s + v * r.texts[i].length, 0) / Math.max(1, r.texts.reduce((s, t) => s + t.length, 0));
      return { up: avg(up), down: avg(dn) };
    }
    const r = await nw.rec(pr.tensors);
    if (Q.get('debug')) console.log(`글줄 찾기·자르기 ${(T1 - T0) | 0}ms, rec ${(performance.now() - T1) | 0}ms, 줄 ${r.texts.length}`);
    let k = 0, cs = 0, cn = 0, text = ''; const boxes = [];
    for (const g of pr.groups) { let first = true;
      for (let i = 0; i < g.length; i++, k++) { const t = r.texts[k], cf = r.confs[k], l = g[i];
        if (Q.get('crops')) (window.__recs = window.__recs || []).push(cf.toFixed(2) + ' ' + t);
        if (!t || cf < 0.3) continue;        // 잡티를 글자로 읽은 것은 버림
        if (text) text += first ? '\n\n' : '\n';
        first = false;
        // 글줄의 네 모서리 (기울기 반영)
        const yA = l.rTop + l.b * l.x0, yB = l.rTop + l.b * l.x1;
        boxes.push([text.length, text.length + t.length, l.x0, Math.min(yA, yB), l.x1, Math.max(yA, yB) + l.t]);
        text += t; cs += cf * t.length; cn += t.length; } }
    return { text, boxes, W: pr.W, H: pr.H, conf: cn ? cs / cn : 0, chars: cn, table: pr.table };
  }
  // 쪽 그림 다루개: 돌리기·글줄 읽기를 화면 쪽에서 하거나, 준비 작업자에게 맡김(그 쪽 그림은 작업자가 갖고 있음)
  async function pageHandle(canvas, dpi, remote) {
    if (remote) {
      const pid = ++PREP.seq, r = await PREP.call('open2', canvas, { pid, dpi, prep: CFG.prep }), x = r.x;
      return { vertical: r.vertical, skew: r.skew || 0, W0: r.W0, H0: r.H0, turn: deg => PREP.send(x, { type: 'turn', pid, deg }),
        read: sample => PREP.send(x, { type: 'read', pid, sample }).then(m => m.res), close: () => PREP.send(x, { type: 'close', pid }).catch(() => {}) };
    }
    if (CFG.prep) enhance(canvas, dpi);
    let c = canvas, skew = 0; const vertical = linesAreVertical(c);
    if (!vertical) { const r = deskew(c); if (r.a) { c.width = c.height = 0; c = r.c; skew = r.a; } }
    return { vertical, skew, W0: c.width, H0: c.height,
      turn: async deg => { const n = rotated(c, deg); c.width = c.height = 0; c = n; },
      read: async sample => IP.readLines(c, dpi, sample), close: () => { c.width = c.height = 0; } };
  }

  // 한 쪽을 신경망으로 읽음. 누웠거나 뒤집힌 쪽은 돌려서 읽음. 실패하면 null
  async function nnPage(nw, page, dpi) {
    if (PREP.on) {
      let prepErr = null;
      try { return await nnPageWith(true, nw, page, dpi, e => { prepErr = e; }); }
      catch (e) { if (!prepErr) throw e; prepFail(prepErr); }     // 준비 작업자 문제일 때만 화면 쪽에서 다시
    }
    return nnPageWith(false, nw, page, dpi);
  }
  async function nnPageWith(remote, nw, page, dpi, onPrepErr) {
    const P0 = performance.now();
    const canvas = await renderToCanvas(page, dpi / 72, CFG.maxPx);
    const guard = p => remote ? p.catch(e => { onPrepErr(e); throw e; }) : p;
    const h = await guard(pageHandle(canvas, dpi, remote));
    const P1 = performance.now(); let flipCheck = false;
    const W0 = h.W0, H0 = h.H0; let rot = 0;
    const turn = async deg => { await guard(h.turn(deg)); rot = (rot + deg) % 360; };
    const hr = { read: sample => guard(h.read(sample)) };
    let res;
    try {
      if (h.vertical) {
        await turn(90);
        const sm = await nnRead(nw, hr, 12);
        if (sm && sm.down > sm.up) await turn(180);
        res = await nnRead(nw, hr);
      } else {
        res = await nnRead(nw, hr);
        if (res && res.conf < 0.8 && res.chars >= 8) { flipCheck = true;       // 신뢰도가 낮으면 위아래가 뒤집혔는지 확인
          const sm = await nnRead(nw, hr, 12);
          if (sm && sm.down > sm.up + 0.08) { await turn(180); res = await nnRead(nw, hr) || res; }
        }
      }
    } finally { h.close(); }
    if (res && res.boxes) {
      const back = (x, y) => { const Wr = res.W, Hr = res.H;      // 돌린 그림의 점 → 원래 쪽의 점
        return rot === 90 ? [y, Wr - x] : rot === 180 ? [Wr - x, Hr - y] : rot === 270 ? [Hr - y, x] : [x, y]; };
      res.boxes = res.boxes.map(([s, e, x0, y0, x1, y1]) => {
        const p = back(x0, y0), q = back(x1, y1);
        const [ax, ay, bx, by] = unskew(h.skew, W0, H0, Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])), a = [ax, ay], b = [bx, by];
        return [s, e, +(Math.min(a[0], b[0]) / W0).toFixed(4), +(Math.min(a[1], b[1]) / H0).toFixed(4), +(Math.max(a[0], b[0]) / W0).toFixed(4), +(Math.max(a[1], b[1]) / H0).toFixed(4), rot];
      });
    }
    if (Q.get('debug')) console.log(`nnPage 그리기${remote ? '·넘기기' : '·전처리'} ${(P1 - P0) | 0}ms, 나머지 ${(performance.now() - P1) | 0}ms, 뒤집힘 확인 ${flipCheck}, conf ${res && res.conf.toFixed(2)}`);
    return res && res.chars ? res : null;
  }

  // ---------- 분석 결과 저장 (같은 파일을 다시 열면 바로 검색) ----------
  // 이 브라우저 안(IndexedDB)에만 저장. 어디로도 보내지 않음
  const CACHE_VER = 'v8';
  // 판독 방식 번호. 쪽마다 함께 저장해(번호가 없으면 0) 예전 방식으로 읽은 결과면 '다시 분석'을 권함.
  // 판독 결과가 좋아지게 고칠 때마다 1씩 올릴 것 (CACHE_VER 과 달리 저장된 결과는 그대로 쓸 수 있음)
  const READ_VER = 5;
  const oldRead = ps => (ps || []).some(p => p && p.src === 'ocr' && p.v < READ_VER);
  const idb = () => new Promise((ok, no) => {
    const r = indexedDB.open('pdf-page-finder', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'key' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  async function fileKey(buf, opts) {
    let h = '';
    try { const d = await crypto.subtle.digest('SHA-256', buf); h = [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
    catch (e) { h = 'n' + curFile.name + '|' + curFile.size + '|' + curFile.lastModified; }
    return CACHE_VER + '|' + opts + '|' + h;
  }
  async function cacheGet(key) {
    try { const db = await idb(); return await new Promise(ok => { const r = db.transaction('docs').objectStore('docs').get(key); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); }); }
    catch (e) { return null; }
  }
  async function cachePut(rec, drop = [], trim = true) {      // drop: 이 결과로 대신하는 이전 열쇠들, trim: 오래된 것 정리(큰 파일이 많으면 0.7초쯤 걸려 중간 저장은 처음 한 번만)
    try {
      const db = await idb();
      const all = !trim ? [] : await new Promise(ok => { const r = db.transaction('docs').objectStore('docs').getAll(); r.onsuccess = () => ok(r.result || []); r.onerror = () => ok([]); });
      const tx = db.transaction('docs', 'readwrite'), st = tx.objectStore('docs');
      for (const k of drop) if (k !== rec.key) st.delete(k);
      all.filter(o => o.key !== rec.key && !drop.includes(o.key)).sort((a, b) => b.at - a.at).slice(29).forEach(o => st.delete(o.key));    // 최근 30개만 보관
      st.put(rec);
      await new Promise(ok => { tx.oncomplete = ok; tx.onerror = ok; });
    } catch (e) { console.warn('결과 저장 실패', e); }
  }
  async function cacheAll() {
    try { const db = await idb(); return await new Promise(ok => { const r = db.transaction('docs').objectStore('docs').getAll(); r.onsuccess = () => ok(r.result || []); r.onerror = () => ok([]); }); }
    catch (e) { return []; }
  }
  async function cacheClear() {
    try { const db = await idb(); const tx = db.transaction('docs', 'readwrite'); tx.objectStore('docs').clear(); await new Promise(ok => { tx.oncomplete = ok; tx.onerror = ok; }); } catch (e) {}
  }

  const packPages = ps => ps.filter(Boolean).map(p => Object.assign({ n: p.n, src: p.src, v: p.v, layers: p.layers.map(L => ({ t: L.text, b: L.boxes })) }, p.fin ? {} : { f: 0 }));
  const PROG = '|~';      // 중간 저장 열쇠 끝에 붙임(파일·설정마다 하나, 끝까지 분석하면 지움)
  // 저장된 결과 → 쪽 배열(쪽 번호 자리에. 일부 쪽만 분석한 결과면 나머지는 빈칸)
  // f: 0 은 중간 저장에서 1차 판독만 끝난 쪽(이어서 분석할 때 2차만 함)
  const revive = recPages => { const a = []; for (const p of recPages) a[p.n - 1] = { n: p.n, src: p.src, v: p.v || 0, fin: p.f !== 0, layers: p.layers.map(L => Object.assign({ text: L.t, boxes: L.b || null }, normalize(L.t))) }; return a; };
  // 분석할 쪽 칸: "30-60, 75" → 쪽 번호 배열(이 파일 쪽 수 안만). 비었거나 알아볼 수 있는 쪽이 없으면 null(전체)
  function rangePages(total) {
    const str = $('range').value.trim(); if (!str) return null;
    const ns = [...new Set(parseRanges(str, Infinity).groups.flat())].filter(n => n <= total).sort((a, b) => a - b);
    return ns.length && ns.length < total ? ns : null;
  }

  // ---------- 암호가 걸린 PDF ----------
  // 맞은 암호는 이 창이 열려 있는 동안만 기억해(어디에도 저장하지 않음) 다른 잠긴 파일에도 써 봄
  const pws = [];
  // PDF 열기. 암호를 물으면 cands 를 차례로 넣어 보고, 다 틀리면 PasswordException. asked: 암호를 물었는지, pw: 맞은 암호
  // pdf.js 작업자 하나를 함께 쓰므로, 닫는 중에 다시 열면 오류가 남 → 열기·닫기를 차례로 함(닫기는 길어도 5초만 기다림)
  let pdfTurn = Promise.resolve();
  const inTurn = f => { const r = pdfTurn.then(f); pdfTurn = r.catch(() => {}); return r; };
  const shut = x => Promise.race([x.destroy(), new Promise(r => setTimeout(r, 5000))]).catch(() => {});
  const closePdf = doc => inTurn(() => shut(doc));
  const openPdf = (data, cands) => inTurn(() => openNow(data, cands));
  async function openNow(data, cands) {
    let i = 0, asked = false; const task = pdfjsLib.getDocument({ data, CMapReaderFactory: EmbeddedCMaps, cMapPacked: true });
    task.onPassword = give => { asked = true; give(i < cands.length ? cands[i++] : new Error('암호 없음')); };
    try { const doc = await task.promise; return { doc, asked, pw: asked ? cands[i - 1] : null }; }
    catch (e) { await shut(task); throw e; }
  }
  const isLocked = e => !!e && e.name === 'PasswordException';
  // 이 암호로 열리면 그 암호, 안 열리면 null. 복사하다 붙은 앞뒤 빈칸은 떼고도 해 봄
  async function tryPw(d, pw) {
    try { const r = await openPdf(await d.file.arrayBuffer(), [...new Set([pw, pw.trim()])]); closePdf(r.doc); return r.pw || pw; }
    catch (e) { if (isLocked(e)) return null; throw e; }
  }
  const lockMsg = '암호가 걸린 PDF입니다. 위 파일 목록에 암호를 넣고 열기를 누르세요.';
  function lockDoc(d) { d.state = 'lock'; d.note = ''; d.pdf = null; d.total = 0; d.pages = []; }
  // 암호 칸은 파일마다 하나를 만들어 두고 목록을 다시 그려도 그대로 씀(적던 글자가 사라지지 않게)
  function lockForm(d) {
    if (d.lockEl) return d.lockEl;
    const f = document.createElement('form'); f.className = 'doc-lock';
    const i = document.createElement('input'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = 'PDF 암호'; i.setAttribute('aria-label', d.name + ' 암호');
    const b = document.createElement('button'); b.type = 'submit'; b.textContent = '열기'; b.setAttribute('aria-label', d.name + ' 암호로 열기');
    const m = document.createElement('small'); m.className = 'err'; m.setAttribute('role', 'alert');
    f.append(i, b, m);
    f.onsubmit = async e => {
      e.preventDefault(); if (!i.value || b.disabled) return;
      b.disabled = true; m.textContent = ''; i.removeAttribute('aria-invalid');
      try {
        const pw = await tryPw(d, i.value);
        if (pw === null) { m.textContent = '암호가 맞지 않습니다. 대문자·한/영을 확인하세요'; i.setAttribute('aria-invalid', 'true'); i.focus(); i.select(); return; }
        i.value = ''; if (!pws.includes(pw)) pws.unshift(pw);
        const open = [d];
        for (const x of docs.filter(x => x !== d && x.state === 'lock')) if (await tryPw(x, pw).catch(() => null) !== null) open.push(x);
        for (const x of open) if (x.state === 'lock' && docs.includes(x)) { x.state = 'wait'; queue.push(x.file); }
        renderDocs(); runNext();
      } catch (err) { console.error(err); m.textContent = '열지 못했습니다: ' + (err && err.message || err); }
      finally { b.disabled = false; }
    };
    return d.lockEl = f;
  }
  // 차례를 기다리는 파일 중 잠긴 것을 미리 골라냄(앞 파일 분석이 끝나기 전에 암호를 넣을 수 있게). 암호화 표시가 있는 파일만 실제로 열어 봄
  async function findLocked(ds) {
    for (const d of ds) try {
      const f = d.file; if (d.state !== 'wait' || !f.slice) continue;
      const txt = new TextDecoder('latin1').decode(await new Blob([f.slice(0, 4096), f.slice(Math.max(0, f.size - 65536))]).arrayBuffer());
      if (d.state !== 'wait' || !txt.includes('/Encrypt')) continue;
      try { closePdf((await openPdf(await f.arrayBuffer(), pws)).doc); }
      catch (e) { const q = queue.indexOf(f); if (isLocked(e) && d.state === 'wait' && q >= 0) { queue.splice(q, 1); lockDoc(d); renderDocs(); } }
    } catch (e) { console.warn('잠긴 파일 미리 찾기 실패', e); }
  }

  // ---------- 분석 ----------
  const fmtLeft = sec => sec < 60 ? `약 ${Math.max(5, Math.round(sec / 5) * 5)}초 남음` : `약 ${Math.round(sec / 60)}분 남음`;
  async function analyze(file) {
    const my = ++runId; if (NN.cancel) NN.cancel();
    curFile = file; pages = []; total = 0; pdf = null; running = true;
    curDoc = docs.find(d => d.file === file);
    if (!curDoc) { curDoc = { file, name: file.name }; docs.push(curDoc); }
    let prev = curDoc.opts && curDoc.pages ? { pages: curDoc.pages, opts: curDoc.opts } : null;   // 앞서 판독을 마친 쪽(범위를 바꾸거나 넓힐 때 다시 읽지 않음)
    Object.assign(curDoc, { pages, total: 0, pdf: null, state: 'run', note: '', p2: '', goal: 0 });
    const me = curDoc; me.saveProg = null; me.cached = false;
    if (me.redo === 'start') prev = me.before = me.before || prev;      // 다시 분석: 시작 전에 멈췄다가 이어도 이전 결과를 기억
    renderDocs();
    bar.classList.remove('hidden'); bar.value = 0; $('stop').classList.remove('hidden');
    setStatus('PDF를 여는 중…'); search();
    try {
      const data = await file.arrayBuffer();
      if (my !== runId) return;
      if (file.imgs) { me.imgs = file.imgs; me.bad = file.bad; }
      const optsKey = ($('force').checked ? 'F' : '-') + ($('fine').checked ? 'P' : '-');
      let key0 = Q.get('nocache') ? null : await fileKey(data.slice(0), optsKey);
      for (const x of docs.filter(x => x.saved && x !== me && ((key0 && x.key.startsWith(key0)) || (x.name === me.name && x.total)))) docs.splice(docs.indexOf(x), 1);
      const { doc, asked } = await openPdf(data, pws);
      if (my !== runId) return;
      if (asked) key0 = null;       // 암호를 넣어야 열리는 문서의 글자는 이 브라우저에 남기지 않음(중간 저장도)
      me.prot = asked ? 'pw' : !!((await doc.getMetadata().catch(() => null)) || { info: {} }).info.EncryptFilterName;    // 보호된 PDF: 쪽을 꺼내 저장할 수 없음
      if (my !== runId) return;
      pdf = doc; total = doc.numPages; bar.max = total; me.pdf = doc; me.total = total;
      const R = rangePages(total), rTxt = R ? compress(R) : '', want = R || Array.from({ length: total }, (_, i) => i + 1);
      if (prev && prev.opts === optsKey) prev.pages.forEach((p, i) => { if (p && i < total && (p.fin || want.includes(i + 1))) pages[i] = p; });   // 판독을 마친 쪽은 그대로, 1차만 끝난 쪽은 2차만
      if (me.redo === 'start') { for (const n of want) delete pages[n - 1]; me.redo = 'on'; me.before = null; }      // 다시 분석: 적은 쪽(비었으면 전체)을 처음부터. 나머지 쪽은 그대로
      me.opts = optsKey;
      // 저장된 결과: 전체 결과가 있거나 적은 쪽을 모두 담은 결과가 있으면 그것을 불러옴. 일부만 담은 결과들은 그 쪽을 다시 읽지 않는 데 씀
      const recs = key0 ? (await cacheAll()).filter(r => r.total === total && (r.key === key0 || r.key.startsWith(key0 + '|'))).sort((a, b) => b.pages.length - a.pages.length) : [];
      if (my !== runId) return;
      const covers = r => { const has = new Set(r.pages.filter(p => p.f !== 0).map(p => p.n)); return want.every(n => has.has(n)) && pages.every((p, i) => !p || !p.fin || has.has(i + 1)); };
      const hit = !me.redo && (recs.find(r => r.key === key0) || recs.find(covers));
      if (hit) {
        pages = revive(hit.pages);
        running = false; bar.value = total; $('stop').classList.add('hidden');
        const nGot = hit.pages.length, ns = compress(hit.pages.map(p => p.n));
        me.pages = pages; me.state = 'done'; me.cached = true; me.note = (nGot < total ? `${ns}쪽만 · 저장된 결과` : '저장된 결과') + (oldRead(pages) ? ' · 예전 판독 방식' : ''); me.key = hit.key;
        const when = new Date(hit.at).toLocaleString();
        setStatus(`${docPrefix(me)}저장해 둔 분석 결과를 불러왔습니다 (${nGot < total ? `${ns}쪽, ${nGot}/${total}쪽` : `전체 ${total}쪽`}, ${when} 분석) · 바로 검색할 수 있습니다${oldRead(pages) ? ". 판독이 나아지기 전에 읽은 결과일 수 있으니, 못 찾는 말이 있으면 파일 목록의 '다시 분석'을 누르세요" : ''}`, 'ok');
        search(); runNext(); return;
      }
      if (!me.redo) for (const r of recs) for (const p of revive(r.pages)) { if (!p) continue; const o = pages[p.n - 1]; if (p.fin ? !(o && o.fin) : !o && want.includes(p.n)) pages[p.n - 1] = p; }
      const nFin = pages.filter(p => p && p.fin).length, nHalf = pages.filter(p => p && !p.fin).length;
      const todo = want.filter(n => !(pages[n - 1] && pages[n - 1].fin));
      // 저장 열쇠: 일부 쪽만 분석했으면 끝에 그 쪽 목록을 붙임
      const own = pages.map((p, i) => p ? i + 1 : 0).filter(Boolean).concat(todo);
      const key = key0 && (own.length < total ? key0 + '|' + compress(own) : key0);
      me.goal = nFin + todo.length; bar.max = todo.length;
      // 중간 저장: 창을 닫거나 중지해도 읽은 쪽까지는 남아, 같은 파일을 다시 넣으면 이어서 분석
      const mine = pages; let lastProg = performance.now(), progN = '';
      me.saveProg = () => {
        const n = mine.filter(Boolean).length + '/' + mine.filter(p => p && p.fin).length;
        if (!key0 || me.redo || n === '0/0') return null;      // 다시 분석하는 동안은 이전 저장 결과를 끝날 때까지 그대로 둠
        if (n === progN) return Promise.resolve();      // 그 뒤로 새로 읽은 쪽 없음
        const first = !progN; progN = n; lastProg = performance.now(); me.progKey = key0 + PROG;
        return cachePut({ key: key0 + PROG, at: Date.now(), name: file.name, total, pages: packPages(mine), imgs: me.imgs }, [], first);
      };
      const progSoon = () => { if (performance.now() - lastProg > CFG.prog * 1000) me.saveProg(); };
      if (nFin || nHalf) { search(); renderDocs(); }
      const lang = 'kor', force = $('force').checked, fine = $('fine').checked;
      await resetPool(lang); analyzedLang = lang;
      let next = 1, done = 0, ocrCount = 0, ocrStart = 0, nnDone = 0, engineNote = '';
      const t0 = performance.now(), busy0 = mainBusy;
      // 1단계: 글자 정보가 있으면 그대로, 없으면 빠른 엔진(Tesseract)으로 전체를 훑음 → 바로 검색 가능
      // 2단계: 신경망 엔진(PP-OCRv5)으로 스캔 쪽을 다시 읽어 결과를 보강
      const ocrPages = [], confOf = {};
      const nWork = Math.min(CFG.workers, todo.length);
      const nnOn = fine && NN.ok && todo.length > 0;
      const pool2 = nnOn ? nnPool(() => my === runId) : null;
      // 그래픽카드는 CPU 작업자에 더해 하나. 준비돼 있으면 1차 판독 중에도 끝난 쪽부터 바로 읽음
      if (pool2 && GPU.state !== 'off') pool2.add(gpuStart().then(w => w || Promise.reject(new Error(GPU.why))), true);
      const ready2 = [];                 // 1차가 끝나 2차를 기다리는 쪽
      let left1 = nWork, inflight = 0, t1 = 0, k2 = 0, done2 = 0, t2 = 0, wake = null;
      const poke = () => { if (wake) { const f = wake; wake = null; f(); } };
      const slotNN = [];
      NN.cancel = poke;                  // 중지하면 기다리던 2차 작업도 바로 끝냄
      const toNN = slot => {            // 이 작업자 자리를 Tesseract → 신경망으로 바꿈
        if (!pool2 || slotNN[slot]) return; slotNN[slot] = true;
        if (pool[slot]) { pool[slot].then(w => w.terminate()).catch(() => {}); pool[slot] = null; }
        pool2.add(nnWorker()); poke();
      };
      const status2 = () => {
        let left = '';
        if (done2 >= 2) left = ' · ' + fmtLeft((performance.now() - t2) / 1000 / done2 * (ocrPages.length - done2));
        me.p2 = `${done2}/${ocrPages.length}`;
        setStatus(`${docPrefix(me)}1차 판독 완료(${t1}초), 검색할 수 있습니다 · 정밀 판독 ${done2}/${ocrPages.length}쪽${left}`);
      };
      const loop1 = async slot => {
        while (my === runId) {
          const n = todo[next++ - 1]; if (n === undefined) break;
          if (pages[n - 1]) {            // 앞서 1차 판독까지 해 둔 쪽: 2차만
            ocrPages.push(n); done++;
            if (pool2) { ready2.push(n); poke(); } else pages[n - 1].fin = true;
            continue;
          }
          const page = await doc.getPage(n);
          let text = '', text2 = '', src = 'text', tboxes = [];
          if (!force) {
            const tc = await page.getTextContent();
            const vp = page.getViewport({ scale: 1 });
            for (const it of tc.items) {
              if (it.str) {
                const tx = pdfjsLib.Util.transform(vp.transform, it.transform), fh = Math.hypot(tx[2], tx[3]) || 10;
                const x0 = tx[4], y1 = tx[5], x1 = x0 + (it.width || 0) * vp.scale, y0 = y1 - fh;
                tboxes.push([text.length, text.length + it.str.length, +(x0 / vp.width).toFixed(4), +(y0 / vp.height).toFixed(4), +(x1 / vp.width).toFixed(4), +(y1 / vp.height).toFixed(4), 0]);
              }
              text += it.str + (it.hasEOL ? '\n' : ' ');
            }
          }
          if (text.replace(/\s/g, '').length < 20) {
            src = 'ocr';
            if (!ocrCount && CFG.overlap) for (let i = nWork; i < CFG.workers; i++) toNN(i);   // 쪽 수보다 코어가 많으면 남는 코어에서 신경망 엔진을 미리 준비
            if (!ocrStart) { ocrStart = performance.now(); if (!ocrCount) setStatus('글자 인식 엔진 준비 중…'); }
            if (!pool[slot]) pool[slot] = makeWorker(lang);
            const w = await pool[slot];
            if (my !== runId) return;
            const r = await ocrPage(w, page, CFG.dpi1, CFG.psm);
            text = r.text;
            if (r.lines && r.lines.length && !r.deg) {      // 낱말 위치가 있으면 글줄 단위 글자 + 위치 상자(0~1)
              text = ''; tboxes = [];
              for (const L of r.lines) { if (text) text += '\n'; const [x0, y0, x1, y1] = unskew(r.skew, r.W, r.H, L.x0, L.y0, L.x1, L.y1); tboxes.push([text.length, text.length + L.t.length, +(x0 / r.W).toFixed(4), +(y0 / r.H).toFixed(4), +(x1 / r.W).toFixed(4), +(y1 / r.H).toFixed(4), 0]); text += L.t; }
            } else tboxes = null;
            if (!r.table && text.replace(/\s/g, '').length < 250 && my === runId) { await setPsm(w, '6'); text2 = (await ocrCanvas(w, r.canvas, r.deg)).text; }
            if (r.canvas) r.canvas.width = r.canvas.height = 0;
            ocrCount++; ocrPages.push(n); confOf[n] = r.conf || 0;
            if (Q.get('debug')) console.log('p' + n + ' 1차 신뢰도 ' + (r.conf || 0).toFixed(1));
          }
          page.cleanup();
          if (my !== runId) return;
          const layers = [Object.assign({ text, boxes: tboxes }, normalize(text))];
          if (text2) layers.push(Object.assign({ text: text2 }, normalize(text2)));
          pages[n - 1] = { n, src, v: READ_VER, layers };
          if (src === 'ocr' && pool2 && confOf[n] < CFG.skip2) { ready2.push(n); poke(); } else pages[n - 1].fin = true;   // fin: 이 쪽 판독을 마침(2차까지)
          done++; if (!t1) bar.value = done;
          let left = '';
          if (ocrCount >= 2) left = ' · 1차 ' + fmtLeft((performance.now() - ocrStart) / 1000 / ocrCount * (todo.length - done));
          if (!t1) setStatus(`${docPrefix(me)}1차 판독: ${R ? `${rTxt}쪽(${todo.length}쪽)` : `${total}쪽`} 중 ${done + (R ? 0 : total - todo.length)}쪽 완료${left}`);
          searchSoon(); progSoon();
        }
        if (my !== runId) return;
        if (CFG.overlap && ocrPages.length) toNN(slot);
        if (--left1 === 0) {            // 1차 판독 끝
          t1 = Math.max(1, Math.round((performance.now() - t0) / 1000));
          search();
          if (pool2 && ocrPages.length) {
            for (let i = 0; i < CFG.workers; i++) toNN(i);     // 쪽 수가 적어도 글줄을 나눠 모든 코어로 읽음
            for (const p of pool) if (p) p.then(w => w.terminate()).catch(() => {});
            pool = []; poolLang = '';
            if (CFG.skip2 < 100) ocrPages.splice(0, ocrPages.length, ...ocrPages.filter(n => confOf[n] < CFG.skip2));
            bar.max = ocrPages.length; bar.value = done2;
            if (done2) status2(); else setStatus(`1차 판독 완료(${t1}초), 검색할 수 있습니다 · 정밀 판독 준비 중…`);
          }
          poke();
        }
      };
      // 2차: 1차가 끝난 쪽을 신경망 엔진으로 다시 읽음 (신경망 작업자가 하나라도 생기면 시작)
      const loop2 = async () => {
        while (my === runId && NN.ok) {
          if (!(ready2.length > k2 && pool2.size && inflight < pool2.size + CFG.ahead)) {
            if (left1 === 0 && ready2.length <= k2) return;
            await new Promise(f => { const prev = wake; wake = () => { if (prev) prev(); f(); }; });
            continue;
          }
          const n = ready2[k2++]; inflight++;
          if (!t2) t2 = performance.now();
          let r = null;
          try {
            const page = await doc.getPage(n);
            r = await nnPage(pool2, page, CFG.dpi);
            page.cleanup();
          } catch (e) { if (my !== runId) return; console.error(e); if (!nnDone) { NN.ok = false; engineNote = ' · 신경망 엔진을 쓸 수 없어 1차 판독 결과만 사용'; } }
          inflight--; poke();
          if (my !== runId) return;
          if (r) { nnDone++; const p = pages[n - 1]; p.layers.unshift(Object.assign({ text: r.text, boxes: r.boxes }, normalize(r.text))); p.fin = true; }
          done2++;
          if (t1) { bar.value = done2; status2(); }
          searchSoon(); progSoon();
        }
      };
      await Promise.all([...Array.from({ length: nWork }, (_, i) => loop1(i)), ...(pool2 ? Array.from({ length: nWork }, loop2) : [])]);
      if (pool2) pool2.close();
      if (my !== runId) return;
      running = false; me.saveProg = null; me.redo = null;
      $('stop').classList.add('hidden');
      const sec = Math.round((performance.now() - t0) / 1000);
      // 이번 결과에 다 들어간 이전 일부 결과와 중간 저장은 지움
      if (key && !engineNote) await cachePut({ key, at: Date.now(), name: file.name, total, pages: packPages(pages), imgs: me.imgs }, recs.filter(r => r.pages.every(p => pages[p.n - 1])).map(r => r.key).concat(key0 + PROG).filter(k => k !== key));
      if (my !== runId) return;
      setTimeout(prewarm, 1500);        // 다음 파일을 위해 1차 엔진을 미리 준비
      let gpuNote = '';
      if (pool2 && pool2.st.gpuN) gpuNote = ` · 그래픽카드가 글줄 ${Math.round(pool2.st.gpuN / (pool2.st.gpuN + pool2.st.cpuN) * 100)}% 판독`;
      else if (pool2 && ocrCount && Q.get('debug')) gpuNote = ` · 그래픽카드 안 씀(${GPU.state === 'loading' ? '준비가 끝나기 전에 분석이 끝남' : GPU.why || pool2.st.gpuWhy || '쓸 일이 없었음'})`;   // 안 쓴 까닭은 아래 줄에 늘 보임
      if (key) { me.key = key; refreshSaved(); }
      const got = pages.filter(Boolean), nOcr = got.filter(p => p.src === 'ocr').length, gTxt = got.length < total ? compress(got.map(p => p.n)) : '';
      me.state = 'done'; me.note = (gTxt ? `${gTxt}쪽만 · ` : '') + sec + '초' + (asked ? ' · 암호 문서라 결과를 저장하지 않음' : '');
      setStatus(`${docPrefix(me)}분석 완료: ${gTxt ? `${gTxt}쪽 (${got.length}쪽, 전체 ${total}쪽 중)` : `전체 ${total}쪽`} (OCR ${nOcr}쪽, 글자 정보 사용 ${got.length - nOcr}쪽) · ${sec}초${nFin || nHalf ? ` · 앞서 읽어 둔 ${nFin + nHalf}쪽 이어서` : ''}${engineNote}${gpuNote}${Q.get('debug') ? ` · 화면 쪽 작업 ${Math.round((mainBusy - busy0) / 1000)}초` : ''}`, 'ok');
      search(); runNext();
    } catch (e) {
      if (my !== runId) return;
      if (me.saveProg) me.saveProg(); me.saveProg = null;
      runId++; running = false; $('stop').classList.add('hidden');
      if (isLocked(e)) {
        const at = document.activeElement; lockDoc(me); setStatus(docPrefix(me) + lockMsg, 'err'); search(); runNext();
        if (!queue.length && (!at || at === document.body || at === drop || at === fileInput)) lockForm(me).querySelector('input').focus();     // 다른 칸에 글을 쓰는 중이면 그대로 둠
        return;
      }
      console.error(e);
      const msg = '분석 중 오류가 발생했습니다: ' + (e && e.message ? e.message : e);
      me.state = 'err'; me.note = msg;
      setStatus(docPrefix(me) + msg, 'err'); runNext();
    }
  }
  const docPrefix = d => docs.length > 1 ? `[${d.name}] ` : '';
  function runNext() {        // 대기 중인 다음 파일 분석
    renderDocs();
    if (!running && queue.length) setTimeout(() => { if (!running && queue.length) analyze(queue.shift()); }, 0);
  }

  // ---------- 파일 목록 ----------
  const listEl = document.createElement('div'); listEl.id = 'docs'; $('drop').insertAdjacentElement('afterend', listEl);
  const baseTitle = document.title;
  let pickNote = '';     // 폴더·여러 파일 넣을 때 몇 개 넣고 몇 개 건너뛰었는지
  // 보호(암호화)된 PDF 는 쪽을 그대로 꺼내면 내용이 깨진 빈 쪽이 되고 보호도 풀리므로 PDF 로는 저장하지 않음
  const protMsg = '암호나 사용 제한이 걸린 PDF라 쪽 저장·검색되는 PDF 저장은 할 수 없습니다. 찾기·미리보기·글자 저장은 됩니다';
  const canSave = d => !!d.pdf && !d.prot;
  function renderDocs() {
    // 브라우저 탭 제목에 진행 상황 (다른 탭에서 일하다가도 보이게)
    const waiting = queue.length, pct = bar.max ? Math.round(bar.value / bar.max * 100) : 0;
    document.title = running ? `(${pct}%${waiting ? `, 남은 파일 ${waiting}개` : ''}) ${baseTitle}` : docs.some(d => d.state === 'done') ? `✓ 분석 완료 · ${baseTitle}` : baseTitle;
    const at = document.activeElement, back = at && at.closest && at.closest('.doc-lock') ? at : null;      // 암호를 적는 중이면 다시 그린 뒤 그 칸으로 돌아감
    listEl.innerHTML = '';
    savedBtn();
    if (!docs.length) return;
    $('dropTitle').textContent = docs.length === 1 ? docs[0].name : `파일 ${docs.length}개`;
    $('dropSub').textContent = (pickNote ? pickNote + ' · ' : '') + '파일을 더 넣으려면 다시 누르거나 끌어다 놓으세요 (여러 개·폴더째 가능)';
    const label = { wait: '대기', run: '분석 중', done: '완료', stop: '중지됨', err: '오류', lock: '암호 필요', saved: '저장된 결과' };
    for (const d of docs) {
      const row = document.createElement('div'); row.className = 'doc';
      const nm = document.createElement('span'); nm.className = 'doc-name'; nm.textContent = d.name;
      if (d.dir) { const dd = document.createElement('span'); dd.className = 'doc-dir'; dd.textContent = d.dir + '/'; nm.prepend(dd); nm.title = d.dir + '/' + d.name; }
      const st = document.createElement('small');
      const n = (d.pages || []).filter(Boolean).length;
      const prog = d.p2 ? `정밀 판독 ${d.p2}쪽` : `1차 판독 ${n}/${d.goal || d.total}쪽`;
      st.textContent = (d.state === 'run' && d.total ? prog : label[d.state] + (d.total ? ` · ${d.total}쪽` : '')) + (d.note && d.state !== 'err' ? ` · ${d.note}` : '');
      if (d.bad && d.bad.length && d.state !== 'err') { st.textContent += ` · 못 읽은 그림 ${d.bad.length}개 뺌: ${d.bad.slice(0, 3).join(', ')}${d.bad.length > 3 ? ' …' : ''}`; st.title = d.bad.join('\n'); }
      if (d.state === 'err' || d.state === 'lock') st.className = 'err';
      if (d.pdf && d.prot) { if (d.prot !== 'pw') st.textContent += ' · 보호된 PDF'; st.title = protMsg; }
      row.append(nm, st);
      if (d.state === 'lock') { row.classList.add('locked'); row.append(lockForm(d)); }
      if (canSave(d)) { const pg = document.createElement('button'); pg.textContent = '쪽 저장'; pg.title = '고른 쪽만 새 PDF로 저장'; pg.onclick = () => openSave(d); row.append(pg); }
      if (n && d.state === 'done' && canSave(d)) { const sp = document.createElement('button'); sp.textContent = '검색되는 PDF'; sp.title = '인식된 글자를 투명하게 넣어, 어느 PDF 보기 프로그램에서든 Ctrl+F 로 찾고 복사할 수 있는 PDF로 저장';
        sp.onclick = async () => { sp.disabled = true; sp.textContent = '만드는 중…'; try { await saveSearchable(d); } catch (e) { console.error(e); alert('저장하지 못했습니다: ' + (e && e.message || e)); } sp.disabled = false; sp.textContent = '검색되는 PDF'; }; row.append(sp); }
      if (n) { const sv = document.createElement('button'); sv.textContent = '글자 저장'; sv.title = '인식된 글자를 텍스트 파일로 저장'; sv.onclick = () => saveText(d); row.append(sv); }
      if (d.state === 'stop' && d.file) { const go = document.createElement('button'); go.className = 'doc-go'; go.textContent = d.total && n ? '이어서 분석' : '분석'; go.title = '읽어 둔 쪽은 그대로 두고 나머지만 분석'; go.onclick = () => resume([d]); row.append(go); }
      if (d.state === 'done' && d.cached) { const re = document.createElement('button'); re.className = 'doc-re'; re.textContent = '다시 분석'; re.title = "저장된 결과 대신 처음부터 다시 읽음('분석할 쪽'을 적었으면 그 쪽만). 끝날 때까지 이전에 저장된 결과는 지우지 않음"; re.setAttribute('aria-label', d.name + ' 다시 분석'); re.onclick = () => reread([d]); row.append(re); }
      const rm = document.createElement('button'); rm.textContent = '×'; rm.title = '목록에서 빼기'; rm.setAttribute('aria-label', d.name + ' 목록에서 빼기');
      rm.onclick = () => removeDoc(d); row.append(rm);
      listEl.appendChild(row);
    }
    if (back && back.isConnected) back.focus();
    const stopped = docs.filter(x => x.state === 'stop' && x.file);
    if (stopped.length >= 2) {
      const row = document.createElement('div'); row.className = 'doc-all';
      const b = document.createElement('button'); b.className = 'doc-go-all'; b.textContent = `멈춘 파일 ${stopped.length}개 모두 이어서 분석`; b.onclick = () => resume(stopped);
      row.append(b); listEl.appendChild(row);
    }
    const olds = docs.filter(x => x.state === 'done' && x.cached && oldRead(x.pages));
    if (olds.length >= 2) {
      const row = document.createElement('div'); row.className = 'doc-all';
      const b = document.createElement('button'); b.className = 'doc-re-all'; b.textContent = `예전 판독 방식 파일 ${olds.length}개 모두 다시 분석`; b.onclick = () => reread(olds);
      row.append(b); listEl.appendChild(row);
    }
    const withText = docs.filter(x => (x.pages || []).some(Boolean)).length;
    if (withText >= 2) {
      const row = document.createElement('div'); row.className = 'doc-all';
      const sp = document.createElement('span'); sp.className = 'doc-name'; sp.textContent = '';
      const b = document.createElement('button'); b.textContent = `모든 파일 글자 저장 (${withText}개, ZIP)`; b.onclick = saveAllText;
      row.append(sp, b); listEl.appendChild(row);
    }
  }
  // 중지한 파일을 다시 줄 세움. 읽어 둔 쪽은 다시 읽지 않음
  function resume(ds) {
    for (const d of ds) if (d.state === 'stop' && d.file && !queue.includes(d.file)) { d.state = 'wait'; d.note = ''; queue.push(d.file); }
    renderDocs(); runNext();
  }
  // 저장된 결과를 불러온 파일을 처음부터 다시 읽음
  function reread(ds) {
    for (const d of ds) if (d.state === 'done' && d.file && !queue.includes(d.file)) { d.redo = 'start'; d.before = null; d.state = 'wait'; d.note = ''; queue.push(d.file); }
    renderDocs(); runNext();
  }
  // 이전에 분석해 이 브라우저에 저장된 결과를 목록에 올려, 원본 PDF 없이도 찾을 수 있게 함
  let savedCount = 0;
  const savedEl = document.createElement('div'); savedEl.className = 'doc-all saved-row';
  listEl.insertAdjacentElement('afterend', savedEl);
  async function refreshSaved() { savedCount = (await cacheAll()).length; renderDocs(); }
  function savedBtn() {
    const shown = new Set(docs.map(d => d.key).filter(Boolean)), n = savedCount - [...shown].length;
    savedEl.innerHTML = '';
    if (savedCount && n > 0) {
      const b = document.createElement('button'); b.textContent = `이전에 분석한 파일 불러오기 (${n}개, 원본 없이 찾기)`;
      b.title = '이 브라우저에 저장된 분석 결과를 목록에 올립니다. 원본 PDF 없이도 찾을 수 있고, 미리보기는 인식된 글자로 보여 줍니다';
      b.onclick = loadSaved; savedEl.appendChild(b);
    }
  }
  async function loadSaved() {
    const recs = (await cacheAll()).sort((a, b) => b.at - a.at);
    for (const r of recs) {
      if (docs.some(d => d.key === r.key || (d.file && d.progKey === r.key))) continue;
      const pages = revive(r.pages), part = r.pages.length < r.total ? `${compress(r.pages.map(p => p.n))}쪽만 · ` : '', mid = r.key.endsWith(PROG) ? '분석하다 멈춤 · ' : '';
      docs.push({ file: null, pdf: null, name: r.name, key: r.key, saved: true, total: r.total, pages, imgs: r.imgs, state: 'saved', note: mid + part + new Date(r.at).toLocaleDateString() + ' 분석 · 원본 없음' });
    }
    renderDocs(); search();
  }
  function removeDoc(d) {
    const qi = queue.indexOf(d.file); if (qi >= 0) queue.splice(qi, 1);
    if (d === curDoc && running) { stopRun(); }
    if (d.saved) { docs.splice(docs.indexOf(d), 1); renderDocs(); search(); return; }
    docs.splice(docs.indexOf(d), 1);
    if (d.pdf && d.pdf !== pdf) closePdf(d.pdf);
    if (!docs.length) { $('dropTitle').textContent = '여기를 눌러 PDF나 그림 파일을 선택하거나, 끌어다 놓으세요'; $('dropSub').textContent = '스캔본 · 일반 PDF · 그림(JPG·PNG·TIFF) 가능 · 여러 파일·폴더째 가능'; pickNote = ''; curFile = null; setStatus(''); bar.classList.add('hidden'); }
    renderDocs(); search(); runNext();
  }
  // 인식된 글자를 쪽 표시와 함께 텍스트 파일로 (신경망 결과가 있으면 그것, 없으면 1차 결과)
  const textOf = d => d.pages.filter(Boolean).map(p => `===== ${p.n}쪽${imgOf(d, p.n) ? ` · ${imgOf(d, p.n)}` : ''} =====\n${p.layers[0].text.trim()}`).join('\n\n');
  async function saveAllText() {
    await pdfLibs();
    const files = {}, enc = new TextEncoder();
    for (const d of docs.filter(x => (x.pages || []).some(Boolean))) files[d.name.replace(FILE_EXT, '') + ' - 인식된 글자.txt'] = enc.encode('\ufeff' + textOf(d));
    download(new Blob([fflate.zipSync(files, { level: 6 })], { type: 'application/zip' }), `인식된 글자 ${Object.keys(files).length}개 파일.zip`);
  }
  function saveText(d) {
    const body = textOf(d);
    download(new Blob(['\ufeff' + body], { type: 'text/plain;charset=utf-8' }), d.name.replace(FILE_EXT, '') + ' - 인식된 글자.txt');
  }
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[\\/:*?"<>|]/g, '_');
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // ---------- 고른 쪽을 새 PDF로 저장 ----------
  // 쪽 적기: "2, 5-7, 10~12" — 쉼표로 나눈 묶음 하나가 '구역'. 구역마다 따로 저장하면 ZIP 하나로 묶어 내려받음
  let libsP = null;
  const pdfLibs = () => libsP || (libsP = (async () => { await loadScript('a-pdflib'); await loadScript('a-fflate'); })());
  function parseRanges(str, total) {
    const groups = [], bad = [];
    for (const part of str.split(/[,，;\n]+/).map(x => x.trim()).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*(?:[-~–]\s*(\d+))?\s*쪽?$/);
      if (!m) { bad.push(part); continue; }
      let a = +m[1], b = m[2] ? +m[2] : a; if (a > b) [a, b] = [b, a];
      if (a < 1 || b > total) { bad.push(part); continue; }
      const g = []; for (let n = a; n <= b; n++) g.push(n); groups.push(g);
    }
    return { groups, bad };
  }
  // 쪽 번호들 → "2, 5-7"
  function compress(ns) {
    ns = [...new Set(ns)].sort((a, b) => a - b); const out = [];
    for (let i = 0; i < ns.length; i++) { let j = i; while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++; out.push(i === j ? '' + ns[i] : ns[i] + '-' + ns[j]); i = j; }
    return out.join(', ');
  }
  const hitPages = d => nav.filter(x => x.d === d).map(x => x.n);
  function openSave(d, pagesText) {
    const ds = docs.filter(canSave);
    if (!ds.length) return;
    if (!d || !canSave(d)) d = ds.find(x => hitPages(x).length) || ds[0];
    const sel = $('svFile'); sel.innerHTML = '';
    ds.forEach((x, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${x.name} (${x.total}쪽)`; if (x === d) o.selected = true; sel.appendChild(o); });
    const fill = x => { $('svPages').value = compress(hitPages(x)); svCheck(); };
    sel.onchange = () => fill(ds[+sel.value]);
    $('svPages').value = pagesText !== undefined ? pagesText : compress(hitPages(d));
    $('saveDlg').__ds = ds; svCheck(); $('saveDlg').showModal(); $('svPages').focus();
  }
  function svCheck() {
    const dlg = $('saveDlg'), d = dlg.__ds[+$('svFile').value], { groups, bad } = parseRanges($('svPages').value, d.total);
    const n = new Set(groups.flat()).size, split = $('svSplit').checked;
    $('svNote').textContent = bad.length ? `알아볼 수 없는 부분: ${bad.join(', ')} (1~${d.total}쪽 사이로 적어 주세요)`
      : !n ? '저장할 쪽을 적어 주세요. 예: 2, 5-7, 12'
      : `${n}쪽` + (split && groups.length > 1 ? ` · 구역 ${groups.length}개를 따로 PDF로 만들어 ZIP 하나로 저장` : ' · PDF 한 개로 저장');
    $('svNote').className = bad.length ? 'err' : '';
    $('svGo').disabled = !!bad.length || !n;
  }
  // ---------- 검색되는 PDF: 스캔 그림은 그대로 두고 인식된 글자를 투명하게 겹쳐 넣음 ----------
  // (Acrobat 'Searchable Image', OCRmyPDF 와 같은 방식) 어느 PDF 보기 프로그램에서든 Ctrl+F 로 찾고 복사할 수 있음
  // 글꼴: 모양 없는 글꼴(models/glyphless.ttf, 624바이트) + ToUnicode 로 글자 정보. 한글 글꼴을 넣지 않아 파일이 거의 안 커짐
  let glyphless = null;
  async function ocrFont(out) {
    const P = PDFLib, ctx = out.context;
    if (!glyphless) glyphless = await asset('a-glyphless', true);
    const map = new Uint8Array(65536 * 2); for (let i = 0; i < 65536; i++) map[i * 2 + 1] = 1;     // 모든 글자 → 빈 글리프 1
    const cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\n' +
      'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
    const desc = ctx.obj({ Type: 'FontDescriptor', FontName: 'GlyphLessFont', Flags: 5, FontBBox: [0, 0, 500, 1000], ItalicAngle: 0, Ascent: 1000, Descent: 0, CapHeight: 1000, StemV: 80,
      FontFile2: ctx.register(ctx.flateStream(glyphless, { Length1: glyphless.length })) });
    const cid = ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'GlyphLessFont', DW: 500, FontDescriptor: ctx.register(desc),
      CIDSystemInfo: ctx.obj({ Registry: P.PDFString.of('Adobe'), Ordering: P.PDFString.of('Identity'), Supplement: 0 }), CIDToGIDMap: ctx.register(ctx.flateStream(map)) });
    return ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'GlyphLessFont', Encoding: 'Identity-H', DescendantFonts: [ctx.register(cid)], ToUnicode: ctx.register(ctx.flateStream(cmap)) }));
  }
  // 원본 n 쪽의 인식 결과를 outPage 에 투명 글자로 넣음. 넣은 글줄 수를 돌려줌
  // up: 바로 세운 새 쪽에 넣을 때의 그 쪽 보기(viewport). 없으면 원래 쪽 좌표 그대로
  async function addTextLayer(outPage, fontRef, d, n, up) {
    const p = d.pages[n - 1]; if (!p || p.src !== 'ocr') return 0;      // 원래 글자 정보가 있는 쪽은 그대로
    const P = PDFLib, vp = (await d.pdf.getPage(n)).getViewport({ scale: 1 }), W = vp.width, H = vp.height;
    const pt = (x, y) => {                                                // 화면(0~1) → PDF 좌표 (쪽 회전·여백 반영)
      const u = vp.convertToPdfPoint(x * W, y * H); if (!up) return u;
      const v = up.convertToViewportPoint(u[0], u[1]); return [v[0], up.height - v[1]];
    };
    const Ls = p.layers.filter(l => l.boxes && l.boxes.length), lines = [];     // 2차(신경망)와 1차(Tesseract) 결과를 모두 넣어 어느 쪽으로든 찾히게
    for (const L of Ls) for (const [s, e, x0, y0, x1, y1, rot] of L.boxes) {
      // 글줄이 놓인 방향: 시작점·끝점(글자 아래쪽)과 위쪽 점
      const g = rot === 180 ? [[x1, y0], [x0, y0], [x1, y1]] : rot === 90 ? [[x1, y1], [x1, y0], [x0, y1]] : rot === 270 ? [[x0, y0], [x0, y1], [x1, y0]] : [[x0, y1], [x1, y1], [x0, y0]];
      lines.push([L.text.slice(s, e), ...g]);
    }
    if (!Ls.length) {     // 위치 정보가 없는 결과: 찾기·복사는 되도록 왼쪽 위부터 차례로 작게
      p.layers[0].text.split('\n').filter(t => t.trim()).forEach((t, i) => { const y = 0.02 + i * 0.012; if (y < 0.98) lines.push([t, [0.02, y + 0.01], [0.98, y + 0.01], [0.02, y]]); });
    }
    if (!lines.length) return 0;
    const name = outPage.node.newFontDictionary('OCR', fontRef);
    const ops = [P.pushGraphicsState(), P.beginText(), P.setTextRenderingMode(P.TextRenderingMode.Invisible)];
    for (const [text, a, b, c] of lines) {
      const t = text.replace(/\s+/g, ' ').trim(); if (!t) continue;
      const A = pt(...a), B = pt(...b), C = pt(...c);
      const ux = B[0] - A[0], uy = B[1] - A[1], len = Math.hypot(ux, uy), vx = C[0] - A[0], vy = C[1] - A[1], h = Math.hypot(vx, vy);
      if (len < 1 || h < 1) continue;
      let hex = ''; for (let i = 0; i < t.length; i++) hex += t.charCodeAt(i).toString(16).padStart(4, '0');
      ops.push(P.setFontAndSize(name, h), P.setCharacterSqueeze(100 * len / (t.length * 0.5 * h)),
        P.setTextMatrix(ux / len, uy / len, vx / h, vy / h, A[0], A[1]), P.showText(P.PDFHexString.of(hex)));
    }
    ops.push(P.endText(), P.popGraphicsState());
    outPage.pushOperators(...ops);
    return lines.length;
  }
  // 신경망이 쪽을 돌려 읽었으면 그 각도(모든 글줄이 같을 때만)
  const pageTurn = (d, n) => { const p = d.pages[n - 1]; if (!p || p.src !== 'ocr') return 0;
    const r = p.layers.flatMap(L => L.boxes ? L.boxes.map(b => b[6] || 0) : []); return r.length && r.every(x => x === r[0]) ? r[0] : 0; };
  // src(pdf-lib 원본)의 ns 쪽을 out 에 차례로 넣음. font 가 있으면 투명 글자도.
  // 눕거나 뒤집힌 쪽은 내용을 바로 세워 새 쪽에 그리고 글자를 가로로 넣음 — 그래야 PDF 보기 프로그램(크롬 등)의 찾기가 됨
  async function addPages(out, src, d, ns, font) {
    const P = PDFLib, copied = await out.copyPages(src, ns.map(n => n - 1));
    for (let i = 0; i < ns.length; i++) {
      const n = ns[i], turn = font ? pageTurn(d, n) : 0;
      if (!turn) { out.addPage(copied[i]); if (font) await addTextLayer(copied[i], font, d, n); continue; }
      const pj = await d.pdf.getPage(n), up = pj.getViewport({ scale: 1, rotation: (pj.rotate + turn) % 360 });
      const emb = await out.embedPage(src.getPage(n - 1), undefined, [1, 0, 0, 1, 0, 0]);    // 원래 좌표 그대로인 묶음
      const pg = out.addPage([up.width, up.height]), [a, b, c, e, f, g] = up.transform;     // PDF 좌표 → 바로 세운 보기(아래로 y)
      const name = pg.node.newXObject('Orig', emb.ref);
      pg.pushOperators(P.pushGraphicsState(), P.concatTransformationMatrix(a, -b, c, -e, f, up.height - g), P.drawObject(name), P.popGraphicsState());
      await addTextLayer(pg, font, d, n, up);
    }
  }
  async function saveSearchable(d) {
    await pdfLibs();
    const src = await PDFLib.PDFDocument.load(await d.file.arrayBuffer(), { ignoreEncryption: true }), out = await PDFLib.PDFDocument.create();
    await addPages(out, src, d, Array.from({ length: d.total }, (_, i) => i + 1), await ocrFont(out));
    download(new Blob([await out.save()], { type: 'application/pdf' }), `${d.name.replace(FILE_EXT, '')} (검색 가능).pdf`);
  }
  async function savePages() {
    const dlg = $('saveDlg'), d = dlg.__ds[+$('svFile').value], { groups } = parseRanges($('svPages').value, d.total), split = $('svSplit').checked;
    const go = $('svGo'); go.disabled = true; go.textContent = '만드는 중…';
    try {
      await pdfLibs();
      const src = await PDFLib.PDFDocument.load(await d.file.arrayBuffer(), { ignoreEncryption: true });
      const withText = $('svText').checked;
      const make = async ns => { const out = await PDFLib.PDFDocument.create(); await addPages(out, src, d, ns, withText ? await ocrFont(out) : null); return out.save(); };
      const base = d.name.replace(FILE_EXT, '');
      if (split && groups.length > 1) {
        const files = {};
        for (const g of groups) files[`${base} ${compress(g)}쪽.pdf`] = await make(g);
        download(new Blob([fflate.zipSync(files, { level: 0 })], { type: 'application/zip' }), `${base} 구역 ${groups.length}개.zip`);
      } else {
        const all = groups.flat(), ns = split ? all : [...new Set(all)];
        download(new Blob([await make(ns)], { type: 'application/pdf' }), `${base} ${compress(ns)}쪽.pdf`);
      }
      go.textContent = '저장했습니다'; setTimeout(() => { go.textContent = '저장'; svCheck(); }, 1500);
    } catch (e) {
      console.error(e); go.textContent = '저장'; go.disabled = false;
      $('svNote').textContent = '저장하지 못했습니다: ' + (/encrypt/i.test(e && e.message) ? '암호가 걸린 PDF입니다' : (e && e.message || e)); $('svNote').className = 'err';
    }
  }

  // ---------- 검색 ----------
  // 비슷한 글자 찾기: text 안에서 pat 과 편집거리 k 이하인 구간을 모두 찾음 (자모 단위)
  function fuzzyFind(text, pat, k) {
    const m = pat.length, n = text.length;
    let D = new Uint16Array(m + 1), S = new Int32Array(m + 1), D2 = new Uint16Array(m + 1), S2 = new Int32Array(m + 1);
    for (let i = 0; i <= m; i++) D[i] = i;
    const raw = [];
    for (let j = 1; j <= n; j++) {
      const c = text.charCodeAt(j - 1);
      D2[0] = 0; S2[0] = j;
      for (let i = 1; i <= m; i++) {
        let best = D[i - 1] + (pat.charCodeAt(i - 1) === c ? 0 : 1), st = S[i - 1];
        if (D[i] + 1 < best) { best = D[i] + 1; st = S[i]; }
        if (D2[i - 1] + 1 < best) { best = D2[i - 1] + 1; st = S2[i - 1]; }
        D2[i] = best; S2[i] = st;
      }
      if (D2[m] <= k) raw.push({ s: S2[m], e: j, d: D2[m] });
      let t = D; D = D2; D2 = t; t = S; S = S2; S2 = t;
    }
    const hits = [];
    for (const h of raw) {       // 겹치는 후보는 가장 가까운 것 하나만
      const last = hits[hits.length - 1];
      if (last && h.s < last.e) { if (h.d < last.d) hits[hits.length - 1] = h; }
      else hits.push(h);
    }
    return hits;
  }
  const tolerance = m => m < 6 ? 0 : m < 11 ? 1 : m < 17 ? 2 : 3;

  let searchTimer = null, lastSearch = 0;
  function searchSoon() {   // 분석 중에는 너무 자주 다시 찾지 않도록 간격을 둠
    if (searchTimer) return;
    const wait = Math.max(0, 1200 - (performance.now() - lastSearch));
    searchTimer = setTimeout(() => { searchTimer = null; search(); }, wait);
  }

  // 한 파일에서 한 낱말을 찾음 → [{ p, L, spans, fuzzy }]
  // 1차(Tesseract) 잡티 걸러내기: 영어 문단을 한국어 모델이 숫자 투성이로 잘못 읽는 일이 있음(예: "34 60035 30 134").
  // 같은 자리의 신경망 글줄이 글자(한글·영문)인데 1차 글줄만 숫자 투성이면 그 1차 글줄은 검색에서 뺌. 신경망 글줄은 그대로 찾으므로 진짜 글자는 놓치지 않음
  const JUNK = Q.get('junk') !== '0';
  function junkOf(p) {
    if (!JUNK || p.src !== 'ocr' || p.layers.length < 2) return null;
    const N = p.layers[0], T = p.layers[1];
    if (p.__junk && p.__junk.N === N) return p.__junk.r;
    let r = null;
    if (N.boxes && N.boxes.length && T.boxes && T.boxes.length && !N.boxes.some(b => b[6])) {
      r = [];
      const cnt = (t, re) => (t.match(re) || []).length;
      for (const [s, e, x0, y0, x1, y1] of T.boxes) {
        // 한 줄 안에서 한글이 없는 낱말이 이어진 묶음(영어 잡티 후보). 한국어 부분은 건드리지 않음
        const t = T.text.slice(s, e), runs = []; let cur = null;
        for (const m of t.matchAll(/\S+/g)) {
          if (/[가-힣]/.test(m[0])) { cur = null; continue; }
          if (!cur) runs.push(cur = { a: m.index, z: 0, dg: 0 });
          cur.z = m.index + m[0].length; cur.dg += cnt(m[0], /\d/g);
        }
        const dg = runs.reduce((n, r) => n + r.dg, 0); if (dg < 3) continue;
        let nt = '';
        for (const [ns, ne, a0, b0, a1, b1] of N.boxes) {
          const vo = Math.min(y1, b1) - Math.max(y0, b0), ho = Math.min(x1, a1) - Math.max(x0, a0);
          if (ho > 0 && vo > 0.5 * Math.min(y1 - y0, b1 - b0)) nt += N.text.slice(ns, ne);
        }
        // 같은 자리를 신경망은 영문 글자로 읽었고 숫자는 거의 없음 → 1차의 숫자 투성이 묶음은 잡티
        const nd = cnt(nt, /\d/g), nlat = cnt(nt, /[A-Za-z]/g);
        if (nlat >= 6 && nd <= dg * 0.25) for (const x of runs) if (x.dg) {
          const l = r[r.length - 1];      // 줄 끝 잡티와 다음 줄 첫 잡티는 하나로: 두 줄에 걸쳐 숫자가 이어진 것처럼 걸리지 않게
          if (l && l[1] <= s + x.a && !T.text.slice(l[1], s + x.a).trim()) l[1] = s + x.z; else r.push([s + x.a, s + x.z]);
        }
      }
      if (Q.get('debug') && r.length) console.log(`p${p.n} 1차 잡티 글줄 ${r.length}개:`, r.map(([s, e]) => T.text.slice(s, e)).join(' | '));
      if (!r.length) r = null;
    }
    p.__junk = { N, r };
    return r;
  }
  // 잡티 글줄 안에만 있는 찾은 곳은 뺌
  const dropJunk = (p, L, spans) => { const J = L === p.layers[1] && junkOf(p); return J ? spans.filter(([s, e]) => !J.some(([a, b]) => s >= a && e <= b)) : spans; };

  // 문서에 적힌 쪽 번호: 판독 결과의 맨 위·맨 아래 글줄 중 숫자만 있는 것("- 33 -", "33", "33 / 120", "p. 33")을 후보로 하고,
  // 가까운 쪽(5쪽 안)의 후보와 'PDF 쪽 - 적힌 번호' 차이가 같을 때만 믿음(표 속 숫자·연도를 잘못 집지 않게). 양옆이 같은 차이면 그 사이 쪽도 채움
  const LABEL_RE = /^[-–—―~_=·.:\s]*(?:p\.?|page|제)?\s*(\d{1,4})\s*(?:쪽|페이지|면)?\s*(?:[\/／]\s*\d{1,4}\s*)?[-–—―~_=·.:\s]*$/i;
  const STRONG_RE = /^\s*[-–—―~]\s*\d{1,4}\s*[-–—―~]\s*$|\d\s*[\/／]\s*\d/;
  function pageLabels(d) {
    const ps = (d.pages || []).filter(Boolean), sig = ps.length + ':' + ps.reduce((s, p) => s + p.layers.length, 0);
    if (d.__lab && d.__lab.sig === sig) return d.__lab.m;
    const cand = new Map();     // n → [{ off, strong }]
    for (const p of ps) {
      const cs = [];
      for (const L of p.layers) {
        const B = (L.boxes || []).filter(b => b[1] > b[0]); if (!B.length) continue;
        const top = Math.min(...B.map(b => b[5])), bot = Math.max(...B.map(b => b[3]));
        for (const [s, e, , y0, , y1] of B) {
        if (y1 > top + 0.015 && y0 < bot - 0.015) continue;      // 맨 위·맨 아래 글줄만
        const t = L.text.slice(s, e), m = t.match(LABEL_RE); if (!m || +m[1] < 1) continue;
        cs.push({ off: p.n - +m[1], strong: STRONG_RE.test(t) });
      } }
      if (cs.length) cand.set(p.n, cs);
    }
    const ok = new Map();       // n → off (믿을 만한 것)
    for (const [n, cs] of cand) {
      let best = null;
      for (const c of cs) {
        let agree = 0;
        for (let k = 1; k <= 5; k++) for (const o of [n - k, n + k]) if ((cand.get(o) || []).some(x => x.off === c.off)) agree++;
        if (agree && (!best || agree > best.agree)) best = { off: c.off, agree };
      }
      if (!best && ps.length === 1 && cs.length === 1 && cs[0].strong) best = { off: cs[0].off };   // 한 쪽짜리 문서는 "- 3 -" 꼴만
      if (best && n - best.off >= 1) ok.set(n, best.off);
    }
    const m = new Map(), ns = [...ok.keys()].sort((a, b) => a - b);
    for (const n of ns) m.set(n, String(n - ok.get(n)));
    for (let i = 1; i < ns.length; i++) {           // 사이 채우기: 양옆이 같은 차이고 5쪽 안
      const a = ns[i - 1], b = ns[i];
      if (b - a > 1 && b - a <= 5 && ok.get(a) === ok.get(b)) for (let n = a + 1; n < b; n++) if (d.pages[n - 1]) m.set(n, String(n - ok.get(a)));
    }
    if (Q.get('debug')) console.log(`${d.name} 문서 쪽 번호:`, [...m].map(([n, l]) => n + '→' + l).join(' '));
    d.__lab = { sig, m };
    return m;
  }
  const labelOf = (d, n) => { const l = pageLabels(d).get(n); return l && l !== String(n) ? l : ''; };   // PDF 쪽과 같으면 안 보임
  // 복사 글에 붙임: " (문서 쪽 번호 32, 35, ?)" — 번호를 못 읽은 쪽은 ?
  const labNote = (d, ns) => { const m = pageLabels(d), ls = ns.map(n => m.get(n)); return ns.some(n => labelOf(d, n)) ? ` (문서 쪽 번호 ${ls.map(l => l || '?').join(', ')})` : ''; };
  window.__labels = () => docs.map(d => [...pageLabels(d)]);   // 점검용

  // ---------- 날짜 찾기: "2026. 3. 5." 로 찾아도 2026.03.05 · 2026년 3월 5일 · '26.3.5. · 2026-03-05 · 20260305 를 모두 찾음 ----------
  // 글에서 날짜를 모두 뽑아(연·월·일 숫자로) 비교. 문장부호를 무시한 숫자 비교로는 2026. 1. 12. 와 2026. 11. 2. 가 같아 보이는 것도 구분함.
  // 연도 없는 날짜(3. 5. / 3월 5일)는 그대로 두되, "2026. 3. 5. ~ 3. 9." 처럼 기간의 뒤쪽이면 앞의 연도를 물려받음
  const DATES = Q.get('dates') !== '0', S = '\\s{0,3}', SEP = '[.,·/-]', WD = '\\s?\\(\\s?[월화수목금토일]\\s?\\)', END = '(?!\\d|\\s?호|:\\d)';
  const DATE_RE = new RegExp([
    `(?<!\\d)(?<y8>(?:19|20)\\d\\d)(?<m8>0[1-9]|1[0-2])(?<d8>[0-2]\\d|3[01])${END}`,                                                              // 20260305
    `(?<!\\d|\\d[.,]|제\\s?)(?<y>(?:19|20)\\d\\d)(?<s1>${S}(?:년|${SEP})?${S})(?<m>\\d{1,2})(?<s2>${S}(?:월|${SEP})?${S})(?<d>\\d{1,2})${END}(?:\\s?일)?`,      // 2026. 3. 5.
    `(?<!\\d|\\d[.,/-]|제\\s?)(?<yy>\\d\\d)\\s?(?:년|[./-])\\s?(?<my>\\d{1,2})\\s?(?:월|[./-])\\s?(?<dy>\\d{1,2})${END}(?:\\s?일)?`,                    // '26. 3. 5.
    `(?<!\\d|\\d[.,]|제\\s?)(?:(?<ym>(?:19|20)\\d\\d) ?(?:년|[./-])|(?<=['‘’\`])(?<ymq>\\d\\d) ?[.년]|(?<yyn>\\d\\d) ?년) ?(?<mm>\\d{1,2})${END}(?: ?월)?`,   // 2026. 3. / '26. 3. / 26년 3월
    `(?<!\\d|\\d[.,/-])(?<mk>\\d{1,2})\\s?월\\s{0,3}(?<dk>\\d{1,2})\\s?일`,                                                                      // 3월 5일
    `(?<!\\d|\\d[.,/-]\\s?)(?<md>\\d{1,2})(?:\\. ?(?<dd>\\d{1,2})(?=\\.(?!\\d|\\s?\\d{1,2}\\.)|${WD})|/(?<ds>\\d{1,2})(?=${WD}))`,                                    // 3. 5. / 3/5(목)
  ].join('|'), 'g');
  function datesOf(text) {
    const out = [], full = y => +y < 50 ? 2000 + +y : 1900 + +y;
    for (const x of text.matchAll(DATE_RE)) {
      const g = x.groups;
      if (g.y && !/\S/.test(g.s1 + g.s2)) continue;       // "2026 3 5" 처럼 숫자만 늘어선 것
      const y = +(g.y || g.y8 || g.ym) || (g.yy || g.ymq || g.yyn ? full(g.yy || g.ymq || g.yyn) : 0);
      const m = +(g.m || g.m8 || g.my || g.mm || g.mk || g.md), d = +(g.d || g.d8 || g.dy || g.dk || g.dd || g.ds || 0), hasD = !g.mm;
      if (m < 1 || m > 12 || (hasD && (d < 1 || d > 31))) continue;
      const it = { s: x.index, e: x.index + x[0].length, y, m, d }, last = out[out.length - 1];
      if (!y && last && last.y && it.s - last.e < 14 && /^[.\s]*(?:\([^)]{1,3}\))?\s*[~∼～〜-]\s*$/.test(text.slice(last.e, it.s))) it.y = last.y;
      out.push(it);
    }
    return out;
  }
  const dateMemo = new WeakMap(), layerDates = L => { let r = dateMemo.get(L); if (!r) dateMemo.set(L, r = datesOf(L.text)); return r; };
  let litTerms = new Set();       // 따옴표로 감싼 말: 날짜로 풀지 않고 적은 글자 그대로만 찾음
  function dateQuery(raw) {       // 찾을 말 전체가 날짜 하나일 때만. 3.5 · 2026.3 처럼 소수일 수 있는 것은 날짜로 보지 않음
    if (!DATES || litTerms.has(raw)) return null;
    const t = raw.trim(), r = datesOf(t); if (r.length !== 1 || /^\d+\.\d+$/.test(t)) return null;
    return /^['‘’`]?$/.test(t.slice(0, r[0].s)) && new RegExp(`^\\s?\\.?(?:${WD})?$`).test(t.slice(r[0].e)) ? r[0] : null;
  }
  // ---------- 금액 찾기: "1억 2천만원" 으로 찾아도 120,000,000원 · 120,000천원 · 120백만원 · 1.2억원 · 금일억이천만원, '단위: 천원' 표의 120,000 을 모두 찾음 ----------
  // 글에서 금액을 뽑아 원 단위 값으로 비교. 표의 숫자는 바로 앞에 적힌 '단위: ○원' 을 곱하고, 단위가 없으면 백만 이상(쉼표 둘)만 원으로 봄
  const AMOUNTS = Q.get('amounts') !== '0', BIG = { 만: 1e4, 억: 1e8, 조: 1e12 }, SMALL = { 십: 10, 백: 100, 천: 1000 };
  const NUM = '(?:\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)';
  const AMT_RE = new RegExp(`(?<!\\d|\\d[.,])(?:${NUM} ?[십백천만억조]{1,3} ?)*${NUM} ?[십백천만억조]{0,3}(?: ?원)?`, 'g');
  const HAN_RE = /(?<![\d가-힣])(?:일?금 ?(?=[일이삼사오육칠팔구십백천])|(?=[일이삼사오육칠팔구]))([일이삼사오육칠팔구십백천만억조][일이삼사오육칠팔구십백천만억조 ]*)원/g;
  // '단위' 를 '단워' 로 읽어도 '(○○: 백만원)' 꼴이면 단위로 봄
  const UNIT_RE = /(?:[(\[〔<] ?단 ?위|단 ?위 ?[:：;]|[(\[〔<] ?[가-힣] ?[가-힣] ?[:：;](?= ?[십백천만억]{0,2} ?원))([^)\]〕>\n]{0,20})/g;
  const CELL_RE = /(?<![\d.,A-Za-z가-힣]|\d ?[-/])(\d{1,3}(?:[.,]\d{3})+|(?<!- ?)\d{3}(?! ?-))(?![.,]?\d| ?%|[가-힣A-Za-z]| [가-힣](?![가-힣]))/g;
  const PAREN_RE = /(?<![\d.,A-Za-z가-힣]|[(\[{][^)\]}\n]{0,30})1(\d{1,3}(?:[.,]\d{3})+)(?:1(?![\d.,])| ?[)\]}j])/g;      // 표의 (35,456) 을 135,4561 · 135,456] 로 읽은 것: 여는 괄호가 없으면 앞의 1 이 괄호
  function amountOf(t) {          // "1억 2,000만원" → 120000000. 금액 꼴이 아니면 0
    const won = /원$/.test(t); let tot = 0, sec = 0, top = Infinity, low = Infinity, m;
    const re = new RegExp(`(${NUM}) ?([십백천]?)([만억조]?)`, 'g');
    while ((m = re.exec(t))) {
      const sm = SMALL[m[2]] || 1; if (sm >= low) return 0;      // 큰 자리부터 차례로 적은 것만
      sec += +m[1].replace(/,/g, '') * sm; low = sm;
      if (m[3]) { if (BIG[m[3]] >= top) return 0; top = BIG[m[3]]; tot += sec * top; sec = 0; low = Infinity; }
    }
    if (sec && !won) { if (top !== 1e8 || low !== 1000) return 0; sec *= 1e4; }     // "1억 2천" = 1억 2천만
    return won || top >= 1e8 && top < Infinity ? Math.round(tot + sec) : 0;
  }
  function stepOf(t) {            // 적은 금액의 마지막 자리 크기: 618억 → 1억, 1.2억 → 1천만, 61,821백만원 → 1백만
    const x = [...t.matchAll(new RegExp(`(${NUM}) ?([십백천]?)([만억조]?)`, 'g'))].pop(), big = !x[3] && !/원$/.test(t.trim()) ? 1e4 : BIG[x[3]] || 1;
    return (SMALL[x[2]] || 1) * big / 10 ** (x[1].split('.')[1] || '').length;
  }
  function hanAmount(t) {
    let tot = 0, sec = 0, n = 0;
    for (const c of t) {
      const i = '일이삼사오육칠팔구'.indexOf(c);
      if (i >= 0) { if (n) return 0; n = i + 1; } else if (SMALL[c]) { sec += (n || 1) * SMALL[c]; n = 0; } else if (BIG[c]) { tot += (sec + n || 1) * BIG[c]; sec = n = 0; }
    }
    return tot + sec + n;
  }
  function moneyOf(text) {        // 단위까지 적힌 금액 [{ s, e, v }]
    const out = [];
    for (const x of text.matchAll(AMT_RE)) {
      const v = amountOf(x[0].trim()); if (!v || (!/원$/.test(x[0]) && /^ ?(?:여 ?)?(?:명|건|개|대|톤|회|주|부|장|㎡|k|t)/i.test(text.slice(x.index + x[0].length)))) continue;
      const e = x.index + x[0].trimEnd().length, up = /^ ?여/.test(text.slice(e));
      out.push({ s: x.index, e, v, step: stepOf(x[0]), up, about: up || /(?:약|대략) ?$/.test(text.slice(0, x.index)) || /^ ?(?:원 ?)?(?:가량|정도|내외|안팎)/.test(text.slice(e)) });
    }
    for (const x of text.matchAll(HAN_RE)) { const v = x[1].length > 1 ? hanAmount(x[1]) : 0; if (v) out.push({ s: x.index, e: x.index + x[0].length, v }); }
    return out.sort((a, b) => a.s - b.s);
  }
  function unitsOf(text) {        // '단위: 천원' 이 적힌 자리와 곱할 값(원이 아닌 단위는 0)
    return [...text.matchAll(UNIT_RE)].map(x => { const m = x[1].match(/([십백천]?)([만억]?) ?원/); return { s: x.index, u: m ? (SMALL[m[1]] || 1) * (BIG[m[2]] || 1) : 0 }; });
  }
  function cellMoney(text, units) {      // 단위 없이 숫자만 적힌 금액
    const out = [], par = [...text.matchAll(PAREN_RE)];
    for (const x of par.concat([...text.matchAll(CELL_RE)].filter(c => !par.some(y => y.index <= c.index && y.index + y[0].length > c.index)))) {
      const near = units.filter(y => y.s < x.index).pop() || units[0], n = +x[1].replace(/[.,]/g, '');
      if (near ? near.u : n >= 1e6) out.push({ s: x.index, e: x.index + x[0].length, v: n * (near ? near.u : 1), step: near ? near.u : 1 });
    }
    return out;
  }
  const moneyMemo = new WeakMap();
  function layerMoney(p, L) {
    let r = moneyMemo.get(L);
    if (!r) {
      const own = unitsOf(L.text), alt = own.length ? own : p.layers.map(x => unitsOf(x.text)).find(u => u.length) || [];     // 이 판독이 '단위' 를 놓쳤으면 다른 판독 것(첫 단위)
      const full = moneyOf(L.text), cells = cellMoney(L.text, own.length ? own : alt.slice(0, 1)).filter(c => !full.some(f => f.s < c.e && f.e > c.s));
      r = { full, cells }; if (own.length || p.layers.length > 1) moneyMemo.set(L, r);
    }
    return r;
  }
  const moneyQuery = raw => (moneyTerm(raw) || { v: 0 }).v;
  function moneyTerm(raw) {       // 찾을 말 전체가 단위까지 적힌 금액 하나일 때만(120,000 처럼 숫자만이면 적은 그대로 찾음). 약 · 여 · 가량 은 떼고 봄
    if (!AMOUNTS || litTerms.has(raw)) return null;
    let t = raw.trim().replace(/\s+/g, ' '), up = false, about = false;
    if (ROUND) t = t.replace(/^(?:약|대략) ?(?=\d)/, () => { about = true; return ''; }).replace(/ ?(?:가량|정도|내외|안팎)$/, () => { about = true; return ''; }).replace(/([만억조천]) ?여(?= ?원?$)/, (m, a) => { about = up = true; return a; });
    t = t.replace(/ ?정$/, ''); const r = moneyOf(t);
    return r.length === 1 && r[0].e === t.length && /^(?:일?금 ?)?$/.test(t.slice(0, r[0].s)) ? { v: r[0].v, step: r[0].step, up, about } : null;
  }
  // ---------- 반올림한 금액 찾기: "약 618억원" 으로 단위 백만원 표의 61,821 을, "61,821백만원" 으로 본문의 '약 618억원' 을 찾음 ----------
  // 적은 자리까지 반올림하거나 버리면 같아지는 금액. 우연히 맞는 것을 줄이려고 세 자리 이상 적은 금액이나 약·여·가량을 붙인 금액만. 한 자리(약 6억)는 반올림만, 차이는 10% 이내
  const ROUND = Q.get('round') !== '0';
  function roughOf(a) {           // a 를 반올림한 금액으로 볼 때 원래 금액의 범위 [이상, 미만]. 볼 수 없으면 null
    const sig = a.step > 1 ? Math.round(a.v / a.step) : 0; if (!sig || (sig < 100 && !a.about)) return null;
    return [Math.max(a.up ? a.v : a.v - a.step / 2, a.v * 0.9), Math.min(a.v + (sig < 10 && !a.up ? a.step / 2 : a.step), a.v * 1.1)];
  }
  function roundSpans(p, L, raw) {
    const q = ROUND && $('fuzzy').checked && !dateQuery(raw) && moneyTerm(raw); if (!q) return [];
    const in_ = (v, g) => g && v >= g[0] && v < g[1], R = roughOf(q), { full, cells } = layerMoney(p, L);
    return dropJunk(p, L, full.concat(cells).filter(x => x.v !== q.v && (in_(x.v, R) || in_(q.v, roughOf(x)))).map(x => [x.s, x.e]).sort((a, b) => a[0] - b[0]));
  }

  const termKey = t => (litTerms.has(t) ? '"' : '') + t;     // 그림·행 기억 열쇠
  // 한 판독 결과에서 raw 와 정확히 맞는 곳 [[시작, 끝]...]
  function exactSpans(p, L, raw) {
    const q = normalize(raw).out, D = dateQuery(raw), M = D ? 0 : moneyQuery(raw); let spans = [];
    if (!q) return spans;
    if (!D || !/^\d{1,4}$/.test(q)) for (let i = L.out.indexOf(q); i !== -1; i = L.out.indexOf(q, i + q.length)) spans.push([L.map[i], L.map[i + q.length - 1] + 1]);   // "3. 5." 를 숫자 35 로 찾지는 않음
    if (D) {
      const all = layerDates(L), same = x => (!D.y || x.y === D.y) && x.m === D.m && (!D.d || x.d === D.d);
      spans = spans.filter(([s, e]) => !all.some(x => x.s < e && x.e > s && !same(x) && (x.y || !D.y) && (x.d || !D.d))).filter(([s, e]) => !all.some(x => same(x) && x.s < e && x.e > s)).concat(all.filter(same).map(x => [x.s, x.e])).sort((a, b) => a[0] - b[0]);
    }
    if (M) {       // 다른 금액의 뒷부분(1억 2천만원 속 2천만원)은 빼고, 같은 값을 더함. "35억" 처럼 원 없이 적으면 35억 4,200만원의 앞부분도 둠
      const { full, cells } = layerMoney(p, L), all = full.concat(cells).filter(x => x.v === M), open = !/원/.test(raw);
      spans = spans.filter(([s, e]) => !full.some(x => x.s < e && x.e > s && (x.v === M || !(open && s === x.s)))).concat(all.map(x => [x.s, x.e])).sort((a, b) => a[0] - b[0]);
    }
    return dropJunk(p, L, spans);
  }

  // ---------- 떨어진 낱말 찾기: "공용차량 관리 규정" 으로 찾아도 "공용차량의 관리에 관한 규정" 을 찾음 ----------
  // 띄어 쓴 낱말이 모두 적은 순서대로, 사이에 NEAR 글자 이하만 끼어 있는 곳. 문장이 끝나거나, 금액 칸·다른 줄(표의 다른 칸)을 통째로 건너는 곳은 뺌. 찾을 말의 조사(의·을·에…)와 '관한·및' 은 떼고 비교
  const NEAR = Q.has('near') ? +Q.get('near') || 0 : 8;
  const FILLER = /^(?:및|등|또는|그리고|관한|대한|위한|따른|관하여|대하여|위하여|따라|the|of|and|or|for|to|in|on|an|by)$/, JOSA = /(?<=^[가-힣]{2,})(?:에서|으로|[의을를은는에와과로])$/;
  function nearWords(raw) {       // 떨어져 있어도 찾을 낱말들. 해당 없으면 null
    if (!NEAR || litTerms.has(raw) || !/\s/.test(raw.trim()) || dateQuery(raw) || moneyQuery(raw)) return null;
    const w = raw.trim().split(/\s+/).map(x => normalize(x).out).filter(x => x && !FILLER.test(x)).map(x => x.replace(JOSA, ''));
    return w.length > 1 && w.some(x => /\p{L}/u.test(x)) ? w : null;
  }
  function nearSpans(p, L, raw) {
    const ws = $('fuzzy').checked && nearWords(raw); if (!ws || ws.some(w => !L.out.includes(w))) return [];
    const cls = c => /[a-z]/i.test(c) ? 1 : /\d/.test(c) ? 2 : 0;
    const whole = (i, n) => {       // 영문·숫자 낱말은 더 긴 낱말·수의 일부가 아닐 때만(art ≠ party, 20 ≠ 2026)
      const a = L.map[i], z = L.map[i + n - 1], t = L.text, ca = cls(t[a]), cz = cls(t[z]);
      return !(ca && a && cls(t[a - 1]) === ca) && !(cz && z + 1 < t.length && cls(t[z + 1]) === cz);
    };
    const next = (w, from, to) => { for (let i = L.out.indexOf(w, from); i !== -1 && i <= to; i = L.out.indexOf(w, i + 1)) if (whole(i, w.length)) return i; return -1; };
    const out = [];
    for (let s = next(ws[0], 0, Infinity); s !== -1; s = next(ws[0], s + 1, Infinity)) {
      let e = s + ws[0].length;
      for (let k = 1; k < ws.length && e; k++) {
        const i = next(ws[k], e, e + NEAR);
        e = i === -1 || /다\s?\.|\d[,.]\d{3}|\n[^\n]*\S[^\n]*\n/.test(L.text.slice(L.map[e - 1], L.map[i])) ? 0 : i + ws[k].length;
      }
      if (!e) continue;
      const span = [L.map[s], L.map[e - 1] + 1], last = out[out.length - 1];
      if (last && span[0] < last[1]) { if (span[1] <= last[1]) out[out.length - 1] = span; } else out.push(span);     // 겹치면 짧은 쪽
    }
    return dropJunk(p, L, out);
  }

  function findIn(doc, raw, k) {
    const q = normalize(raw).out, qj = normalize(raw, true).out, found = [];
    if (!q) return found;
    const near = k === undefined && $('fuzzy').checked;
    if (k === undefined) k = near ? tolerance(qj.length) : 0;
    for (const p of doc.pages.filter(Boolean)) {
      let hit = null;
      for (const L of p.layers) {
        const spans = exactSpans(p, L, raw);
        if (spans.length) { hit = { p, L, spans, fuzzy: false }; break; }
      }
      if (!hit && near) for (const L of p.layers) {
        const spans = roundSpans(p, L, raw);
        if (spans.length) { hit = { p, L, fuzzy: true, near: 'round', spans }; break; }
      }
      if (!hit && k > 0) for (const L of p.layers) {
        if (!L.j) L.j = normalize(L.text, true);
        const spans = dropJunk(p, L, fuzzyFind(L.j.out, qj, k).map(h => [L.j.map[h.s], L.j.map[h.e - 1] + 1]));
        if (spans.length) { hit = { p, L, fuzzy: true, spans }; break; }
      }
      if (!hit && near) for (const L of p.layers) {
        const spans = nearSpans(p, L, raw);
        if (spans.length) { hit = { p, L, fuzzy: true, near: true, spans }; break; }
      }
      if (hit) found.push(hit);
    }
    return found;
  }
  // 검색: 쉼표(,)로 나누면 여러 낱말을 따로 찾고, 모두 들어 있는 쪽도 보여줌. 파일이 여럿이면 파일별로
  let nav = [], navI = -1, lastCopy = '', lastRows = [], lastTable = [], lastHits = [], curTerms = [];
  function search() {
    lastSearch = performance.now();
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }   // 지금 찾으므로 미뤄 둔 검색은 취소
    renderDocs();
    const raw = qEl.value.trim();
    const parsed = raw.split(/(?<!\d)[,，]|[,，](?!\d)/).map(x => {
      let t = x.trim(), neg = false, exact = false;
      if (/^[-－](?![\d-])/.test(t)) { neg = true; t = t.slice(1).trim(); }        // -낱말 (단, -33- 같은 숫자는 그대로 찾음)
      const m = t.match(/^["“”'‘’](.+)["“”'‘’]$/); if (m) { exact = true; t = m[1].trim(); }
      return { t, neg, exact };
    }).filter(x => normalize(x.t).out);
    const pos = parsed.filter(x => !x.neg), negs = parsed.filter(x => x.neg), terms = pos.map(x => x.t);
    curTerms = terms; litTerms = new Set(parsed.filter(x => x.exact).map(x => x.t));
    $('resTools').classList.add('hidden');
    hitsEl.innerHTML = ''; chipsEl.innerHTML = ''; nav = []; lastCopy = ''; lastRows = []; lastTable = []; lastHits = []; $('tblRes').classList.add('hidden'); $('rowsRes').classList.add('hidden'); $('copyRes').classList.add('hidden'); $('saveRes').classList.add('hidden'); $('csvRes').classList.add('hidden');
    const ds = docs.filter(d => d.pages && d.pages.some(Boolean));
    if (!ds.length || !parsed.length) { summaryEl.textContent = ''; return; }
    if (!terms.length) { summaryEl.textContent = '빼는 말(-낱말)만 있습니다. 찾을 말도 함께 적어 주세요.'; return; }
    // 결과 보기: 파일 하나만 / 많이 나온 순
    const fSel = $('fFile'), keep = fSel.value; fSel.innerHTML = '';
    if (ds.length > 1) { [['', `모든 파일 (${ds.length}개)`]].concat(ds.map((d, i) => [String(i), d.name])).forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; fSel.appendChild(o); }); fSel.value = [...fSel.options].some(o => o.value === keep) ? keep : ''; }
    $('fFileWrap').classList.toggle('hidden', ds.length < 2);
    const only = ds.length > 1 && fSel.value !== '' ? ds[+fSel.value] : null, byCount = $('fSort').value === 'count';
    const multiDoc = ds.length > 1, done = ds.reduce((s, d) => s + d.pages.filter(Boolean).length, 0), all = ds.reduce((s, d) => s + d.total, 0);
    const nLock = docs.filter(d => d.state === 'lock').length, lockNote = nLock ? ` · 암호가 필요한 파일 ${nLock}개는 찾지 못함` : '';
    const partial = lockNote + (!running && !queue.length ? (done < all ? ` (분석한 ${done}/${all}쪽 기준)` : '') : done >= all && !queue.length ? ' (정밀 판독 중이라 결과가 더 나올 수 있습니다)' : ` (지금까지 분석한 ${done}쪽 기준)`);
    // 빼는 말이 (정확히) 있는 쪽
    const excl = new Map(ds.map(d => [d, new Set(negs.flatMap(x => findIn(d, x.t, 0).map(f => f.p.n)))]));
    const view = only ? [only] : ds;
    const res = pos.map(x => {
      const per = view.map(d => { const found = findIn(d, x.t, x.exact ? 0 : undefined).filter(f => !excl.get(d).has(f.p.n));
        if (byCount) found.sort((a, b) => (a.fuzzy - b.fuzzy) || (b.spans.length - a.spans.length) || (a.p.n - b.p.n)); return { d, found }; });
      if (byCount) per.sort((a, b) => b.found.reduce((s, f) => s + f.spans.length, 0) - a.found.reduce((s, f) => s + f.spans.length, 0));
      return { t: x.t, per };
    });
    $('resTools').classList.remove('hidden');
    const dated = terms.filter(dateQuery).length, priced = terms.filter(t => !dateQuery(t) && moneyQuery(t)).length;
    const exclNote = (dated ? ` · ${terms.length > 1 ? `날짜 ${dated}개는` : '날짜로 보고'} 표기가 달라도 찾음` : '') + (priced ? ` · ${terms.length > 1 ? `금액 ${priced}개는` : '금액으로 보고'} 표기가 달라도 찾음(표의 '단위: 천원' 등 포함)` : '') + (negs.length ? ` · "${negs.map(x => x.t).join('", "')}" 이(가) 있는 쪽 ${[...excl.values()].reduce((s, v) => s + v.size, 0)}개 뺌` : '');
    const copy = [];
    // 여러 낱말: 모두 들어 있는 쪽
    if (terms.length > 1) {
      const both = view.map(d => ({ d, ns: d.pages.filter(Boolean).map(p => p.n).filter(n => res.every(r => r.per.find(x => x.d === d).found.some(f => f.p.n === n))) })).filter(x => x.ns.length);
      const box = document.createElement('div'); box.className = 'term';
      const h = document.createElement('div'); h.className = 'term-head';
      const tl = terms.length > 4 ? `${terms.slice(0, 3).join(' + ')} 외 ${terms.length - 3}개` : terms.join(' + ');   // 붙여 넣은 긴 목록은 줄여 보임
      h.textContent = both.length ? `모두 들어 있는 쪽 (${tl})` : `${terms.length > 4 ? `낱말 ${terms.length}개` : `"${terms.join('", "')}"`} 이(가) 모두 들어 있는 쪽은 없습니다`;
      box.appendChild(h);
      for (const { d, ns } of both) {
        const line = document.createElement('div'); line.className = 'chips';
        if (multiDoc) { const fn = document.createElement('span'); fn.className = 'chip-file'; fn.textContent = d.name; line.appendChild(fn); }
        for (const n of ns) line.appendChild(chipFor(d, n, terms[0], false));
        box.appendChild(line); copy.push(`[모두] ${multiDoc ? d.name + ': ' : ''}${ns.join(', ')}쪽${labNote(d, ns)}`);
      }
      hitsEl.appendChild(box);
    }
    let totPages = 0, totHits = 0, totFz = 0, totNr = 0, totRd = 0; const none = [];
    for (const { t, per } of res) {
      const box = terms.length > 1 ? document.createElement('div') : null;
      if (box) { box.className = 'term'; hitsEl.appendChild(box); }
      const chipsTo = box || chipsEl, hitsTo = box || hitsEl;
      let np = 0, nh = 0, nf = 0, nr = 0, rd = 0;
      for (const { found } of per) { np += found.filter(f => !f.fuzzy).length; nh += found.filter(f => !f.fuzzy).reduce((s, f) => s + f.spans.length, 0); nf += found.filter(f => f.fuzzy && !f.near).length; nr += found.filter(f => f.near === true).length; rd += found.filter(f => f.near === 'round').length; }
      totPages += np; totHits += nh; totFz += nf; totNr += nr; totRd += rd;
      const parts = [];
      if (np) parts.push(`${np}개 쪽에서 ${nh}건`);
      if (nf) parts.push(`비슷한 표현 ${nf}개 쪽`);
      if (nr) parts.push(`낱말이 떨어진 곳 ${nr}개 쪽`);
      if (rd) parts.push(`반올림하면 같은 금액 ${rd}개 쪽`);
      if (box) { const h = document.createElement('div'); h.className = 'term-head'; h.textContent = `"${t}" — ${parts.join(', ') || '없음'}`; box.appendChild(h); }
      if (terms.length > 1) {   // 말마다 한 줄 표: 붙여 넣은 목록 순서 그대로, 엑셀에서 원래 목록 옆에 붙이기 좋게
        const cellOf = f => per.filter(x => x.found.some(f)).map(({ d, found }) => { const ns = found.filter(f).map(x => x.p.n).sort((a, b) => a - b); return { d, ns }; });
        const ex = cellOf(x => !x.fuzzy), fz = cellOf(x => x.fuzzy), pre = d => multiDoc ? d.name + ': ' : '';
        const labs = ex.filter(({ d, ns }) => ns.some(n => labelOf(d, n))).map(({ d, ns }) => pre(d) + ns.map(n => pageLabels(d).get(n) || '?').join(', ')).join(' / ');
        lastTable.push([t, np ? '있음' : nf || nr || rd ? '비슷한 표현만' : '없음', ex.map(({ d, ns }) => pre(d) + ns.join(', ')).join(' / '), labs, fz.map(({ d, ns }) => pre(d) + ns.join(', ')).join(' / '), np, nh]);
      }
      if (terms.length > 1 && !np && !nf && !nr && !rd) { none.push(t); copy.push(`[${t}] 없음`); lastRows.push([t, '', '', '', '없음', 0, '']); lastHits.push({ t }); }   // 목록으로 찾을 때 못 찾은 말도 복사·엑셀에 남김
      for (const { d, found } of per) {
        if (!found.length) continue;
        const line = document.createElement('div'); line.className = 'chips';
        if (multiDoc) { const fn = document.createElement('span'); fn.className = 'chip-file'; fn.textContent = d.name; line.appendChild(fn); }
        for (const f of found) { line.appendChild(chipFor(d, f.p.n, t, f.fuzzy, f.near)); }
        if (box || multiDoc) chipsTo.appendChild(line); else for (const c of [...line.children]) chipsEl.appendChild(c);
        copy.push(`${terms.length > 1 ? `[${t}] ` : ''}${multiDoc ? d.name + ': ' : ''}${found.map(f => f.p.n + (f.near ? '≈' : f.fuzzy ? '?' : '')).join(', ')}쪽${labNote(d, found.map(f => f.p.n))}`);
        for (const f of found) {
          hitsTo.appendChild(hitBlock(d, f, t, multiDoc)); lastHits.push({ t, d, f });
          const [s0, e0] = f.spans[0], a = Math.max(0, s0 - 40), z = Math.min(f.L.text.length, e0 + 40);
          lastRows.push([t, fileOf(d, f.p.n), f.p.n, labelOf(d, f.p.n), howOf(f), f.spans.length, f.L.text.slice(a, z).replace(/\s+/g, ' ').trim()]);
        }
      }
    }
    const where = only ? `${only.name} · ` : multiDoc ? `파일 ${ds.length}개 · ` : '';
    if (!totPages && !totFz && !totNr && !totRd) {
      summaryEl.textContent = `${where}"${terms.join('", "')}" 을(를) 찾지 못했습니다${exclNote}${partial}.` + (running ? '' : ' 스캔 상태가 흐리면 인식이 틀릴 수 있으니 더 짧은 단어로도 찾아보세요.');
      return;
    }
    if (terms.length > 1) summaryEl.textContent = `${where}낱말 ${terms.length}개를 따로 찾았습니다` + (none.length ? ` · 못 찾은 말 ${none.length}개(${none.length > 5 ? none.slice(0, 5).join(', ') + ' …' : none.join(', ')})` : '') + `${exclNote}${partial}`;
    else {
      const parts = [];
      if (totPages) parts.push(`${totPages}개 페이지에서 ${totHits}건 발견`);
      if (totFz) parts.push(`비슷한 표현 ${totFz}개 페이지`);
      if (totNr) parts.push(`낱말이 떨어진 곳 ${totNr}개 페이지(≈)`);
      if (totRd) parts.push(`반올림하면 같은 금액 ${totRd}개 페이지(≈)`);
      summaryEl.textContent = `${where}"${terms[0]}" — ${parts.join(', ')}${exclNote}${partial}`;
    }
    lastCopy = copy.join('\n'); $('copyRes').classList.remove('hidden'); $('saveRes').classList.toggle('hidden', ds.some(d => d.prot) && !ds.some(canSave)); $('csvRes').classList.remove('hidden');
    $('tblRes').classList.toggle('hidden', !lastTable.length);
    $('rowsRes').classList.toggle('hidden', !lastHits.some(x => x.d && x.d.pdf));
  }
  const howOf = f => f.near === 'round' ? '반올림 금액' : f.near ? '낱말 떨어짐' : f.fuzzy ? '비슷한 표현' : '정확히';     // CSV 의 일치 칸
  function chipFor(d, n, t, fuzzy, near) {
    const chip = document.createElement('button');
    chip.className = 'chip' + (fuzzy ? ' fz' : ''); chip.textContent = n + '쪽' + (near ? ' ≈' : fuzzy ? ' ?' : '');
    const lab = labelOf(d, n);
    chip.setAttribute('aria-label', (docs.length > 1 ? d.name + ' ' : '') + n + '쪽' + (lab ? `(문서 쪽 번호 ${lab})` : '') + (near === 'round' ? ', 반올림하면 같은 금액' : near ? ', 낱말이 떨어져 있음' : fuzzy ? ', 비슷한 표현' : ''));
    chip.title = (near === 'round' ? '반올림하거나 끝자리를 버리면 같은 금액' : near ? '찾는 낱말 사이에 조사나 다른 말이 끼어 있음' : fuzzy ? '글자가 조금 다른 비슷한 표현' : '정확히 일치') + (lab ? ` · 문서에 적힌 쪽 번호 ${lab}` : '') + (docs.length > 1 ? ' · ' + d.name : '') + (imgOf(d, n) ? ' · ' + imgOf(d, n) : '');
    const idx = nav.length; nav.push({ d, n, t });
    chip.onclick = () => preview(d, n, t, idx);
    return chip;
  }
  function hitBlock(d, { p, L, spans, fuzzy, near }, t, multiDoc) {
    const div = document.createElement('div'); div.className = 'hit';
    const head = document.createElement('div'); head.className = 'hit-head';
    const b = document.createElement('button'); b.textContent = (multiDoc ? d.name.replace(FILE_EXT, '') + ' · ' : '') + p.n + '쪽 보기';
    const idx = nav.findIndex(x => x.d === d && x.n === p.n && x.t === t); b.onclick = () => preview(d, p.n, t, idx);
    const sm = document.createElement('small');
    const lab = labelOf(d, p.n);
    sm.textContent = (near === 'round' ? `반올림하면 같은 금액 ${spans.length}건` : near ? `낱말이 떨어진 곳 ${spans.length}건` : fuzzy ? `비슷한 표현 ${spans.length}건 (인식 오류일 수 있음)` : `${spans.length}건`) + (lab ? ` · 문서 쪽 번호 ${lab}` : '') + (imgOf(d, p.n) ? ` · ${imgOf(d, p.n)}` : '') + (p.src === 'ocr' ? ' · OCR 인식' : '');
    head.append(b, sm);
    if (d.pdf) { const rb = document.createElement('button'); rb.className = 'row-copy'; rb.type = 'button'; rb.textContent = '행 복사'; rb.title = '찾은 말이 든 표의 행을 칸마다 나눠 복사 — 엑셀에 붙이면 칸이 나뉩니다'; rb.onclick = e => { e.stopPropagation(); copyRow(rb, d, p, t, L, spans); }; head.append(rb); }
    div.appendChild(head);
    for (const [s, e] of spans.slice(0, 3)) {
      const a = Math.max(0, s - 40), z = Math.min(L.text.length, e + 40);
      const clean = x => esc(x.replace(/\s+/g, ' '));
      const snip = document.createElement('p'); snip.className = 'snip';
      snip.innerHTML = (a > 0 ? '… ' : '') + clean(L.text.slice(a, s)) + '<mark>' + clean(L.text.slice(s, e)) + '</mark>' + clean(L.text.slice(e, z)) + (z < L.text.length ? ' …' : '');
      div.appendChild(snip);
    }
    if (d.pdf) { const rn = document.createElement('p'); rn.className = 'snip row-note'; rn.setAttribute('aria-live', 'polite'); div.appendChild(rn); }
    if (spans.length > 3) { const more = document.createElement('p'); more.className = 'snip'; more.textContent = `외 ${spans.length - 3}건`; div.appendChild(more); }
    if (d.pdf && $('fImg').checked) stripFor(div, d, p, t, fuzzy);
    return div;
  }

  // ---------- 찾은 곳 그림: 결과 목록에서 찾은 줄 둘레를 스캔 그림 그대로 보여 줌 (표라면 같은 행의 금액까지 보임) ----------
  // 화면에 보일 때만 그림. 그린 쪽은 최근 4쪽만, 잘라 낸 그림은 최근 30개만 둠
  const STRIP = { pages: [], cuts: new Map(), io: null };
  function stripPage(d, n) {
    let e = STRIP.pages.find(x => x.d === d && x.n === n);
    if (!e) {
      e = { d, n, p: d.pdf.getPage(n).then(pg => renderToCanvas(pg, 2, 2000)) };
      STRIP.pages.unshift(e);
      for (const old of STRIP.pages.splice(4)) old.p.then(c => { c.width = c.height = 0; }, () => {});
    } else { STRIP.pages.splice(STRIP.pages.indexOf(e), 1); STRIP.pages.unshift(e); }
    return e.p;
  }
  // 찾은 상자들을 줄 단위 띠로 묶음 (위아래로 겹치거나 가까우면 한 띠). 최대 2개
  function stripBands(rs) {
    const bands = [];
    for (const r of rs.slice().sort((a, b) => a[1] - b[1])) {
      const h = r[3] - r[1], last = bands[bands.length - 1];
      if (last && r[1] <= last.y1 + h * 0.5) { last.y1 = Math.max(last.y1, r[3]); last.h = Math.max(last.h, h); last.rs.push(r); }
      else bands.push({ y0: r[1], y1: r[3], h, rs: [r] });
    }
    return bands.slice(0, 2);
  }
  async function drawStrip(box, d, p, t) {
    const key = `${d.name}|${d.file ? d.file.size : 0}|${p.n}|${p.layers.length}|${termKey(t)}`;
    let cut = STRIP.cuts.get(key);
    if (!cut) {
      if (p.layers.some(L => (L.boxes || []).some(b => b[6] === 90 || b[6] === 270))) return;    // 옆으로 누운 쪽은 미리보기로
      const bands = stripBands(locate(p, t)); if (!bands.length) return;
      const pc = await stripPage(d, p.n); if (!pc.width) return;
      const W = pc.width, H = pc.height;
      cut = bands.map(b => {
        const m = Math.max(b.h * 1.7, 0.015), y0 = Math.max(0, b.y0 - m), y1 = Math.min(1, b.y1 + m);
        const c = document.createElement('canvas'); c.className = 'strip'; c.width = W; c.height = Math.max(8, Math.round((y1 - y0) * H));
        const x = c.getContext('2d'); x.drawImage(pc, 0, Math.round(y0 * H), W, c.height, 0, 0, W, c.height);
        x.fillStyle = 'rgba(255, 214, 0, 0.35)'; x.strokeStyle = 'rgba(230, 120, 0, 0.95)'; x.lineWidth = 3;
        for (const [a, b0, z, b1] of b.rs) { const rx = a * W - 3, ry = (b0 - y0) * H - 3, rw = (z - a) * W + 6, rh = (b1 - b0) * H + 6; x.fillRect(rx, ry, rw, rh); x.strokeRect(rx, ry, rw, rh); }
        c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${p.n}쪽에서 "${t}" 을(를) 찾은 곳 그림`);
        c.title = '누르면 이 쪽 미리보기';
        return c;
      });
      STRIP.cuts.set(key, cut);
      for (const k of [...STRIP.cuts.keys()].slice(0, Math.max(0, STRIP.cuts.size - 30))) STRIP.cuts.delete(k);
    }
    if (!box.isConnected) return;
    box.classList.remove('strip-wait'); box.replaceChildren(...cut);
  }
  function stripFor(div, d, p, t) {
    const box = document.createElement('div'); box.className = 'strip-wait';
    box.onclick = () => { const b = div.querySelector('.hit-head button'); if (b) b.click(); };
    div.appendChild(box);
    const key = `${d.name}|${d.file ? d.file.size : 0}|${p.n}|${p.layers.length}|${termKey(t)}`;
    if (STRIP.cuts.has(key)) { box.classList.remove('strip-wait'); box.replaceChildren(...STRIP.cuts.get(key)); return; }   // 다시 찾을 때 깜빡이지 않게
    if (!STRIP.io) STRIP.io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { STRIP.io.unobserve(e.target); e.target.__go(); } }, { rootMargin: '400px' });
    box.__go = () => drawStrip(box, d, p, t).catch(e => console.warn('찾은 곳 그림 실패', e)).finally(() => box.classList.remove('strip-wait'));
    STRIP.io.observe(box);
  }

  // ---------- 표 행 복사: 찾은 말이 든 표의 행을 칸마다 탭으로 나눠 복사 (엑셀·한글 표에 붙이면 칸이 나뉨) ----------
  // 분석 때와 같은 해상도·전처리로 쪽을 다시 그려 표 칸을 찾고, 찾은 곳이 든 칸과 높이가 겹치는 칸을 같은 행으로 봄.
  // 칸 글자는 미리보기 '이 쪽 글자 복사'와 같은 판독 결과(위치 상자)에서 가져옴. 표가 아니면 null
  const ROWS = new Map();
  // 금액만 있는 줄 "(35,456)"의 괄호를 신경망이 1·]·j 로 읽은 것 바로잡기: "135,4561" "135,456]" → "(35,456)".
  // 닫는 괄호가 보일 때(진짜 괄호이거나, 끝의 1을 떼야 세 자리씩 끊김이 맞을 때)만 앞의 1을 여는 괄호로 봄
  function fixAmount(s) {
    const m = /^([(\[{]|1)?(\d{1,3}(?:,\d{3})+)([)\]}jJ|]|1)?$/.exec(s.replace(/\s+/g, ''));
    return m && (m[3] || (m[1] && m[1] !== '1')) ? '(' + m[2] + ')' : s;
  }
  // 쪽의 표 칸(0~1 좌표). 같은 쪽에서 여러 말을 찾을 때(찾은 행 저장) 다시 그리지 않도록 최근 12쪽 기억
  const CELLS = new Map();
  function pageCells(d, p) {
    const key = `${d.name}|${d.file ? d.file.size : 0}|${p.n}`;
    let c = CELLS.get(key);
    if (!c) {
      c = (async () => {
        const page = await d.pdf.getPage(p.n), cv = await renderToCanvas(page, CFG.dpi1 / 72, CFG.maxPx);
        if (CFG.prep) enhance(cv, CFG.dpi1);
        let g = cv, a = 0;
        if (!linesAreVertical(cv)) { const r = deskew(cv); if (r.a) { cv.width = cv.height = 0; g = r.c; a = r.a; } }    // 분석 때처럼 기울기를 바로잡고 칸을 찾음
        const seg = segment(g, CFG.dpi1), W = g.width, H = g.height; g.width = g.height = 0;
        const cells = seg ? seg.cells.map(c => ({ x0: c.x0 / W, y0: c.y0 / H, x1: c.x1 / W, y1: c.y1 / H })) : [];
        cells.fwd = (x, y) => skewFwd(a, W, H, x, y);     // 글줄 상자(원래 쪽 좌표) → 칸 좌표
        return cells;
      })();
      c.catch(() => CELLS.delete(key));
      CELLS.set(key, c);
      for (const k of [...CELLS.keys()].slice(0, Math.max(0, CELLS.size - 12))) CELLS.delete(k);
    }
    return c;
  }
  // 찾은 곳이 든 한 줄(표가 아닐 때 행 대신)
  const lineAt = (L, s, e) => { const a = L.text.lastIndexOf('\n', s - 1) + 1, z = L.text.indexOf('\n', e); return L.text.slice(a, z < 0 ? undefined : z).replace(/\s+/g, ' ').trim(); };
  async function tableRows(d, p, t) {
    const key = `${d.name}|${d.file ? d.file.size : 0}|${p.n}|${p.layers.length}|${termKey(t)}`;
    if (ROWS.has(key)) return ROWS.get(key);
    const L = p.layers.find(L => L.boxes && L.boxes.length), rs = locate(p, t);
    let out = null;
    if (d.pdf && L && rs.length && !p.layers.some(x => (x.boxes || []).some(b => b[6]))) {
      const cells = await pageCells(d, p);
      const inside = (c, x0, y0) => { const [x, y] = cells.fwd ? cells.fwd(x0, y0) : [x0, y0]; return x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1; };
      // 글줄 글자: 숫자가 든 줄은 신경망 판독(쉼표·자릿수가 더 정확), 한글만인 줄은 같은 자리의 1차 판독(한글이 더 정확)을 쓰되 한글 사이 띄어쓰기는 지움
      const T = p.layers.find(x => x !== L && x.boxes && x.boxes.length), MODE = Q.get('rowsrc') || 'mix';
      const lineText = ([s, e, x0, y0, x1, y1], c) => {
        const nt = L.text.slice(s, e).replace(/\s+/g, ' ').trim();
        if (/\d/.test(nt)) return MODE === 'nn' ? nt : fixAmount(nt);
        if (MODE === 'nn' || !T) return nt;
        const tt = T.boxes.filter(([, , a0, b0, a1, b1]) => inside(c, (a0 + a1) / 2, (b0 + b1) / 2) && Math.min(y1, b1) - Math.max(y0, b0) > 0.5 * Math.min(y1 - y0, b1 - b0) && Math.min(x1, a1) - Math.max(x0, a0) > 0)
          .sort((u, v) => u[2] - v[2]).map(([a, z]) => T.text.slice(a, z)).join(' ').replace(/\s+/g, ' ').replace(/([가-힣]) (?=[가-힣])/g, '$1').trim();
        return tt && !/\d/.test(tt) ? tt : nt;
      };
      const rows = [], seen = new Set();
      for (const [a, b, z, e] of rs) {
        const h = cells.find(c => inside(c, (a + z) / 2, (b + e) / 2)); if (!h || seen.has(h)) continue;
        const row = cells.filter(c => Math.min(c.y1, h.y1) - Math.max(c.y0, h.y0) > 0.5 * Math.min(c.y1 - c.y0, h.y1 - h.y0)).sort((u, v) => u.x0 - v.x0);
        for (const c of row) if (c === h || (c.y0 >= h.y0 - 0.002 && c.y1 <= h.y1 + 0.002)) seen.add(c);
        const texts = row.map(c => L.boxes.filter(([, , x0, y0, x1, y1]) => inside(c, (x0 + x1) / 2, (y0 + y1) / 2))
          .sort((u, v) => (u[3] + u[5]) - (v[3] + v[5]) || u[2] - v[2]).map(b => lineText(b, c)).filter(Boolean).join(' ')
          .split(' ').filter(w => MODE === 'nn' || !/^['‘’`"：:;|ㅣ.,、。·-]+$/.test(w)).join(' '));   // 따로 떨어진 잡티 기호 낱말은 뺌
        if (texts.filter(Boolean).length >= 2) rows.push(texts);
      }
      if (rows.length) out = rows;
    }
    ROWS.set(key, out);
    for (const k of [...ROWS.keys()].slice(0, Math.max(0, ROWS.size - 50))) ROWS.delete(k);
    return out;
  }
  window.__tableRows = async (i, n, t) => tableRows(docs[i], docs[i].pages[n - 1], t);   // 점검용
  window.__dates = datesOf;   // 점검용
  window.__rough = (q, s) => { const L = { text: s, out: '', map: [] }, p = { layers: [L] }, v = roundSpans(p, L, q), { full, cells } = layerMoney(p, L); return full.concat(cells).filter(x => v.some(y => y[0] === x.s)).map(x => x.v).join(' '); };   // 점검용
  window.__money = s => moneyOf(s).concat(cellMoney(s, unitsOf(s)).filter(c => !moneyOf(s).some(f => f.s < c.e && f.e > c.s))).map(x => x.v);   // 점검용
  window.__locate = (i, n, t) => locate(docs[i].pages[n - 1], t);   // 점검용: 찾은 곳 상자(0~1)
  async function copyRow(btn, d, p, t, L, spans) {
    btn.disabled = true; btn.textContent = '표 읽는 중…';
    let rows = null;
    try { rows = await tableRows(d, p, t); } catch (e) { console.warn('표 행 찾기 실패', e); }
    btn.disabled = false;
    if (rows) { lastClip = rows.map(r => r.join('\t')).join('\n'); btn.title = '복사한 행: ' + rows.map(r => r.join(' | ')).join(' / '); }
    else lastClip = lineAt(L, spans[0][0], spans[0][1]);
    await copyText(lastClip, btn, '행 복사');
    if (!rows) btn.textContent = '표가 아니라 찾은 줄만 복사했습니다';
    const st = btn.closest('.hit') && btn.closest('.hit').querySelector('.row-note');
    if (st) st.textContent = rows ? `복사한 행(${rows.length}): ` + rows.map(r => r.join(' │ ')).join(' / ') : '';
  }

  // 쪽 안에서 검색어 위치 찾기: 위치 정보가 있는 판독 결과에서 정확히 → 비슷하게 순서로 찾고, 글줄 상자 안에서 글자 비율로 범위를 좁힘
  function locate(p, raw) {
    const q = normalize(raw).out, qj = normalize(raw, true).out; if (!q) return [];
    const rects = (L, spans) => {
      const out = [];
      for (const [s, e] of spans) for (const [bs, be, x0, y0, x1, y1, rot] of L.boxes) {
        if (e <= bs || s >= be) continue;
        const len = Math.max(1, be - bs), f0 = Math.max(0, (s - bs) / len), f1 = Math.min(1, (e - bs) / len);
        const vert = rot === 90 || rot === 270, flip = rot === 180;
        if (!vert) { const w = x1 - x0, a = flip ? x1 - f1 * w : x0 + f0 * w, b = flip ? x1 - f0 * w : x0 + f1 * w; out.push([a, y0, b, y1]); }
        else { const h = y1 - y0, a = rot === 270 ? y0 + f0 * h : y1 - f1 * h, b = rot === 270 ? y0 + f1 * h : y1 - f0 * h; out.push([x0, a, x1, b]); }
      }
      return out;
    };
    const withBoxes = p.layers.filter(L => L.boxes && L.boxes.length);
    for (const L of withBoxes) {
      const spans = exactSpans(p, L, raw);
      if (spans.length) return rects(L, spans);
    }
    for (const L of withBoxes) { const spans = roundSpans(p, L, raw); if (spans.length) return rects(L, spans); }
    const k = Math.max(1, tolerance(qj.length));
    for (const L of withBoxes) {
      if (!L.j) L.j = normalize(L.text, true);
      const spans = dropJunk(p, L, fuzzyFind(L.j.out, qj, k).map(h => [L.j.map[h.s], L.j.map[h.e - 1] + 1]));
      if (spans.length) return rects(L, spans);
    }
    for (const L of withBoxes) { const spans = nearSpans(p, L, raw); if (spans.length) return rects(L, spans); }
    return [];
  }

  // 미리보기 아래 인식된 글자: 찾은 말을 형광펜으로 칠해 보여 줌. 칠한 곳 수를 돌려줌
  function pvTextShow(p, terms) {
    const box = $('pvText'); box.textContent = ''; if (!p) return 0;
    let count = 0;
    p.layers.forEach((L, li) => {
      if (li) box.append('\n──────── 2차 판독 ────────\n');
      let spans = [];
      for (const t of terms) {
        const q = normalize(t).out; if (!q) continue;
        let got = exactSpans(p, L, t);
        if (!got.length) got = roundSpans(p, L, t);
        if (!got.length && $('fuzzy').checked) {
          const qj = normalize(t, true).out, k = tolerance(qj.length);
          if (k > 0) { if (!L.j) L.j = normalize(L.text, true); got = fuzzyFind(L.j.out, qj, k).map(h => [L.j.map[h.s], L.j.map[h.e - 1] + 1]); }
          if (!got.length) got = nearSpans(p, L, t);
        }
        spans = spans.concat(dropJunk(p, L, got));
      }
      spans.sort((a, b) => a[0] - b[0]);
      let at = 0;
      for (const [s, e] of spans) {
        if (s < at) continue;               // 겹치면 앞의 것만
        box.append(L.text.slice(at, s));
        const m = document.createElement('mark'); m.textContent = L.text.slice(s, e); box.append(m); at = e; count++;
      }
      box.append(L.text.slice(at));
    });
    requestAnimationFrame(pvTextScroll);
    return count;
  }
  function pvTextScroll() {     // 글자 보기를 열면 처음 찾은 곳이 보이게
    const box = $('pvText'), first = box.querySelector('mark');
    if (first && box.clientHeight) box.scrollTop = Math.max(0, first.offsetTop - 40);
  }
  async function copyText(text, btn, label) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    btn.textContent = '복사했습니다'; setTimeout(() => { btn.textContent = label; }, 1500);
  }
  window.__lastClip = () => lastClip;   // 점검용
  let lastClip = '';

  let pvSeq = 0, pvCur = null;
  // idx: 검색 결과 목록에서의 차례. 'keep' 이면 결과 위치는 그대로 두고 쪽만 넘김
  async function preview(d, n, raw, idx) {
    if (n < 1 || n > d.total) return;
    const my = ++pvSeq, pages = d.pages; if (idx !== 'keep') navI = idx === undefined ? -1 : idx; pvCur = { d, n, raw };
    $('pvPgPrev').disabled = n <= 1; $('pvPgNext').disabled = n >= d.total;
    const lab = labelOf(d, n);
    $('pvTitle').textContent = (docs.length > 1 ? d.name + ' · ' : '') + `${n}쪽 / 전체 ${d.total}쪽` + (lab ? ` (문서 쪽 번호 ${lab})` : '') + (imgOf(d, n) ? ` · ${imgOf(d, n)}` : '');
    $('pvPrev').disabled = navI <= 0; $('pvNext').disabled = navI < 0 || navI >= nav.length - 1;
    $('pvPos').textContent = navI >= 0 ? `결과 ${navI + 1}/${nav.length}` : '';
    const onHit = navI >= 0 && nav[navI] && nav[navI].d === d && nav[navI].n === n;
    if (navI >= 0 && !onHit) $('pvPos').textContent = `(결과 ${navI + 1}/${nav.length} 근처)`;
    const tn = pvTextShow(pages[n - 1], raw ? [raw].concat(curTerms.filter(t => t !== raw)) : curTerms);
    $('pvTextSum').textContent = '이 페이지에서 인식된 글자 보기' + (tn ? ` (찾은 말 ${tn}곳 표시)` : '');
    $('pvCopy').disabled = !pages[n - 1]; $('pvCopy').textContent = '이 쪽 글자 복사';
    const dlg = $('dlg'); if (!dlg.open) dlg.showModal();
    $('pvNote').textContent = ''; $('pvSave').disabled = !canSave(d); $('pvSave').title = d.prot ? protMsg : '이 쪽만 새 PDF로 저장';
    const det = $('pvText').closest('details');
    if (!d.pdf) {           // 이전에 분석한 결과만 있음: 그림 없이 인식된 글자만
      const pv = $('pv'); pv.width = pv.height = 0; det.open = true;
      $('pvNote').textContent = '원본 PDF 없이 저장된 결과만 있어 그림은 볼 수 없습니다. 아래 인식된 글자를 보세요. 이 파일을 다시 넣으면 그림과 위치 표시가 나옵니다.';
      return;
    }
    det.open = false;
    const page = await d.pdf.getPage(n);
    const c = await renderToCanvas(page, 2.2, 2400);
    if (my !== pvSeq) { c.width = c.height = 0; return; }      // 그사이 다른 결과로 넘김
    const pv = $('pv'); pv.width = c.width; pv.height = c.height; applyZoom(); pv.setAttribute('aria-label', `${d.name} ${n}쪽 그림`);
    const ctx = pv.getContext('2d'); ctx.drawImage(c, 0, 0); c.width = c.height = 0;
    // 찾은 말이 여럿이면 말마다 다른 색 (누른 말을 맨 앞에)
    const ts = raw ? [raw].concat(curTerms.filter(t => t !== raw)) : [];
    const COLORS = [['255,214,0', '230,120,0', '노란'], ['80,160,255', '20,90,200', '파란'], ['90,200,120', '20,130,60', '초록'], ['255,120,190', '200,30,120', '분홍'], ['180,140,255', '110,60,200', '보라']];
    const marks = ts.map((t, i) => ({ t, c: COLORS[i % COLORS.length], rs: pages[n - 1] ? locate(pages[n - 1], t) : [] }));
    const rs = marks[0] ? marks[0].rs : [];
    if (marks.some(m => m.rs.length)) {
      const W = pv.width, H = pv.height, pad = 4;
      for (const m of marks.slice().reverse()) {
        ctx.save(); ctx.fillStyle = `rgba(${m.c[0]}, 0.35)`; ctx.strokeStyle = `rgba(${m.c[1]}, 0.95)`; ctx.lineWidth = 3;
        for (const [x0, y0, x1, y1] of m.rs) { const x = x0 * W - pad, y = y0 * H - pad, w = (x1 - x0) * W + 2 * pad, h = (y1 - y0) * H + 2 * pad; ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); }
        ctx.restore();
      }
      const shown = marks.filter(m => m.rs.length);
      $('pvNote').innerHTML = shown.map(m => `<span class="swatch" style="background:rgba(${m.c[0]},.5);border-color:rgb(${m.c[1]})"></span>${m.c[2]} 상자: "${esc(m.t)}" ${m.rs.length}곳`).join(' · ') +
        ' <span class="muted">(글자 인식 결과 기준이라 조금 어긋날 수 있습니다)</span>';
      const top = Math.min(...(rs.length ? rs : shown[0].rs).map(r => r[1]));
      requestAnimationFrame(() => { const y = pv.offsetTop + top * pv.clientHeight - dlg.clientHeight / 3; dlg.scrollTop = Math.max(0, y); });
    } else if (raw && pages[n - 1] && findIn(d, raw, 0).concat(findIn(d, raw)).some(f => f.p.n === n)) $('pvNote').textContent = '이 쪽에서 정확한 위치는 표시하지 못했습니다. 쪽 전체에서 찾아보세요.';
    else if (raw) $('pvNote').textContent = `이 쪽에는 "${raw}" 이(가) 없습니다.`;
    if (!marks.some(m => m.rs.length)) dlg.scrollTop = 0;
  }
  // 확대: 1 = 창 너비에 맞춤
  let zoom = 1;
  function applyZoom() {
    const pv = $('pv');
    if (zoom === 1) { pv.style.maxWidth = '100%'; pv.style.width = ''; } else { pv.style.maxWidth = 'none'; pv.style.width = (zoom * 100) + '%'; }
    $('pvZoom').textContent = zoom === 1 ? '맞춤' : Math.round(zoom * 100) + '%';
  }
  const setZoom = z => { zoom = Math.max(1, Math.min(3, Math.round(z * 4) / 4)); applyZoom(); };

  window.__pages = () => pages.map(p => p ? p.layers.map(L => L.text).join('\n=== 2차 ===\n') : '');   // 점검용
  // 폴더째 넣기: 파일마다 폴더 안 경로(rel)를 붙여 받음. 하위 폴더까지, 경로 순(숫자는 크기 순)으로 분석
  const relOf = f => f.__rel || f.webkitRelativePath || '';
  const dirOf = f => relOf(f).split('/').slice(0, -1).join('/');
  const byPath = new Intl.Collator('ko', { numeric: true }).compare;
  // 그림 파일 묶음을 PDF 한 개처럼 다루는 파일. 실제 PDF 는 처음 읽을 때 만들고(기억해 둠), 그때 쪽마다의 파일 이름(imgs)과 못 읽은 파일(bad)이 채워짐
  function imageFile(fs, dir) {
    const base = dir ? dir.split('/').pop() : fs[0].name.replace(FILE_EXT, '');
    const f = { name: fs.length === 1 ? fs[0].name : dir ? `${base} (그림 ${fs.length}개)` : `${base} 외 그림 ${fs.length - 1}개`, size: fs.reduce((s, x) => s + x.size, 0),
      lastModified: Math.max(...fs.map(x => x.lastModified || 0)), sig: fs.map(x => x.name + '|' + x.size).join('\n'), __rel: dir ? dir + '/' + fs[0].name : '' };
    let made = null;
    const make = async () => { await pdfLibs(); const r = await makeImgPdf({ PDFLib, fflate, pdfjsLib }).build(fs);
      if (!r.bytes) throw new Error('읽을 수 없는 그림 파일입니다: ' + r.bad.slice(0, 3).join(', ')); f.imgs = r.names; f.bad = r.bad; return new Blob([r.bytes]); };
    f.arrayBuffer = async () => { made = made || make(); try { return await (await made).arrayBuffer(); } catch (e) { made = null; throw e; } };
    return f;
  }
  // 그림은 같은 폴더(폴더 없이 고른 것은 함께 고른 것)끼리 이름 순서대로 한 문서로. 여러 쪽짜리 TIFF 는 그대로 한 문서
  async function groupImages(files) {
    const by = new Map(), out = [];
    for (const f of files.filter(f => IMG_EXT.test(f.name)).sort((a, b) => byPath(relOf(a) || a.name, relOf(b) || b.name))) {
      const dir = dirOf(f);
      if (/\.tiff?$/i.test(f.name) && await tiffPages(f) > 1) out.push(imageFile([f], dir));
      else by.has(dir) ? by.get(dir).push(f) : by.set(dir, [f]);
    }
    for (const [dir, fs] of by) out.push(imageFile(fs, dir));
    return out;
  }
  async function pick(files, fromDir) {
    files = [...(files || [])].filter(Boolean);
    const isPdf = f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
    let ok = files.filter(isPdf); const nPdf = ok.length, nImg = files.filter(f => IMG_EXT.test(f.name)).length;
    if (nImg) ok = ok.concat(await groupImages(files));
    if (!ok.length) { if (files.length || fromDir) setStatus(fromDir ? '폴더 안에 PDF 파일이 없습니다(그림 JPG·PNG·TIFF 도 없음).' : 'PDF와 그림 파일(JPG·PNG·TIFF)만 사용할 수 있습니다.', 'err'); return; }
    if (ok.some(relOf)) ok = ok.slice().sort((a, b) => byPath(relOf(a) || a.name, relOf(b) || b.name));
    let added = 0;
    for (const f of ok) {
      const dir = dirOf(f);
      const old = docs.find(d => d.state === 'stop' && d.file && d.name === f.name && d.file.size === f.size && d.file.sig === f.sig && (d.dir || '') === dir);
      if (old) { resume([old]); continue; }          // 중지한 파일을 다시 넣으면 이어서 분석
      if (docs.some(d => d.file && d.name === f.name && d.file.size === f.size && d.file.sig === f.sig && (d.dir || '') === dir && d.state !== 'err')) continue;   // 이미 목록에 있는 파일
      docs.push({ file: f, name: f.name, dir, pages: [], total: 0, state: 'wait', note: '' }); queue.push(f); added++;
    }
    const skip = files.length - nPdf - nImg, put = [nPdf || !nImg ? `PDF ${nPdf}개` : '', nImg ? `그림 ${nImg}개` : ''].filter(Boolean).join('·');
    pickNote = fromDir || skip || nImg > 1 ? `${fromDir ? '폴더에서 ' : ''}${put} 넣음${added < ok.length ? `(새 ${nImg ? '문서' : '파일'} ${added}개)` : ''}` + (skip ? ` · ${nImg ? 'PDF·그림' : 'PDF'} 아닌 파일 ${skip}개 건너뜀` : '') : '';
    renderDocs(); runNext(); findLocked(docs.filter(d => d.state === 'wait'));
  }
  // 끌어다 놓은 것 중 폴더는 안쪽(하위 폴더 포함) 파일을 모두 꺼냄
  async function dropped(g) {
    const ents = g.ents || [];
    if (!ents.some(e => e && e.isDirectory)) return pick(g.files, g.dir);
    const out = [], fileOf = e => new Promise((ok, no) => e.file(ok, no));
    const readAll = r => new Promise((ok, no) => { const all = []; const step = () => r.readEntries(b => b.length ? (all.push(...b), step()) : ok(all), no); step(); });
    async function walk(e, path) {
      if (!e) return;
      if (e.isFile) { try { const f = await fileOf(e); f.__rel = path + f.name; out.push(f); } catch (_) {} return; }
      if (e.isDirectory) for (const c of await readAll(e.createReader())) await walk(c, path + e.name + '/');
    }
    setStatus('폴더 안 파일을 찾는 중…');
    try { for (const e of ents) await walk(e, ''); } catch (e) { console.error(e); }
    pick(out, true);
  }

  // ---------- 그래픽카드 ----------
  // 페이지를 열면 바로 준비하고 속도를 재어 둠. 한 번 준비되면 다음 파일에도 계속 씀
  function gpuShow() {
    gpuEl.textContent = `이 컴퓨터: 코어 ${cores}개, 동시 작업 ${CFG.workers}개 · 그래픽카드: ` + ({ idle: '확인 전', loading: '준비 중… (처음 한 번 수십 초 걸릴 수 있음)',
      ready: `사용함 — ${GPU.name || '이름 모름'}, 글줄 읽기가 CPU 한 코어보다 약 ${GPU.speed}배 빠름`, off: `안 씀 — ${GPU.why}` })[GPU.state];
  }
  function gpuStart() {
    if (GPU.p) return GPU.p;
    if (GPU.state === 'off' || !NN.ok) return Promise.resolve(null);
    GPU.state = 'loading'; gpuShow(); let late = false;
    const wp = nnWorker('webgpu');
    const timeout = new Promise((_, no) => setTimeout(() => { late = true; no(new Error('준비 시간 초과(2분)')); }, 120000));
    wp.then(w => { if (late) w.terminate(); }, () => {});
    GPU.p = Promise.race([wp, timeout]).then(w => {
      const x = 0.26 / w.msPerCol;      // 0.26: 4코어 시험 컴퓨터에서 CPU 한 코어의 글줄 너비 1픽셀당 시간(ms)
      if (CFG.gpu !== 'force' && x < 1.25) { w.terminate(); throw new Error(`CPU 한 코어보다 빠르지 않음(${x.toFixed(1)}배${w.name ? ', ' + w.name : ''})`); }
      w.keep = true; GPU.w = w; GPU.name = w.name; GPU.speed = x >= 10 ? Math.round(x) : x.toFixed(1); GPU.state = 'ready'; gpuShow(); return w;
    }).catch(e => { GPU.state = 'off'; GPU.why = String(e && e.message || e); gpuShow(); return null; });
    return GPU.p;
  }

  // 파일을 고르기 전에 엔진을 미리 준비해 두어 분석 시작이 빨라지게 함
  function prewarm() {
    if (running || pool.some(Boolean) || !CFG.warm) return;
    poolLang = 'kor';
    pool = Array.from({ length: CFG.workers }, (_, i) => { const p = makeWorker('kor'); p.catch(() => { if (pool[i] === p) pool[i] = null; }); return p; });
    if (NN.ok) nnRes().catch(() => {});
    if (NN.ok && CFG.warm && $('fine').checked) gpuStart();
  }

  drop.onclick = () => fileInput.click();
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } };
  fileInput.onchange = () => { pick(fileInput.files); fileInput.value = ''; };
  $('pickDir').onclick = () => $('dirIn').click();
  $('dirIn').onchange = () => { pick($('dirIn').files, true); $('dirIn').value = ''; };
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  onDrop = g => { dropped(g); };
  function stopRun() {
    runId++; if (NN.cancel) NN.cancel(); running = false; $('stop').classList.add('hidden');
    if (curDoc) { curDoc.state = 'stop'; curDoc.note = `${pages.filter(Boolean).length}/${total}쪽까지`;
      const d = curDoc, w = d.saveProg && d.saveProg(); d.saveProg = null;
      if (w) w.then(() => { if (d.state === 'stop') { d.key = d.progKey; refreshSaved(); } }); }
  }
  $('stop').onclick = () => {      // 지금 파일과 대기 중인 파일 모두 멈춤
    stopRun();
    for (const f of queue.splice(0)) { const d = docs.find(x => x.file === f); if (d) { d.state = 'stop'; d.note = '시작 전'; } }
    setStatus(`중지됨: ${pages.filter(Boolean).length}/${total}쪽까지 분석했습니다.`); renderDocs(); search();
  };
  $('force').onchange = $('fine').onchange = () => {    // 설정이 바뀌면 목록의 파일을 모두 다시 분석
    if (!docs.length) return;
    if (running) stopRun();
    queue.splice(0); for (const d of docs.filter(x => x.file && x.state !== 'lock')) { d.state = 'wait'; d.note = ''; d.redo = d.before = null; queue.push(d.file); }
    renderDocs(); runNext();
  };
  $('range').onchange = () => {    // 분석할 쪽을 바꾸면 목록의 파일을 그 범위로 다시 분석(끝까지 분석한 쪽은 다시 읽지 않음)
    const str = $('range').value.trim(), bad = str ? parseRanges(str, Infinity).bad : [];
    $('range').setAttribute('aria-invalid', bad.length ? 'true' : 'false');
    if (bad.length) { setStatus(`분석할 쪽을 알아볼 수 없습니다: ${bad.join(', ')} (예: 30-60, 75)`, 'err'); return; }
    // 끝난 파일 중 적은 쪽을 이미 다 읽은 것은 할 일이 없으므로 그대로 둠(목록을 다시 그리면 바로 누른 '다시 분석' 단추의 클릭이 사라짐)
    const enough = d => d.state === 'done' && d.total && (rangePages(d.total) || Array.from({ length: d.total }, (_, i) => i + 1)).every(n => d.pages[n - 1] && d.pages[n - 1].fin);
    const redo = docs.filter(x => x.file && x.state !== 'lock' && !enough(x));
    if (!redo.length) return;
    if (running) stopRun();
    queue.splice(0); for (const d of redo) { d.state = 'wait'; d.note = ''; queue.push(d.file); }
    renderDocs(); runNext();
  };
  $('clearCache').onclick = async () => { await cacheClear(); $('clearCache').textContent = '저장된 결과를 지웠습니다'; for (const d of docs.filter(x => x.saved)) docs.splice(docs.indexOf(d), 1); refreshSaved(); search(); };
  refreshSaved();
  $('go').onclick = () => { search(); remember(); };
  // 설정과 최근 검색어를 이 브라우저에 기억(없거나 막혀 있으면 그냥 넘어감)
  const store = { get: k => { try { return JSON.parse(localStorage.getItem('ppf.' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('ppf.' + k, JSON.stringify(v)); } catch (e) {} } };
  for (const id of ['fine', 'fuzzy', 'force', 'fImg']) { const v = store.get(id); if (typeof v === 'boolean') $(id).checked = v; $(id).addEventListener('change', () => store.set(id, $(id).checked)); }
  const dl = document.createElement('datalist'); dl.id = 'recentQ'; document.body.appendChild(dl); qEl.setAttribute('list', 'recentQ');
  const showRecent = () => { dl.innerHTML = ''; for (const r of store.get('recent') || []) { const o = document.createElement('option'); o.value = r; dl.appendChild(o); } };
  function remember() {
    const v = qEl.value.trim(); if (!v || !summaryEl.textContent || /찾지 못했습니다/.test(summaryEl.textContent)) return;
    store.set('recent', [v].concat((store.get('recent') || []).filter(x => x !== v)).slice(0, 10)); showRecent();
  }
  showRecent();
  $('fuzzy').onchange = search;
  $('fFile').onchange = $('fSort').onchange = search;
  $('fImg').onchange = search;
  let typing = null;
  qEl.oninput = () => { clearTimeout(typing); typing = setTimeout(search, 150); };
  qEl.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(typing); search(); remember(); } };
  qEl.addEventListener('change', remember);
  // 엑셀 열·여러 줄 목록을 붙여 넣으면 줄·칸마다 따로 찾도록 쉼표로 이어 줌
  // (브라우저는 줄바꿈을 빈칸으로 바꿔 한 덩어리 말이 되므로, 그대로 두면 아무것도 못 찾음). 같은 말은 한 번만
  const listOf = s => [...new Set(s.split(/[\r\n\t]+/).map(x => x.trim()).filter(Boolean))].join(', ');
  qEl.addEventListener('paste', e => {
    const s = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!s || !/[\r\n\t]/.test(s.trim())) return;      // 한 줄(엑셀 칸 하나의 끝 줄바꿈 포함)은 그대로
    e.preventDefault();
    const v = qEl.value, a = qEl.selectionStart ?? v.length, z = qEl.selectionEnd ?? v.length;
    let ins = listOf(s);
    if (v.slice(0, a).trim() && !/[,，]\s*$/.test(v.slice(0, a))) ins = ', ' + ins;
    if (v.slice(z).trim() && !/^\s*[,，]/.test(v.slice(z))) ins += ', ';
    qEl.setRangeText(ins, a, z, 'end');
    qEl.dispatchEvent(new Event('input'));
  });
  // '/' 를 누르면 검색창으로
  document.addEventListener('keydown', e => { if (e.key === '/' && document.activeElement === document.body && !$('dlg').open && !$('saveDlg').open) { e.preventDefault(); qEl.focus(); qEl.select(); } });
  $('pvClose').onclick = () => $('dlg').close();
  const go = k => { const x = nav[navI + k]; if (x) preview(x.d, x.n, x.t, navI + k); };
  $('pvPrev').onclick = () => go(-1); $('pvNext').onclick = () => go(1);
  $('pvSave').onclick = () => { if (pvCur) { $('dlg').close(); openSave(pvCur.d, String(pvCur.n)); } };
  $('saveRes').onclick = () => openSave(null);
  // 엑셀에서 바로 열리는 CSV (한글이 깨지지 않게 BOM)
  const saveCsv = (rows, name) => {
    const cell = v => { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const q = qEl.value.trim().replace(/[\\/:*?"<>|]/g, '').slice(0, 30);
    download(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${name} - ${q}.csv`);
  };
  $('csvRes').onclick = () => saveCsv([['찾은 말', '파일', '쪽', '문서 쪽 번호', '일치', '건수', '찾은 부분']].concat(lastRows), '찾기 결과');
  // 여러 낱말: 말마다 한 줄(찾은 쪽 목록) — 목록 대조용
  $('tblRes').onclick = () => saveCsv([['찾은 말', '결과', '찾은 쪽', '문서 쪽 번호', '비슷한 표현 쪽', '쪽 수', '건수']].concat(lastTable), '말별 찾은 쪽');
  // 찾은 행 저장: 결과마다 찾은 말이 든 표 행을 칸마다 나눠 한 CSV로(표가 아니면 찾은 줄). 목록으로 찾으면 금액까지 한 번에 대조
  $('rowsRes').onclick = async () => {
    const btn = $('rowsRes'), hits = lastHits.slice(), out = []; let maxC = 1;
    btn.disabled = true;
    try {
      for (let i = 0; i < hits.length; i++) {
        const { t, d, f } = hits[i];
        if (!d) { out.push([t, '', '', '', '없음']); continue; }
        btn.textContent = `행 읽는 중 ${i + 1}/${hits.length}…`;
        const pre = [t, fileOf(d, f.p.n), f.p.n, labelOf(d, f.p.n), howOf(f)];
        let rows = null;
        try { rows = d.pdf ? await tableRows(d, f.p, t) : null; } catch (e) { console.warn('표 행 찾기 실패', e); }
        if (!rows) rows = [...new Set(f.spans.map(([s, e]) => lineAt(f.L, s, e)))].map(x => [x]);
        for (const r of rows) { out.push(pre.concat(r)); maxC = Math.max(maxC, r.length); }
      }
      saveCsv([['찾은 말', '파일', '쪽', '문서 쪽 번호', '일치'].concat(Array.from({ length: maxC }, (_, i) => `칸${i + 1}`))].concat(out), '찾은 행');
    } finally { btn.disabled = false; btn.textContent = '찾은 행 저장'; }
  };
  $('svPages').oninput = svCheck; $('svFile').onchange = svCheck; $('svSplit').onchange = $('svOne').onchange = svCheck;
  $('svGo').onclick = savePages; $('svClose').onclick = () => $('saveDlg').close();
  $('svPages').onkeydown = e => { if (e.key === 'Enter' && !$('svGo').disabled) savePages(); };
  const page = k => { if (pvCur) preview(pvCur.d, pvCur.n + k, pvCur.raw, 'keep'); };
  $('pvPgPrev').onclick = () => page(-1); $('pvPgNext').onclick = () => page(1);
  $('pvZoomIn').onclick = () => setZoom(zoom + 0.5); $('pvZoomOut').onclick = () => setZoom(zoom - 0.5); $('pvZoom').onclick = () => setZoom(1);
  // ←/→ 결과, PageUp/PageDown 쪽, +/− 확대, 0 맞춤
  // 버튼이 비활성화되면 초점이 창 밖으로 빠지므로, 미리보기 창이 열려 있으면 어디서 누르든 받음
  document.addEventListener('keydown', e => {
    if (!$('dlg').open || /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName)) return;
    const k = { ArrowLeft: () => go(-1), ArrowRight: () => go(1), PageUp: () => page(-1), PageDown: () => page(1), '+': () => setZoom(zoom + 0.5), '=': () => setZoom(zoom + 0.5), '-': () => setZoom(zoom - 0.5), '0': () => setZoom(1) }[e.key];
    if (k && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); k(); }
  });
  $('pvText').closest('details').addEventListener('toggle', pvTextScroll);
  $('copyRes').onclick = () => copyText(lastCopy, $('copyRes'), '결과 복사');
  // 이 쪽 글자 복사: "글자 저장"과 같은 글(1차 판독 결과)을 쪽 하나만
  $('pvCopy').onclick = () => { const p = pvCur && pvCur.d.pages[pvCur.n - 1]; if (p) copyText(lastClip = p.layers[0].text.trim(), $('pvCopy'), '이 쪽 글자 복사'); };
  if (early) { dropped(early); early = null; }
  gpuShow();
  setTimeout(prewarm, 0);              // 화면 동작을 다 연결한 뒤에 준비 시작
})();
