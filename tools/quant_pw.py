# 신경망 뒤쪽(blocks5·6)의 1x1 합성곱 9개만 8비트(정적, 채널별)로 바꿔 빠르게 함. 나머지는 그대로
# 사용: python3 tools/quant_pw.py models/rec_small_int8.onnx 보정글줄.json 출력.onnx
#  보정 글줄: 시험용이 아닌 파일(scan·side·side_up·flip)을 ?nocache=1&dumpg=1 로 분석한 뒤
#  window.__g ([{w, g:[회색 값]}]) 를 JSON 으로 저장한 것 (2026-12 기준 218줄). 표·2단 시험 파일은 쓰지 않음(측정과 겹치지 않게)
# 측정(2026-12): 모델 약 20% 빠름, 키워드 적중 그대로, 표 글자 정확도 97.7→97.5%
import sys, json, numpy as np, onnx
from onnxruntime.quantization import quantize_static, QuantFormat, QuantType, CalibrationDataReader, CalibrationMethod

src, calib, out = sys.argv[1:4]
m = onnx.load(src)
names = [n.name for n in m.graph.node if n.op_type == 'Conv' and '/pw_conv/' in n.name and ('/blocks5/' in n.name or '/blocks6/' in n.name)]
assert len(names) == 9, names
inp = m.graph.input[0].name
lines = json.load(open(calib))

class Reader(CalibrationDataReader):
    def __init__(self): self.it = iter(lines)
    def get_next(self):
        x = next(self.it, None)
        if x is None: return None
        g = np.asarray(x['g'], np.float32).reshape(48, x['w']) / 127.5 - 1
        return {inp: np.ascontiguousarray(np.broadcast_to(g, (1, 3, 48, x['w'])))}

quantize_static(src, out, Reader(), quant_format=QuantFormat.QDQ, per_channel=True, nodes_to_quantize=names,
                activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8, calibrate_method=CalibrationMethod.MinMax)
print('8비트로 바꾼 합성곱', len(names), '개 →', out)
