# 사용: python3 scripts/widget-preview.py assets/intro/hangang.jpg out.png  (그다음 webp로 저장해 assets/widget/room-preview.webp)
# 위젯 고르는 목록에 나올 미리보기 그림: RoomWidget.tsx와 같은 배치(dp × 3배)
from PIL import Image, ImageDraw, ImageFont
import sys
S = 3
W, H = 267 * S, 225 * S
src, out = sys.argv[1], sys.argv[2]
ph = Image.open(src).convert('RGB')
r = max(W / ph.width, H / ph.height)
ph = ph.resize((round(ph.width * r), round(ph.height * r)), Image.LANCZOS)
top = round((ph.height - H) * 0.62)  # 사람·노을이 들어오게 조금 아래
ph = ph.crop(((ph.width - W) // 2, top, (ph.width - W) // 2 + W, top + H)).convert('RGBA')
# 위는 투명, 아래로 0.72 검정
g = Image.new('RGBA', (W, H))
gd = ImageDraw.Draw(g)
for y in range(H):
    gd.line([(0, y), (W, y)], fill=(0, 0, 0, round(255 * 0.72 * y / (H - 1))))
ph = Image.alpha_composite(ph, g)
d = ImageDraw.Draw(ph)
bold = '/home/tjd618/.local/share/fonts/gfonts/NotoSansKR-Bold.ttf'
reg = '/home/tjd618/.local/share/fonts/NotoSansKR-Regular.ttf'
f_name = ImageFont.truetype(bold, 18 * S)
f_last = ImageFont.truetype(reg, 13 * S)
f_badge = ImageFont.truetype(bold, 12 * S)
name, last = '대학 동기', '지민: 노을 진짜 예쁘다'
px, pb = 14 * S, 12 * S
lb = d.textbbox((0, 0), last, font=f_last)
nb = d.textbbox((0, 0), name, font=f_name)
y_last = H - pb - (lb[3])
d.text((px, y_last), last, font=f_last, fill=(255, 255, 255, 224))
d.text((px, y_last - 2 * S - (nb[3] - nb[1]) - nb[1] - 4 * S), name, font=f_name, fill='#FFFFFF')
badge = '새 사진 2'
bb = d.textbbox((0, 0), badge, font=f_badge)
bw, bh = bb[2] - bb[0] + 18 * S, 12 * S + 8 * S + 2 * S
bx, by = W - 10 * S - bw, 10 * S
d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=12 * S, fill='#C8173A')
d.text((bx + (bw - (bb[2] - bb[0])) / 2 - bb[0], by + (bh - (bb[3] - bb[1])) / 2 - bb[1]), badge, font=f_badge, fill='#FFFFFF')
# 모서리 둥글게(18dp)
m = Image.new('L', (W, H), 0)
ImageDraw.Draw(m).rounded_rectangle([0, 0, W - 1, H - 1], radius=18 * S, fill=255)
res = Image.new('RGBA', (W, H), (0, 0, 0, 0))
res.paste(ph, (0, 0), m)
res.save(out, optimize=True)
print(res.size)
