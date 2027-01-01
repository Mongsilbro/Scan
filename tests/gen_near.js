// 시험용 PDF 생성 (tests/fixtures/near.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_near.js
// 찾을 낱말 사이에 조사·다른 말이 낀 공문·표 4쪽(200dpi 회색조, 번짐·잡음·약한 기울기). 4쪽은 같은 낱말이 다른 문장·다른 뜻으로 흩어진 쪽
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = [
  { title: '공용차량 운영 안내', body: ['공용차량의 관리에 관한 규정에 따라 배차 신청은 하루 전까지 한다.', '보조금을 교부받은 자는 정산 보고서를 기한 안에 낸다.', '개인정보의 안전한 처리를 위하여 담당자를 지정한다.', '주민 의견을 수렴한 결과는 다음 달에 공개한다.'] },
  { title: '부서별 추진 과제', rows: [['과제 이름', '담당 부서', '예산액'], ['청년 예비 창업자 지원', '일자리경제과', '35,420'], ['노후 상수도관 단계별 교체', '상수도사업소', '20,263'], ['전통시장 및 골목상권 활성화', '지역경제과', '12,026'], ['어린이 보호구역 정비', '교통행정과', '8,750']] },
  { title: '민간위탁 사무 처리 지침', body: ['수탁기관의 선정은 심의위원회에서 정한다.', '위탁 사무의 성과를 평가하여 재계약 여부를 결정한다.', '보조금 정산 기한은 사업이 끝난 뒤 두 달로 한다.', '공용차량 관리 규정은 따로 정한다.', '시설물은 안전 점검을 해마다 받는다.'] },
  { title: '헷갈리는 쪽', body: ['공용차량은 본관 지하에 둔다. 문서 관리 담당은 총무과이다.', '보조금은 분기마다 나누어 지급하며 계약 대금 정산과는 다르다.', '청년 회의는 매달 연다. 창업 상담은 지원 대상이 아니다.', '개인정보 보호 교육은 온라인으로 하고 민원 처리는 방문으로 한다.', '주민 자치회에서 나온 여러 가지 의견은 따로 모아 수렴한다.'] }];
// 찾을 말마다 기대하는 쪽(같은 뜻으로 적힌 곳)
const KEY = [['공용차량 관리 규정', [1, 3]], ['공용차량 관리에 관한 규정', [1, 3]], ['공용차량의 관리', [1, 3]], ['보조금 정산', [1, 3]], ['보조금 정산 기한', [1, 3]], ['개인정보 처리', [1]], ['개인정보 안전 처리', [1]], ['주민 의견 수렴', [1]], ['의견 수렴 결과', [1]],
  ['청년 창업 지원', [2]], ['상수도관 교체', [2]], ['노후 상수도관 교체', [2]], ['전통시장 활성화', [2]], ['보호구역 정비', [2]], ['수탁기관 선정', [3]], ['위탁 사무 평가', [3]], ['성과 평가', [3]], ['시설물 안전 점검', [3]], ['창업 상담', [4]], ['공용차량 정산', []], ['청년 상담', []], ['수탁기관 평가', []], ['어린이 활성화', []]];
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
  await p.pdf({ path: path.join(FX, 'near.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'near.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'near.gt.json'), JSON.stringify(GT));
  await b.close();
})();
