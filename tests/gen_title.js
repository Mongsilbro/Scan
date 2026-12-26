// 시험용 PDF 생성 (tests/fixtures/title.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_title.js
// 큰 제목(28~52pt)이 있는 쪽: 1쪽 표지, 2쪽 테두리 상자 안 제목과 본문, 3쪽 큰 제목 아래 표. 회색조 스캔 느낌(번짐·잡음·약한 기울기)
// [쪽 목록.json] [이름] 을 주면 그 내용으로 만듦. 쪽: { kind: 'cover'|'box'|'table', font: 'sans'|'black'|'serif', lines: [[글, 픽셀 크기(200dpi)]...], body: [...], rows: [[...]], key: [...] }
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const PG = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])) : [
  { kind: 'cover', font: 'sans', lines: [['2028회계연도', 92], ['지방재정 집행실태', 128], ['점검결과 보고서', 128], ['2028. 3.', 72], ['기획재정담당관', 104]] },
  { kind: 'box', font: 'black', lines: [['어린이 통학버스 안전대책', 100]], body: ['추진 배경|84', '통학버스 승하차 사고가 해마다 되풀이되어 운전자 교육과 차량 점검을 강화할 필요가 있음', '시군구별로 운행 노선과 정류 지점을 다시 조사하고 위험 구간에는 안내 인력을 배치함', '세부 계획|84', '운전자와 동승 보호자는 해마다 네 시간 이상 안전 교육을 받아야 함', '하차 확인 장치가 고장 난 차량은 수리를 마칠 때까지 운행을 중지함'] },
  { kind: 'table', font: 'sans', lines: [['체육시설 이용료 현황', 112]], rows: [['시설 이름', '이용료', '관리 부서', '비고'], ['시민 수영장', '(4,500)', '체육진흥과', '월요일 휴관'], ['실내 배드민턴장', '(3,200)', '시설관리공단', '예약제 운영'], ['어르신 게이트볼장', '(1,000)', '노인복지과', '무료 개방 시간 있음'], ['청소년 암벽장', '(6,700)', '청소년과', '보호자 동반']] }];
(async () => {
  const name = process.argv[3] || 'title';
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], KEY = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const ff = g.font === 'serif' ? "800 26px 'Nanum Myeongjo'" : `${g.font === 'black' ? 900 : 700} 26px 'Noto Sans KR'`;
    const ls = g.lines.map(([t, s]) => `<div style="font-size:${s}px;line-height:1.35;text-align:center;${g.kind === 'cover' ? 'margin:70px 0' : ''}">${t}</div>`).join('');
    const body = (g.body || []).map(t => { const [s, z] = t.split('|'); return z ? `<div style="font-size:${z}px;margin:50px 0 20px">${s}</div>` : `<p style="font-size:30px;line-height:1.7;margin:16px 0">${s}</p>`; }).join('');
    const tb = g.rows ? `<table>${g.rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : '';
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<meta charset="utf-8">${['noto-sans-kr/700', 'noto-sans-kr/900', 'nanum-myeongjo/800'].map(f => `<link rel="stylesheet" href="file://${NM}/@fontsource/${f}.css">`).join('')}<style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:${g.kind === 'cover' ? 380 : 150}px 110px;transform:rotate(${[0.3, -0.4, 0.2][i % 3]}deg);font:${ff}}
      .box{border:4px solid #000;padding:24px 10px;margin-bottom:50px}table{border-collapse:collapse;width:100%;margin-top:50px}td{border:3px solid #000;padding:22px 10px;text-align:center}</style>
      <div class="page">${g.kind === 'box' ? `<div class="box">${ls}</div>` : ls}${body}${tb}</div>`);
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400); await p.evaluate(() => document.fonts.ready); fs.unlinkSync(tmp);
    GT.push(await p.evaluate(() => document.body.innerText));
    KEY.push(g.key || [...g.lines.map(l => l[0]), ...(g.body || []).filter(t => t.includes('|')).map(t => t.split('|')[0]), ...(g.rows || []).slice(1).flatMap(r => r.slice(0, 2))]);
    const png = (await p.screenshot()).toString('base64');
    imgs.push(await p.evaluate(async ({ png, sd }) => {     // 번짐 → 회색조(글자 40·종이 235) → 잡음 → JPEG
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.filter = 'blur(0.9px)'; x.drawImage(img, 0, 0);
      const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let s = sd; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let i = 0; i < d.length; i += 4) { const v = 40 + (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) * 195 / 255 + (r() + r() + r() - 1.5) * 16; d[i] = d[i + 1] = d[i + 2] = v; }
      x.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.6); }, { png, sd: i + 5 }));
  }
  await p.setContent('<style>body{margin:0}</style>' + imgs.map(i => `<img src="${i}" style="width:100%;height:296mm;display:block;break-inside:avoid">`).join(''));
  await p.pdf({ path: path.join(FX, name + '.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, name + '.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, name + '.gt.json'), JSON.stringify(GT));
  await b.close();
})();
