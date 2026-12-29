# 암호가 걸린 시험 PDF 만들기: pip install pikepdf && python3 tests/gen_lock.py
import os, pikepdf
FX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
for src, out, user, opt in [('scan.pdf', 'lock.pdf', '한빛2026!', dict(R=6)), ('side.pdf', 'lock2.pdf', '1234', dict(R=4)),
                            ('text.pdf', 'lock3.pdf', '1234', dict(R=3, aes=False, metadata=False)), ('text.pdf', 'lock_owner.pdf', '', dict(R=4))]:
    with pikepdf.open(os.path.join(FX, src)) as p:
        p.save(os.path.join(FX, out), encryption=pikepdf.Encryption(user=user, owner='owner-pw', **opt))
