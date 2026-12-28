# 사용: pdftoppm -r 200 -l 2 -png tests/fixtures/table2.pdf 폴더/t && python3 tests/gen_img.py 폴더   (Pillow 필요)
# 그림 파일 시험용 tests/fixtures/img/ 를 table2 1·2쪽으로 만듦
import os, sys
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'img'); os.makedirs(OUT, exist_ok=True)
a, b = [Image.open(os.path.join(sys.argv[1], f't-{i}.png')).convert('L') for i in (1, 2)]
a.save(os.path.join(OUT, '2.jpg'), quality=60, dpi=(200, 200))                                # 바로 선 쪽
e = Image.Exif(); e[274] = 6
b.rotate(90, expand=True).save(os.path.join(OUT, '10.jpg'), quality=60, exif=e)               # 옆으로 저장되고 EXIF 로 방향만 적힌 사진(해상도 정보 없음)
bw = [m.point(lambda v: 255 * (v > 150)).convert('1', dither=0) for m in (a, b)]
bw[0].save(os.path.join(OUT, 'fax.tif'), compression='group4', dpi=(200, 200), tiffinfo={278: 200}, save_all=True, append_images=bw[1:])   # 두 쪽, 200줄씩 띠로 나뉜 팩스 압축
open(os.path.join(OUT, 'bad.png'), 'w').write('broken')                                       # 못 읽는 그림
