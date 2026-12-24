// 시험용 PDF 생성 (tests/fixtures/shade.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_shade.js
// 음영 칸이 많은 표: 1쪽은 회색 머리글·소계 행, 2쪽은 어두운 머리글·행(흰 글씨)과 큰 굵은 제목. 회색조 스캔 느낌(번짐·잡음·약한 기울기)
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const R = [['청년창업 지원','(12,340)','중소벤처기업부','예비 창업자 교육과 사무 공간 제공'],['소계 일반회계','(98,765)','기획조정실','전년 대비 증액 편성'],['하천정비 사업','(45,210)','환경부','노후 제방 보강과 수질 개선'],['스마트도서관 구축','(7,890)','문화체육관광부','무인 대출 기기 설치와 운영'],
  ['소계 특별회계','(53,100)','재정관리과','이월액 포함 집행 계획'],['농촌돌봄 서비스','(31,460)','농림축산식품부','취약계층 방문 돌봄 확대'],['도로안전 시설','(64,020)','국토교통부','보행자 방호 울타리 교체'],['합계 총사업비','(312,785)','예산담당관','부서별 조정 결과 반영']];
const R2 = [['평생교육 바우처','(18,250)','교육부','저소득층 학습비 지원'],['중점과제 선정','(77,430)','정책기획관','성과 평가 결과를 반영'],['산림재해 예방','(26,900)','산림청','사방댐 설치와 위험지 점검'],['전통시장 활성화','(9,640)','중소벤처기업부','주차장 확충과 공동 배송'],
  ['중점과제 확대','(83,570)','혁신행정담당관','우수 사례 전국 확산'],['해양쓰레기 수거','(15,380)','해양수산부','도서 지역 정화 운반선 운영']];
const PG = [
  { title: '2027년도 부서별 예산 요약', size: 34, rows: R, th: '#b8b8b8;color:#000', hot: r => /계/.test(r[0]) && /^(소계|합계)/.test(r[0]) ? '#a6a6a6;color:#000' : '' },
  { title: '중점과제 추진현황', size: 90, rows: R2, th: '#1f3864;color:#fff', hot: r => /^중점/.test(r[0]) ? '#404040;color:#fff' : '' }];
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], KEY = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const tr = g.rows.map(r => `<tr style="background:${g.hot(r)}">${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<meta charset="utf-8"><link rel="stylesheet" href="file://${NM}/@fontsource/noto-sans-kr/700.css"><style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:150px 120px;transform:rotate(${i ? -0.4 : 0.3}deg);font:bold 26px 'Noto Sans KR'}
      h2{font-size:${g.size}px;text-align:center;margin:0 0 40px}table{border-collapse:collapse;width:100%}td,th{border:3px solid #000;padding:22px 10px;text-align:center}</style>
      <div class="page"><h2>${g.title}</h2><table><tr style="background:${g.th}"><th>세부사업 명칭</th><th>예산액</th><th>담당부서</th><th>주요내용</th></tr>${tr}</table></div>`);
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300); await p.evaluate(() => document.fonts.ready); fs.unlinkSync(tmp);
    GT.push(await p.evaluate(() => document.body.innerText));
    KEY.push([g.title, '세부사업 명칭', '주요내용', ...g.rows.filter(g.hot).flat(), ...g.rows.filter(r => !g.hot(r)).map(r => r[0])]);
    const png = (await p.screenshot()).toString('base64');
    imgs.push(await p.evaluate(async ({ png, sd }) => {     // 번짐 → 회색조(글자 40·종이 235) → 잡음 → JPEG
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.filter = 'blur(0.9px)'; x.drawImage(img, 0, 0);
      const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let s = sd; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let i = 0; i < d.length; i += 4) { const v = 40 + (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) * 195 / 255 + (r() + r() + r() - 1.5) * 16; d[i] = d[i + 1] = d[i + 2] = v; }
      x.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.6); }, { png, sd: i + 5 }));
  }
  await p.setContent('<style>body{margin:0}</style>' + imgs.map(i => `<img src="${i}" style="width:100%;height:296mm;display:block;break-inside:avoid">`).join(''));
  await p.pdf({ path: path.join(FX, 'shade.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'shade.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'shade.gt.json'), JSON.stringify(GT));
  await b.close();
})();
