# 카톡 초대 카드 그림(12/24): public/kakao-invite-blur.png (800x800)
# 흐린 폴라로이드 세 장(가운데 손글씨 "초대장") + roovi·우리들의 일주일. "들어가야 보이는 여럿의 사진"이라는 뜻.
# 룸 이름·사진은 넣지 않는다(카드 그림은 누구나 받는 공개 파일). 룸 이름은 카드 제목에 있다.
# 사진 원본은 저장소 밖 C:\Users\jinsung\Downloads\claude-chrome\pw\kcard (옛 카드 card-sq.py와 같은 곳)
# 실행: python3 scripts/dev/kakao-cards.py
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps
K='/mnt/c/Users/jinsung/Downloads/claude-chrome/pw/kcard/'
ROOT = Path(__file__).resolve().parents[2]
F = str(ROOT / 'node_modules/@expo-google-fonts') + '/'
S=2; W=800*S
bg=Image.new('RGB',(W,W),'#111113')
glow=Image.new('L',(W,W),0); ImageDraw.Draw(glow).ellipse((W*0.05,-W*0.2,W*0.95,W*0.75),fill=40); glow=glow.filter(ImageFilter.GaussianBlur(160*S))
bg=Image.composite(Image.new('RGB',(W,W),'#2A2530'),bg,glow)
hand=ImageFont.truetype(F+'nanum-pen-script/400Regular/NanumPenScript_400Regular.ttf',40*S)
def pol(name,w,h,cap='',crop=(0.5,0.5),flip=False):
    pad=12*S; bot=50*S
    c=Image.new('RGBA',(w*S+pad*2,h*S+pad+bot),'#FCFAF5')
    src=Image.open(K+name).convert('RGB')
    src=ImageOps.mirror(src) if flip else src
    ph=ImageOps.fit(src,(w*S,h*S),centering=crop).filter(ImageFilter.GaussianBlur(11*S))
    c.paste(ph,(pad,pad))
    if cap:
        d=ImageDraw.Draw(c); d.text(((c.width-d.textlength(cap,font=hand))/2,pad+h*S+6*S),cap,font=hand,fill='#3B2F27')
    return c
def place(c,cx,cy,deg):
    r=c.rotate(deg,resample=Image.BICUBIC,expand=True)
    sh=Image.new('RGBA',r.size,(0,0,0,0)); sh.putalpha(r.split()[3].point(lambda v:int(v*0.6))); sh=sh.filter(ImageFilter.GaussianBlur(18*S))
    x=int(cx*S-r.size[0]/2); y=int(cy*S-r.size[1]/2)
    bg.paste(sh,(x,y+14*S),sh); bg.paste(r,(x,y),r)
place(pol('birthday.jpg',190,216),229,282,8)
place(pol('cafe.jpg',190,216),571,270,-7)
place(pol('hangang.jpg',200,240,'초대장'),400,318,-1)
d=ImageDraw.Draw(bg)
f=ImageFont.truetype(F+'fraunces/600SemiBold_Italic/Fraunces_600SemiBold_Italic.ttf',104*S)
parts=[('r','#F0304F'),('oo','#F2F1F3'),('v','#F0304F'),('i','#F2F1F3')]
tx=(W-sum(d.textlength(p,font=f) for p,_ in parts))/2
for p,c in parts: d.text((tx,530*S),p,font=f,fill=c); tx+=d.textlength(p,font=f)
k=ImageFont.truetype('/mnt/c/Windows/Fonts/malgun.ttf',28*S); t='우리들의 일주일'
d.text(((W-d.textlength(t,font=k))/2,690*S),t,font=k,fill='#A9A6AD')
bg.resize((800,800),Image.LANCZOS).save(ROOT / 'public/kakao-invite-blur.png',optimize=True)
