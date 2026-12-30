// 시험용 PDF 생성 (tests/fixtures/date.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_date.js
// 같은 날짜를 여러 표기로 적은 공문·표 4쪽(200dpi 회색조, 번짐·잡음·약한 기울기). 헷갈리는 숫자(2026. 1. 12. 와 2026. 11. 2., 고시 번호, 금액)도 넣음
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = [
  { title: '보조금 교부 결정 통지', body: ['시행일자: 2026. 3. 5.', '교부 신청서는 2026년 4월 20일까지 제출합니다.', '사업 기간: 2026. 5. 11.(월) ~ 8. 14.(금)', '담당 부서: 지역경제과', '관련 고시: 제2026-9호'] },
  { title: '계약 현황', rows: [['계약 이름', '계약일', '준공일', '금액'], ['청사 외벽 보수', '2026.03.05', '2026.08.14', '35,420'], ['도서관 조명 교체', '2026.01.12', '2026.04.20', '20,263'], ['하천 산책로 정비', '2026-06-30', '2026-11-02', '112,026']] },
  { title: '민간위탁 협약서', body: ["협약 체결일은 '26. 3. 5. 로 한다.", '위탁 기간은 2026년 6월 30일부터 2027년 6월 29일까지로 한다.', '정산 보고서는 11월 2일까지 낸다.', '물가 상승률은 3.5퍼센트로 본다.', '협약 금액은 금 2,026,350원으로 한다.'] },
  { title: '위원회 회의 일정', rows: [['회차', '날짜', '장소', '비고'], ['제1차', '2026. 1. 12.', '본관 대회의실', '위원 위촉'], ['제2차', '2026. 5. 11.', '별관 소회의실', '중간 보고'], ['제3차', '2026. 11. 2.', '본관 대회의실', '결과 보고']] }];
// 날짜마다 기대하는 쪽
const KEY = [['2026. 3. 5.', [1, 2, 3]], ['2026년 3월 5일', [1, 2, 3]], ['2026-03-05', [1, 2, 3]], ["'26.3.5.", [1, 2, 3]], ['20260305', [1, 2, 3]], ['2026. 4. 20.', [1, 2]], ['2026.04.20', [1, 2]],
  ['2026년 8월 14일', [1, 2]], ['2026. 8. 14.', [1, 2]], ['2026. 5. 11.', [1, 4]], ['2026년 5월 11일', [1, 4]], ['2026. 1. 12.', [2, 4]], ['2026. 11. 2.', [2, 4]], ['2026년 11월 2일', [2, 4]],
  ['2026. 6. 30.', [2, 3]], ['11월 2일', [2, 3, 4]], ['2026년 6월', [2, 3]], ['2026. 9.', []], ['3. 5.', [1, 2, 3]], ['3월 5일', [1, 2, 3]]];
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<meta charset="utf-8"><link rel="stylesheet" href="file://${NM}/@fontsource/noto-sans-kr/700.css"><style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:150px 110px;transform:rotate(${[0.3, -0.4, 0.2, -0.2][i]}deg);font:700 32px 'Noto Sans KR'}
      h1{font-size:52px;text-align:center;margin:0 0 60px}p{line-height:1.8;margin:22px 0}table{border-collapse:collapse;width:100%}td{border:3px solid #000;padding:24px 10px;text-align:center}</style>
      <div class="page"><h1>${g.title}</h1>${(g.body || []).map(t => `<p>${t}</p>`).join('')}${g.rows ? `<table>${g.rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : ''}</div>`);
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
  await p.pdf({ path: path.join(FX, 'date.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'date.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'date.gt.json'), JSON.stringify(GT));
  await b.close();
})();
