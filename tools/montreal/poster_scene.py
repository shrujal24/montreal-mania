"""Draws the poster of the start screen: Saint Joseph's Oratory on its hill, the skyline, a low sun and a car in front. python poster_scene.py car.png out.html wide|tall"""
import base64, math, random, sys
car, out, kind = sys.argv[1:4]; wide = kind == 'wide'; W, H = (1920, 1080) if wide else (900, 1600); r = random.Random(514); S = []
add = S.append; f = lambda v: f'{v:.1f}'.rstrip('0').rstrip('.')
def rect(x, y, w, h, c, more=''): add(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}" fill="{c}" {more}/>')
def poly(p, c, more=''): add(f'<path d="M{"L".join(f"{f(a)} {f(b)}" for a, b in p)}Z" fill="{c}" {more}/>')
def path(d, c, more=''): add(f'<path d="{d}" fill="{c}" {more}/>')
def grad(i, st, x=0): return f'<linearGradient id="{i}" x1="0" y1="0" x2="{x}" y2="{1 - x}">' + ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in st) + '</linearGradient>'
G = [grad('sky', [(0, '#2E2A8F'), (.22, '#6A3DB8'), (.42, '#B94CB4'), (.6, '#F0628F'), (.76, '#FF9460'), (.9, '#FFD083')]), grad('sun', [(0, '#FFF6C9'), (.55, '#FFD76B'), (1, '#FF8A5C')]), grad('dome', [(0, '#D8F5C4'), (.16, '#7FD9A6'), (.5, '#2FA38F'), (.8, '#24688C'), (1, '#373A86')], 1),
     grad('stone', [(0, '#FFD9BE'), (.5, '#F2A9A8'), (1, '#C978A8')]), grad('stone2', [(0, '#C98BB8'), (1, '#8E55A3')]), grad('base', [(0, '#F7B6A2'), (1, '#A9609F')]), grad('copper', [(0, '#F28A5C'), (.5, '#A8445A'), (1, '#5B2560')], 1), grad('hill', [(0, '#3C8C6E'), (.4, '#2C5C78'), (1, '#33215E')]), grad('road', [(0, '#B0508E'), (.3, '#6A3482'), (1, '#251544')]), grad('glow', [(0, '#FFE98F'), (1, '#FF9E4F')]), grad('far', [(0, '#D9649F'), (1, '#FF9C78')]), grad('mid', [(0, '#7F3F9E'), (1, '#C8568F')]), grad('near', [(0, '#3F2473'), (1, '#6F3486')]),
     '<radialGradient id="halo"><stop offset="0" stop-color="#FFF0B0" stop-opacity=".95"/><stop offset=".35" stop-color="#FFC46B" stop-opacity=".55"/><stop offset="1" stop-color="#FF7A8A" stop-opacity="0"/></radialGradient>']
hz = 790 if wide else 1130; ox, s, base = (1112, .43, 772) if wide else (450, .47, 1090); rect(0, 0, W, H, 'url(#sky)')
# stars, sun
for _ in range(70): add(f'<circle cx="{r.uniform(0, W):.0f}" cy="{r.uniform(0, H * .26):.0f}" r="{r.uniform(.7, 1.9):.1f}" fill="#FFF" opacity="{r.uniform(.25, .8):.2f}"/>')
sx, sy, sr = (ox - 250, 455, 178) if wide else (ox - 170, 720, 165); add(f'<circle cx="{sx}" cy="{sy}" r="{sr * 3}" fill="url(#halo)"/><circle cx="{sx}" cy="{sy}" r="{sr}" fill="url(#sun)"/>')
def cloud(x, y, w, c, o):  # long and flat below, heaped above
    n = max(6, int(w / 38)); d = f'M{f(x)} {f(y)}'; px = x
    for i in range(n): st = w / n; u = (i + .5) / n; hgt = (.35 + math.sin(u * math.pi) * r.uniform(.7, 1.25)) * w * .085; d += f'C{f(px)} {f(y - hgt * 1.5)} {f(px + st)} {f(y - hgt * 1.5)} {f(px + st)} {f(y - (0 if i == n - 1 else hgt * .45))}'; px += st
    path(d + f'Q{f(x + w / 2)} {f(y + w * .02)} {f(x)} {f(y)}Z', c, f'opacity="{o}"')
for x, y, w in ([(60, 300, 420), (560, 210, 300), (1430, 260, 460), (1560, 430, 420), (330, 470, 340), (840, 560, 260), (-80, 590, 380)] if wide else [(-60, 520, 380), (560, 470, 420), (610, 730, 330), (-90, 830, 330), (300, 330, 260)]):
    cloud(x, y, w, '#8A3FB0', .55); cloud(x + w * .05, y - 5, w * .9, '#FF8FA0', .8); cloud(x + w * .14, y - 8, w * .66, '#FFD0A0', .85)
for _ in range(9): bx, by = (r.uniform(720, 940), r.uniform(230, 330)) if wide else (r.uniform(110, 330), r.uniform(480, 570)); b = r.uniform(6, 11); add(f'<path d="M{f(bx - b)} {f(by - b * .4)}Q{f(bx - b * .4)} {f(by - b * .7)} {f(bx)} {f(by)}Q{f(bx + b * .4)} {f(by - b * .7)} {f(bx + b)} {f(by - b * .4)}" fill="none" stroke="#3A1B66" stroke-width="2.4" stroke-linecap="round"/>')
# skyline in three layers
def towers(y, lo, hi, w0, w1, c, lit, gap=(0, 5), skip=None):
    x = -20.
    while x < W + 20:
        w = r.uniform(w0, w1); h = r.uniform(lo, hi) * (.75 + .5 * math.exp(-((x - W * .2) / (W * .16)) ** 2)); top = r.random()
        if not (skip and skip[0] < x + w / 2 < skip[1]):
            rect(x, y - h, w, h + 6, c)
            if top < .2: poly([(x, y - h + 1), (x + w / 2, y - h - w * .55), (x + w, y - h + 1)], c)
            elif top < .42: rect(x + w * .2, y - h - w * .28, w * .6, w * .3, c)
            elif top < .55: rect(x + w * .46, y - h - w * .9, 3, w, c)
            elif top < .7: poly([(x, y - h + 1), (x, y - h - w * .35), (x + w, y - h + 1)], c)
            rect(x, y - h, w * .13, h, '#FFC08A', 'opacity=".28"') if x < sx else rect(x, y - h, w * .13, h, '#FFC08A', 'opacity=".5"')
            if lit:
                k = 9.5; nx, ny = int((w - 8) / k), int((h - 8) / (k * 1.35))
                for i in range(nx):
                    for j in range(ny):
                        if r.random() < lit: rect(x + 6 + i * k, y - h + 8 + j * k * 1.35, 4.6, 6.4, r.choice(['#FFE08A', '#FFC76B', '#FF9FB0', '#8FE6E0']), f'opacity="{r.uniform(.55, 1):.2f}"')
        x += w + r.uniform(*gap)
towers(hz, 130, 290, 34, 74, 'url(#far)', 0); towers(hz, 90, 235, 44, 86, 'url(#mid)', .16, (2, 26))
if wide:  # the big wheel of the Old Port
    wx, wy, wr = 1728, 618, 104; add(f'<g fill="none" stroke="#4A2476"><circle cx="{wx}" cy="{wy}" r="{wr}" stroke-width="6"/><circle cx="{wx}" cy="{wy}" r="{wr - 11}" stroke-width="2.5"/>' + ''.join(f'<path d="M{wx} {wy}L{f(wx + wr * math.cos(a))} {f(wy + wr * math.sin(a))}" stroke-width="1.8"/>' for a in [i * math.pi / 12 for i in range(24)]) + f'<path d="M{wx - 58} {hz}L{wx} {wy}L{wx + 58} {hz}" stroke-width="7"/></g>')
    for i in range(24): a = i * math.pi / 12; add(f'<circle cx="{f(wx + (wr + 7) * math.cos(a))}" cy="{f(wy + (wr + 7) * math.sin(a))}" r="6" fill="{["#FFD76B", "#FF6F91", "#7FE3D4"][i % 3]}"/>')
towers(hz + 6, 40, 130, 50, 98, 'url(#near)', .3, (0, 14), (ox - 330, ox + 330))
# the bank of the canal
rect(0, hz, W, 70, '#3A1F6B'); rect(0, hz + 4, W, 5, '#FF9C78', 'opacity=".7"')
for _ in range(60): x = r.uniform(0, W); rect(x, r.uniform(hz + 16, hz + 52), r.uniform(14, 70), 2, r.choice(['#FF9C78', '#F0628F', '#FFD083']), f'opacity="{r.uniform(.3, .8):.2f}"')
# the hill
hl, ht = (560, 640) if wide else (520, 940); path(f'M{ox - hl} {hz + 40}C{ox - hl * .7} {hz - 30} {ox - hl * .55} {ht} {ox - 260} {ht}H{ox + 260}C{ox + hl * .55} {ht} {ox + hl * .7} {hz - 30} {ox + hl} {hz + 40}V{hz + 90}H{ox - hl}Z', 'url(#hill)')
def tree(x, y, q, c, c2):
    for i in range(7): a = r.uniform(0, 6.3); add(f'<circle cx="{f(x + math.cos(a) * q * .5)}" cy="{f(y - q * .75 + math.sin(a) * q * .42)}" r="{f(q * r.uniform(.36, .55))}" fill="{c}"/>')
    for i in range(4): add(f'<circle cx="{f(x - q * r.uniform(.1, .55))}" cy="{f(y - q * r.uniform(.75, 1.25))}" r="{f(q * r.uniform(.14, .27))}" fill="{c2}"/>')
for side in (-1, 1):
    for i in range(17): u = i / 16; tree(ox + side * (262 + u * (hl - 300)), ht + 34 + u ** 1.5 * (hz - ht) * .93 + r.uniform(-6, 8), r.uniform(30, 50), r.choice(['#254A72', '#2A3A72', '#7A2C70', '#A83A62']), r.choice(['#FF8A5C', '#FFB35C', '#E8508A', '#5CC3A0']))
# ---- Saint Joseph's Oratory; numbers are its own proportions, 860 is the middle
add(f'<g transform="translate({f(ox)} {base}) scale({s}) translate(-843 -1790)">'); I = '#4B1F63'
def win(x, y, w, h, arch=False, c='url(#glow)'):
    path(f'M{x - w / 2} {y + h}V{y + (w / 2 if arch else 0)}' + (f'A{w / 2} {w / 2} 0 0 1 {x + w / 2} {y + w / 2}' if arch else f'H{x + w / 2}') + f'V{y + h}Z', c, f'stroke="{I}" stroke-width="5"')
def corn(x0, x1, y, h=14): rect(x0, y, x1 - x0, h, '#FFE3C6'); rect(x0 + 5, y + h, x1 - x0 - 10, 8, I, 'opacity=".55"')
for x0, x1 in ((350, 480), (1206, 1366)): rect(x0, 1130, x1 - x0, 360, 'url(#stone2)'); poly([(x0 - 14, 1130), (x0 + 8, 1108), (x1 - 8, 1108), (x1 + 14, 1130)], '#5A2A6E'); corn(x0 - 10, x1 + 10, 1130); corn(x0, x1, 1330, 8); win((x0 + x1) / 2 + (4 if x0 > 800 else -4), 1250, 32, 34); win((x0 + x1) / 2, 1390, 30, 44)
# drum, dome, lantern, cross
rect(566, 795, 588, 160, 'url(#stone)'); rect(860, 795, 294, 160, '#9A5AA6', 'opacity=".35"')
for i in range(12): win(596 + i * 48, 858, 26, 74, True, '#5B2A74')
path('M574 830C574 640 690 462 806 460H914C1030 462 1146 640 1146 830Z', 'url(#dome)', f'stroke="{I}" stroke-width="6"')
for d in ('M806 460C700 520 640 660 632 830', 'M835 460C760 540 738 690 735 830', 'M885 460C960 540 978 690 981 830', 'M914 460C1020 520 1078 660 1086 830'): add(f'<path d="{d}" fill="none" stroke="#1E5F78" stroke-width="13"/><path d="{d}" transform="translate(-5 0)" fill="none" stroke="#B9F0C6" stroke-width="5"/>')
for y in range(520, 830, 34): q = 286 * math.sqrt(max(0, 1 - ((830 - y) / 372) ** 2.2)); add(f'<path d="M{f(860 - q * .97)} {y + 6}Q860 {y + 22} {f(860 + q * .97)} {y + 6}" fill="none" stroke="#14506B" stroke-width="2.5" opacity=".38"/>')
path('M650 690C675 590 735 510 790 486C735 550 700 640 690 740C680 780 640 760 650 690Z', '#F4FFDC', 'opacity=".5"')
for i in range(25): rect(572 + i * 23.4, 786, 13, 40, '#FFE0C4')
rect(566, 820, 588, 14, '#FFE9D2')
rect(806, 392, 108, 74, '#2B8C86', f'stroke="{I}" stroke-width="5"'); [win(x, 402, 20, 34) for x in (830, 860, 890)]; rect(800, 440, 120, 18, '#A8445A'); poly([(800, 394), (816, 362), (850, 300), (870, 300), (904, 362), (920, 394)], 'url(#copper)', f'stroke="{I}" stroke-width="5"')
rect(853, 176, 14, 126, '#FFF1C4'); rect(832, 214, 56, 14, '#FFF1C4'); add('<circle cx="860" cy="222" r="70" fill="url(#halo)"/>')
# little towers
for x0, x1, ap in ((502, 626, 566), (1066, 1212, 1138)):
    rect(x0, 985, x1 - x0, 170, 'url(#stone)'); rect(x0 + (x1 - x0) * .66, 985, (x1 - x0) * .34, 170, '#8E55A3', 'opacity=".45"'); [win(x0 + (x1 - x0) * u, 1036, 22, 44) for u in (.2, .5, .8)]
    poly([(x0 + 2, 992), (x0 + 10, 950), (ap - 12, 836), (ap + 6, 836), (x1 - 10, 950), (x1 - 2, 992)], 'url(#copper)', f'stroke="{I}" stroke-width="5"'); corn(x0 - 4, x1 + 4, 985, 10)
# shoulders
for x0, x1 in ((470, 624), (1062, 1222)): rect(x0, 1140, x1 - x0, 350, 'url(#stone)'); rect(x0, 1140, x1 - x0, 350, '#7D4A9C', f'opacity="{.18 if x0 < 800 else .38}"'); corn(x0 - 8, x1 + 6, 1188); win((x0 + x1) / 2, 1258, 26, 40); win((x0 + x1) / 2, 1388, 26, 40)
# front: gable, great arch, balcony, columns
rect(620, 930, 446, 560, 'url(#stone)', f'stroke="{I}" stroke-width="5"')
for y in range(960, 1480, 26): add(f'<path d="M624 {y}H1062" stroke="#B0668F" stroke-width="2" opacity=".3"/>')
poly([(598, 922), (843, 818), (1092, 922), (1092, 942), (598, 942)], '#FFE3C6', f'stroke="{I}" stroke-width="5"'); poly([(676, 914), (843, 844), (1012, 914)], '#D98AA6'); add('<circle cx="843" cy="886" r="22" fill="#FFE3C6"/>')
for i in range(21): rect(612 + i * 23, 942, 11, 11, I, 'opacity=".6"')
path('M691 1120A152 152 0 0 1 995 1120Z', '#FFEAD2', f'stroke="{I}" stroke-width="5"'); path('M716 1120A127 127 0 0 1 970 1120Z', '#A95E98'); path('M743 1120A100 100 0 0 1 943 1120Z', 'url(#glow)', f'stroke="{I}" stroke-width="5"')
for x in (803, 878): rect(x, 1022, 11, 98, '#FFEAD2')
for x in range(757, 942, 17): add(f'<path d="M{x} 1120V{f(1120 - math.sqrt(max(0, 98 ** 2 - (x - 843) ** 2)))}" stroke="{I}" stroke-width="2.4" opacity=".55"/>')
for y in (1046, 1070, 1095): q = math.sqrt(98 ** 2 - (1120 - y) ** 2); add(f'<path d="M{f(843 - q)} {y}H{f(843 + q)}" stroke="{I}" stroke-width="2.4" opacity=".55"/>')
for x in (656, 1028): add(f'<path d="M{x} 958V1036M{x - 15} 985H{x + 15}" stroke="{I}" stroke-width="9" opacity=".7"/>')
rect(684, 1120, 314, 56, '#F7C0AE', f'stroke="{I}" stroke-width="4"'); rect(686, 1226, 312, 196, '#5B2A74'); [win(x, 1244, 26, 34) for x in (769, 842, 915)]; [win(x, 1366, 38, 54, False, '#FFB765') for x in (769, 842, 915)]
corn(670, 1016, 1180, 16); rect(684, 1204, 314, 22, '#FFE3C6')
for x, w in ((698, 24), (733, 20), (806, 20), (879, 20), (951, 20), (986, 24)): rect(x - w / 2, 1226, w, 194, '#FFE9D4'); rect(x + w * .12, 1226, w * .38, 194, '#C27AAA'); rect(x - w * .8, 1224, w * 1.6, 12, '#FFF3E2'); rect(x - w * .7, 1412, w * 1.4, 9, '#FFF3E2')
for i in range(6): rect(694 - i * 3, 1420 + i * 12, 300 + i * 6, 7, '#FFE3C6'); rect(694 - i * 3, 1427 + i * 12, 300 + i * 6, 5, '#A9609F')
# terrace, round ends, five arched windows
for x0, x1, m in ((126, 410, 1), (1226, 1525, 0)): path(f'M{x0} 1790V1530Q{(x0 + x1) / 2} 1500 {x1} 1512V1790Z', 'url(#stone2)'); add(f'<path d="M{x0} 1528Q{(x0 + x1) / 2} 1498 {x1} 1510" fill="none" stroke="#FFE3C6" stroke-width="11"/>'); win(x0 + 48 if m else x1 - 48, 1650, 30, 44, True)
rect(404, 1486, 826, 304, 'url(#base)', f'stroke="{I}" stroke-width="5"'); rect(396, 1482, 842, 16, '#FFEAD2'); add('<path d="M404 1540H1230" stroke="#FFE3C6" stroke-width="5" opacity=".8"/><path d="M436 1478V1460H1200V1478" fill="none" stroke="#2B8C86" stroke-width="6"/>')
for y in range(1560, 1790, 24): add(f'<path d="M408 {y}H1226" stroke="#9A5290" stroke-width="2" opacity=".3"/>')
for x in (492, 655, 980, 1142): path(f'M{x - 45} 1754V1640A45 45 0 0 1 {x + 45} 1640V1754Z', '#8E2F55'); win(x, 1612, 66, 138, True)
path('M770 1790V1642A50 50 0 0 1 870 1642V1790Z', '#8E2F55', f'stroke="{I}" stroke-width="5"'); win(820, 1610, 74, 62, True); rect(786, 1690, 68, 100, '#FFC56B', f'stroke="{I}" stroke-width="5"'); add(f'<path d="M820 1690V1790" stroke="{I}" stroke-width="5"/>')
for x0 in (225, 1212): rect(x0, 1612, 198, 178, 'url(#base)', f'stroke="{I}" stroke-width="5"'); rect(x0 - 8, 1606, 214, 14, '#FFE3C6'); win(x0 + 97, 1690, 46, 98, False, '#B23A5A')
add('</g>')
# lawn terraces and the long stairs down to the street
bx = lambda x: ox + (x - 843) * s; foot = hz + 60
poly([(bx(150), base), (bx(1520), base), (bx(1780), foot), (bx(-100), foot)], '#3E9A6C'); poly([(bx(150), base), (bx(1520), base), (bx(1560), base + 12), (bx(110), base + 12)], '#F2C46A', 'opacity=".55"')
poly([(bx(722), base - 1), (bx(914), base - 1), (bx(985), foot + 6), (bx(650), foot + 6)], '#8A4A98')
for i in range(17): u = (i / 17) ** 1.15; y = base + u * (foot + 6 - base); a, b = bx(722 - 72 * u), bx(914 + 71 * u); rect(a, y, b - a, 1.4 + 2.4 * u, '#FFD9BE')
for x0, x1 in ((722, 650), (782, 762), (856, 876), (914, 985)): add(f'<path d="M{f(bx(x0))} {base}L{f(bx(x1))} {foot + 6}" stroke="#FFEAD2" stroke-width="4"/>')
# street
rect(0, foot, W, H - foot, 'url(#road)'); rect(0, foot - 3, W, 9, '#FFC08A'); rect(0, foot + 6, W, 16, '#8E4A92')
vx = ox - 40
for i in range(-9, 10): poly([(vx + i * 150 - 3, foot + 22), (vx + i * 150 + 3, foot + 22), (vx + i * 560 + 14, H), (vx + i * 560 - 14, H)], '#FF9C8A', 'opacity=".07"')
yy = foot + (H - foot) * .5
for i in range(-1, 9): x = i * (W / 6); poly([(x, yy), (x + W / 11, yy), (x + W / 11 - 22, yy + 13), (x - 24, yy + 13)], '#FFD98A')
for _ in range(46): x, y = r.uniform(0, W), r.uniform(foot + 30, H); rect(x, y, r.uniform(40, 190), r.uniform(1, 3), '#FF9FA0', f'opacity="{r.uniform(.08, .3):.2f}"')
cw = 930 if wide else 880; cx, cy = (972, H - 30) if wide else (6, H - 90)
poly([(cx + cw * u, cy - cw * v) for u, v in ((.03, .075), (.1, .035), (.44, -.012), (.56, -.006), (.98, .068), (1.02, .09), (.9, .13), (.3, .13))], '#12082B', 'opacity=".82"')
add(f'<image href="data:image/png;base64,{base64.b64encode(open(car, "rb").read()).decode()}" x="{cx}" y="{cy - cw * .56}" width="{cw}" height="{cw * .56}"/>')
# maple branches from the corner, as palms would hang elsewhere
def leaf(x, y, q, a, c): add(f'<path transform="translate({f(x)} {f(y)}) rotate({f(a)}) scale({f(q / 100)})" fill="{c}" d="M0 -100L18 -62L40 -74L34 -30L62 -58L68 -42L98 -46L84 -16L98 -4L44 34L50 52L6 46L4 100H-4L-6 46L-50 52L-44 34L-98 -4L-84 -16L-98 -46L-68 -42L-62 -58L-34 -30L-40 -74L-18 -62Z"/>')
for x0, y0, dx, dy, n in ([(1950, -30, -430, 150, 26), (1960, 40, -250, 300, 20)] if wide else [(930, -20, -330, 170, 20), (930, 60, -160, 330, 14)]):
    add(f'<path d="M{x0} {y0}Q{x0 + dx * .5} {y0 + dy * .2} {x0 + dx} {y0 + dy}" fill="none" stroke="#2A1250" stroke-width="7"/>')
    for i in range(n): u = i / n; leaf(x0 + dx * u + r.uniform(-34, 34), y0 + dy * (u * .4 + u * u * .6) + r.uniform(-22, 44), r.uniform(24, 46), r.uniform(0, 360), r.choice(['#3A1560', '#5A1A66', '#C22A55', '#F2543F', '#FF8A3D']))
for lx, ly in ([(1420, 300), (1560, 470), (1500, 180), (1340, 90), (1610, 560), (980, 170), (1460, 560)] if wide else [(690, 560), (800, 690), (560, 420), (740, 860), (640, 300)]): leaf(lx, ly, r.uniform(8, 15), r.uniform(0, 360), r.choice(['#F2543F', '#FF8A3D', '#C22A55']))
open(out, 'w', encoding='utf8').write(f'<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><defs>{"".join(G)}</defs>{"".join(S)}</svg>')
