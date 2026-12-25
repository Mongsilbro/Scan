// 시험용 PDF 생성 (tests/fixtures/dots.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_dots.js
// 흑백 2값 스캔에서 회색 음영이 망점(점무늬)으로 바뀐 표: 1쪽 6픽셀 간격 둥근 점, 2쪽 8x8 규칙 디더, 3쪽 오차 확산. 글씨는 진한 검정 그대로, 약간 기울고 잡티가 섞임
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = [
  { kind: 'dot', gray: '#c0c0c0', rows: [['소계 일반회계','(98,765)','기획조정실','전년 대비 증액 편성과 이월액 정리'],['하천정비 사업','(45,210)','환경부','노후 제방 보강과 수질 개선'],['소계 특별회계','(53,100)','재정관리과','집행 부진 사업의 감액 조정'],['농촌돌봄 서비스','(31,460)','농림축산식품부','취약계층 방문 돌봄 확대'],['소계 기금운용','(27,340)','자산운용팀','여유 자금 예치 계획 반영'],['도로안전 시설','(64,020)','국토교통부','보행자 방호 울타리 교체'],['합계 총사업비','(312,785)','예산담당관','부서별 조정 결과 반영']] },
  { kind: 'bayer', gray: '#c8c8c8', rows: [['중점과제 선정','(77,430)','정책기획관','성과 평가 결과를 반영'],['산림재해 예방','(26,900)','산림청','사방댐 설치와 위험지 점검'],['중점과제 확대','(83,570)','혁신행정담당관','우수 사례 전국 확산'],['전통시장 활성화','(9,640)','경제정책과','주차장 확충과 공동 배송'],['중점과제 점검','(15,820)','감사담당관','분기별 추진 실적 확인'],['해양쓰레기 수거','(15,380)','해양수산부','도서 지역 정화 운반선 운영'],['중점과제 환류','(41,260)','조직성과과','미흡 과제 개선 계획 수립']] },
  { kind: 'diffuse', gray: '#d0d0d0', rows: [['청사관리 용역','(36,480)','운영지원과','시설 유지 보수와 경비 인력 배치'],['평생교육 바우처','(18,250)','교육부','저소득층 학습비 지원'],['기록물 전산화','(22,970)','민원봉사실','보존 문서 색인 작성과 스캔'],['도서관 구축','(7,890)','문화체육관광부','무인 대출 기기 설치와 운영'],['재난안전 훈련','(12,640)','안전총괄과','유관 기관 합동 대피 연습'],['청년창업 지원','(12,340)','일자리정책과','예비 창업자 교육과 공간 제공'],['세외수입 징수','(58,310)','세무관리과','체납 고지서 발송과 현장 독려']] }];
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], KEY = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const tr = g.rows.map((r, k) => `<tr style="background:${k % 2 ? '#fff' : g.gray}">${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="file://${NM}/@fontsource/noto-sans-kr/700.css"><style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:150px 120px;transform:rotate(${i % 2 ? -0.4 : 0.3}deg);font:bold 26px 'Noto Sans KR'}
      h2{font-size:34px;text-align:center;margin:0 0 40px}table{border-collapse:collapse;width:100%}td,th{border:3px solid #000;padding:22px 10px;text-align:center}</style>
      <div class="page"><h2>2027년도 부서별 예산 요약</h2><table><tr style="background:${g.gray}"><th>세부사업 명칭</th><th>예산액</th><th>담당부서</th><th>주요내용</th></tr>${tr}</table></div>`);
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300); await p.evaluate(() => document.fonts.ready); fs.unlinkSync(tmp);
    GT.push(await p.evaluate(() => document.body.innerText));
    KEY.push(['세부사업 명칭', '주요내용', ...g.rows.filter((r, k) => k % 2 === 0).flat(), ...g.rows.filter((r, k) => k % 2).map(r => r[0])]);
    const png = (await p.screenshot()).toString('base64');
    imgs.push(await p.evaluate(async ({ png, kind, sd }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const W = img.width, H = img.height, N = W * H, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
      const max = (a, o, n) => { const r = new Float32Array(N); for (let i = 0; i < N; i++) { let v = 0; for (let k = -n; k <= n; k++) v = Math.max(v, a[i + k * o] || 0); r[i] = v; } return r; };
      x.drawImage(img, 0, 0); let d = x.getImageData(0, 0, W, H).data, bg = new Float32Array(N); for (let i = 0; i < N; i++) bg[i] = d[i * 4];
      bg = max(max(bg, 1, 4), W, 4);                                     // 글자·선을 뺀 바탕색
      x.filter = 'blur(0.9px)'; x.drawImage(img, 0, 0); x.filter = 'none'; const im = x.getImageData(0, 0, W, H); d = im.data;
      let s = sd; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = d[i * 4] + (r() - .5) * 50 < 140 ? 0 : bg[i] > 250 ? 255 : bg[i] + (r() - .5) * 10;
      const B = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22], [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]];
      for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const i = y * W + X; let o;
        if (kind === 'diffuse') { o = v[i] < 128 ? 0 : 255; const e = Math.max(-128, Math.min(128, v[i] - o)); if (X + 1 < W) v[i + 1] += e * 7 / 16; if (y + 1 < H) { if (X) v[i + W - 1] += e * 3 / 16; v[i + W] += e * 5 / 16; if (X + 1 < W) v[i + W + 1] += e / 16; } }
        else { const t = kind === 'bayer' ? (B[y % 8][X % 8] + .5) / 64 : Math.max(.06, Math.min(.94, (2 + Math.cos(Math.PI * X / 3) + Math.cos(Math.PI * y / 3)) / 4)); o = v[i] < t * 255 ? 0 : 255; }
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = o; }
      x.putImageData(im, 0, 0); x.fillStyle = '#000'; for (let k = 0; k < N * 0.0004; k++) x.fillRect(r() * W | 0, r() * H | 0, 2, 2);
      return c.toDataURL('image/png'); }, { png, kind: g.kind, sd: i + 5 }));
  }
  await p.setContent('<style>body{margin:0}</style>' + imgs.map(i => `<img src="${i}" style="width:100%;height:296mm;display:block;break-inside:avoid">`).join(''));
  await p.pdf({ path: path.join(FX, 'dots.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'dots.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'dots.gt.json'), JSON.stringify(GT));
  await b.close();
})();
