// 시험용 PDF 생성 (tests/fixtures/round.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_round.js
// 보고서 본문의 반올림·버림 금액(약 618억원, 1,234억여원)과 그 근거인 표(백만원·천원·원) 4쪽. 반올림 범위를 살짝 벗어난 금액과 같은 숫자의 인원도 넣음
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = [
  { title: '재정 운용 보고', body: ['올해 도로 정비 예산은 약 618억원이다.', '복지 분야는 1,234억여원으로 늘었다.', '청사 이전비는 27억원 정도로 본다.', '행사 참여 인원은 618명이다.', '홍보비는 약 6억원을 편성하였다.'] },
  { title: '분야별 세출 예산', unit: '(단위: 백만원)', rows: [['분야', '예산액', '전년도'], ['도로 정비', '61,821', '59,304'], ['복지', '123,478', '118,652'], ['홍보', '587', '655'], ['문화', '61,920', '45,117']] },
  { title: '사업별 집행 내역', unit: '(단위: 천원)', rows: [['사업명', '계약액', '집행액'], ['청사 이전', '2,713,540', '1,986,200'], ['도로 정비', '61,820,934', '45,117,300'], ['하천 준설', '842,615', '333,218']] },
  { title: '계약 현황', unit: '(단위: 원)', rows: [['계약 이름', '계약 금액', '선금'], ['청사 이전 공사', '2,713,540,120', '842,615,300'], ['복지관 신축', '5,930,412,000', '1,779,123,600']] }];
// 금액마다 기대하는 쪽(같은 값·반올림하거나 버리면 같은 값). 빈 배열은 없어야 함
const KEY = [['약 618억원', [1, 2, 3]], ['618억원', [1, 2, 3]], ['618억여원', [1, 2, 3]], ['61,821백만원', [1, 2, 3]], ['61,820,934천원', [1, 2, 3]], ['1,234억원', [1, 2]], ['1,235억원', [2]], ['123,478백만원', [1, 2]],
  ['약 27억원', [1, 3, 4]], ['2,713,540,120원', [1, 3, 4]], ['27억 1천만원', [1, 3, 4]], ['약 6억원', [1, 2]], ['587백만원', [1, 2]], ['8억 4,261만원', [3, 4]], ['약 8억원', [3, 4]], ['59.3억원', [4]], ['451억원', [2, 3]], ['약 451억', [2, 3]],
  ['620억원', []], ['617억원', []], ['약 619억원', [2]], ['28억원', []], ['약 29억원', []], ['1,233억여원', []], ['6억원', [1]], ['27억원', [1]]];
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
  await p.pdf({ path: path.join(FX, 'round.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, 'round.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, 'round.gt.json'), JSON.stringify(GT));
  await b.close();
})();
