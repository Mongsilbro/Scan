// 그림 처리 함수들: 화면 쪽(메인 스레드)과 준비 작업자(prepworker.js)가 똑같이 씀
// mk(): 빈 캔버스 (화면 쪽은 <canvas>, 작업자는 OffscreenCanvas). hooks.line: 시험용 글줄 저장
function makeImgProc(CFG, mk, hooks = {}) {
  // 흑백 변환 + 배경(종이색)을 흰색으로, 글자를 검게 늘려 대비를 높임
  function enhance(canvas, dpi) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height), d = im.data;
    const hist = new Uint32Array(256); const n = d.length / 4;
    if (CFG.stamp) unstamp(d, canvas.width, canvas.height, (dpi || 200) / 200);
    for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = g; hist[g]++; }
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.005) { lo = v; break; } }
    acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.5) { hi = v; break; } }
    hi = Math.max(lo + 1, hi - 6);
    // 대비가 거의 없는 쪽(빈 쪽, 어두운 바탕)과 종이가 이미 흰 쪽(배경 밝기 CFG.white 이상)은 흑백 변환만.
    // 흰 종이에 흐리고 얇은 글씨를 늘리면 획 가장자리·잡티까지 진해져 오히려 덜 읽힘(시험: 68→71/84, 잡티 섞인 것 45→74/84)
    const ok = hi - lo >= 50 && !(CFG.white && hi >= CFG.white);
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = ok ? (v - lo) * 255 / (hi - lo) : v;
    for (let i = 0; i < d.length; i += 4) { const g = lut[d[i]]; d[i] = d[i + 1] = d[i + 2] = g; }
    if (CFG.dots) undot(d, canvas.width, canvas.height, (dpi || 200) / 200);
    if (CFG.shade) unshade(d, canvas.width, canvas.height, (dpi || 200) / 200);
    ctx.putImageData(im, 0, 0);
  }
  // 글자를 덮은 빨강·파랑 도장(직인, 결재 도장, 접수인)의 색만 걷어냄. 도장이 없는 쪽(흑백 스캔 포함)은 아무것도 바꾸지 않음
  // 흑백으로 바꾸면 도장도 글자처럼 어두워져 이름·칸 글자와 뒤엉킴. 빨간 잉크는 빨강 채널, 파란 잉크는 파랑 채널에서 종이만큼 밝고 검은 글자만 어두움
  // 도장으로 보는 것: 이어진 색 덩어리가 약 8~53mm 이고 그 안쪽에 검은 글자가 섞인 것. 색 글씨(강조)나 글자를 덮지 않은 도장은 그대로 두고 읽음
  function unstamp(d, W, H, sc) {
    const T = 4, tw = Math.ceil(W / T), th = Math.ceil(H / T), MIN = 60 * sc / T, MAX = 420 * sc / T, DIFF = 30, BLACK = 110;
    for (const c of [0, 2]) {           // 빨강, 파랑
      const o = 2 - c, cnt = new Uint8Array(tw * th); let any = 0;
      for (let y = 0, i = 0; y < H; y++) { const r = (y >> 2) * tw; for (let x = 0; x < W; x++, i += 4) { const v = d[i + c] - DIFF; if (v > d[i + 1] && v > d[i + o]) { cnt[r + (x >> 2)]++; any++; } } }
      if (any < 400 * sc * sc) continue;
      const seen = new Uint8Array(tw * th), st = [], parts = [], fits = (w, h) => w >= MIN && h >= MIN && w <= MAX && h <= MAX && w <= h * 4 && h <= w * 4;
      for (let t0 = 0; t0 < tw * th; t0++) {
        if (cnt[t0] < 3 || seen[t0]) continue;
        let x0 = tw, x1 = 0, y0 = th, y1 = 0; const own = [t0]; seen[t0] = 1; st.push(t0);
        while (st.length) { const t = st.pop(), x = t % tw, y = (t - x) / tw; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          for (let v = Math.max(0, y - 2); v <= Math.min(th - 1, y + 2); v++) for (let u = Math.max(0, x - 2); u <= Math.min(tw - 1, x + 2); u++) { const q = v * tw + u; if (cnt[q] >= 3 && !seen[q]) { seen[q] = 1; st.push(q); own.push(q); } } }
        parts.push({ x0, y0, x1, y1, own });
      }
      // 도장 테두리와 그 안의 글자는 떨어져 있으므로, 도장만 한 덩어리의 상자 안에 절반 넘게 든 것을 하나로 합침(옆의 색 글씨는 빼기)
      const big = parts.filter(a => fits(a.x1 - a.x0 + 1, a.y1 - a.y0 + 1));
      for (const a of big) { if (a.gone) continue;
        for (let more = true; more;) { more = false; for (const b of parts) { if (b === a || b.gone) continue;
          const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1, oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1; if (ox <= 0 || oy <= 0 || ox * oy < (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1) * 0.5) continue;
          const x0 = Math.min(a.x0, b.x0), y0 = Math.min(a.y0, b.y0), x1 = Math.max(a.x1, b.x1), y1 = Math.max(a.y1, b.y1); if (!fits(x1 - x0 + 1, y1 - y0 + 1)) continue;
          Object.assign(a, { x0, y0, x1, y1, own: a.own.concat(b.own) }); b.gone = more = true; } } }
      for (const { x0, y0, x1, y1, own, gone } of big) {
        if (gone) continue;
        let fill = 0; for (const t of own) fill += cnt[t]; if (fill > (x1 - x0 + 1) * (y1 - y0 + 1) * T * T * 0.6) continue;      // 색을 가득 칠한 칸(흰 글씨가 있을 수 있음)은 그대로
        // 안쪽(가장자리 8픽셀 뺀 곳)에서 도장 색과 맞닿은 검은 점
        let black = 0; const lev = new Uint32Array(256); let ln = 0;
        for (const t of own) { const x = t % tw, y = (t - x) / tw, inner = x > x0 + 1 && x < x1 - 1 && y > y0 + 1 && y < y1 - 1;
          for (let v = y * T; v < Math.min(H, y * T + T); v++) for (let u = x * T; u < Math.min(W, x * T + T); u++) { const i = (v * W + u) * 4, a = d[i + c];
            if (a < BLACK) { if (inner && a - Math.min(d[i + 1], d[i + o]) < 60) black++; } else if (a - DIFF * 2 > d[i + 1] && a - DIFF * 2 > d[i + o]) { lev[a]++; ln++; } } }
        if (black < 25 * sc * sc || ln < 100 * sc * sc) continue;
        let ink = 0; for (let s = 0; ink < 255 && (s += lev[ink]) < ln * 0.3;) ink++;      // 도장 잉크의 그 채널 밝기(조금 어두운 쪽)
        const X0 = Math.max(1, x0 * T - 2), X1 = Math.min(W - 2, x1 * T + T + 1), Y0 = Math.max(1, y0 * T - 2), Y1 = Math.min(H - 2, y1 * T + T + 1), bw = X1 - X0 + 1;
        const ph = new Uint32Array(256); let pn = 0;       // 둘레 종이 밝기
        const m = new Uint8Array(bw * (Y1 - Y0 + 1));
        for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const i = (y * W + x) * 4, a = d[i + c]; if (a - 12 > d[i + 1] && a - 12 > d[i + o]) m[(y - Y0) * bw + x - X0] = 1; else if (a > 150) { ph[a]++; pn++; } }
        let paper = 255; if (pn > 50) { paper = 0; for (let s = 0; paper < 255 && (s += ph[paper]) < pn * 0.5;) paper++; }
        const gain = Math.max(1, paper / Math.max(BLACK, ink));
        for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const k = (y - Y0) * bw + x - X0;
          if (!(m[k] || (x > X0 && m[k - 1]) || (x < X1 && m[k + 1]) || (y > Y0 && m[k - bw]) || (y < Y1 && m[k + bw]))) continue;
          const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = Math.min(paper, d[i + c] * gain); }
      }
    }
  }
  // 네모 창(한 변 k)의 닫힘(close: 최대→최소, 창보다 가는 어두운 것을 지움) 또는 열림(최소→최대, 창보다 가는 밝은 것을 지움). a 를 그 자리에서 고침
  // 창 너비를 두 배씩 늘려 가며 이웃과 비교. 앞 단계는 오른쪽·아래로, 뒤 단계는 왼쪽·위로 봐서 자리가 밀리지 않음
  function morph(a, W, H, k, close) {
    const N = W * H;
    for (const fwd of [true, false]) {
      const max = close === fwd;
      for (let len = 1; len < k;) {
        const s = Math.min(len, k - len); len += s;
        for (const v of [false, true]) {          // 가로, 세로
          const o = v ? s * W : s, rows = v ? 1 : H, n = v ? N : W;
          for (let y = 0; y < rows; y++) { const b = y * W, e = b + n - o;
            if (fwd) { if (max) for (let i = b; i < e; i++) a[i] = Math.max(a[i], a[i + o]); else for (let i = b; i < e; i++) a[i] = Math.min(a[i], a[i + o]); }
            else if (max) for (let i = b + n - 1; i >= b + o; i--) a[i] = Math.max(a[i], a[i - o]); else for (let i = b + n - 1; i >= b + o; i--) a[i] = Math.min(a[i], a[i - o]); }
        }
      }
    }
    return a;
  }
  // 망점 음영(흑백 스캔에서 회색 바탕이 점무늬로 바뀐 칸)의 점만 지움. 작은 점이 촘촘히 모인 구역이 없는 쪽은 아무것도 바꾸지 않음
  // 그대로 두면 글자에 점이 달라붙고, 점끼리 이어져 글줄·칸 찾기가 흐트러짐. 드문 잡티는 여기서 건드리지 않음(segment 가 지움)
  function undot(d, W, H, sc) {
    const N = W * H, bin = new Uint8Array(N); for (let i = 0; i < N; i++) if (d[i * 4] < 140) bin[i] = 1;
    // 1) 작은 덩어리(위아래·좌우로만 이어진 것 — 빗금으로 닿은 점은 따로) 세기. 큰 덩어리는 몇 점만 보고 넘어감
    const T = Math.max(8, Math.round(16 * sc)), tw = Math.ceil(W / T), th = Math.ceil(H / T), cnt = new Uint16Array(tw * th);
    const maxD = Math.max(3, Math.round(5 * sc)), cap = maxD * maxD, seen = new Uint8Array(N), st = new Int32Array(N), dots = [], sizes = new Uint32Array(cap + 1);
    for (let p0 = 0; p0 < N; p0++) {
      if (!bin[p0] || seen[p0]) continue;
      let n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; st[n++] = p0; seen[p0] = 1;
      for (let i = 0; i < n; i++) { const p = st[i], x = p % W, y = (p - x) / W;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && bin[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; st[n++] = p - 1; } if (x < W - 1 && bin[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; st[n++] = p + 1; }
        if (y > 0 && bin[p - W] && !seen[p - W]) { seen[p - W] = 1; st[n++] = p - W; } if (y < H - 1 && bin[p + W] && !seen[p + W]) { seen[p + W] = 1; st[n++] = p + W; } }
      if (n > cap || x1 - x0 >= maxD || y1 - y0 >= maxD) continue;
      // 둘레보다 뚜렷이 어두운 것만 점으로 봄(회색 바탕의 스캔 잡음은 빼기)
      let lo = 255, hi = 0; for (let i = 0; i < n; i++) lo = Math.min(lo, d[st[i] * 4]);
      for (let y = Math.max(0, y0 - 1); y <= Math.min(H - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) hi = Math.max(hi, d[(y * W + x) * 4]);
      if (hi - lo < 80) continue;
      cnt[(y0 / T | 0) * tw + (x0 / T | 0)]++; dots.push(p0, n);
    }
    // 2) 망점 구역: 한 칸(약 2mm)에 점이 여럿인 칸이 3x3 으로 모인 곳. 사이의 글자 자리는 메우고 가장자리로 한 칸 넓힘
    const zone = new Uint8Array(tw * th); let hot = 0;
    for (let y = 1; y < th - 1; y++) for (let x = 1; x < tw - 1; x++) { let k = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (cnt[(y + v) * tw + x + u] >= 4) k++;
      if (k >= 6) { hot++; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) zone[(y + v) * tw + x + u] = 1; } }
    if (hot < 4) return;
    morph(zone, tw, th, 3, true);
    const wide = zone.slice(); for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) if (zone[y * tw + x]) for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (y + v >= 0 && y + v < th && x + u >= 0 && x + u < tw) wide[(y + v) * tw + x + u] = 1;
    const inZ = p => { const x = p % W; return wide[((p - x) / W / T | 0) * tw + (x / T | 0)]; };
    const org = bin.slice();
    // 3) 점 지우기: 구역 안 작은 덩어리 가운데 보통 점 크기의 3배까지(쉼표·마침표는 되도록 남김)
    let m = 0; for (let i = 0; i < dots.length; i += 2) if (inZ(dots[i])) { sizes[dots[i + 1]]++; m++; }
    let med = 0; for (let a = 0; med < cap && (a += sizes[med]) < m / 2;) med++;
    const lim = Math.max(4, med * 3);
    for (let i = 0; i < dots.length; i += 2) if (dots[i + 1] <= lim && inZ(dots[i])) { let n = 0; st[n++] = dots[i]; bin[dots[i]] = 0;
      while (n) { const p = st[--n], x = p % W; if (x > 0 && bin[p - 1]) { bin[p - 1] = 0; st[n++] = p - 1; } if (x < W - 1 && bin[p + 1]) { bin[p + 1] = 0; st[n++] = p + 1; }
        if (p >= W && bin[p - W]) { bin[p - W] = 0; st[n++] = p - W; } if (p < N - W && bin[p + W]) { bin[p + W] = 0; st[n++] = p + W; } } }
    // 4) 획에 달라붙은 점: 점 간격만 한 창으로 평균 내면 망점은 고른 회색이 되므로, 평균이 그보다 뚜렷이 진한 곳만 글자로 남김.
    // 1차(170dpi)는 약하게 걸어 가는 획을 살림 — 1·2차가 서로 보완(시험에서 둘 다 세게 걸면 작은 글씨가 깎임)
    let nd = 0, nt = 0, ink = 0; for (let t = 0; t < tw * th; t++) if (cnt[t] >= 4 && zone[t]) { nd += cnt[t]; nt++; }
    for (let i = 0; i < dots.length; i += 2) if (inZ(dots[i])) ink += dots[i + 1];
    const h = Math.max(1, Math.round((T / Math.sqrt(nd / nt) - 1) / 2)), w = 2 * h + 1, cov = Math.min(0.5, ink / (nt * T * T)), cut = ((sc < 1 ? 0.22 : 0.35) + 0.4 * cov) * w * w;
    const W1 = W + 1, I = new Int32Array(W1 * (H + 1));        // 누적 합
    for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += org[y * W + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + r; } }
    for (let y = h; y < H - h; y++) { const u = (y - h) * W1, l = (y + h + 1) * W1;
      for (let x = h; x < W - h; x++) { const p = y * W + x; if (bin[p] && I[l + x + h + 1] - I[l + x - h] - I[u + x + h + 1] + I[u + x - h] < cut && inZ(p)) bin[p] = 0; } }
    // 남긴 글자와 그 둘레 1픽셀(흐린 가장자리)만 두고 구역 안을 희게
    for (let y = 0; y < H; y++) { const zo = (y / T | 0) * tw; for (let x = 0; x < W; x++) { if (!wide[zo + (x / T | 0)]) continue; const p = y * W + x;
      if (bin[p]) continue; if (d[p * 4] >= 140 && ((x > 0 && bin[p - 1]) || (x < W - 1 && bin[p + 1]) || (y > 0 && bin[p - W]) || (y < H - 1 && bin[p + W]))) continue; const o = p * 4; d[o] = d[o + 1] = d[o + 2] = 255; } }
  }
  // 음영 칸(회색·색 바탕)과 반전 칸(어두운 바탕에 흰 글씨)을 흰 바탕·검은 글씨로 되돌림. 음영이 없는 쪽은 아무것도 바꾸지 않음
  // 그대로 두면 2값화할 때 바탕까지 글자로 잡혀 그 칸 글자가 통째로 빠짐
  function unshade(d, W, H, sc) {
    const T = 8, tw = Math.floor(W / T), th = Math.floor(H / T), LIGHT = 210, DARK = 110;
    // 먼저 8픽셀 격자로 빠르게 살핌: 밝은 점이 하나도 없는 칸이 2x2 로 모인 곳이 있어야 함
    const tm = new Uint8Array(tw * th);
    for (let y = 0; y < th * T; y++) { const o = (y / T | 0) * tw, p = y * W; for (let x = 0; x < tw * T; x++) { const v = d[(p + x) * 4], t = o + (x >> 3); if (v > tm[t]) tm[t] = v; } }
    let big = 0, dark = 0; for (let y = 1; y < th; y++) for (let x = 1; x < tw; x++) { const t = y * tw + x; if (tm[t] < LIGHT && tm[t - 1] < LIGHT && tm[t - tw] < LIGHT && tm[t - tw - 1] < LIGHT) { big++; if (Math.max(tm[t], tm[t - 1], tm[t - tw]) < DARK) dark++; } }
    if (big < 12) return;
    const N = W * H, g = new Uint8Array(N); for (let i = 0; i < N; i++) g[i] = d[i * 4];
    if (dark >= 6) invertDark(g, W, H, sc, DARK);
    // 바탕 밝기: 닫힘 연산(최대→최소)은 창보다 가는 글자 획·선만 지우고 음영 칸 모서리는 그대로 남김
    const bg = morph(g.slice(), W, H, Math.max(9, Math.round(25 * sc)), true);
    // 음영으로 볼 곳: 바탕이 중간 밝기이고 가로·세로가 어느 정도 되는 덩어리만(큰 제목 글자의 획 가장자리는 빼기)
    const mask = new Uint8Array(N); for (let i = 0; i < N; i++) if (bg[i] >= 45 && bg[i] < LIGHT) mask[i] = 255;
    morph(mask, W, H, Math.max(7, Math.round(15 * sc)), false);
    for (let i = 0; i < N; i++) { const v = mask[i] ? Math.min(255, g[i] * 255 / bg[i]) : g[i], o = i * 4; d[o] = d[o + 1] = d[o + 2] = v; }
  }
  // 어두운 네모 바탕 안에 밝은 글씨가 있는 곳을 뒤집음. 위·아래 가장자리가 곧은 네모일 때만(굵고 큰 제목 글자는 빼기)
  function invertDark(g, W, H, sc, DARK) {
    const N = W * H, bin = new Uint8Array(N); for (let i = 0; i < N; i++) if (g[i] < DARK) bin[i] = 255;
    const m = morph(bin.slice(), W, H, Math.max(5, Math.round(11 * sc)), false);     // 획·선보다 두꺼운 어두운 곳
    if (!m.includes(255)) return;
    morph(m, W, H, Math.max(9, Math.round(29 * sc)), true);           // 글씨 자리 메우기
    const seen = new Uint8Array(N), st = new Int32Array(N), tol = 4 * sc; let src = null;
    for (let p0 = 0; p0 < N; p0++) {
      if (!m[p0] || seen[p0]) continue;
      let n = 0, x0 = W, x1 = 0, dark = 0; st[n++] = p0; seen[p0] = 1;     // st: 이 덩어리의 점들(차례로 넓혀 감)
      for (let i = 0; i < n; i++) { const p = st[i], x = p % W; if (bin[p]) dark++; if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (x > 0 && m[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; st[n++] = p - 1; } if (x < W - 1 && m[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; st[n++] = p + 1; }
        if (p >= W && m[p - W] && !seen[p - W]) { seen[p - W] = 1; st[n++] = p - W; } if (p < N - W && m[p + W] && !seen[p + W]) { seen[p + W] = 1; st[n++] = p + W; } }
      const w = x1 - x0 + 1; if (w < 50 * sc || n / w < 26 * sc || dark < n * 0.5) continue;
      const hist = new Uint32Array(256); for (let i = 0; i < n; i++) hist[g[st[i]]]++;
      let base = 0; for (let s = 0; base < 255 && (s += hist[base]) < n / 2;) base++;
      let lit = 0; for (let v = base + 70; v < 256; v++) lit += hist[v];
      if (lit < Math.max(60 * sc * sc, n * 0.0015)) continue;                                    // 바탕보다 뚜렷이 밝은 글씨가 없으면(어두운 바탕에 검은 글씨) 뒤집지 않음
      const top = new Int32Array(w).fill(H), bot = new Int32Array(w).fill(-1);
      for (let i = 0; i < n; i++) { const p = st[i], x = p % W, y = (p - x) / W; if (y < top[x - x0]) top[x - x0] = y; if (y > bot[x - x0]) bot[x - x0] = y; }
      const straight = e => { const k = Math.max(1, w >> 2), md = b => Array.from(e.subarray(b, b + k)).sort((x, y) => x - y)[k >> 1];
        const l = md(0), s = (md(w - k) - l) / Math.max(1, w - k); let ok = 0; for (let x = 0; x < w; x++) if (Math.abs(e[x] - l - s * (x - k / 2)) <= tol) ok++; return ok >= w * 0.9; };
      if (!straight(top) || !straight(bot)) continue;
      // 바탕보다 더 어두운 것(검은 표 선)과 둘레 몇 픽셀은 그대로 둬 칸 선으로 남김(뒤집으면 선이 끊겨 이웃 칸과 합쳐짐)
      const e = Math.max(2, Math.round(3 * sc)), line = base * 0.55 * 9;
      if (!src) src = g.slice();
      for (let i = 0; i < n; i++) { const p = st[i], x = p % W, y = (p - x) / W, k = x - x0;
        if (k < e || x > x1 - e || y < top[k] + e || y > bot[k] - e) continue;
        const u = p - W, l = p + W, sum = src[u - 1] + src[u] + src[u + 1] + src[p - 1] + src[p] + src[p + 1] + src[l - 1] + src[l] + src[l + 1];   // 3x3 합(잡음에 덜 흔들림)
        if (sum >= line) g[p] = 255 - g[p]; }
    }
  }
  function rotated(canvas, deg) {
    const c = mk(); const q = deg % 180 !== 0;
    c.width = q ? canvas.height : canvas.width; c.height = q ? canvas.width : canvas.height;
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(deg * Math.PI / 180);
    ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return c;
  }
  // 쪽 전체 기울기 재기: 글자 점들을 여러 각도로 비스듬히 모았을 때 줄 경계가 가장 또렷한 각도(라디안, 오른쪽이 내려가면 +)
  // 표 선·글줄이 가로로 놓인 쪽에서만 씀(누운 쪽은 따로 돌림). 점이 적거나 또렷함 차이가 없으면 0
  function skewAngle(canvas) {
    const s = Math.min(1, 800 / canvas.width), w = Math.max(8, Math.round(canvas.width * s)), h = Math.max(8, Math.round(canvas.height * s));
    const c = mk(); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data; c.width = c.height = 0;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
    if (n < 1500 || n > w * h * 0.4) return 0;
    const step = Math.max(1, Math.ceil(n / 150000)), xs = new Float32Array(Math.ceil(n / step)), ys = new Float32Array(xs.length); let m = 0, k = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 128 && k++ % step === 0) { xs[m] = x - w / 2; ys[m] = y; m++; }
    const off = Math.ceil(w * 0.12) + 2, hist = new Float32Array(h + 2 * off);
    const score = a => { const t = Math.tan(a); hist.fill(0);
      for (let i = 0; i < m; i++) hist[(ys[i] - xs[i] * t + off) | 0]++;
      let r = 0; for (let i = 1; i < hist.length; i++) { const v = hist[i] - hist[i - 1]; r += v * v; } return r; };
    const D = Math.PI / 180, s0 = score(0); let best = 0, bs = s0;
    for (let g = -6; g <= 6; g += 0.5) { const v = score(g * D); if (v > bs) { bs = v; best = g; } }
    const c0 = best;
    for (let g = c0 - 0.4; g <= c0 + 0.41; g += 0.1) { const v = score(g * D); if (v > bs) { bs = v; best = g; } }
    return bs > s0 * 1.15 ? best * D : 0;
  }
  // 기울어진 쪽(CFG.deskew 도 이상, 0이면 끔)을 바로 세운 새 그림. { c, a } — a 는 돌린 각도(0이면 그대로 둔 것)
  function deskew(canvas) {
    const lim = CFG.deskew === undefined ? 0.8 : CFG.deskew; if (!lim) return { c: canvas, a: 0 };
    const a = skewAngle(canvas);
    if (Math.abs(a) < lim * Math.PI / 180) return { c: canvas, a: 0 };
    const c = mk(); c.width = canvas.width; c.height = canvas.height;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2); ctx.rotate(-a); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return { c, a };
  }
  // 글줄 방향 추정: 가로줄이면 행 방향 농도 변화가 크고, 옆으로 누운 스캔이면 열 방향 변화가 큼
  function linesAreVertical(canvas) {
    const s = 600 / Math.max(canvas.width, canvas.height);
    const w = Math.max(8, Math.round(canvas.width * s)), h = Math.max(8, Math.round(canvas.height * s));
    const c = mk(); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(canvas, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i];
    const thr = sum / (w * h) * 0.8;
    const rows = new Float32Array(h), cols = new Float32Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < thr) { rows[y]++; cols[x]++; }
    const rough = (a, norm) => { let r = 0; for (let i = 1; i < a.length; i++) { const v = (a[i] - a[i - 1]) / norm; r += v * v; } return r / a.length; };
    const rr = rough(rows, w), rc = rough(cols, h);
    return rc > rr * 2.5 && rc > 1e-5;
  }
  // ---------- 표 인식 ----------
  // 잡티 제거 → 표 선 찾아 지우기 → 선으로 둘러싸인 칸 찾기. canvas 를 그 자리에서 정리하고 칸 목록을 돌려줌
  function segment(canvas, dpi) {
    const W = canvas.width, H = canvas.height, N = W * H, sc = dpi / 200;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const im = ctx.getImageData(0, 0, W, H), d = im.data;
    // Otsu 2값화
    const hist = new Uint32Array(256);
    for (let p = 0; p < N; p++) hist[d[p * 4]]++;
    let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v];
    let sumB = 0, wB = 0, best = 0, thr = 128;
    for (let v = 0; v < 256; v++) {
      wB += hist[v]; if (!wB) continue; const wF = N - wB; if (!wF) break;
      sumB += v * hist[v]; const diff = sumB / wB - (sum - sumB) / wF, between = wB * wF * diff * diff;
      if (between > best) { best = between; thr = v; }
    }
    const bin = new Uint8Array(N); let ink = 0;
    for (let p = 0; p < N; p++) if (d[p * 4] <= thr) { bin[p] = 1; ink++; }
    if (ink > N * 0.5 || ink < 50) return null;       // 어두운 바탕이거나 빈 쪽
    const erase = p => { bin[p] = 0; const i = p * 4; d[i] = d[i + 1] = d[i + 2] = 255; };

    // 2)에서 쓸 표 선 후보. 큰 제목 글자는 세로·가로획이 길어 표 선으로 잘못 지워지므로 뺌: 이어진 덩어리가 1인치 남짓 안에 들고 선처럼 가늘지 않으면 글자
    // (끊긴 표 선 조각은 상자를 5~22%만 채우고 글자는 32% 이상 채움)
    const minRun = Math.round(80 * sc), bigG = 230 * sc, thinG = 9 * sc; let noGlyph = null;
    const keepGlyph = (p0, x0, x1, y0, y1) => {
      const lb = noGlyph || (noGlyph = bin.slice());
      let sp = 0; stack[sp++] = p0; lb[p0] = 0;
      while (sp) { const p = stack[--sp], x = p % W, y = (p - x) / W;
        for (let yy = Math.max(y0, y - 1); yy <= Math.min(y1, y + 1); yy++) for (let xx = Math.max(x0, x - 1); xx <= Math.min(x1, x + 1); xx++) { const q = yy * W + xx; if (lb[q]) { lb[q] = 0; stack[sp++] = q; } } }
    };

    // 1) 잡티 제거: 가로·세로 모두 아주 작은 점 덩어리
    const maxDim = Math.max(2, Math.round(3 * sc)), cap = maxDim * maxDim + 1;
    const seen = new Uint8Array(N), stack = new Int32Array(N), keep = new Int32Array(cap), hs = [];
    for (let p0 = 0; p0 < N; p0++) {
      if (!bin[p0] || seen[p0]) continue;
      let sp = 0, cnt = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; stack[sp++] = p0; seen[p0] = 1;
      while (sp) {
        const p = stack[--sp], x = p % W, y = (p - x) / W;
        if (cnt < cap) keep[cnt] = p; cnt++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue;
            const q = yy * W + xx; if (bin[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; } } }
      }
      if (x1 - x0 < maxDim && y1 - y0 < maxDim && cnt < cap) for (let k = 0; k < cnt; k++) erase(keep[k]);
      else { const cw = x1 - x0 + 1, ch = y1 - y0 + 1, mx = Math.max(cw, ch);
        if (CFG.title !== false && mx >= minRun - 2 && mx <= bigG && Math.min(cw, ch) > thinG && cnt >= 0.27 * cw * ch && cnt >= 8 * sc * mx) keepGlyph(p0, x0, x1, y0, y1);
        if (ch >= 6 * sc && ch <= 120 * sc && x1 - x0 <= 160 * sc) hs.push(ch); }
    }

    // 2) 표 선: 길게 이어진 가로·세로 줄 (기울어진 선도 잡도록 이웃 1픽셀까지 함께 봄)
    const lb = noGlyph || bin, line = new Uint8Array(N); let linePx = 0;
    for (let y = 1; y < H - 1; y++) { const o = y * W; let run = 0;
      for (let x = 0; x <= W; x++) {
        if (x < W && (lb[o + x] | lb[o + x - W] | lb[o + x + W])) { run++; continue; }
        if (run >= minRun) { linePx += run; for (let k = x - run; k < x; k++) { line[o + k] |= 1; line[o + k - W] |= 1; line[o + k + W] |= 1; } }
        run = 0;
      } }
    for (let x = 1; x < W - 1; x++) { let run = 0;
      for (let y = 0; y <= H; y++) { const p = y * W + x;
        if (y < H && (lb[p] | lb[p - 1] | lb[p + 1])) { run++; continue; }
        if (run >= minRun) { linePx += run; for (let k = y - run; k < y; k++) { const q = k * W + x; line[q] |= 2; line[q - 1] |= 2; line[q + 1] |= 2; } }
        run = 0;
      } }
    const cells = [];
    const G = 4, gw = Math.ceil(W / G), gh = Math.ceil(H / G);
    const label = new Int32Array(gw * gh);
    if (linePx >= minRun * 8) {
      // 3) 격자(4픽셀 단위)에서 선을 벽으로 삼아 칸을 찾음. 끊어진 선은 이어 붙임
      const hm = new Uint8Array(gw * gh), vm = new Uint8Array(gw * gh);
      for (let p = 0; p < N; p++) { const l = line[p]; if (!l) continue;
        if (lb[p]) erase(p);
        const x = p % W, g = ((p - x) / W / G | 0) * gw + (x / G | 0);
        if (l & 1) hm[g] = 1; if (l & 2) vm[g] = 1; }
      const gap = Math.round(12 * sc), ext = 2;
      for (let y = 0; y < gh; y++) { let last = -1; const o = y * gw;
        for (let x = 0; x < gw; x++) if (hm[o + x] === 1) { if (last >= 0 && x - last - 1 <= gap) for (let k = last + 1; k < x; k++) hm[o + k] = 2; last = x; }
        for (let x = 0; x < gw; x++) if (hm[o + x] && hm[o + x] < 3) for (let k = Math.max(0, x - ext); k <= Math.min(gw - 1, x + ext); k++) if (!hm[o + k]) hm[o + k] = 3; }
      for (let x = 0; x < gw; x++) { let last = -1;
        for (let y = 0; y < gh; y++) if (vm[y * gw + x] === 1) { if (last >= 0 && y - last - 1 <= gap) for (let k = last + 1; k < y; k++) vm[k * gw + x] = 2; last = y; }
        for (let y = 0; y < gh; y++) { const v = vm[y * gw + x]; if (v && v < 3) for (let k = Math.max(0, y - ext); k <= Math.min(gh - 1, y + ext); k++) if (!vm[k * gw + x]) vm[k * gw + x] = 3; } }
      for (let g = 0; g < gw * gh; g++) if (hm[g] || vm[g]) label[g] = -1;
      const queue = new Int32Array(gw * gh); let id = 0;
      for (let g0 = 0; g0 < gw * gh; g0++) {
        if (label[g0]) continue;
        id++; let qh = 0, qt = 0, cnt = 0, x0 = gw, x1 = 0, y0 = gh, y1 = 0; queue[qt++] = g0; label[g0] = id;
        while (qh < qt) {
          const g = queue[qh++], x = g % gw, y = (g - x) / gw; cnt++;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (x > 0 && !label[g - 1]) { label[g - 1] = id; queue[qt++] = g - 1; }
          if (x < gw - 1 && !label[g + 1]) { label[g + 1] = id; queue[qt++] = g + 1; }
          if (y > 0 && !label[g - gw]) { label[g - gw] = id; queue[qt++] = g - gw; }
          if (y < gh - 1 && !label[g + gw]) { label[g + gw] = id; queue[qt++] = g + gw; }
        }
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1, area = bw * bh;
        if (area <= gw * gh * 0.5 && cnt / area >= 0.6 && bw * G >= 30 * sc && bh * G >= 20 * sc)
          cells.push({ id, x0: x0 * G, y0: y0 * G, x1: Math.min(W, (x1 + 1) * G), y1: Math.min(H, (y1 + 1) * G) });
      }
      // 칸 안에서 글자가 있는 범위
      const isCell = new Uint8Array(id + 1);
      for (const c of cells) {
        let ax0 = W, ax1 = -1, ay0 = H, ay1 = -1, n = 0;
        for (let y = c.y0; y < c.y1; y++) { const go = (y / G | 0) * gw, o = y * W;
          for (let x = c.x0; x < c.x1; x++) if (bin[o + x] && label[go + (x / G | 0)] === c.id) {
            n++; if (x < ax0) ax0 = x; if (x > ax1) ax1 = x; if (y < ay0) ay0 = y; if (y > ay1) ay1 = y; } }
        c.ink = n; c.ax0 = ax0; c.ax1 = ax1; c.ay0 = ay0; c.ay1 = ay1;
      }
      const useful = cells.filter(c => c.ink >= 12 * sc * sc);
      cells.length = 0;
      if (useful.length >= 4) {       // 글자가 든 칸이 넷 이상일 때만 표로 취급
        const tol = 28 * sc;
        useful.sort((a, b) => a.y0 - b.y0);
        let row = [], top = -1e9;
        const flush = () => { row.sort((a, b) => a.x0 - b.x0); for (const c of row) cells.push(c); row = []; };
        for (const c of useful) { if (c.y0 - top > tol) { flush(); top = c.y0; } row.push(c); }
        flush();
        for (const c of cells) isCell[c.id] = 1;
      }
      var cellMask = isCell;
    }
    ctx.putImageData(im, 0, 0);
    hs.sort((a, b) => a - b);
    const hchar = hs.length ? hs[Math.floor(hs.length * 0.7)] : 24 * sc;      // 대표 글자 높이
    return { cells, d, bin, label, isCell: cellMask, W, H, G, gw, gh, sc, line, hchar };
  }

  // 칸들을 세로로 이어 붙인 그림(들)과, 칸 밖 글자만 남긴 그림을 만듦
  function tableImages(seg) {
    const { cells, d, bin, label, isCell, W, H, G, gw, sc } = seg;
    const pad = Math.round(14 * sc), gapY = Math.round(34 * sc), maxH = Math.round(5200 * sc);
    const strips = []; let cur = null;
    const stripW = Math.max(...cells.map(c => c.ax1 - c.ax0 + 1)) + pad * 2;
    for (const c of cells) {
      const h = c.ay1 - c.ay0 + 1;
      if (!cur || cur.h + h + gapY > maxH) { cur = { items: [], h: pad }; strips.push(cur); }
      cur.items.push({ c, y: cur.h }); cur.h += h + gapY;
    }
    const canvases = strips.map(s => {
      const cv = mk(); cv.width = stripW; cv.height = s.h;
      const cx = cv.getContext('2d'); const out = cx.createImageData(stripW, s.h), o = out.data; o.fill(255);
      for (const { c, y: ty } of s.items) for (let y = c.ay0; y <= c.ay1; y++) { const go = (y / G | 0) * gw;
        for (let x = c.ax0; x <= c.ax1; x++) { const l = label[go + (x / G | 0)];
          if (l !== c.id && l !== -1) continue;        // 기울어진 표에서 이웃 칸 글자가 끼어들지 않게 함
          const v = d[(y * W + x) * 4], i = ((ty + y - c.ay0) * stripW + pad + x - c.ax0) * 4; o[i] = o[i + 1] = o[i + 2] = v; } }
      cx.putImageData(out, 0, 0); return cv;
    });
    // 칸 밖(제목·본문·쪽 번호)
    let restInk = 0; const rest = mk(); rest.width = W; rest.height = H;
    const rx = rest.getContext('2d'); const ro = rx.createImageData(W, H), r = ro.data;
    for (let y = 0; y < H; y++) { const go = (y / G | 0) * gw;
      for (let x = 0; x < W; x++) { const p = y * W + x, i = p * 4, l = label[go + (x / G | 0)];
        const inCell = l > 0 && isCell[l]; const v = inCell ? 255 : d[i];
        r[i] = r[i + 1] = r[i + 2] = v; r[i + 3] = 255; if (!inCell && bin[p]) restInk++; } }
    rx.putImageData(ro, 0, 0);
    // 칸 그림 안의 위치 → 쪽 위치로 되돌릴 때 씀: 칸마다 칸 그림에서의 세로 시작(ty)·높이(h), 쪽에서의 왼쪽 위(ax0 - pad, ay0)
    const places = strips.map(s => s.items.map(({ c, y }) => ({ ty: y, h: c.ay1 - c.ay0 + 1, dx: c.ax0 - pad, dy: c.ay0 })));
    return { strips: canvases, rest, restInk, places };
  }

  // 글줄 찾기: 글자를 가로로 번지게 해서 이어진 덩어리를 한 줄로 봄 (표 선은 넘지 않음). 줄마다 기울기도 구함
  function textLines(seg) {
    const { bin, line, W, H, hchar, label, isCell, G, gw } = seg;
    const hw = W >> 1, hh = H >> 1, n2 = hw * hh;
    const sm = new Uint8Array(n2), bar = new Uint8Array(n2);
    for (let y = 0; y < hh; y++) { const o = y * hw, p0 = 2 * y * W;
      for (let x = 0; x < hw; x++) { const p = p0 + 2 * x;
        if (bin[p] | bin[p + 1] | bin[p + W] | bin[p + W + 1]) sm[o + x] = 1;
        if (line[p] | line[p + 1] | line[p + W] | line[p + W + 1]) bar[o + x] = 1; } }
    const gapMax = Math.max(3, Math.round(hchar * CFG.gap / 2));
    for (let y = 0; y < hh; y++) { const o = y * hw; let last = -1;
      for (let x = 0; x < hw; x++) {
        if (bar[o + x]) { last = -1; continue; }
        if (sm[o + x] === 1) { if (last >= 0 && x - last > 1 && x - last - 1 <= gapMax) for (let k = last + 1; k < x; k++) sm[o + k] = 2; last = x; }
      } }
    // 덩어리 표시 + 통계
    const lab = new Int32Array(n2), stack = new Int32Array(n2), comps = [null];
    for (let p0 = 0; p0 < n2; p0++) {
      if (!sm[p0] || lab[p0]) continue;
      const id = comps.length; let sp = 0, n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, x0 = hw, x1 = 0, y0 = hh, y1 = 0;
      stack[sp++] = p0; lab[p0] = id;
      while (sp) {
        const p = stack[--sp], x = p % hw, y = (p - x) / hw;
        n++; sx += x; sy += y; sxx += x * x; sxy += x * y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= hh) continue;
          for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= hw) continue;
            const q = yy * hw + xx; if (sm[q] && !lab[q]) { lab[q] = id; stack[sp++] = q; } } }
      }
      let b = 0; const wd = x1 - x0 + 1, ht = y1 - y0 + 1, den = n * sxx - sx * sx;
      if (wd > 4 * ht && wd > 30 && den > 0) b = Math.max(-0.08, Math.min(0.08, (n * sxy - sx * sy) / den));
      comps.push({ id, n, x0, x1, y0, y1, b, r0: 1e9, r1: -1e9 });
    }
    for (let p = 0; p < n2; p++) { const id = lab[p]; if (!id) continue; const c = comps[id], x = p % hw, r = (p - x) / hw - c.b * x; if (r < c.r0) c.r0 = r; if (r > c.r1) c.r1 = r; }
    const minT = hchar * 0.45 / 2, minL = hchar * 0.6 / 2;
    let cand = comps.filter(c => c && c.r1 - c.r0 + 1 >= minT && c.x1 - c.x0 + 1 >= minL);
    if (!cand.length) return [];
    const ts = cand.filter(c => c.x1 - c.x0 > 3 * (c.r1 - c.r0)).map(c => c.r1 - c.r0 + 1).sort((a, b) => a - b);
    const medT = ts.length ? ts[ts.length >> 1] : hchar / 2;
    // 위아래 줄이 붙어 버린 덩어리는 가로 농도 골짜기에서 나눔
    const tall = new Map();
    for (const c of cand) if (c.r1 - c.r0 + 1 > medT * 1.75) tall.set(c.id, new Int32Array(Math.ceil(c.r1 - c.r0 + 2)));
    if (tall.size) for (let p = 0; p < n2; p++) { const h = tall.get(lab[p]); if (!h || sm[p] !== 1) continue; const c = comps[lab[p]], x = p % hw; h[Math.round((p - x) / hw - c.b * x - c.r0)]++; }
    const out = [];
    for (const c of cand) {
      const h = tall.get(c.id); let parts = [[c.r0, c.r1]];
      if (h) {
        let mx = 0; for (const v of h) if (v > mx) mx = v;
        const cuts = []; let i = 0;
        while (i < h.length) { if (h[i] <= mx * 0.1) { let j = i; while (j < h.length && h[j] <= mx * 0.1) j++; if (i > 0 && j < h.length) cuts.push((i + j - 1) / 2); i = j; } else i++; }
        if (cuts.length) { parts = []; let a = 0; for (const k of cuts.concat([h.length - 1])) { if (k - a + 1 >= minT) parts.push([c.r0 + a, c.r0 + k]); a = k + 1; } }
      }
      for (const [r0, r1] of parts) {
        const x0 = c.x0 * 2, x1 = c.x1 * 2 + 1, t = (r1 - r0 + 1) * 2, cx = (x0 + x1) / 2, cy = r0 * 2 + c.b * cx + t / 2;
        const lb = label[Math.min(seg.gh - 1, Math.max(0, cy / G | 0)) * gw + Math.min(gw - 1, cx / G | 0)];
        out.push({ x0, x1, b: c.b, rTop: r0 * 2, t, cx, cy, cell: lb > 0 && isCell && isCell[lb] ? lb : 0 });
      }
    }
    return out;
  }

  // 읽는 순서: 표 칸이나 문단 단위로 묶고, 묶음 안에서는 위→아래, 왼→오른쪽
  function orderLines(lines, seg) {
    const par = lines.map((_, i) => i), find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    const cellRoot = new Map();
    const idx = lines.map((_, i) => i).sort((a, b) => lines[a].cy - lines[b].cy);
    for (let ii = 0; ii < idx.length; ii++) { const i = idx[ii], A = lines[i];
      if (A.cell) { if (cellRoot.has(A.cell)) par[find(i)] = find(cellRoot.get(A.cell)); else cellRoot.set(A.cell, i); continue; }
      for (let jj = ii + 1; jj < idx.length; jj++) { const j = idx[jj], B = lines[j];
        const dy = B.cy - A.cy; if (dy > (A.t + B.t) * 1.5) break;
        if (B.cell) continue;
        const ov = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
        if (ov >= 0.4 * Math.min(A.x1 - A.x0, B.x1 - B.x0) || (dy < Math.min(A.t, B.t) * 0.5 && -ov < 3 * Math.max(A.t, B.t))) par[find(j)] = find(i);
      } }
    const groups = new Map();
    lines.forEach((l, i) => { const r = find(i); let g = groups.get(r); if (!g) groups.set(r, g = { lines: [], x0: 1e9, y0: 1e9 }); g.lines.push(l); g.x0 = Math.min(g.x0, l.x0); g.y0 = Math.min(g.y0, l.cy - l.t / 2); });
    const gs = [...groups.values()], tol = 28 * seg.sc;
    gs.sort((a, b) => a.y0 - b.y0);
    const ordered = []; let row = [], top = -1e9;
    const flush = () => { row.sort((a, b) => a.x0 - b.x0); ordered.push(...row); row = []; };
    for (const g of gs) { if (g.y0 - top > tol) { flush(); top = g.y0; } row.push(g); }
    flush();
    for (const g of ordered) g.lines.sort((a, b) => Math.abs(a.cy - b.cy) < Math.min(a.t, b.t) * 0.5 ? a.x0 - b.x0 : a.cy - b.cy);
    return ordered;
  }

  // 한 줄을 기울기에 맞춰 펴서 높이 48 픽셀 입력으로 만듦
  const lineCv = mk(); lineCv.width = 2400; lineCv.height = 48;
  const lineCx = lineCv.getContext('2d', { willReadFrequently: true });
  function lineTensor(src, ln, flip) {
    const th = Math.atan(ln.b), cos = Math.cos(th), sin = Math.sin(th);
    const pad = Math.round(ln.t * CFG.pad) + 2, hgt = ln.t + 2 * pad, len = (ln.x1 - ln.x0 + 1) / cos + 2 * pad;
    const s = 48 / hgt, wout = Math.max(16, Math.min(2400, Math.round(len * s * CFG.squeeze))), sx = wout / len;
    const ox = ln.x0, oy = ln.rTop + ln.b * ln.x0;
    const a = sx * cos, c = sx * sin, b = -s * sin, d = s * cos;
    lineCx.setTransform(1, 0, 0, 1, 0, 0); lineCx.fillStyle = '#fff'; lineCx.fillRect(0, 0, wout, 48);
    lineCx.imageSmoothingEnabled = true; lineCx.imageSmoothingQuality = 'high';
    lineCx.save(); lineCx.beginPath(); lineCx.rect(0, 0, wout, 48); lineCx.clip();
    lineCx.setTransform(a, b, c, d, pad * sx - (a * ox + c * oy), pad * s - (b * ox + d * oy));
    const m = pad + 6, bx = Math.max(0, Math.floor(ln.x0 - m)), bw = Math.min(src.width, Math.ceil(ln.x1 + m)) - bx;
    const yA = oy - m - Math.abs(ln.b) * (ln.x1 - ln.x0), by = Math.max(0, Math.floor(yA)), bh = Math.min(src.height, Math.ceil(oy + ln.t + m + Math.abs(ln.b) * (ln.x1 - ln.x0))) - by;
    if (bw > 0 && bh > 0) lineCx.drawImage(src, bx, by, bw, bh, bx, by, bw, bh);
    lineCx.restore();
    const px = lineCx.getImageData(0, 0, wout, 48).data, n = wout * 48, data = new Float32Array(3 * n);
    let g = new Uint8Array(n); for (let i = 0; i < n; i++) g[i] = px[i * 4];
    for (let k = 0; k < CFG.thin; k++) {       // 굵게 뭉친 획을 조금 가늘게 (밝은 쪽으로 최대값 필터)
      const o = new Uint8Array(n);
      for (let y = 0; y < 48; y++) for (let x = 0; x < wout; x++) { const i = y * wout + x; let v = g[i];
        if (x > 0 && g[i - 1] > v) v = g[i - 1]; if (x < wout - 1 && g[i + 1] > v) v = g[i + 1];
        if (y > 0 && g[i - wout] > v) v = g[i - wout]; if (y < 47 && g[i + wout] > v) v = g[i + wout]; o[i] = v; }
      g = o; }
    for (let i = 0; i < n; i++) { const v = g[flip ? n - 1 - i : i] / 127.5 - 1; data[i] = data[n + i] = data[2 * n + i] = v; }
    if (hooks.line) hooks.line(g, wout, flip, lineCv);   // 시험용 저장(화면 쪽에서만)
    return { w: wout, data };
  }


  // 쪽 그림 하나에서 글줄을 찾아 신경망 입력으로 만듦 (sample: 방향 판별용으로 긴 줄 몇 개만, 바로·뒤집은 것 둘 다)
  function readLines(canvas, dpi, sample) {
    const seg = segment(canvas, dpi); if (!seg) return null;
    const lines = textLines(seg); if (!lines.length) return null;
    if (sample) {
      const pick = lines.slice().sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, sample);
      return { up: pick.map(l => lineTensor(canvas, l, false)), dn: pick.map(l => lineTensor(canvas, l, true)) };
    }
    const groups = orderLines(lines, seg), tensors = [];
    for (const g of groups) for (const l of g.lines) tensors.push(lineTensor(canvas, l, false));
    return { W: canvas.width, H: canvas.height, table: seg.cells.length > 0,
      groups: groups.map(g => g.lines.map(l => ({ x0: l.x0, x1: l.x1, b: l.b, rTop: l.rTop, t: l.t }))), tensors };
  }
  // 캔버스 ↔ 회색 값(한 칸 1바이트)
  function grayOf(canvas) {
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = d[i * 4];
    return { width: W, height: H, gray: g };
  }
  function canvasOf(img) {
    const c = mk(); c.width = img.width; c.height = img.height; const cx = c.getContext('2d', { willReadFrequently: true });
    const im = cx.createImageData(img.width, img.height), d = im.data, g = img.gray;
    for (let i = 0; i < g.length; i++) { const o = i * 4; d[o] = d[o + 1] = d[o + 2] = g[i]; d[o + 3] = 255; }
    cx.putImageData(im, 0, 0); return c;
  }

  return { enhance, rotated, deskew, linesAreVertical, segment, tableImages, textLines, orderLines, lineTensor, readLines, grayOf, canvasOf };
}
