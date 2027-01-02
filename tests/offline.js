// 오프라인 시험: node tests/offline.js dist/pdf-page-finder.html
// 인터넷을 끊은 브라우저에서 모든 기능(분석·여러 파일·검색·미리보기·결과 복사·쪽 저장·글자 저장·그래픽카드 판독)을 써 보고,
// 파일 밖(file:·blob:·data: 아닌 곳)으로 나간 요청이 하나라도 있으면 실패. 그래픽카드는 소프트웨어 WebGPU로 강제로 켜서 시험.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const FX = path.join(__dirname, 'fixtures');
const html = 'file://' + path.resolve(process.argv[2] || 'dist/pdf-page-finder.html');
let fails = 0;
const check = (ok, msg) => { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) fails++; };

async function run(label, args, query) {
  console.log(label);
  const b = await chromium.launch({ args });
  const ctx = await b.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.setOffline(true);                                   // 인터넷 끊음
  const outside = [];
  const note = u => { if (!/^(file|blob|data|about|chrome-error):/.test(u)) outside.push(u); };
  ctx.on('request', r => note(r.url()));                        // 쪽과 작업자(백그라운드)의 요청 모두
  await ctx.route(/^(https?|wss?|ftp):/, r => { note(r.request().url()); r.abort(); });
  const t = await ctx.newPage();
  const errs = []; t.on('pageerror', e => errs.push(e.message));
  t.on('console', m => { if (m.type() === 'error' && !/WebGPU|webgpu|GPU/.test(m.text())) errs.push(m.text().slice(0, 200)); });

  await t.goto(html + '?nocache=1' + query);
  if (/force/.test(query)) {
    await t.waitForFunction(() => /사용함|안 씀/.test((document.getElementById('gpuNote') || {}).textContent || ''), null, { timeout: 300000 });
    check(/사용함/.test(await t.textContent('#gpuNote')), '그래픽카드 엔진 준비: ' + (await t.textContent('#gpuNote')).replace(/^.*그래픽카드: /, ''));
  }
  await t.setInputFiles('#file', ['scan.pdf', 'side.pdf', 'text.pdf'].map(f => path.join(FX, f)));
  await t.waitForFunction(() => { const s = [...document.querySelectorAll('#docs .doc small')]; return s.length === 3 && s.every(e => /완료|오류/.test(e.textContent)); }, null, { timeout: 900000 });
  const states = await t.$$eval('#docs .doc small', els => els.map(e => e.textContent));
  check(states.every(s => /완료/.test(s)), '파일 3개 분석: ' + states.join(' / '));
  check(!/신경망 엔진을 쓸 수 없어/.test(await t.textContent('#status')), '정밀 판독(신경망) 동작');

  check(await t.evaluate(() => { const f = s => JSON.stringify(window.__dates(s).map(d => [d.y, d.m, d.d])); return f('2026. 3. 5.') === '[[2026,3,5]]' && f('2026년 3월 5일') === f('2026.03.05'); }), '날짜 표기 맞추기');
  check(await t.evaluate(() => window.__money('1억 2천만원, 120,000천원, 금일억이천만원').join() === '120000000,120000000,120000000'), '금액 표기 맞추기');
  check(await t.evaluate(() => window.__rough('약 618억원', '(단위: 백만원)\n61,821 62,000') === '61821000000' && window.__rough('61,821백만원', '약 618억원') === '61800000000' && window.__rough('20억원', '2,050백만원') === ''), '반올림한 금액 맞추기');
  await t.fill('#q', '물품 사항'); await t.waitForTimeout(500);      // "물품 공급에 관한 사항"
  check((await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).join() === '1쪽 ≈', '떨어진 낱말 찾기');
  await t.fill('#q', '계약기간, 보증금'); await t.waitForTimeout(500);
  const heads = await t.$$eval('#hits .term-head', els => els.map(e => e.textContent));
  check(heads.length === 3 && !heads.slice(1).some(h => /없음/.test(h)), '여러 낱말·여러 파일 검색: ' + heads.slice(1).join(' | '));
  await t.waitForSelector('#hits .hit').catch(() => {}); await t.$eval('#hits .hit', e => e.scrollIntoView()).catch(() => {}); await t.waitForSelector('#hits canvas.strip', { timeout: 10000 }).catch(() => {});
  check((await t.$$('#hits canvas.strip')).length >= 2, '찾은 곳 그림');
  await t.click('#copyRes'); await t.waitForTimeout(200);
  check(/쪽/.test(await t.evaluate(() => navigator.clipboard.readText())), '결과 복사');
  await t.click('#hits .hit .row-copy'); await t.waitForFunction(() => !document.querySelector('#hits .row-copy').disabled && !/행 복사/.test(document.querySelector('#hits .row-copy').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/계약/.test(await t.evaluate(() => navigator.clipboard.readText())), '행 복사(표 다시 찾기)');
  { const [dl] = await Promise.all([t.waitForEvent('download'), t.click('#rowsRes')]); const r = fs.readFileSync(await dl.path(), 'utf8');
    check(/^\ufeff찾은 말,파일,쪽,문서 쪽 번호,일치,칸1/.test(r) && /계약/.test(r) && /보증금/.test(r), `찾은 행 저장(${r.split('\r\n').length - 1}줄)`); }

  await (await t.$('#hits .chip')).click(); await t.waitForTimeout(1500);
  check(/노란 상자/.test(await t.textContent('#pvNote')), '미리보기·위치 표시');
  await t.click('#pvTextSum'); await t.click('#pvCopy'); await t.waitForTimeout(200);
  { const c = await t.evaluate(() => navigator.clipboard.readText()); check(c.length > 20 && !/쪽 \(/.test(c.slice(0, 5)) && (await t.$$('#pvText mark')).length > 0, `이 쪽 글자 복사·형광펜 (${c.length}자)`); }
  await t.click('#pvTextSum');
  await t.keyboard.press('ArrowRight'); await t.waitForTimeout(1200);
  check(/결과 2\//.test(await t.textContent('#pvPos')), '미리보기 다음 결과');
  await t.keyboard.press('ArrowLeft'); await t.waitForTimeout(1200);       // 쪽이 여럿인 scan.pdf 결과로 돌아감
  const t0 = await t.textContent('#pvTitle'); await t.keyboard.press(/ 1쪽/.test(t0) ? 'PageDown' : 'PageUp'); await t.waitForTimeout(1200);
  const t1 = await t.textContent('#pvTitle');
  check(t0 !== t1 && /\d+쪽/.test(t1), `미리보기 쪽 넘기기: ${t0} → ${t1}`);
  await t.keyboard.press('+'); await t.waitForTimeout(200);
  check(/150%/.test(await t.textContent('#pvZoom')) && await t.$eval('#pv', e => e.clientWidth > e.parentElement.clientWidth), '미리보기 확대: ' + await t.textContent('#pvZoom'));
  await t.keyboard.press('0'); await t.keyboard.press('PageDown'); await t.waitForTimeout(1000);
  await t.click('#pvSave'); await t.waitForTimeout(300);
  let [dl] = await Promise.all([t.waitForEvent('download'), t.click('#svGo')]);
  check(fs.readFileSync(await dl.path()).slice(0, 5).toString() === '%PDF-', '이 쪽 새 PDF로 저장 (pdf-lib)');
  await t.selectOption('#svFile', { label: 'scan.pdf (3쪽)' }); await t.fill('#svPages', '1, 2-3'); await t.check('#svSplit'); await t.waitForTimeout(1700);
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#svGo')]);
  check(fs.readFileSync(await dl.path()).slice(0, 2).toString() === 'PK', '구역마다 따로 ZIP 저장 (fflate)');
  await t.click('#svClose');
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#docs .doc button:text("글자 저장")')]);
  check(/=====/.test(fs.readFileSync(await dl.path(), 'utf8')), '인식된 글자 저장');
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#docs .doc-all button')]);
  const { unzipSync } = require('fflate');
  check(Object.keys(unzipSync(fs.readFileSync(await dl.path()))).length === 3, '모든 파일 글자 한꺼번에 저장(ZIP)');
  await t.fill('#q', '계약기간, 보증금'); await t.waitForTimeout(400);
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(/^\ufeff찾은 말,파일,쪽/.test(csv) && csv.split('\r\n').length >= 3, `검색 결과 엑셀(CSV) 저장: ${csv.split('\r\n').length - 1}줄`);
  check(/^\ufeff찾은 말,파일,쪽,문서 쪽 번호,/.test(csv) && (await t.evaluate(() => window.__labels().length)) === 3, '문서 쪽 번호 칸(CSV)·쪽 번호 읽기');
  await t.evaluate(() => navigator.clipboard.writeText('계약기간\r\n없는말\r\n')); await t.fill('#q', ''); await t.focus('#q'); await t.keyboard.press('Control+V'); await t.waitForTimeout(500);
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#csvRes')]);
  check(await t.inputValue('#q') === '계약기간, 없는말' && fs.readFileSync(await dl.path(), 'utf8').split('\r\n').includes('없는말,,,,없음,0,'), '목록 붙여 넣기·못 찾은 말 엑셀에 "없음"');
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#tblRes')]);
  const tb = fs.readFileSync(await dl.path(), 'utf8').split('\r\n');
  check(tb.length === 3 && /^계약기간,있음,(.+\.pdf: [\d, ]+)( \/ .+\.pdf: [\d, ]+)*,/.test(tb[1]) && tb[2] === '없는말,없음,,,,0,0', '말별 표 저장(여러 파일): ' + tb.slice(1).join(' | '));
  await t.fill('#q', '계약기간, 보증금'); await t.waitForTimeout(400);
  await t.press('#q', 'Enter'); await t.waitForTimeout(200);
  check(await t.$eval('#recentQ', e => [...e.options].some(o => o.value === '계약기간, 보증금')), '최근 검색어 기억');

  // 검색되는 PDF: 옆으로 누운 side.pdf 를 저장해 다시 열면 OCR 없이 글자 정보만으로 찾혀야 함
  [dl] = await Promise.all([t.waitForEvent('download'), t.click('#docs .doc:nth-child(2) button:text("검색되는 PDF")')]);
  const spPath = path.join(require('os').tmpdir(), `offline-searchable-${process.pid}.pdf`); await dl.saveAs(spPath);
  await t.goto(html + '?nocache=1&sp=1' + query); await t.setInputFiles('#file', spPath);
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 300000 });
  const spSt = await t.textContent('#status'); await t.fill('#q', '보증금 반환 청구'); await t.waitForTimeout(400);
  check(/OCR 0쪽/.test(spSt) && (await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).includes('1쪽'), '검색되는 PDF 저장 → 다시 열면 OCR 없이 찾힘');

  // 다시 열기(브라우저에 저장된 결과)도 오프라인에서
  await t.goto(html + '?r=1' + query); await t.click('#clearCache');
  await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.goto(html + '?r=1' + query); await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
  await t.waitForFunction(() => /불러왔습니다|분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  check(/불러왔습니다/.test(await t.textContent('#status')), '저장된 결과 다시 불러오기');
  await t.click('.doc-re'); await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  check(/분석 완료: 전체 3쪽 \(OCR 3쪽/.test(await t.textContent('#status')), '저장된 결과를 다시 분석');
  await t.goto(html + '?r=2' + query); await t.waitForSelector('.saved-row button', { timeout: 10000 }); await t.click('.saved-row button');
  await t.fill('#q', '손해 배상'); await t.waitForTimeout(400);
  check((await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).includes('3쪽'), '이전에 분석한 파일을 원본 없이 불러와 찾기');
  await t.click('#clearCache');
  // 분석할 쪽: 적은 쪽만 분석
  await t.goto(html + '?nocache=1&rg=1' + query); await t.fill('#range', '3'); await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  check(/분석 완료: 3쪽 \(1쪽, 전체 3쪽 중\)/.test(await t.textContent('#status')), '분석할 쪽만 분석');

  // 중지 → 창을 닫았다가 다시 넣으면 이어서 분석(중간 저장)
  await t.goto(html + '?mid=1' + query); await t.click('#clearCache'); await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
  await t.waitForFunction(() => /1차 판독: .* 중 [1-3]쪽|정밀 판독/.test(document.getElementById('status').textContent), null, { timeout: 600000 }); await t.click('#stop'); await t.waitForTimeout(500);
  await t.goto(html + '?mid=2' + query); await t.setInputFiles('#file', path.join(FX, 'scan.pdf'));
  await t.waitForFunction(() => /분석 완료|불러왔습니다|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '손해 배상'); await t.waitForTimeout(400);
  check(/분석 완료: 전체 3쪽.*앞서 읽어 둔 [1-3]쪽 이어서/.test(await t.textContent('#status')) && (await t.$$eval('#chips .chip', e => e.map(x => x.textContent))).includes('3쪽'), '중지한 뒤 다시 열어 이어서 분석: ' + await t.textContent('#status'));
  await t.click('#clearCache');

  // 폴더 선택: 하위 폴더 PDF까지 분석
  { const os = require('os'), D = fs.mkdtempSync(path.join(os.tmpdir(), 'pfo-')); fs.mkdirSync(path.join(D, 'sub')); fs.copyFileSync(path.join(FX, 'side.pdf'), path.join(D, 'sub', 'side.pdf'));
    await t.goto(html + '?nocache=1&dir=1' + query); await t.setInputFiles('#dirIn', D);
    await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
    await t.fill('#q', '보증금'); await t.waitForTimeout(400);
    check(/sub\/side\.pdf/.test(await t.textContent('#docs')) && (await t.$$('#chips .chip')).length > 0, '폴더 선택(하위 폴더)으로 분석·검색'); fs.rmSync(D, { recursive: true, force: true }); }

  // 그림 파일: 여러 쪽 TIFF 와 JPG
  await t.goto(html + '?nocache=1&im=1' + query); await t.setInputFiles('#file', [path.join(FX, 'img', 'fax.tif'), path.join(FX, 'img', '2.jpg')]);
  await t.waitForFunction(() => { const e = [...document.querySelectorAll('#docs .doc small')]; return e.length === 2 && e.every(x => /^(완료|오류)/.test(x.textContent)); }, null, { timeout: 600000 });
  await t.fill('#q', '첨단소재 국제협력'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.length === 2 && ch.every(c => /^1쪽/.test(c)), `그림 파일(TIFF·JPG) 분석·찾기 (${ch})`); }

  // 기울어진 쪽: 바로 세워 읽고 찾은 곳 상자 표시
  await t.goto(html + '?nocache=1&sk=1' + query); await t.setInputFiles('#file', path.join(FX, 'skew.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '국가로봇 실증지원'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); if (ch.length) { await (await t.$('#chips .chip')).click(); await t.waitForTimeout(1200); }
    check(ch.some(c => /^1쪽/.test(c)) && /노란 상자/.test(await t.textContent('#pvNote')), `기울어진 쪽 바로 세워 찾기·위치 표시 (${ch})`); if (ch.length) await t.click('#pvClose'); }

  // 흰 종이에 흐리고 얇은 글씨: 대비를 늘리지 않고 읽어 찾음
  await t.goto(html + '?nocache=1&fa=1' + query); await t.setInputFiles('#file', path.join(FX, 'faint.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '탄소중립 공정용 소재개발'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => /^1쪽/.test(c)), `흐린 얇은 글씨 찾기 (${ch})`); }

  // 100dpi 흑백 2값(팩스급): 낮은 해상도 그림을 부드럽게 키워 읽어 찾음
  await t.goto(html + '?nocache=1&fx=1' + query); await t.setInputFiles('#file', path.join(FX, 'fax.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '수소연료 인력양성'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => /^1쪽/.test(c)), `팩스급 2값 스캔 찾기 (${ch})`); }

  // 음영 칸(회색 바탕)·반전 칸(어두운 바탕에 흰 글씨): 바탕을 희게 되돌려 읽어 찾음
  await t.goto(html + '?nocache=1&sh=1' + query); await t.setInputFiles('#file', path.join(FX, 'shade.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  for (const [q, want] of [['소계 일반회계', '1쪽'], ['정책기획관', '2쪽']]) {
    await t.fill('#q', q); await t.waitForTimeout(400);
    const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => c.startsWith(want)), `음영 칸 찾기 "${q}" (${ch})`); }

  // 망점 음영(흑백 스캔에서 점무늬로 바뀐 회색 칸): 점을 지우고 읽어 찾음
  await t.goto(html + '?nocache=1&dt=1' + query); await t.setInputFiles('#file', path.join(FX, 'dots.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '재난안전 훈련'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => /^3쪽/.test(c)), `망점 음영 칸 찾기 (${ch})`); }

  // 큰 제목(28~46pt): 긴 획을 표 선으로 지우지 않고 읽어 찾음
  await t.goto(html + '?nocache=1&tt=1' + query); await t.setInputFiles('#file', path.join(FX, 'title.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '어린이 통학버스 안전대책'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => /^2쪽/.test(c)), `큰 제목 찾기 (${ch})`); }

  // 글자를 덮은 도장(색 스캔): 도장 색만 걷어내고 읽어 찾음
  await t.goto(html + '?nocache=1&sp=1' + query); await t.setInputFiles('#file', path.join(FX, 'stamp.pdf'));
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '한빛시 안전총괄국장'); await t.waitForTimeout(400);
  { const ch = await t.$$eval('#chips .chip', e => e.map(x => x.textContent)); check(ch.some(c => /^1쪽/.test(c)), `도장에 덮인 글자 찾기 (${ch})`); }

  // 암호가 걸린 PDF: 암호를 넣어 열고 찾기
  await t.goto(html + '?nocache=1&lk=1' + query); await t.setInputFiles('#file', path.join(FX, 'lock.pdf'));
  await t.fill('.doc-lock input', '한빛2026!'); await t.press('.doc-lock input', 'Enter');
  await t.waitForFunction(() => /분석 완료|오류/.test(document.getElementById('status').textContent), null, { timeout: 600000 });
  await t.fill('#q', '계약기간'); await t.waitForTimeout(400);
  check((await t.$$('#chips .chip')).length > 0, '암호가 걸린 PDF 열어 찾기');

  check(!errs.length, '오류 없음' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  check(!outside.length, `파일 밖으로 나간 요청 ${outside.length}건` + (outside.length ? ': ' + [...new Set(outside)].slice(0, 5).join(', ') : ''));
  await b.close();
}

(async () => {
  const P = process.env.P;      // P=cpu | P=gpu 로 한쪽만(둘을 동시에 돌릴 때). 없으면 둘 다
  if (P !== 'gpu') await run('보통 (CPU)', [], '');
  if (P !== 'cpu') await run('그래픽카드 판독 강제 (소프트웨어 WebGPU)', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'], '&gpu=force');
  console.log(fails ? `실패 ${fails}건` : '모두 통과');
  process.exit(fails ? 1 : 0);
})();
