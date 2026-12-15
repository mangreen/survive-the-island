"""
把 players 樣張（3×2 格）模擬成色覺異常的樣子，疊成對照圖。
用法：python3 tools/art-sheet/cvd.py <players.png 或 players-full.png> <輸出.png>
模擬矩陣：Machado 等人 2009（嚴重度 1.0），在線性 RGB 上運算。
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

CELL, SHOW = 560, 380
M = {
    '一般視覺': None,
    '綠色盲（紅綠）': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    '紅色盲（紅綠）': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    '藍色盲（藍黃）': [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
}
NAMES = ['現況：只有顏色', 'A 頭頂形狀', 'B 底座形狀', 'C 背旗點數', 'D 頭頂＋底座']

def sim(img, m):
    if m is None:
        return img
    a = np.asarray(img.convert('RGB'), dtype=np.float64) / 255
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    out = np.clip(lin @ np.array(m).T, 0, 1)
    srgb = np.where(out <= 0.0031308, out * 12.92, 1.055 * out ** (1 / 2.4) - 0.055)
    return Image.fromarray((srgb * 255 + 0.5).astype(np.uint8))

src = Image.open(sys.argv[1]).convert('RGB')
font = ImageFont.truetype('/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc', 22) if False else None
import glob
cands = glob.glob('/usr/share/fonts/**/*CJK*.*', recursive=True) + glob.glob('/usr/share/fonts/**/*Hei*.*', recursive=True)
font = ImageFont.truetype(cands[0], 22) if cands else ImageFont.load_default()
cols = list(M.items())
W, H = SHOW * len(cols), SHOW * len(NAMES) + 40
sheet = Image.new('RGB', (W, H), (30, 40, 44))
d = ImageDraw.Draw(sheet)
for c, (name, m) in enumerate(cols):
    d.text((c * SHOW + 12, 8), name, fill=(255, 255, 255), font=font)
for r, label in enumerate(NAMES):
    cx, cy = (r % 3) * CELL, (r // 3) * CELL
    cell = src.crop((cx, cy + 36, cx + CELL, cy + CELL)).resize((SHOW, int(SHOW * (CELL - 36) / CELL)))
    for c, (_, m) in enumerate(cols):
        sheet.paste(sim(cell, m), (c * SHOW, 40 + r * SHOW))
    d.text((8, 40 + r * SHOW + 4), label, fill=(255, 255, 255), font=font)
sheet.save(sys.argv[2])
