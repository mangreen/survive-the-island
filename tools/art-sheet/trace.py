"""
把參考圖描成分層的色塊多邊形（沙盒用，不進 repo 的第三方素材：輸出放 local/，已 .gitignore）。
用法：python3 tools/art-sheet/trace.py <參考圖> [輸出資料夾]
每隻生物、每個細緻度各輸出一份 json：{size:[w,h], layers:[{color, pts}]}，座標是裁切圖的像素（y 向下）。
做法：K-means 把像素分成 k 種色，背景那幾群（和四角相近）丟掉；每一群取外輪廓並簡化成多邊形，
面積大的放下層；最底下再墊一整塊剪影，避免色塊間的縫露出海。
"""
import json, sys, os
import cv2, numpy as np
from sklearn.cluster import KMeans

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), 'local')
os.makedirs(out, exist_ok=True)
img = cv2.imread(src)
BOXES = {'shark': (130, 220, 450, 600), 'whale': (540, 190, 880, 480), 'serpent': (1000, 240, 1410, 520)}
LEVELS = {'coarse': (9, 3.2, 120), 'fine': (16, 2.2, 50)}  # k、簡化誤差（像素）、最小面積

def trace(name, box, label, k, eps, min_area):
    x0, y0, x1, y1 = box
    crop = img[y0:y1, x0:x1]
    S = 3
    crop = cv2.resize(crop, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
    crop = cv2.bilateralFilter(crop, 7, 30, 7)
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).astype(np.float32)
    h, w = lab.shape[:2]
    flat = lab.reshape(-1, 3)
    km = KMeans(n_clusters=k + 3, n_init=3, random_state=1).fit(flat[:: 7])
    lab_id = km.predict(flat).reshape(h, w)
    cent = km.cluster_centers_
    corners = np.concatenate([lab[:20, :20].reshape(-1, 3), lab[:20, -20:].reshape(-1, 3), lab[-20:, :20].reshape(-1, 3), lab[-20:, -20:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    # 背景：離四角中位色近的群（含海面的暗影）
    dist = np.linalg.norm(cent - bg, axis=1)
    is_bg = dist < 22
    fg = ~is_bg[lab_id]
    fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    layers = []
    def add(mask, color_bgr):
        cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in cs:
            a = cv2.contourArea(c)
            if a < min_area * S * S / 9:
                continue
            ap = cv2.approxPolyDP(c, eps * S / 3, True).reshape(-1, 2)
            if len(ap) < 3:
                continue
            col = '#%02x%02x%02x' % (color_bgr[2], color_bgr[1], color_bgr[0])
            layers.append({'color': col, 'pts': ap.tolist(), 'area': float(a)})
    # 剪影墊底（用前景的平均色）
    mean_bgr = crop[fg > 0].mean(axis=0).astype(int)
    add(fg, mean_bgr)
    for ci in range(len(cent)):
        if is_bg[ci]:
            continue
        m = (lab_id == ci) & (fg > 0)
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        if m.sum() == 0:
            continue
        col = cv2.cvtColor(np.uint8([[cent[ci]]]), cv2.COLOR_LAB2BGR)[0, 0]
        add(m, [int(v) for v in col])
    layers[1:] = sorted(layers[1:], key=lambda l: -l['area'])
    json.dump({'size': [w, h], 'layers': layers}, open(os.path.join(out, f'{name}_{label}.json'), 'w'))
    # 預覽
    prev = np.zeros_like(crop); prev[:] = bg_bgr = cv2.cvtColor(np.uint8([[bg]]), cv2.COLOR_LAB2BGR)[0, 0]
    for l in layers:
        c = l['color']; bgr = (int(c[5:7], 16), int(c[3:5], 16), int(c[1:3], 16))
        cv2.fillPoly(prev, [np.array(l['pts'], np.int32)], bgr)
    cv2.imwrite(os.path.join(out, f'{name}_{label}_preview.png'), np.hstack([crop, prev]))
    print(name, label, len(layers), 'layers')

for n, b in BOXES.items():
    for label, (k, eps, ma) in LEVELS.items():
        trace(n, b, label, k, eps, ma)
