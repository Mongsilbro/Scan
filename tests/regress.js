// 회귀 테스트: node tests/regress.js dist/pdf-page-finder.html
// 네트워크를 모두 차단한 브라우저에서 시험용 PDF를 분석하고, 찾아야 할 쪽·위치 표시·결과 저장을 확인한다.
// 실패가 하나라도 있으면 종료 코드 1.
// P=1|2|3 으로 한 부분만(셋을 동시에 돌리면 빠름). 없으면 모두.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const FX = path.join(__dirname, 'fixtures');
const html = 'file://' + path.resolve(process.argv[2] || 'dist/pdf-page-finder.html');

// [파일, [검색어, 기대 결과(쪽 번호 배열, 빈 배열 = 없어야 함)]...]
const CASES = [
  ['scan.pdf', [['계약기간', [2]], ['손해 배상', [3]], ['payment', [2]], ['없는말', []]]],     // 깨끗한 스캔 3쪽
  ['text.pdf', [['텍스트검색', [1]]]],                                                          // 글자 정보가 있는 일반 PDF
  ['side.pdf', [['보증금 반환 청구', [1]], ['deposit', [1]]]],                                  // 옆으로 누운 쪽(위→아래)
  ['side_up.pdf', [['보증금 반환 청구', [1]]]],                                                 // 옆으로 누운 쪽(아래→위)
  ['flip.pdf', [['스마트공장 인력양성', [1]]]],                                                 // 위아래가 뒤집힌 표
  ['skew.pdf', [['첨단소재 국제협력', [1]], ['국가로봇 실증지원', [1]], ['지능형 국제협력', [2]]]],                // 4°(1쪽)·-3°(2쪽) 기울어진 표: 기울기를 바로잡지 않으면 앞의 둘은 못 찾음
  ['faint.pdf', [['바이오산업 공정용 소재개발', [1]], ['탄소중립 공정용 소재개발', [1]], ['첨단소재 국제협력', [1]]]],   // 흰 종이에 흐리고 얇은 글씨·잡티(table2 1·2쪽): 대비를 늘리면 셋 다 못 찾음
  ['fax.pdf', [['수소연료 인력양성', [1]], ['스마트공장 인력양성', [1]], ['바이오산업 공정용 소재개발', [1]]]],   // 100dpi 흑백 2값 팩스급(table2 1·2쪽): 키울 때 부드럽게 하지 않으면 셋 다 못 찾음
  ['shade.pdf', [['소계 일반회계', [1]], ['(98,765)', [1]], ['합계 총사업비', [1]], ['정책기획관', [2]], ['중점과제 확대', [2]], ['"추진현황"', [2]], ['전통시장 활성화', [2]]]],   // 음영 칸(1쪽 회색, 2쪽 어두운 바탕에 흰 글씨)·큰 굵은 제목: 바탕을 희게 되돌리지 않으면 음영 칸은 못 찾음
  ['dots.pdf', [['중점과제 환류', [2]], ['조직성과과', [2]], ['세외수입 징수', [3]], ['재난안전 훈련', [3]], ['안전총괄과', [3]], ['(45,210)', [1]]]],   // 흑백 2값 스캔에서 망점(점무늬)으로 바뀐 음영 칸
  ['title.pdf', [['지방재정 집행실태', [1]], ['점검결과 보고서', [1]], ['어린이 통학버스 안전대책', [2]], ['체육시설 이용료 현황', [3]], ['실내 배드민턴장', [3]]]],   // 28~46pt 큰 제목(표지·상자 안·표 위)
  ['stamp.pdf', [['한빛시 안전총괄국장', [1]], ['총무담당관-884', [1]], ['팀장 오세린', [2]], ['다온교구', [2]], ['검수 기한을 반드시', [2]], ['서가온', [3]], ['경리팀 조은별', [3]]]],   // 글자를 덮은 빨강·파랑 도장(직인·접수인·결재 도장), 빨간 강조 글씨는 그대로 읽어야 함
  ['hard2.pdf', [['"제11장"', [7]], ['"200"', []], ['"1000"', []]]],                               // 2단·영어 섞임: 1차가 영어를 숫자로 잘못 읽은 잡티로 숫자 검색이 엉뚱한 쪽에 걸리지 않아야 함
];

let fails = 0;
const P = process.env.P, part = n => !P || P === String(n);
if (P && !/^[123]$/.test(P)) { console.log('P 는 1, 2, 3 중 하나'); process.exit(1); }
const check = (ok, msg) => { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) fails++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  let net = 0;
  await ctx.route(/^https?:/, r => { net++; r.abort(); });
  const t = await ctx.newPage();
  t.on('pageerror', e => { console.log('  ✗ 페이지 오류: ' + e.message); fails++; });
  const analyze = async (file, query = '') => {   // query 가 null 이면 지금 화면 그대로(설정을 미리 바꿔 둘 때)
    if (query !== null) await t.goto(html + query);
    const t0 = Date.now();
    await t.setInputFiles('#file', path.join(FX, file));
    await t.waitForFunction(() => /분석 완료|불러왔습니다|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    return { sec: (Date.now() - t0) / 1000, status: await t.textContent('#status') };
  };
  const pagesFor = async q => {
    await t.fill('#q', q); await t.waitForTimeout(400);
    return (await t.$$eval('#chips .chip', els => els.map(e => parseInt(e.textContent, 10))));
  };

  if (part(1)) {
  for (const [file, qs] of CASES) {
    console.log(file);
    const r = await analyze(file, '?nocache=1');
    check(!/오류/.test(r.status), `분석 완료 (${r.sec.toFixed(1)}초)`);
    for (const [q, want] of qs) {
      const got = await pagesFor(q);
      check(JSON.stringify(got) === JSON.stringify(want), `"${q}" → [${got}] (기대 [${want}])`);
    }
    // 첫 검색어로 미리보기 위치 표시 확인
    const [q0, w0] = qs[0];
    if (w0.length) {
      await pagesFor(q0);
      await (await t.$('#chips .chip')).click(); await t.waitForTimeout(1200);
      const note = await t.textContent('#pvNote');
      check(/노란 상자/.test(note), `미리보기 위치 표시: ${note.slice(0, 40)}`);
      await t.click('#pvClose');
    }
  }

  console.log('날짜 표기');
  {
    // 정확히 찾은 쪽만(비슷한 표현 '?' 은 뺌). date.json 은 날짜마다 기대하는 쪽
    const exact = async q => { await pagesFor(q); return t.$$eval('#chips .chip', e => e.map(x => x.textContent).filter(x => !x.includes('?')).map(x => parseInt(x, 10))); };
    const KEY = JSON.parse(fs.readFileSync(path.join(FX, 'date.json')));
    const score = async () => { let ok = 0, n = 0; for (const [q, w] of KEY) { const g = await exact(q); n += w.length; ok += w.filter(x => g.includes(x)).length; } return [ok, n]; };
    await analyze('date.pdf', '?nocache=1');
    const [ok, n] = await score();
    check(ok >= n - 2, `표기가 다른 날짜 찾기 ${ok}/${n}`);
    for (const [q, w] of [["2026. 3. 5.", [1, 2, 3]], ['2026년 8월 14일', [1, 2]], ['20260305', [1, 2, 3]], ['3월 5일', [1, 2, 3]], ['"2026년 3월 5일"', []], ['2026.3.6.', []]]) {
      const g = await exact(q); check(JSON.stringify(g) === JSON.stringify(w), `${q} → [${g}] (기대 [${w}])`);
    }
    await exact('2026년 3월 5일'); check(/표기가 달라도 찾음/.test(await t.textContent('#summary')), '요약에 날짜로 찾았다고 표시');
    await (await t.$('#chips .chip')).click(); await t.waitForTimeout(1200);
    check(/노란 상자/.test(await t.textContent('#pvNote')) && (await t.$$eval('#pvText mark', e => e.map(x => x.textContent.replace(/\s/g, '')))).every(x => /^2026\.3\.5/.test(x)), '미리보기 상자·형광펜도 다른 표기 자리에');
    await t.click('#pvClose');
    // 글에서 날짜 뽑기: 기간의 뒤쪽은 연도를 물려받고, 소수·금액·고시 번호·전화·시각은 날짜가 아님
    for (const [s, w] of [['2026. 3. 5.(목) ~ 3. 9.(월)', '2026/3/5 2026/3/9'], ['2026. 1. 12.', '2026/1/12'], ['2026.11.2', '2026/11/2'], ['3.5% 1,202,635 제2026-3호 2026-9호 010-1234-5678 2026 3 5 2026. 13. 5.', ''], ['2026. 3. 5. 14:00', '2026/3/5'], ['3/5(목) 1. 2. 3.', '0/3/5'], ["'26. 3. 5. 26년 3월", '2026/3/5 2026/3/0']]) {
      const g = await t.evaluate(s => window.__dates(s).map(d => [d.y, d.m, d.d].join('/')).join(' '), s); check(g === w, `"${s}" → ${g || '날짜 없음'}`);
    }
    await analyze('date.pdf', '?nocache=1&dates=0');
    const [off] = await score(); check(off <= 20, `날짜 찾기를 끄면(?dates=0) ${off}/${n} — 시험 문서가 표기 차이를 시험하는지 확인`);
  }

  console.log('금액 표기');
  {
    const exact = async q => { await pagesFor(q); return t.$$eval('#chips .chip', e => e.map(x => x.textContent).filter(x => !x.includes('?')).map(x => parseInt(x, 10))); };
    const KEY = JSON.parse(fs.readFileSync(path.join(FX, 'amt.json')));    // 금액마다 기대하는 쪽
    const score = async () => { let ok = 0, n = 0, bad = 0; for (const [q, w] of KEY) { const g = await exact(q); n += w.length; ok += w.filter(x => g.includes(x)).length; bad += g.filter(x => !w.includes(x)).length; } return [ok, n, bad]; };
    await analyze('amt.pdf', '?nocache=1');
    const [ok, n, bad] = await score();
    check(ok >= n - 2 && bad === 0, `표기·단위가 다른 금액 찾기 ${ok}/${n}, 엉뚱한 쪽 ${bad}`);
    for (const [q, w] of [['"1억 2천만원"', []], ['35억', [4]], ['120,000', [1, 2, 3]], ['1억 3천만원', []]]) {      // 따옴표·숫자만은 적은 그대로(120,000 은 120,000,000 의 앞부분도), 원 없이 적으면 앞부분도
      const g = await exact(q); check(JSON.stringify(g) === JSON.stringify(w), `${q} → [${g}] (기대 [${w}])`);
    }
    await exact('1억 5,500만원'); check(/금액으로 보고 표기가 달라도 찾음/.test(await t.textContent('#summary')), '요약에 금액으로 찾았다고 표시');
    await (await t.$$('#chips .chip'))[1].click(); await t.waitForTimeout(1200);
    check(/노란 상자/.test(await t.textContent('#pvNote')) && (await t.$$eval('#pvText mark', e => e.map(x => x.textContent.replace(/[\s,.]/g, '')))).join().match(/^155000(,155000)?$/), "미리보기 상자·형광펜도 '단위: 천원' 표의 155,000 자리에");
    await t.click('#pvClose');
    // 글에서 금액 뽑기(원 단위): 인원·비율·연도는 금액이 아님. 괄호를 1 로 읽은 것(135,4561)과 '단위' 를 '단워' 로 읽은 것도
    for (const [s, w] of [['1억 2,000만원, 3천5백만 원, 1.2억원', '120000000 35000000 120000000'], ['금일억이천삼백만원정', '123000000'], ['120백만원 120,000천원 35억 4,200만원', '120000000 120000000 3542000000'], ['3만 5천 명, 1억 2천만 명, 12.5%, 2026년, 본관 일원', ''], ['(단위: 천원)\n120,000 35명 1,204 명', '120000000'], ['(단워:백만원)\n(9,021)\n135,4561\n135,456]', '35456000000 35456000000 9021000000'], ['(단위: 명)\n1,250,000', ''], ['1,250,000 1,250', '1250000']]) {
      const g = await t.evaluate(s => window.__money(s).join(' '), s); check(g === w, `"${s.replace(/\n/g, '⏎')}" → ${g || '금액 없음'}`);
    }
    await analyze('amt.pdf', '?nocache=1&amounts=0');
    const [off] = await score(); check(off <= 12, `금액 찾기를 끄면(?amounts=0) ${off}/${n} — 시험 문서가 표기 차이를 시험하는지 확인`);
  }

  console.log('반올림한 금액');
  {
    const KEY = JSON.parse(fs.readFileSync(path.join(FX, 'round.json')));    // 금액마다 기대하는 쪽. 글자가 비슷한 것('?')은 세지 않음
    const chips = async q => { await pagesFor(q); return (await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).filter(x => !x.includes('?')); };
    const score = async () => { let ok = 0, n = 0, bad = 0; for (const [q, w] of KEY) { const g = (await chips(q)).map(x => parseInt(x, 10)); n += w.length; ok += w.filter(x => g.includes(x)).length; bad += g.filter(x => !w.includes(x)).length; } return [ok, n, bad]; };
    await analyze('round.pdf', '?nocache=1');
    const [ok, n, bad] = await score();
    check(ok >= n - 1 && bad === 0, `반올림·버림한 금액 찾기 ${ok}/${n}, 엉뚱한 쪽 ${bad}`);
    for (const [q, w] of [['약 618억원', '1쪽,2쪽 ≈,3쪽 ≈'], ['61,821백만원', '1쪽 ≈,2쪽,3쪽 ≈'], ['"618억원"', '1쪽'], ['27억원', '1쪽']]) { const g = (await chips(q)).join(); check(g === w, `${q} → [${g}] (기대 [${w}])`); }
    await chips('약 618억원'); check(/반올림하면 같은 금액 2개 페이지/.test(await t.textContent('#summary')), '요약에 반올림 금액 표시');
    await (await t.$$('#chips .chip'))[1].click(); await t.waitForTimeout(1200);
    const marks = await t.$$eval('#pvText mark', e => e.map(x => x.textContent.replace(/[\s,.]/g, '')));
    check(/노란 상자/.test(await t.textContent('#pvNote')) && marks.length && marks.every(x => x === '61821'), `미리보기 상자·형광펜도 표의 61,821 자리에 (${marks})`);
    await t.click('#pvClose');
    const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
    check(/,2,,반올림 금액,1,/.test(fs.readFileSync(await dl.path(), 'utf8')), 'CSV 일치 칸에 "반올림 금액"');
    await t.uncheck('#fuzzy'); check((await chips('약 618억원')).join() === '1쪽', "'비슷한 표현도 찾기'를 끄면 같은 값만"); await t.check('#fuzzy');
    await analyze('round.pdf', '?nocache=1&round=0');
    const [off] = await score(); check(off <= 20, `반올림 찾기를 끄면(?round=0) ${off}/${n} — 시험 문서가 이 차이를 시험하는지 확인`);
  }

  console.log('떨어진 낱말');
  {
    const KEY = JSON.parse(fs.readFileSync(path.join(FX, 'near.json')));    // 찾을 말마다 기대하는 쪽
    const score = async () => { let ok = 0, n = 0, bad = 0; for (const [q, w] of KEY) { const g = await pagesFor(q); n += w.length; ok += w.filter(x => g.includes(x)).length; bad += g.filter(x => !w.includes(x)).length; } return [ok, n, bad]; };
    const chips = async q => { await pagesFor(q); return (await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).join(); };
    await analyze('near.pdf', '?nocache=1');
    const [ok, n, bad] = await score();
    check(ok >= n - 1 && bad === 0, `사이에 조사·다른 말이 낀 낱말 찾기 ${ok}/${n}, 엉뚱한 쪽 ${bad}`);
    for (const [q, w] of [['공용차량 관리 규정', '1쪽 ≈,3쪽'], ['"공용차량 관리 규정"', '3쪽'], ['규정 공용차량', ''], ['상수도관 교체 2', '']]) { const g = await chips(q); check(g === w, `${q} → [${g}] (기대 [${w}])`); }
    await chips('공용차량 관리 규정'); check(/낱말이 떨어진 곳 1개 페이지/.test(await t.textContent('#summary')), '요약에 낱말이 떨어진 곳 표시');
    await (await t.$('#chips .chip')).click(); await t.waitForTimeout(1200);
    const marks = await t.$$eval('#pvText mark', e => e.map(x => x.textContent.replace(/\s/g, '')));
    check(/노란 상자/.test(await t.textContent('#pvNote')) && marks.length && marks.every(x => x === '공용차량의관리에관한규정'), `미리보기 상자·형광펜도 떨어진 낱말 자리에 (${marks})`);
    await t.click('#pvClose');
    const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
    check(/,1,,낱말 떨어짐,1,/.test(fs.readFileSync(await dl.path(), 'utf8')), 'CSV 일치 칸에 "낱말 떨어짐"');
    await t.fill('#q', '보조금 정산 기한, -공용차량의 관리'); await t.waitForTimeout(400);      // 빼는 말은 정확히 있는 쪽만
    check((await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).join() === '3쪽', '빼는 말은 정확히 있는 쪽(1쪽)만 뺌');
    await t.uncheck('#fuzzy'); check(await chips('공용차량 관리 규정') === '3쪽', "'비슷한 표현도 찾기'를 끄면 정확한 것만"); await t.check('#fuzzy');
    await analyze('near.pdf', '?nocache=1&near=0');
    const [off] = await score(); check(off <= 12, `떨어진 낱말 찾기를 끄면(?near=0) ${off}/${n} — 시험 문서가 이 차이를 시험하는지 확인`);
  }

  console.log('문서에 적힌 쪽 번호');
  {
    // table2: 쪽 아래 "- 32 -" … "- 36 -" (2~6쪽). 1쪽 "- 31 -"은 판독이 34로 틀려 앞뒤와 안 맞으니 비워야 함
    await analyze('table2.pdf', '?nocache=1');
    await t.fill('#q', '의료기기 기반구축'); await t.waitForFunction(() => /"의료기기 기반구축"/.test(document.getElementById('summary').textContent));
    const sm = await t.$$eval('#hits .hit small', e => e.map(x => x.textContent));
    check(sm.length === 1 && /문서 쪽 번호 33/.test(sm[0]), `결과에 문서 쪽 번호: ${sm}`);
    await (await t.$('#chips .chip')).click(); await t.waitForTimeout(800);
    check(/3쪽 \/ 전체 6쪽 \(문서 쪽 번호 33\)/.test(await t.textContent('#pvTitle')), `미리보기 제목: ${await t.textContent('#pvTitle')}`);
    await t.click('#pvClose');
    await t.fill('#q', '수소연료 인력양성, 의료기기 기반구축'); await t.waitForTimeout(400);
    const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
    const csv = require('fs').readFileSync(await dl.path(), 'utf8').split(/\r\n/);
    check(/문서 쪽 번호/.test(csv[0]) && csv.some(r => /^의료기기 기반구축,table2\.pdf,3,33,/.test(r)) && csv.some(r => /^수소연료 인력양성,table2\.pdf,1,,/.test(r)), `CSV에 문서 쪽 번호 칸 (${csv.slice(1).map(r => r.split(',').slice(2, 4).join('/')).join(' ')})`);
    const lab = await t.evaluate(() => window.__labels()[0].map(x => x.join('→')).join(' '));
    check(lab === '2→32 3→33 4→34 5→35 6→36', `쪽 번호 읽기: ${lab}`);
    // 표 행 복사: 찾은 말이 든 행을 칸마다 탭으로 나눠 복사. 괄호를 1·] 로 읽은 금액 "(6,606)" "(35,456)"도 바로잡아야 함
    console.log('표 행 복사');
    for (const [q, cell, amt] of [['의료기기 기반구축', '의료기기', '(8,000)'], ['국가로봇 기술개발', '국가로봇', '(6,606)'], ['지능형 공정용 소재개발', '지능형', '(35,456)']]) {
      await t.fill('#q', q); await t.waitForFunction(x => document.getElementById('summary').textContent.includes(x), q);
      await t.click('#hits .hit .row-copy'); await t.waitForFunction(() => /복사했습니다/.test(document.querySelector('#hits .row-copy').textContent));
      const c = await t.evaluate(() => navigator.clipboard.readText()), cells = c.split('\t');
      check(!c.includes('\n') && cells.length === 4 && cells[1].startsWith(cell) && cells[1].endsWith(amt) && /부$/.test(cells[2]) && /복사한 행\(1\)/.test(await t.textContent('#hits .row-note')), `"${q}" 행 복사: ${c.replace(/\t/g, ' │ ').slice(0, 70)}`);
    }
    // 찾은 행 저장: 목록의 말마다 표 행을 칸마다 나눠 한 CSV로, 못 찾은 말은 '없음'
    {
      await t.fill('#q', '의료기기 기반구축, 국가로봇 기술개발, 수소연료 인력양성, 없는말'); await t.waitForFunction(() => /낱말 4개/.test(document.getElementById('summary').textContent));
      const t0 = Date.now(), [dl] = await Promise.all([t.waitForEvent('download', { timeout: 60000 }), t.click('#rowsRes')]);
      const rows = require('fs').readFileSync(await dl.path(), 'utf8').replace(/^\ufeff/, '').split(/\r\n/).map(r => r.split(','));
      const row = q => rows.filter(r => r[0] === q);
      const ok = rows[0].slice(0, 6).join(',') === '찾은 말,파일,쪽,문서 쪽 번호,일치,칸1' && row('의료기기 기반구축').length === 1 && row('의료기기 기반구축')[0].slice(1, 4).join('/') === 'table2.pdf/3/33'
        && row('국가로봇 기술개발').length >= 1 && rows.some(r => r[0] === '없는말' && r[4] === '없음') && row('의료기기 기반구축')[0].join(',').includes('기반구축 (8,000)') && row('국가로봇 기술개발').some(r => r.join(',').includes('기술개발 (6,606)')) && row('수소연료 인력양성').some(r => r.join(',').includes('(61,821)'));
      check(ok && await t.$eval('#rowsRes', e => !e.disabled && e.textContent === '찾은 행 저장'), `찾은 행 저장 (${((Date.now() - t0) / 1000).toFixed(1)}초): ${rows.slice(1).map(r => r.slice(5).join(' ')).join(' | ').slice(0, 120)}`);
    }
    // hard2: 적힌 번호가 PDF 쪽과 같으면 따로 보이지 않음
    await analyze('hard2.pdf', '?nocache=1');
    await t.fill('#q', '"제11장"'); await t.waitForFunction(() => /제11장/.test(document.getElementById('summary').textContent));
    check(!/문서 쪽 번호/.test(await t.textContent('#hits')), '번호가 PDF 쪽과 같으면 따로 안 보임');
    await t.click('#hits .hit .row-copy'); await t.waitForFunction(() => /표가 아니라/.test(document.querySelector('#hits .row-copy').textContent));
    { const c = await t.evaluate(() => navigator.clipboard.readText()); check(/제\s*11\s*장/.test(c) && !c.includes('\t') && !c.includes('\n'), `표가 아닌 쪽은 찾은 줄만 복사: ${c.slice(0, 40)}`); }
    { const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#rowsRes')]); const r = require('fs').readFileSync(await dl.path(), 'utf8').replace(/^\ufeff/, '').split(/\r\n/);
      check(r.length === 2 && /^제11장,hard2\.pdf,7,,정확히,.*제\s*11\s*장/.test(r[1]), `표가 아닌 쪽은 찾은 행 저장에 찾은 줄: ${r[1].slice(0, 50)}`); }
  }

  console.log('결과 저장');
  await t.goto(html); await t.click('#clearCache'); await t.waitForTimeout(200);
  const first = await analyze('scan.pdf');
  const again = await analyze('scan.pdf');
  check(/불러왔습니다/.test(again.status) && again.sec < 3, `다시 열면 저장된 결과 사용 (${first.sec.toFixed(1)}초 → ${again.sec.toFixed(1)}초)`);
  check(JSON.stringify(await pagesFor('손해 배상')) === '[3]', '저장된 결과로도 검색됨');
  await t.click('#clearCache');

  }
  if (part(3)) {
  console.log('분석할 쪽');
  {
    await t.goto(html); await t.click('#clearCache'); await t.waitForTimeout(200);
    await t.fill('#range', '2');
    const r1 = await analyze('scan.pdf', null);
    check(/분석 완료: 2쪽 \(1쪽, 전체 3쪽 중\)/.test(r1.status), `적은 쪽만 분석: ${r1.status.slice(0, 40)}`);
    check(JSON.stringify(await pagesFor('계약기간')) === '[2]' && JSON.stringify(await pagesFor('손해 배상')) === '[]' && /분석한 1\/3쪽 기준/.test(await t.textContent('#summary')), `범위 밖 쪽은 찾지 않고 요약에 표시: ${await t.textContent('#summary')}`);
    await t.evaluate(() => { window.__st = []; new MutationObserver(() => window.__st.push(document.getElementById('status').textContent)).observe(document.getElementById('status'), { childList: true, characterData: true, subtree: true }); });
    await t.fill('#range', '2-3'); await t.dispatchEvent('#range', 'change');
    await t.waitForFunction(() => /분석 완료/.test(document.getElementById('status').textContent) && window.__st.length, null, { timeout: 600000 });
    const st2 = await t.textContent('#status'), seen = await t.evaluate(() => window.__st.join(' | '));
    check(/분석 완료: 2-3쪽 \(2쪽, 전체 3쪽 중\)/.test(st2) && /정밀 판독 1\/1쪽/.test(seen) && !/\d\/2쪽/.test(seen), `범위를 넓히면 새 쪽만 분석: ${st2.slice(0, 40)}`);
    check(JSON.stringify(await pagesFor('손해 배상')) === '[3]' && JSON.stringify(await pagesFor('계약기간')) === '[2]', '넓힌 범위의 쪽도 찾음(앞서 분석한 쪽 그대로)');
    check(/2-3쪽만/.test(await t.textContent('#docs .doc small')), '파일 목록에 분석한 쪽 표시');
    await t.goto(html); await t.fill('#range', '3');
    const r3 = await analyze('scan.pdf', null);
    check(/불러왔습니다 \(2-3쪽, 2\/3쪽/.test(r3.status), `적은 쪽을 담은 저장된 결과를 불러옴: ${r3.status.slice(0, 40)}`);
    await t.fill('#range', '가나'); await t.dispatchEvent('#range', 'change');
    check(/알아볼 수 없습니다: 가나/.test(await t.textContent('#status')) && await t.getAttribute('#range', 'aria-invalid') === 'true', '알아볼 수 없는 쪽 적기 안내');
    await t.click('#clearCache');
  }

  }
  if (part(2)) {
  console.log('중간 저장·이어서 분석');
  {
    const recs = () => t.evaluate(() => new Promise(ok => { const q = indexedDB.open('pdf-page-finder', 1); q.onsuccess = () => { const g = q.result.transaction('docs').objectStore('docs').getAll(); g.onsuccess = () => { q.result.close(); ok(g.result.map(r => ({ mid: r.key.endsWith('|~'), n: r.pages.length, fin: r.pages.filter(p => p.f !== 0).length }))); }; }; }));
    const done = () => t.waitForFunction(() => /분석 완료|불러왔습니다|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    const KEYS = require('./fixtures/table2.json'), words = [...new Set(KEYS.flatMap(k => Array.isArray(k) ? k.filter(x => typeof x === 'string') : typeof k === 'string' ? [k] : Object.values(k).flat().filter(x => typeof x === 'string')))].slice(0, 12);
    // 1) 분석하다 창이 닫힌 경우: 같은 파일을 다시 넣으면 읽은 쪽은 그대로 쓰고 이어서
    await t.goto(html + '?prog=1'); await t.click('#clearCache'); await t.waitForTimeout(200);
    await t.setInputFiles('#file', path.join(FX, 'table2.pdf'));
    await t.waitForFunction(() => /정밀 판독 [2-5]\/6쪽/.test(document.getElementById('status').textContent), null, { timeout: 600000 }); await t.waitForTimeout(1200);
    await t.goto('about:blank'); await t.goto(html + '?prog=1&re=1');
    const mid = await recs();
    check(mid.length === 1 && mid[0].mid && mid[0].n === 6 && mid[0].fin >= 1 && mid[0].fin < 6, `분석하다 창을 닫아도 읽은 데까지 저장됨: ${JSON.stringify(mid)}`);
    await t.waitForSelector('.saved-row button'); await t.click('.saved-row button'); await t.waitForTimeout(300);
    check(/분석하다 멈춤/.test(await t.textContent('#docs .doc small')), `원본 없이 불러온 중간 저장 표시: ${await t.textContent('#docs .doc small')}`);
    await t.setInputFiles('#file', path.join(FX, 'table2.pdf')); await done();
    const st = await t.textContent('#status');
    check(/분석 완료: 전체 6쪽 \(OCR 6쪽/.test(st) && /앞서 읽어 둔 6쪽 이어서/.test(st) && (await t.$$('#docs .doc')).length === 1, `다시 넣으면 이어서 분석: ${st}`);
    const after = await recs();
    check(after.length === 1 && !after[0].mid && after[0].fin === 6, `끝나면 중간 저장은 지우고 전체 결과만 남김: ${JSON.stringify(after)}`);
    const resumed = {}; for (const w of words) resumed[w] = await pagesFor(w);
    // 2) 1차 판독 중 중지 → '이어서 분석' 단추 (저장을 안 쓰는 화면에서도), 한 번에 끝낸 결과와 같은지
    await t.goto(html + '?nocache=1'); await t.setInputFiles('#file', path.join(FX, 'table2.pdf'));
    await t.waitForFunction(() => /1차 판독: .* 중 [2-5]쪽/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    await t.click('#stop'); await t.waitForTimeout(300);
    check(/중지됨/.test(await t.textContent('#docs .doc small')) && await t.textContent('.doc-go') === '이어서 분석', `중지하면 '이어서 분석' 단추: ${await t.textContent('#docs .doc small')}`);
    await t.click('.doc-go'); await done();
    const st2 = await t.textContent('#status');
    check(/분석 완료: 전체 6쪽 \(OCR 6쪽/.test(st2) && /앞서 읽어 둔 [2-6]쪽 이어서/.test(st2), `이어서 분석 끝: ${st2}`);
    const cont = {}; for (const w of words) cont[w] = await pagesFor(w);
    await analyze('table2.pdf', '?nocache=1&one=1');
    const whole = {}; for (const w of words) whole[w] = await pagesFor(w);
    check(words.length === 12 && Object.values(whole).every(p => p.length) && JSON.stringify(resumed) === JSON.stringify(whole) && JSON.stringify(cont) === JSON.stringify(whole), `낱말 ${words.length}개 찾은 쪽이 한 번에 분석한 것과 같음`);
    // 3) 여러 파일을 중지 → 모두 이어서, 중지한 파일을 다시 넣어도 이어서
    await t.goto(html + '?nocache=1&two=1'); await t.setInputFiles('#file', [path.join(FX, 'scan.pdf'), path.join(FX, 'side.pdf')]);
    await t.waitForSelector('#stop:not(.hidden)'); await t.click('#stop');
    check(/2개 모두 이어서/.test(await t.textContent('.doc-go-all')), '여러 파일을 중지하면 모두 이어서 분석 단추');
    await t.setInputFiles('#file', path.join(FX, 'side.pdf')); await t.click('.doc-go >> nth=0');
    await t.waitForFunction(() => { const s = [...document.querySelectorAll('#docs .doc small')]; return s.length === 2 && s.every(e => /완료/.test(e.textContent)); }, null, { timeout: 600000 });
    check((await pagesFor('보증금 반환 청구')).includes(1), '중지한 파일을 다시 넣어도 이어서 분석(목록에 두 번 안 생김)');
    await t.goto(html); await t.click('#clearCache');
  }

  console.log('저장된 결과 다시 분석');
  {
    // 저장된 쪽의 판독 방식 번호(v)를 지우면 이 기능이 생기기 전에 저장된 결과와 같음
    const recs = strip => t.evaluate(strip => new Promise(ok => { const q = indexedDB.open('pdf-page-finder', 1); q.onsuccess = () => { const tx = q.result.transaction('docs', 'readwrite'), st = tx.objectStore('docs'), g = st.getAll(); g.onsuccess = () => { if (strip) for (const r of g.result) { r.pages.forEach(p => delete p.v); st.put(r); } }; tx.oncomplete = () => { q.result.close(); ok(g.result.map(r => ({ key: r.key.split('|').slice(3).join('|'), vs: r.pages.map(p => p.v || 0) }))); }; }; }), strip);
    const finish = () => t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    const W = '스마트공장 인력양성';
    await t.goto(html + '?smooth=0'); await t.click('#clearCache'); await t.waitForTimeout(200);
    await analyze('fax.pdf', null); await recs(true);      // 저해상도 개선 전 방식으로 읽어 저장한 결과
    const o = await analyze('fax.pdf', '?re=1');
    check(/불러왔습니다/.test(o.status) && /다시 분석/.test(o.status) && /예전 판독 방식/.test(await t.textContent('#docs .doc small')) && (await pagesFor(W)).length === 0, `예전 판독 방식 결과면 다시 분석을 권함: ${await t.textContent('#docs .doc small')}`);
    // 도중에 창을 닫아도 이전 결과는 남음
    await t.click('.doc-re'); await t.waitForFunction(() => /정밀 판독/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    await t.click('#stop'); await t.waitForTimeout(300);
    const kept = await recs(false);
    check(kept.length === 1 && kept[0].key === '' && kept[0].vs.join() === '0,0', `다시 분석하다 멈춰도 이전 저장 결과는 그대로: ${JSON.stringify(kept)}`);
    await t.click('.doc-go'); await finish();
    check((await pagesFor(W)).includes(1) && /분석 완료: 전체 2쪽/.test(await t.textContent('#status')) && await t.$('.doc-re') === null, `멈춘 뒤 이어서 끝내면 못 찾던 "${W}"을 찾음`);
    const now = await recs(false);
    check(now.length === 1 && now[0].vs.every(v => v >= 1), `새 결과로 바꿔 저장: ${JSON.stringify(now)}`);
    const n = await analyze('fax.pdf', '?re=2');
    check(/불러왔습니다/.test(n.status) && !/다시 분석/.test(n.status) && !/예전/.test(await t.textContent('#docs .doc small')) && await t.textContent('.doc-re') === '다시 분석' && (await pagesFor(W)).includes(1), '새 방식 결과는 권하지 않음(단추만 있음)');
    // 분석할 쪽을 적으면 그 쪽만 다시, 나머지는 그대로
    await recs(true); await t.goto(html + '?re=3'); await t.fill('#range', '2'); await analyze('fax.pdf', null);
    await t.click('.doc-re'); await finish();
    const part = await recs(false);
    check(part.length === 1 && part[0].key === '' && part[0].vs[0] === 0 && part[0].vs[1] >= 1 && (await pagesFor(W)).includes(1), `적은 쪽만 다시 읽고 나머지는 그대로: ${JSON.stringify(part)}`);
    // 여러 파일
    await t.goto(html + '?re=4'); await t.setInputFiles('#file', path.join(FX, 'side.pdf')); await finish(); await recs(true);
    await t.goto(html + '?re=5'); await t.setInputFiles('#file', [path.join(FX, 'side.pdf'), path.join(FX, 'fax.pdf')]);
    await t.waitForSelector('.doc-re-all', { timeout: 20000 }); check(/2개 모두 다시 분석/.test(await t.textContent('.doc-re-all')), await t.textContent('.doc-re-all'));
    await t.click('.doc-re-all');
    await t.waitForFunction(() => { const s = [...document.querySelectorAll('#docs .doc small')]; return s.length === 2 && s.every(e => /완료/.test(e.textContent) && /초$/.test(e.textContent)); }, null, { timeout: 600000 });
    const both = await recs(false);
    check(both.length === 2 && both.every(r => r.vs.every(v => v >= 1)), `모두 다시 분석: ${JSON.stringify(both)}`);
    await t.click('#clearCache');
  }

  }
  if (part(3)) {
  console.log('폴더째 넣기');
  {
    const os = require('os'), fs = require('fs');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), D = path.join(root, 'docs');
    for (const [d, f] of [['2/deep', 'scan.pdf'], ['2', 'side.pdf'], ['10', 'scan.pdf']]) { fs.mkdirSync(path.join(D, d), { recursive: true }); fs.copyFileSync(path.join(FX, f), path.join(D, d, f)); }
    fs.writeFileSync(path.join(D, 'note.txt'), 'x');
    await t.goto(html + '?nocache=1'); await t.click('#stop').catch(() => {});
    await t.setInputFiles('#dirIn', D);
    await t.waitForFunction(() => document.querySelectorAll('#docs .doc').length === 3);
    const names = await t.$$eval('#docs .doc-name', e => e.map(x => x.textContent).filter(Boolean)), sub = await t.textContent('#dropSub');
    check(names.join(' | ') === 'docs/2/deep/scan.pdf | docs/2/side.pdf | docs/10/scan.pdf' && /폴더에서 PDF 3개 넣음 · PDF 아닌 파일 1개 건너뜀/.test(sub), `폴더 선택: 하위 폴더까지 경로 순(2 → 10), 같은 이름도 폴더 다르면 따로: ${names.join(' | ')} · ${sub.split(' · 파일을')[0]}`);
    await t.click('#stop'); fs.rmSync(root, { recursive: true, force: true });
    // 끌어다 놓기: 가짜 폴더 항목(읽기가 여러 번에 나눠 오는 경우 포함)
    const b64 = fs.readFileSync(path.join(FX, 'side.pdf')).toString('base64');
    await t.goto(html + '?nocache=1');
    const dropDir = (b, n) => t.evaluate(([b, n]) => {
      const bytes = Uint8Array.from(atob(b), c => c.charCodeAt(0));
      const fileE = name => ({ isFile: true, name, file: ok => ok(new File([name.endsWith('.pdf') ? bytes : 'x'], name, { type: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain' })) });
      const dirE = (name, kids) => ({ isDirectory: true, name, createReader() { const parts = [kids.slice(0, 1), kids.slice(1), []]; let i = 0; return { readEntries: ok => setTimeout(() => ok(parts[i++] || [])) }; } });
      const top = n ? dirE('폴더', [fileE('메모.txt'), dirE('하위', [fileE('나.pdf')]), fileE('가.pdf')]) : dirE('빈폴더', [fileE('메모.txt')]);
      const ev = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'dataTransfer', { value: { files: [], items: [{ kind: 'file', webkitGetAsEntry: () => top }] } });
      document.dispatchEvent(ev);
    }, [b, n]);
    await dropDir(b64, 0);     // 준비가 끝나기 전에 놓아도 기억했다가 처리
    check(await t.waitForFunction(() => /폴더 안에 PDF 파일이 없습니다/.test(document.getElementById('status').textContent), null, { timeout: 60000 }).then(() => true, () => false), '빈 폴더 끌어다 놓기 안내');
    await dropDir(b64, 1);
    await t.waitForFunction(() => document.querySelectorAll('#docs .doc').length === 2 && [...document.querySelectorAll('#docs .doc small')].every(e => /완료/.test(e.textContent)), null, { timeout: 300000 });
    const dn = await t.$$eval('#docs .doc-name', e => e.map(x => x.textContent).filter(Boolean));   // 맨 아래 '모든 파일' 줄의 빈 칸 빼고
    await t.fill('#q', '보증금 반환 청구'); await t.waitForTimeout(400);
    check(dn.join(' | ') === '폴더/가.pdf | 폴더/하위/나.pdf' && /폴더에서 PDF 2개 넣음 · PDF 아닌 파일 1개 건너뜀/.test(await t.textContent('#dropSub')) && (await t.$$('#chips .chips')).length === 2, `폴더 끌어다 놓기: 하위 폴더까지 분석·검색: ${dn.join(' | ')}`);
  }

  console.log('그림 파일(JPG·PNG·TIFF)');
  {
    const I = n => path.join(FX, 'img', n), three = [I('10.jpg'), I('bad.png'), I('2.jpg')];
    const load = async (fl, q) => { await t.goto(html + q); await t.setInputFiles('#file', fl); await t.waitForFunction(() => { const e = [...document.querySelectorAll('#docs .doc small')]; return e.length && e.every(x => /^(완료|오류)/.test(x.textContent)); }, null, { timeout: 300000 }); };
    // 1쪽 = 2.jpg, 2쪽 = 10.jpg(옆으로 저장되고 EXIF 방향만 적힌 사진), 못 읽는 그림은 빼고 알림
    await t.goto(html); await t.click('#clearCache'); await load(three, '?i=1');
    const row = await t.textContent('#docs .doc'), p1 = await pagesFor('첨단소재 국제협력'), p2 = await pagesFor('지능형 국제협력');
    check((await t.$$('#docs .doc')).length === 1 && JSON.stringify([p1, p2]) === '[[1],[2]]' && /못 읽은 그림 1개 뺌: bad\.png/.test(row), `함께 넣은 그림은 이름 순서(2 → 10)대로 한 문서: ${p1} / ${p2} · ${row}`);
    check(/10\.jpg/.test(await t.textContent('.hit-head small')), '검색 결과에 원래 그림 파일 이름');
    await t.click('#chips .chip'); await t.waitForFunction(() => /노란 상자/.test(document.getElementById('pvNote').textContent)); const land = await t.$eval('#pv', c => c.width / c.height);
    check(land < 1 && /10\.jpg/.test(await t.textContent('#pvTitle')), `사진 방향(EXIF)대로 바로 세워 미리보기 (가로/세로 ${land.toFixed(2)})`); await t.click('#pvClose');
    const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#docs .doc button:has-text("검색되는 PDF")')]);
    const out = path.join(require('os').tmpdir(), 'regress-img-searchable.pdf'); await dl.saveAs(out);
    await load([out], '?nocache=1');
    check(/OCR 0쪽, 글자 정보 사용 2쪽/.test(await t.textContent('#status')) && (await pagesFor('지능형 국제협력')).includes(2), '그림에서 검색되는 PDF 만들기');
    await load(three, '?i=2');
    check(/저장해 둔 분석 결과/.test(await t.textContent('#status')), '같은 그림을 다시 넣으면 저장된 결과를 바로 불러옴');
    await t.goto(html + '?i=3'); await t.click('.saved-row button'); await pagesFor('지능형 국제협력');
    check(/10\.jpg/.test(await t.textContent('.hit-head small')), '원본 없이 불러온 결과에도 그림 파일 이름'); await t.click('#clearCache');
    // 여러 쪽 TIFF(팩스 G4, 띠로 나뉨)는 그대로 한 문서, 못 읽는 그림만 있으면 오류
    await load([I('fax.tif'), I('bad.png')], '?nocache=1');
    const rows = await t.$$eval('#docs .doc', e => e.map(x => x.textContent)), f1 = await pagesFor('첨단소재 국제협력'), f2 = await pagesFor('지능형 국제협력');
    check(rows.length === 2 && /^fax\.tif완료 · 2쪽/.test(rows[0]) && /^bad\.png오류/.test(rows[1]) && JSON.stringify([f1, f2]) === '[[1],[2]]', `여러 쪽 TIFF: ${f1} / ${f2} · ${rows.join(' | ')}`);
  }

  console.log('여러 파일·여러 낱말');
  await t.goto(html + '?nocache=1');
  await t.setInputFiles('#file', [path.join(FX, 'scan.pdf'), path.join(FX, 'side.pdf')]);
  await t.waitForFunction(() => document.querySelectorAll('#docs .doc').length === 2 && [...document.querySelectorAll('#docs .doc small')].every(e => /완료/.test(e.textContent)), null, { timeout: 600000 });
  check(true, '파일 2개 차례로 분석 완료');
  await t.fill('#q', '보증금 반환 청구'); await t.waitForTimeout(400);
  const f1 = await t.$$eval('#chips .chips', els => els.map(e => e.textContent));
  check(f1.length === 1 && /side\.pdf/.test(f1[0]) && /1쪽/.test(f1[0]), `다른 파일의 낱말도 찾음: ${f1}`);
  await t.fill('#q', '계약기간, 손해 배상'); await t.waitForTimeout(400);
  const terms = await t.$$eval('#hits .term-head', els => els.map(e => e.textContent));
  check(terms.length === 3 && /모두 들어 있는 쪽은 없습니다/.test(terms[0]) && /계약기간/.test(terms[1]) && /손해 배상/.test(terms[2]), `낱말 2개 따로 찾기: ${terms.join(' | ')}`);
  await t.fill('#q', '1,000'); await t.waitForTimeout(400);
  check(!(await t.$$('#hits .term-head')).length, '숫자 사이 쉼표(1,000)는 낱말을 나누지 않음');
  // 엑셀 열·여러 줄 목록 붙여 넣기 → 줄·칸마다 따로 찾기(같은 말은 한 번), 못 찾은 말은 요약·엑셀에 '없음'
  {
    const paste = async txt => { await t.evaluate(x => navigator.clipboard.writeText(x), txt); await t.focus('#q'); await t.keyboard.press('Control+V'); await t.waitForTimeout(500); };
    await t.fill('#q', ''); await paste('계약기간\r\n보증금 반환 청구\r\n\r\n없는말\t계약기간\r\n');
    const v = await t.inputValue('#q'), hs = await t.$$eval('#hits .term-head', e => e.map(x => x.textContent)), sm = await t.textContent('#summary');
    check(v === '계약기간, 보증금 반환 청구, 없는말' && hs.length === 4 && /계약기간/.test(hs[1]) && !/없음/.test(hs[1]) && /side/.test(await t.textContent('#hits')) && /"없는말" — 없음/.test(hs[3]) && /못 찾은 말 1개\(없는말\)/.test(sm), `목록 붙여 넣기: "${v}" → ${sm}`);
    const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
    const rows = require('fs').readFileSync(await dl.path(), 'utf8').split(/\r\n/);
    check(rows.includes('없는말,,,,없음,0,') && rows.some(r => /^계약기간,scan\.pdf,/.test(r)), '목록 찾기 엑셀에 못 찾은 말 "없음" 줄');
    // 말별 표: 말마다 한 줄, 붙여 넣은 순서 그대로
    const [dl2] = await Promise.all([t.waitForEvent('download'), t.click('#tblRes')]);
    const tb = require('fs').readFileSync(await dl2.path(), 'utf8').replace(/^\ufeff/, '').split(/\r\n/);
    check(tb.length === 4 && tb[0] === '찾은 말,결과,찾은 쪽,문서 쪽 번호,비슷한 표현 쪽,쪽 수,건수' && /^계약기간,있음,scan\.pdf: \d+(, \d+)*,,,\d+,\d+$/.test(tb[1]) && /^보증금 반환 청구,있음,side\.pdf: 1,/.test(tb[2]) && tb[3] === '없는말,없음,,,,0,0', `말별 표 저장: ${tb.slice(1).join(' | ')}`);
    await t.fill('#q', '계약기간'); await t.waitForTimeout(400);
    check(await t.$eval('#tblRes', e => e.classList.contains('hidden')), '낱말 하나일 때는 말별 표 단추 숨김');
    await t.fill('#q', '손해 배상'); await t.press('#q', 'End'); await paste('계약기간\n보증금');
    const v2 = await t.inputValue('#q');
    await t.fill('#q', '손해 배상'); await paste('계약기간 \n');
    const v3 = await t.inputValue('#q');
    check(v2 === '손해 배상, 계약기간, 보증금' && /^손해 배상\s*계약기간\s*$/.test(v3), `이미 적은 말 뒤에 붙이기: "${v2}" · 한 줄은 그대로: "${v3}"`);
  }
  await t.fill('#q', '계약기간, 손해 배상'); await t.waitForTimeout(400);
  await (await t.$('#hits .chip')).click(); await t.waitForTimeout(1200);
  const pos1 = await t.textContent('#pvPos'); await t.keyboard.press('ArrowRight'); await t.waitForTimeout(1200);
  const pos2 = await t.textContent('#pvPos'), title2 = await t.textContent('#pvTitle');
  check(/결과 1\//.test(pos1) && /결과 2\//.test(pos2), `미리보기에서 다음 결과로 넘기기: ${pos1} → ${pos2} (${title2})`);
  await t.click('#pvClose');
  await t.fill('#q', '계약'); await t.waitForTimeout(400);
  const allF = await t.$$eval('#chips .chips', e => e.map(x => x.textContent));
  await t.selectOption('#fFile', { label: 'side.pdf' }); await t.waitForTimeout(300);
  const oneF = await t.$$eval('#chips .chips', e => e.map(x => x.textContent));
  check(allF.length === 2 && oneF.length === 1 && /side/.test(oneF[0]) && /^side\.pdf/.test(await t.textContent('#summary')), `파일 하나만 보기: ${allF.length}개 → ${oneF}`);
  await t.selectOption('#fFile', ''); await t.selectOption('#fSort', 'count'); await t.waitForTimeout(300);
  const cnt = await t.$$eval('#hits .hit small', e => e.map(x => parseInt(x.textContent)));
  check(cnt.length > 1 && cnt.every((v, i) => !i || v <= cnt[i - 1]), `많이 나온 순: ${cnt}`);
  await t.selectOption('#fSort', 'page');
  // 찾은 곳 그림: 결과마다 찾은 줄 둘레를 그림으로, 누르면 미리보기, 끄면 사라짐
  await t.fill('#q', '손해 배상'); await t.waitForFunction(() => /"손해 배상"/.test(document.getElementById('summary').textContent)); await t.waitForSelector('#hits .hit').catch(() => {}); await t.$eval('#hits .hit', e => e.scrollIntoView()).catch(() => {}); await t.waitForSelector('#hits canvas.strip', { timeout: 10000 }).catch(() => {});
  const strips = await t.$$eval('#hits canvas.strip', e => e.map(c => [c.width, c.height]));
  const yellow = await t.$eval('#hits canvas.strip', c => { const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] > 150 && px[i + 2] < 120) n++; return n; }).catch(() => 0);
  check(strips.length >= 1 && strips[0][1] > 20 && strips[0][1] < strips[0][0] / 3 && yellow > 50, `찾은 곳 그림: ${strips.map(s => s.join('x'))} (노란 표시 ${yellow}점)`);
  await t.click('#hits canvas.strip'); await t.waitForTimeout(1200);
  check(await t.$eval('#dlg', x => x.open) && /노란 상자/.test(await t.textContent('#pvNote')), '찾은 곳 그림을 누르면 미리보기');
  // 인식된 글자 보기: 찾은 말을 형광펜으로 칠하고, 몇 곳인지 제목에 표시, 이 쪽 글자 복사
  {
    const marks = await t.$$eval('#pvText mark', e => e.map(x => x.textContent.replace(/\s/g, '')));
    const sum = await t.textContent('#pvTextSum');
    check(marks.length >= 1 && marks.every(m => /손해배상/.test(m)) && new RegExp(`찾은 말 ${marks.length}곳`).test(sum), `글자 보기 형광펜: ${marks.length}곳 (${sum})`);
    await t.click('#pvTextSum'); await t.waitForTimeout(200);
    const vis = await t.$eval('#pvText', b => { const m = b.querySelector('mark'), r = b.getBoundingClientRect(), q = m.getBoundingClientRect(); return q.top >= r.top - 1 && q.bottom <= r.bottom + 1; });
    check(vis, '글자 보기를 열면 처음 찾은 곳이 보임');
    await t.click('#pvCopy'); await t.waitForTimeout(200);
    const clip = await t.evaluate(() => window.__lastClip()), full = await t.textContent('#pvText');
    check(clip.length > 50 && full.startsWith(clip.slice(0, 50)) && /복사했습니다/.test(await t.textContent('#pvCopy')), `이 쪽 글자 복사 (${clip.length}자)`);
    await t.click('#pvTextSum');
  }
  await t.click('#pvClose');
  await t.uncheck('#fImg'); await t.waitForTimeout(300);
  check(!(await t.$$('#hits canvas.strip')).length, '"찾은 곳 그림 보기"를 끄면 글자만');
  await t.check('#fImg');
  const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#docs .doc button:text("글자 저장")')]);
  const txt = require('fs').readFileSync(await dl.path(), 'utf8');
  check(/===== 2쪽 =====/.test(txt) && txt.length > 100, `인식된 글자 저장 (${txt.length}자)`);
  check(/분석 완료/.test(await t.title()), `탭 제목: ${await t.title()}`);

  console.log('고른 쪽 새 PDF로 저장');
  {
    const { PDFDocument } = require('pdf-lib'), { unzipSync } = require('fflate'), fs = require('fs');
    await t.fill('#q', '계약'); await t.waitForTimeout(400);
    await t.click('#saveRes'); await t.waitForTimeout(200);
    const pre = await t.inputValue('#svPages');
    check(/^1-2$/.test(pre) || /1/.test(pre), `찾은 쪽이 미리 채워짐: "${pre}" (${await t.$eval('#svFile', e => e.selectedOptions[0].textContent)})`);
    await t.selectOption('#svFile', { label: 'scan.pdf (3쪽)' });
    await t.fill('#svPages', '1-2, 3'); await t.check('#svOne');
    let [dl] = await Promise.all([t.waitForEvent('download'), t.click('#svGo')]);
    const one = await PDFDocument.load(fs.readFileSync(await dl.path()));
    check(one.getPageCount() === 3, `한 PDF로: ${one.getPageCount()}쪽`);
    await t.fill('#svPages', '1-2, 3'); await t.check('#svSplit'); await t.waitForTimeout(1600);
    [dl] = await Promise.all([t.waitForEvent('download'), t.click('#svGo')]);
    const zip = unzipSync(fs.readFileSync(await dl.path())), names = Object.keys(zip);
    const counts = await Promise.all(names.map(async n => (await PDFDocument.load(zip[n])).getPageCount()));
    check(names.length === 2 && counts.join() === '2,1', `구역마다 따로(ZIP): ${names.join(' / ')} → ${counts.join(', ')}쪽`);
    await t.fill('#svPages', '0, 9'); await t.waitForTimeout(100);
    check(await t.$eval('#svGo', e => e.disabled) && /알아볼 수 없는/.test(await t.textContent('#svNote')), '잘못 적은 쪽은 알려 주고 저장 안 함');
    await t.click('#svClose');
  }

  console.log('검색 기호·여러 색');
  {
    await t.goto(html + '?nocache=1'); await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
    await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 300000 });
    const chips = async q => { await t.fill('#q', q); await t.waitForTimeout(400); return t.$$eval('#chips .chip', e => e.map(x => x.textContent)); };
    const a1 = await chips('계약'), a2 = await chips('계약, -계약기간');
    check(a1.includes('2쪽') && !a2.includes('2쪽') && a2.length === a1.length - 1 && /뺌/.test(await t.textContent('#summary')), `-낱말로 빼기: [${a1}] → [${a2}]`);
    const b1 = await chips('손해를 베상하여야'), b2 = await chips('"손해를 베상하여야"');
    check(b1.some(c => /\?/.test(c)) && b2.length === 0, `"따옴표"는 정확히만: [${b1}] → [${b2}]`);
    check((await chips('-33-')).length >= 0 && !/빼는 말/.test(await t.textContent('#summary')), '-33- 같은 숫자는 빼기로 보지 않음');
    await chips('계약기간, 1월');
    await (await t.$('#hits .term .chip')).click(); await t.waitForTimeout(1500);
    const sw = await t.$$eval('#pvNote .swatch', e => e.length);
    check(sw === 2, `미리보기에서 낱말마다 다른 색: ${(await t.textContent('#pvNote')).slice(0, 60)}`);
    await t.click('#pvClose');
  }

  console.log('이전에 분석한 파일(원본 없이) 찾기');
  {
    await t.goto(html); await t.click('#clearCache'); await t.waitForTimeout(200);
    await t.setInputFiles('#file', [path.join(FX, 'scan.pdf'), path.join(FX, 'side.pdf')]);
    await t.waitForFunction(() => { const s = [...document.querySelectorAll('#docs .doc small')]; return s.length === 2 && s.every(e => /완료/.test(e.textContent)); }, null, { timeout: 600000 });
    await t.goto(html + '?again=1'); await t.waitForSelector('.saved-row button', { timeout: 10000 });
    const label = await t.textContent('.saved-row button'); await t.click('.saved-row button'); await t.waitForTimeout(300);
    const rows = await t.$$eval('#docs .doc small', e => e.map(x => x.textContent));
    check(/2개/.test(label) && rows.length === 2 && rows.every(r => /저장된 결과/.test(r)), `불러오기: ${label} → ${rows.join(' / ')}`);
    await t.fill('#q', '보증금 반환 청구'); await t.waitForTimeout(400);
    const f = await t.$$eval('#chips .chips', e => e.map(x => x.textContent));
    check(f.some(x => /side\.pdf/.test(x) && /1쪽/.test(x)), `원본 없이 찾기: ${f}`);
    await (await t.$('#chips .chip')).click(); await t.waitForTimeout(600);
    check(/원본 PDF 없이/.test(await t.textContent('#pvNote')) && /보증금/.test(await t.textContent('#pvText')), '미리보기는 인식된 글자로');
    await t.click('#pvClose');
    await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
    await t.waitForFunction(() => [...document.querySelectorAll('#docs .doc small')].some(e => /완료/.test(e.textContent)), null, { timeout: 120000 });
    const rows2 = await t.$$eval('#docs .doc', e => e.map(x => x.textContent));
    check(rows2.length === 2 && rows2.some(r => /scan\.pdf/.test(r) && /완료/.test(r) && /검색되는 PDF/.test(r)), `원본을 넣으면 그 항목을 대신함: ${rows2.length}개`);
    await t.click('#clearCache');
  }

  console.log('검색되는 PDF');
  {
    const os = require('os'), fs = require('fs');
    await t.goto(html + '?nocache=1');
    await t.setInputFiles('#file', [path.join(FX, 'scan.pdf'), path.join(FX, 'side_up.pdf')]);
    await t.waitForFunction(() => { const s = [...document.querySelectorAll('#docs .doc small')]; return s.length === 2 && s.every(e => /완료/.test(e.textContent)); }, null, { timeout: 600000 });
    for (const [i, f, q, pg] of [[1, 'scan', '손해 배상', 3], [2, 'side_up', '보증금 반환 청구', 1]]) {
      const [dl] = await Promise.all([t.waitForEvent('download'), t.click(`#docs .doc:nth-child(${i}) button:text("검색되는 PDF")`)]);
      const out = path.join(os.tmpdir(), `regress-${f}-searchable.pdf`); await dl.saveAs(out);
      const t2 = await ctx.newPage(); await t2.goto(html + '?nocache=1');
      await t2.setInputFiles('#file', out);
      await t2.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 300000 });
      const st = await t2.textContent('#status'); await t2.fill('#q', q); await t2.waitForTimeout(400);
      const got = await t2.$$eval('#chips .chip', e => e.map(x => x.textContent));
      await (await t2.$('#chips .chip')).click(); await t2.waitForTimeout(1200);
      check(/OCR 0쪽/.test(st) && got.includes(pg + '쪽') && /노란 상자/.test(await t2.textContent('#pvNote')), `${f}: 저장한 PDF를 다시 열면 OCR 없이 "${q}" → ${got} · 위치 표시`);
      await t2.close(); fs.unlinkSync(out);
    }
  }

  console.log('기울어진 쪽');
  {
    // skew.pdf = table2.pdf 1·2쪽을 가운데를 축으로 4°·-3° 돌린 것. 아래 기대 위치는 table2 의 상자 가운데
    // (1쪽 0.316,0.581 / 2쪽 0.312,0.183)를 같은 각도로 돌린 자리. 찾은 곳 상자가 그 근처(쪽 크기의 1% 안)여야 함
    await analyze('skew.pdf', '?nocache=1');
    for (const [n, q, ex, ey] of [[1, '첨단소재 국제협력', 0.308, 0.572], [2, '(86,573)', 0.289, 0.190]]) {
      await pagesFor(q);
      const r = (await t.evaluate(([n, q]) => window.__locate(0, n, q), [n, q]))[0] || [0, 0, 0, 0], cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2;
      check(Math.abs(cx - ex) < 0.01 && Math.abs(cy - ey) < 0.01, `${n}쪽 "${q}" 상자 가운데 ${cx.toFixed(3)},${cy.toFixed(3)} (기대 ${ex},${ey})`);
      const rows = await t.evaluate(([n, q]) => window.__tableRows(0, n, q), [n, q]);
      check(rows && rows.length === 1 && rows[0].length === 4 && /회계/.test(rows[0][0]) && /부$/.test(rows[0][2]) && /\(\d+,\d{3}\)/.test(rows[0][1]), `${n}쪽 "${q}" 표 행 ${JSON.stringify(rows)}`);
    }
    await t.goto(html + '?nocache=1&deskew=0'); await analyze('skew.pdf', null);
    check((await pagesFor('국가로봇 실증지원')).length === 0, '기울기 바로잡기를 끄면(?deskew=0) 못 찾음 — 시험 문서가 기울기를 시험하는지 확인');
  }

  console.log('흐린 글씨');
  await t.goto(html + '?nocache=1&white=0'); await analyze('faint.pdf', null);
  check((await pagesFor('바이오산업 공정용 소재개발')).length === 0, '흰 종이에도 대비를 늘리면(?white=0) 못 찾음 — 시험 문서가 흐린 글씨를 시험하는지 확인');

  console.log('팩스급 2값 스캔');
  await t.goto(html + '?nocache=1&smooth=0'); await analyze('fax.pdf', null);
  check((await pagesFor('스마트공장 인력양성')).length === 0, '부드럽게 키우기를 끄면(?smooth=0) 못 찾음 — 시험 문서가 저해상도 2값 스캔을 시험하는지 확인');

  console.log('음영 칸');
  await analyze('shade.pdf', '?nocache=1');
  for (const [n, q, c0, c2] of [[1, '(53,100)', /특별회계/, /재정관리과/], [2, '(77,430)', /과제선정/, /기획관/]]) {
    await pagesFor(q); const rows = await t.evaluate(([n, q]) => window.__tableRows(0, n, q), [n, q]);
    check(rows && rows.length === 1 && rows[0].length === 4 && rows[0][1] === q && c0.test(rows[0][0]) && c2.test(rows[0][2]), `${n}쪽 음영 행 "${q}" 칸 나누기 ${JSON.stringify(rows)}`);
  }
  await t.goto(html + '?nocache=1&shade=0'); await analyze('shade.pdf', null);
  check((await pagesFor('소계 일반회계')).length === 0 && (await pagesFor('정책기획관')).length === 0, '음영 되돌리기를 끄면(?shade=0) 못 찾음 — 시험 문서가 음영 칸을 시험하는지 확인');

  console.log('망점 음영');
  {
    const read = async q => { await t.goto(html + q); await analyze('dots.pdf', null); return t.evaluate(() => window.__pages()); };
    const GT = JSON.parse(fs.readFileSync(path.join(FX, 'dots.gt.json'))), norm = s => (s.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]/gu) || []).join('');
    const acc = got => { let h = 0, n = 0; GT.forEach((g, i) => { const a = norm(g), o = norm(got[i] || ''); for (let k = 0; k + 3 <= a.length; k++) { n++; if (o.includes(a.substr(k, 3))) h++; } }); return h / n * 100; };
    const on = acc(await read('?nocache=1')), off = acc(await read('?nocache=1&dots=0'));
    check(on >= 82 && on >= off + 6, `망점 지우기: 글자 정확도 ${off.toFixed(1)}% → ${on.toFixed(1)}%`);
  }

  console.log('큰 제목');
  await t.goto(html + '?nocache=1&title=0'); await analyze('title.pdf', null);
  check((await pagesFor('어린이 통학버스 안전대책')).length === 0 && (await pagesFor('체육시설 이용료 현황')).length === 0, '큰 제목 획 지키기를 끄면(?title=0) 못 찾음 — 시험 문서가 큰 제목을 시험하는지 확인');

  console.log('도장');
  await t.goto(html + '?nocache=1&stamp=0'); await analyze('stamp.pdf', null);
  check((await pagesFor('한빛시 안전총괄국장')).length === 0 && (await pagesFor('서가온')).length === 0, '도장 걷어내기를 끄면(?stamp=0) 못 찾음 — 시험 문서가 도장에 덮인 글자를 시험하는지 확인');

  console.log('암호가 걸린 PDF');
  {
    // lock.pdf = scan.pdf(AES-256, 한글 섞인 암호), lock2.pdf = side.pdf(AES-128, 1234), lock3.pdf = text.pdf(RC4, 1234), lock_owner.pdf = text.pdf(암호 없이 열리지만 사용 제한)
    await t.goto(html); await t.evaluate(() => new Promise(ok => { const r = indexedDB.deleteDatabase('pdf-page-finder'); r.onsuccess = r.onerror = r.onblocked = ok; }));
    const small = () => t.$$eval('#docs .doc > small', e => e.map(x => x.textContent)), locks = n => t.waitForFunction(n => document.querySelectorAll('.doc-lock').length === n, n, { timeout: 60000 });
    const finished = n => t.waitForFunction(n => [...document.querySelectorAll('#docs .doc > small')].filter(e => /^완료/.test(e.textContent)).length === n, n, { timeout: 300000 });
    await t.goto(html); await t.setInputFiles('#file', path.join(FX, 'lock.pdf')); await locks(1);
    await t.waitForFunction(() => document.activeElement.matches('.doc-lock input'), null, { timeout: 5000 }).catch(() => {});
    check(/암호 필요/.test((await small())[0]) && await t.evaluate(() => document.activeElement.matches('.doc-lock input')), '암호를 물어보고 바로 적을 수 있음');
    await t.keyboard.type('wrong'); await t.keyboard.press('Enter');
    await t.waitForFunction(() => /맞지 않습니다/.test(document.querySelector('.doc-lock small').textContent), null, { timeout: 20000 });
    check((await t.$$('.doc-lock')).length === 1, '틀린 암호 안내, 다시 적을 수 있음');
    await t.fill('.doc-lock input', ' 한빛2026! '); await t.press('.doc-lock input', 'Enter'); await finished(1);
    const locked = JSON.stringify([await pagesFor('계약기간'), await pagesFor('손해 배상')]);
    await (await t.$('#chips .chip')).click(); await t.waitForTimeout(1200);
    check(/노란 상자/.test(await t.textContent('#pvNote')) && await t.isDisabled('#pvSave'), '암호 문서 미리보기·위치 표시'); await t.click('#pvClose');
    check(await t.evaluate(() => new Promise(ok => { const r = indexedDB.open('pdf-page-finder', 1); r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'key' }); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').count(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; })) === 0
      && !(await t.evaluate(() => JSON.stringify(localStorage))).includes('2026!'), '암호와 암호 문서의 결과는 브라우저에 저장하지 않음');
    await analyze('scan.pdf', '?nocache=1');
    check(locked !== '[[],[]]' && locked === JSON.stringify([await pagesFor('계약기간'), await pagesFor('손해 배상')]), `암호 없는 같은 문서와 찾은 쪽 같음 ${locked}`);
    {   // 느린 컴퓨터 흉내(작업자 응답 0.3초 늦춤): 암호를 확인한 PDF 를 닫는 중에 다시 열어도 오류가 없어야 함
      const s = await ctx.newPage();
      await s.addInitScript(() => { const W = window.Worker; window.Worker = class extends W { addEventListener(ty, f, o) { super.addEventListener(ty, ty === 'message' ? e => setTimeout(() => f.call(this, e), 300) : f, o); } }; });
      await s.goto(html + '?nocache=1'); await s.setInputFiles('#file', path.join(FX, 'lock.pdf')); await s.waitForSelector('.doc-lock input', { timeout: 60000 });
      await s.fill('.doc-lock input', '한빛2026!'); await s.press('.doc-lock input', 'Enter');
      check(await s.waitForFunction(() => /분석 완료/.test(document.getElementById('status').textContent), null, { timeout: 90000 }).then(() => true, () => false), '작업자 응답이 느려도 암호 문서 열림');
      await s.close();
    }
    // 앞 파일을 분석하는 동안 잠긴 파일을 미리 알려 주고, 적던 암호는 목록이 바뀌어도 남고, 한 번 넣은 암호를 다른 잠긴 파일에도 씀
    await t.goto(html + '?nocache=1&lk=2'); await t.setInputFiles('#file', ['table2.pdf', 'lock2.pdf', 'lock3.pdf', 'lock.pdf'].map(f => path.join(FX, f))); await locks(3);
    check(/분석 중|1차 판독|정밀/.test((await small())[0]), `앞 파일을 분석하는 동안 잠긴 파일 3개를 미리 알려 줌 (${(await small()).join(' / ')})`);
    await t.click('.doc-lock input'); await t.keyboard.type('12'); await t.evaluate(() => document.getElementById('go').click()); await t.keyboard.type('34');
    check(await t.inputValue('.doc-lock input') === '1234', '적는 동안 목록이 다시 그려져도 글자와 커서가 남음');
    await t.keyboard.press('Enter'); await locks(1); await finished(3);
    check(/완료/.test((await small())[1]) && /완료/.test((await small())[2]) && /암호 필요/.test((await small())[3]), `같은 암호의 파일은 함께 열림 (${(await small()).join(' / ')})`);
    await pagesFor('계약기간'); check(/암호가 필요한 파일 1개/.test(await t.textContent('#summary')), '검색 요약에 못 찾아본 잠긴 파일 표시');
    // 암호 없이 열리지만 사용 제한이 걸린 PDF: 저장하면 빈 쪽이 되던 단추를 없앰
    await analyze('lock_owner.pdf', '?nocache=1');
    const btns = await t.$$eval('#docs .doc button', e => e.map(x => x.textContent));
    check(!btns.includes('쪽 저장') && !btns.includes('검색되는 PDF') && btns.includes('글자 저장') && /보호된 PDF/.test((await small())[0]), `사용 제한 PDF 는 깨진 PDF 로 저장하지 않음 [${btns}]`);
  }

  console.log('사용법');
  await t.goto(html); await t.click('.guide summary'); check(/검색되는 PDF/.test(await t.textContent('.guide')), '화면 안 사용법');

  }
  console.log('네트워크');
  check(net === 0, `외부 접속 시도 ${net}건`);
  await b.close();
  console.log(fails ? `실패 ${fails}건` : '모두 통과');
  process.exit(fails ? 1 : 0);
})();
