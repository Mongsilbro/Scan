// 시험용 PDF 생성 (tests/fixtures/amt.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_amt.js
// 같은 금액을 여러 표기로 적은 공문·표 4쪽(200dpi 회색조, 번짐·잡음·약한 기울기). 단위가 다른 표(천원·원·백만원)와 헷갈리는 숫자(인원, 뒷부분만 같은 금액)도 넣음
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = [
  { title: '보조금 교부 결정 통지', body: ['교부 금액: 금120,000,000원(금일억이천만원)', '자부담 금액은 3천5백만원으로 한다.', '총사업비는 1억 5,500만원이다.', '참여 인원은 1억 2천만 명이 아니라 420명이다.', '업체당 지원 한도: 2,000만 원'] },
  { title: '사업별 예산 현황', unit: '(단위: 천원)', rows: [['사업명', '예산액', '집행액', '인원'], ['상권 활성화', '120,000', '35,000', '1,204명'], ['청년 창업 지원', '3,542,000', '155,000', '350명'], ['하천 정비', '20,000', '8,750', '42명']] },
  { title: '계약 대금 지급 내역', unit: '(단위: 원)', rows: [['계약 이름', '계약 금액', '지급액'], ['청사 외벽 보수', '155,000,000', '35,000,000'], ['도서관 조명 교체', '20,000,000', '8,750,000'], ['산책로 정비', '1,120,000,000', '120,000']] },
  { title: '중기 투자 계획', body: ['올해 투자액은 120백만원이고 내년에는 1.55억원이다.', '전체 규모는 35억 4,200만원이다.'], unit: '(단위: 백만원)', rows: [['구분', '올해', '내년'], ['시설비', '3,542', '1,120'], ['운영비', '155', '875']] }];
// 금액마다 기대하는 쪽
const KEY = [['1억 2천만원', [1, 2, 4]], ['120,000,000원', [1, 2, 4]], ['120백만원', [1, 2, 4]], ['120,000천원', [1, 2, 4]], ['1.2억원', [1, 2, 4]], ['금일억이천만원', [1, 2, 4]], ['1억 2천', [1, 2, 4]],
  ['3,500만원', [1, 2, 3]], ['35,000,000원', [1, 2, 3]], ['1억 5,500만원', [1, 2, 3, 4]], ['155,000,000원', [1, 2, 3, 4]], ['2천만원', [1, 2, 3]], ['20,000,000원', [1, 2, 3]],
  ['35억 4,200만원', [2, 4]], ['3,542백만원', [2, 4]], ['11억 2천만원', [3, 4]], ['875만원', [2, 3]], ['8억 7,500만원', [4]], ['12만원', [3]], ['42만원', []], ['35만원', []]];
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<meta charset="utf-8"><link rel="stylesheet" href="file://${NM}/@fontsource/noto-sans-kr/700.css"><style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:150px 110px;transform:rotate(${[0.3, -0.4, 0.2, -0.2][i]}deg);font:700 32px 'Noto Sans KR'}
      h1{font-size:52px;text-align:center;margin:0 0 60px}p{line-height:1.8;margin:22px 0}table{border-collapse:collapse;width:100%}td{border:3px solid #000;padding:24px 10px;text-align:center}</style>
      <div class="page"><h1>${g.title}</h1>${(g.body || []).map(t => `<p>${t}</p>`).join('')}${g.unit ? `<p style="text-align:right;margin:0">${g.unit}</p>` : ''}${g.rows ? `<table>${g.rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : ''}</div>`);
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400); await p.evaluate(() => document.fonts.ready); fs.unlinkSync(tmp);
    GT.push(await p.evaluate(() => document.body.innerText));
    const png = (await p.screenshot()).toString('base64');
    imgs.push(await p.evaluate(async ({ png, sd }) => {     // 번짐 → 회색조(글자 40·종이 235) → 잡음 → JPEG
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.filter = 'blur(0.9px)'; x.drawImage(img, 0, 0);
      const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let s = sd; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let i = 0; i < d.length; i += 4) { const v = 40 + (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) * 195 / 255 + (r() + r() + r() - 1.5) * 16; d[i] = d[i + 1] = d[i + 2] = v; }
      x.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.6); }, { png, sd: i + 5 }));
  }
  await p.setContent('<style>body{margin:0}</style>' + imgs.map(i => `<img src="${i}" style="width:100%;height:296mm;display:block;break-inside:avoid">`).join(''));
  await p.pdf({ path: path.join(FX, 'amt.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'amt.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'amt.gt.json'), JSON.stringify(GT));
  await b.close();
})();
