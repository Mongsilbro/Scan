// 시험용 PDF 생성 (tests/fixtures/stamp.pdf, .json, .gt.json). 필요한 것: npm ci 뒤 node tests/gen_stamp.js
// 색 있는 스캔에서 도장이 글자를 덮은 쪽: 1쪽 공문(기관장 이름 위 네모 직인·접수인), 2쪽 결재란·표(둥근 도장, 빨간 강조 글씨와 분홍·진한 칸도 섞음), 3쪽 계약서(이름 위 도장 여러 개·파란 도장)
// [쪽 목록.json] [이름] 을 주면 그 내용으로 만듦. 도장: [왼쪽, 위, 크기, 모양(sq|ci|re), 색, 글, 기울기]
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const NM = path.resolve(__dirname, '../node_modules'), FX = path.join(__dirname, 'fixtures');
const RED = '#d8303c', BLUE = '#2f4fc4';
const PG = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2])) : [
  { html: `<h1>한 빛 시 청</h1><p>수신  수신자 참조</p><p>제목  공공시설 안전점검 결과 제출 요청</p><p>1. 시설관리과-2041호와 관련됩니다.</p><p>2. 관내 체육관과 도서관의 안전점검 결과를 붙임 서식에 따라 제출하여 주시기 바랍니다.</p><p>붙임  점검표 서식 1부.  끝.</p>
      <div style="font-size:58px;text-align:center;margin:110px 0 90px">한빛시 안전총괄국장</div><p>기안자 박서윤   검토자 최민재   결재 정하늘</p><p>시행 시설관리과-2317   접수 총무담당관-884</p>`,
    st: [[1015, 0.5, 190, 'sq', RED, '한빛시안전총괄국장인', 2], [820, 0.86, 150, 're', RED, '접수 2028.3.14.', -4]], at: ['안전총괄국장', '접수 총무'], key: ['공공시설 안전점검 결과', '한빛시 안전총괄국장', '안전총괄국장', '총무담당관-884', '시설관리과-2317', '검토자 최민재'] },
  { html: `<h1>물품 검수 조서</h1><table style="width:62%;margin-left:38%"><tr><td>담당 이도현</td><td>팀장 오세린</td><td>과장 한지우</td></tr></table><p style="color:#d02020">※ 검수 기한을 반드시 지켜 주시기 바랍니다</p><table><tr style="background:#f6c4c4"><td>품명</td><td>수량</td><td>금액</td><td>납품 업체</td></tr><tr><td>회의용 탁자</td><td>24</td><td>(8,640)</td><td>나래가구</td></tr><tr><td>이동식 칠판</td><td>15</td><td>(3,750)</td><td>다온교구</td></tr><tr style="color:#d02020"><td>접이식 의자</td><td>120</td><td>(5,280)</td><td>변경 납품</td></tr><tr><td>휴대용 확성기</td><td>30</td><td>(2,910)</td><td>누리음향</td></tr><tr style="background:#a02028;color:#fff"><td>합계 금액</td><td>189</td><td>(20,580)</td><td>부가세 포함</td></tr></table><p>위와 같이 물품을 검수하였음을 확인합니다.</p><p style="text-align:right">검수 공무원 행정주사 강예준</p>`,
    st: [[0, 0, 84, 'ci', RED, '이도현인', -8], [0, 0, 84, 'ci', RED, '오세린인', 5], [0, 0, 84, 'ci', RED, '한지우인', 3], [0, 0, 170, 'sq', RED, '물품검수전용도장', -3], [0, 0, 96, 'ci', RED, '강예준인', 6]], at: ['이도현', '오세린', '한지우', '다온교구', '강예준'], key: ['담당 이도현', '팀장 오세린', '과장 한지우', '검수 기한을 반드시', '다온교구', '나래가구', '접이식 의자', '변경 납품', '누리음향', '합계 금액', '부가세 포함', '행정주사 강예준', '납품 업체'] },
  { html: `<h1>용역 표준 계약서</h1><p>제1조(목적) 이 계약은 하천 수질 조사 용역의 수행에 필요한 사항을 정한다.</p><p>제2조(기간) 용역 기간은 착수일부터 백오십 일로 한다.</p><p>제3조(대금) 계약 대금은 금 사천이백만 원으로 하고 준공 검사 뒤 지급한다.</p><p style="margin-top:90px">발주자  푸른군 재무관  윤태경</p><p>수급자  맑은물연구소 대표  서가온</p><p>보증인  새벽엔지니어링 대표  문시우</p><p style="margin-top:80px">계약 담당 경리팀 조은별</p>`,
    st: [[0, 0, 160, 'sq', RED, '푸른군재무관의인', 3], [0, 0, 120, 'ci', RED, '맑은물연구소대표', -5], [0, 0, 110, 'ci', RED, '새벽엔지니어링', 4], [0, 0, 100, 'ci', BLUE, '확인필', 0]], at: ['윤태경', '서가온', '문시우', '조은별'], key: ['하천 수질 조사 용역', '푸른군 재무관', '윤태경', '서가온', '맑은물연구소 대표', '문시우', '새벽엔지니어링 대표', '경리팀 조은별', '준공 검사'] }];
(async () => {
  const name = process.argv[3] || 'stamp';
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1654, height: 2339 } }), imgs = [], KEY = [], GT = [];
  for (const [i, g] of PG.entries()) {
    const tmp = path.join(FX, '_gen.html');
    fs.writeFileSync(tmp, `<!doctype html><meta charset="utf-8">${['noto-sans-kr/500', 'noto-sans-kr/700', 'nanum-myeongjo/800'].map(f => `<link rel="stylesheet" href="file://${NM}/@fontsource/${f}.css">`).join('')}<style>body{margin:0;background:#fff}.page{position:absolute;inset:0;padding:150px 130px;transform:rotate(${[0.3, -0.4, 0.2][i % 3]}deg);font:500 30px 'Noto Sans KR'}
      h1{font-size:56px;text-align:center;margin:0 0 60px}p{line-height:1.7;margin:18px 0;white-space:pre-wrap}table{border-collapse:collapse;width:100%;margin:40px 0}td{border:3px solid #000;padding:20px 8px;text-align:center}
      .st{position:absolute;box-sizing:border-box;mix-blend-mode:multiply;font-family:'Nanum Myeongjo';font-weight:800;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;text-align:center;line-height:1.05;overflow:hidden}</style><div class="page">${g.html}</div>`);
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(400); fs.unlinkSync(tmp);
    GT.push(await p.evaluate(() => document.body.innerText)); KEY.push(g.key);
    await p.evaluate(g => {      // 도장: at 의 글자 오른쪽 절반에 걸치게 놓음(실제 직인은 이름 끝 글자에 걸쳐 찍음)
      for (const [k, [, , sz, kind, col, txt, rot]] of g.st.entries()) {
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let nd, r;
        while ((nd = w.nextNode())) { const s = nd.data.indexOf(g.at[k]); if (s >= 0) { const q = document.createRange(); q.setStart(nd, s); q.setEnd(nd, s + g.at[k].length); r = q.getBoundingClientRect(); break; } }
        const W = kind === 're' ? sz * 1.7 : sz, H = kind === 're' ? sz * 0.6 : sz, n = kind === 're' ? txt.length / 2 : Math.ceil(Math.sqrt(txt.length)), d = document.createElement('div'); d.className = 'st';
        d.style.cssText = `width:${W}px;height:${H}px;left:${r.right - W * 0.72}px;top:${(r.top + r.bottom) / 2 - H * 0.48}px;border:${Math.max(4, sz * 0.035)}px solid ${col};color:${col};border-radius:${kind === 'ci' ? '50%' : '4px'};transform:rotate(${rot}deg);font-size:${kind === 'ci' ? sz * 0.62 / n : kind === 're' ? sz * 0.2 : sz * 0.84 / n}px;padding:${kind === 'ci' ? sz * 0.1 : 0}px`;
        d.textContent = txt; document.body.append(d); d.style.wordBreak = 'break-all';
      } }, g);
    await p.waitForTimeout(200); await p.evaluate(() => document.fonts.ready);
    const png = (await p.screenshot()).toString('base64');
    imgs.push(await p.evaluate(async ({ png, sd }) => {     // 번짐 → 종이색(약간 누런 흰색)·글자 40 → 잡음 → JPEG(색은 반 해상도)
      const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.filter = 'blur(0.9px)'; x.drawImage(img, 0, 0);
      const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let s = sd; const r = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648, P = [240, 238, 230];
      for (let i = 0; i < d.length; i += 4) { const e = (r() + r() + r() - 1.5) * 16; for (let k = 0; k < 3; k++) d[i + k] = 38 + d[i + k] * (P[k] - 38) / 255 + e; }
      x.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', 0.6); }, { png, sd: i + 5 }));
  }
  await p.setContent('<style>body{margin:0}</style>' + imgs.map(i => `<img src="${i}" style="width:100%;height:296mm;display:block;break-inside:avoid">`).join(''));
  await p.pdf({ path: path.join(FX, name + '.pdf'), format: 'A4', margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  fs.writeFileSync(path.join(FX, name + '.json'), JSON.stringify(KEY)); fs.writeFileSync(path.join(FX, name + '.gt.json'), JSON.stringify(GT));
  await b.close();
})();
