from PIL import Image, ImageDraw, ImageFont
from math import sin, cos, pi
from functools import lru_cache
import numpy as np
from pathlib import Path

O = "#f5a623"
D = "#16161f"
W = "#e8e8f0"
G = "#f5a623"
P = "#ff7920"
y, x = np.mgrid[:1920, :1080]
bg = Image.fromarray(
    np.uint8(
        [10, 10, 15]
        + np.exp(-(((x - 500) / 620) ** 2 + ((y - 1020) / 630) ** 2))[..., None]
        * [27, 22, 22]
    )
)


@lru_cache(None)
def font(n, w):
    f = ImageFont.truetype(str(Path(__file__).with_name("Outfit.ttf")), n)
    f.set_variation_by_axes([w])
    return f


def txt(y, s, n, c=W, x=506, w=800):
    width = 850 if x == 506 else 530
    while font(n, w).getlength(s) > width and n > 34:
        n -= 2
    if font(n, w).getlength(s) > width:
        raise ValueError(f"Texte trop long : {s}")
    d.text((x, y), s, c, font(n, w), anchor="mm")


def box(x, y, a, b, r, c, o=None):
    d.rounded_rectangle((x - a, y - b, x + a, y + b), r, c, o, 4)


def dot(x, y, r, c):
    d.ellipse((x - r, y - r, x + r, y + r), c)


def e(t):
    return 1 - (1 - max(0, min(t, 1))) ** 3


def voiture(x, y, t):
    d.polygon([(x - 158, y), (x - 88, y - 105), (x + 51, y - 105), (x + 144, y)], G)
    d.polygon(
        [(x - 120, y - 14), (x - 75, y - 90), (x - 22, y - 90), (x - 22, y - 14)], D
    )
    d.polygon(
        [(x - 6, y - 90), (x + 42, y - 90), (x + 110, y - 14), (x - 6, y - 14)], D
    )
    box(x, y + 17, 200, 53, 35, G)
    box(x + 174, y, 24, 12, 10, W)
    for q in [x - 122, x + 120]:
        dot(q, y + 61, 51, D)
        dot(q, y + 61, 31, W)
        dot(q, y + 61, 22, "#36374c")
        dot(q + 14 * cos(16 * t), y + 61 + 14 * sin(16 * t), 6, G)


def ouverture_auto(t, duree, erreurs):
    p = min(1, max(0, t / duree))
    # La voiture ralentit au centre du cadre, la route suit son déplacement.
    avance = 1 - (1 - p) ** 2
    x = 310 + 310 * avance
    y = 1060 + 4 * sin(7 * pi * avance)
    box(506, 1179, 425, 49, 42, "#292938")
    for j in range(6):
        xx = 150 + (128 * j - 310 * avance) % 768
        box(xx, 1196, 34, 5, 4, W)
    voiture(x, y, (x - 310) / (51 * 16))
    if erreurs:
        for j in range(3):
            q = (p * 1.4 + j / 3) % 1
            cx = x - 140 - 232 * q
            cy = y - 58 - 189 * sin(pi * q)
            rayon = 47 * min(1, q * 8, (1 - q) * 8, max(0, (cx - 78) / 47))
            if rayon > 1:
                dot(cx, cy, rayon, O)
                if rayon > 39:
                    txt(cy, "€", 51, D, cx)
    else:
        box(x - 15, y - 151, 155, 42, 40, W)
        d.line((x - 160, y - 151, x + 130, y - 151), D, 8)
        for j in range(3):
            xx = x - 240 - (p * 420 + j * 57) % 155
            if xx > 90:
                box(xx, y - 102 + j * 43, 42, 5, 5, O)


def illustrer_conseil(scene, p):
    mouvement = (1 - cos(pi * p)) / 2
    if scene == "reserve":
        for j in range(13):
            angle = pi * (1 + j / 12)
            color = "#fa684d" if j < 3 else O if j <= 10 - 9 * mouvement else "#393744"
            d.line([(506 + r * cos(angle), 1190 + r * sin(angle)) for r in (224, 288)], color, 29)
        angle = pi * (1.84 - .76 * mouvement)
        d.line((506, 1190, 506 + 201 * cos(angle), 1190 + 201 * sin(angle)), W, 18)
        dot(506, 1190, 42, O)
        dot(506, 1190, 20, D)
    elif scene in ("detour", "station"):
        amplitude = 237 if scene == "detour" else 86
        pts = [(184 + 6*j, 1150 - amplitude * sin(pi*j/100)**2) for j in range(101)]
        if scene == "detour":
            for j in range(12):
                d.line((184 + j*50, 1150, 209 + j*50, 1150), "#767689", 10)
        d.line(pts, "#464659", 32)
        k = round(100 * mouvement)
        d.line(pts[:k+1], O, 22)
        x, y = pts[50 if scene == "detour" else -1]
        y -= 13 + 9 * sin(4*pi*p)
        d.polygon([(x-41,y-47),(x+41,y-47),(x,y)], O)
        dot(x,y-67,46,O)
        dot(x,y-67,21,D)
        dot(*pts[k], 31, W)
        dot(*pts[k], 18, D)
    elif scene == "prix":
        for j, montant in enumerate(("1,89", "1,75")):
            x = 299 + 414*j
            y = 1060 + (1-2*j)*48*mouvement
            box(x,y,188,128,33,"#272731",O if j else "#545461")
            txt(y-28,montant,90,O if j else W,x)
            txt(y+65,"€/L",50,W,x)
        txt(1295,"Exemple",40,W)
    elif scene == "coffre":
        voiture(506,1160,0)
        x = 506 + 230 * mouvement
        y = 1004 - 150 * mouvement
        box(x,y,162,43,41,W)
        d.line((x-155,y+9,x+155,y+9),D,8)
    elif scene == "pneu":
        dot(425,1070,211,"#363647")
        dot(425,1070,144,W)
        dot(425,1070,118,D)
        for j in range(6):
            a = pi*j/3
            d.line((425,1070,425+130*cos(a),1070+130*sin(a)),W,21)
        dot(425,1070,39,O)
        d.line([(543,1070),(735,1070),(735,1000)],O,18)
        dot(735,950,99,O)
        dot(735,950,84,D)
        a = pi*(1.1 + .68*mouvement)
        d.line((735,950,735+65*cos(a),950+65*sin(a)),W,10)
        dot(735,950,14,O)


def route(t, times, info):
    city = info["type"] == "ville"
    T = times[-1]
    global d
    im = bg.copy()
    d = ImageDraw.Draw(im)
    i = sum(t >= a for a in times[1:4])
    u = t - times[i]
    k = e(u / 0.41)
    box(506, 245, 430, 48, 48, O)
    txt(242, info["titre"], 39, D)
    a, b, c, h = info["ecrans"][i]
    txt(
        450 + 38 * (1 - k),
        a,
        163 if len(a) < 6 else 136 if city else 119,
        G if i != 3 or city else "#ffb85a",
    )
    txt(610, b, 66 if len(b) > 20 else 73)
    for j in range(12):
        x = (j * 110 - t * 64) % 1320 - 140
        H = 70 + abs(sin(j * 11)) * 157
        box(x, 1130 - H / 2, 50, H / 2, 9, "#252535")
        for l in range(3):
            for r in range(int(H // 50)):
                box(
                    x + l * 27 - 27,
                    1150 - H + r * 45,
                    7,
                    10,
                    2,
                    "#46464f" if (j + l + r) % 3 else "#87673e",
                )
    d.rectangle((0, 1120, 1080, 1203), "#353540")
    for j in range(10):
        x = (j * 130 - 435 * t) % 1300 - 150
        box(x, 1160, 33, 5, 4, W)
    # animated petrol pump
    x = 757 + 360 * (1 - e((t - 0.05) / 0.64))
    d.line([(x + 64, 897), (x + 130, 916), (x + 130, 1056), (x + 86, 1056)], O, 16)
    box(x, 948, 92, 170, 23, O)
    box(x, 859, 72, 57, 12, D)
    txt(857, "€/L", 50, W, x)
    box(x, 1105, 116, 17, 9, "#eb7027")
    code = {"SP95-E10": "E10", "Gazole": "Gazole", "SP95": "SP95"}.get(info["carburant"], "€") if city else "€"
    txt(995, code, 40 if len(code) > 4 else 52 if len(code) > 3 else 68 if city else 88, D, x)
    # spinning coins
    for j in range(3 if city else 2):
        p = (t * 0.64 + j / 3) % 1
        q = 170 + 420 * p
        y = 965 - 202 * sin(p * pi)
        f = 8 + 34 * abs(cos(p * 10))
        box(q, y, f, 44, min(40, f), "#ffd56c", "#e4831c")
        if f > 23:
            txt(y, "€", 53, "#88450a", q)
    x = 290 + 32 * sin(t * 3) - 560 * (1 - e(t / 0.9)) + 64 * sin(t * 1.6)
    y = 1039 + 3 * sin(24 * t)
    voiture(x, y, t)
    if not city and i in (1, 2):
        im.paste(bg.crop((0, 699, 1080, 1210)), (0, 699))
        box(506, 953, 430, 232, 44, "#16161f")
        for l in range(8):
            d.line((100, 760 + 55 * l, 915, 760 + 55 * l), "#313149", 3)
            d.line((145 + 101 * l, 740, 145 + 101 * l, 1165), "#313149", 3)
        pts = [(194 + 615 * j / 100, 958 - 132 * sin(j * pi / 50)) for j in range(101)]
        d.line(pts, "#53546e", 23)
        l = min(100, int(100 * max(0, u) / 0.78)) if i == 1 else 100
        if i == 1 and u > 0.78:
            l = max(0, int(100 * (1 - (u - 0.78) / 0.8)))
        d.line(pts[: l + 1], G if i == 1 else "#ffb85a", 16)
        for xx in (194, 809):
            dot(xx, 958, 24, W)
        if i == 1:
            xx, yy = pts[l]
            dot(xx, yy, 37, O)
            dot(xx, yy, 18, D)

        else:
            box(506, 953, 245, 78, 34, D)
            txt(949, "2 € − 3 €", 79 + int(3 * sin(t * 8)), W)
    if not city and i == 3:
        im.paste(bg.crop((0, 697, 1080, 1212)), (0, 697))
        box(506, 959, 321, 222, 48, D, "#484854")
        for j, (label, price) in enumerate(
            [("Pompe", "+2 €"), ("Détour", "−3 €"), ("Bilan", "−1 €")]
        ):
            y = 832 + 124 * j
            txt(y, label, 58, W, 346)
            txt(y, price, 65, O, 665 + 50 * (1 - e((u - 0.23 * j) / 0.4)))
        if t >= times[4]:
            im.paste(bg.crop((0, 170, 1080, 1490)), (0, 170))
            txt(470, "Envoie ça", 130, O)
            txt(617, info["partage"][0], 76, W)
            txt(719, info["partage"][1], 94, W)
            p = (t - times[4]) / (T - times[4])
            x = 302 + 420 * p
            y = 1110 - 175 * p + 45 * sin(p * 6.28)
            d.line([(x - 230, y + 80), (x - 120, y + 30)], W, 9)
            d.polygon(
                [
                    (x - 144, y - 39),
                    (x + 152, y - 123),
                    (x + 14, y + 134),
                    (x - 18, y + 25),
                ],
                O,
            )
            d.line([(x - 18, y + 25), (x + 92, y - 78)], D, 9)
            c = "CarburantRadar"
    if city and i == 2 and " " in c and font(56, 800).getlength(c) > 850:
        # Équilibrer les lignes selon la largeur réelle des mots.
        cuts = [k for k, char in enumerate(c) if char == " "]
        cut = min(cuts, key=lambda k: max(font(56, 800).getlength(part)
                                         for part in (c[:k], c[k + 1:])))
        for j, part in enumerate((c[:cut], c[cut + 1:])):
            txt(1268 + 68 * j + 16 * (1 - e((u - .06 * j) / .25)), part, 56, O)
        txt(1420, h, 46, W, w=600)
    else:
        txt(1300, c, 65 if len(c) > 20 else 81, O)
        txt(1400, h, 54, W, w=600)
    txt(
        1584,
        (
            info["date"] + "   •   CarburantRadar"
            if city
            else "CarburantRadar   •   Trajet"
        ),
        40,
        "#bcbcc9",
        w=600,
    )
    return im


def cadeau(t, times, info):
    t = float(np.interp(t, times, [0, 1.98, 4.52, 7.8, 11.51]))
    global d
    im = bg.copy()
    d = ImageDraw.Draw(im)
    for i in range(24):
        x = (i * 313) % 1080
        y = (i * 117 - t * 65) % 1920
        dot(x, y, 3 + i % 4, "#393940")
    box(506, 248, 202, 45, 45, O)
    txt(246, "JEU CONCOURS", 38, D)
    for i, (start, end, a, b) in enumerate(
        [
            (0, 1.98, "1 MOIS", "À GAGNER"),
            (1.98, 4.52, "RECHERCHES", "ILLIMITÉES"),
            (4.52, 7.8, "COMMENT", "PARTICIPER ?"),
        ]
    ):
        if start <= t < end or (i == 0 and t >= 11.30):
            x = 506
            txt(425, a, [163, 110, 125][i], W, x, 900)
            txt(580, b, [138, 137, 123][i], O, x, 900)
    header = im.crop((0, 0, 1080, 668))
    footer = im.crop((0, 1495, 1080, 1920))
    if t < 2.18 or t > 11.17:
        u = t if t < 3 else t - 11.51
        z = e((u - 0.35) / 0.48)
        x = 506 + 14 * sin(40 * u) * (1 - z)
        y = 1090 + 70 * sin(max(0, min(1, u / 0.35)) * pi) + 1100 * z + P0(u)
        box(x, y, 220, 171, 32, "#df550d")
        box(x, y - 16, 220, 157, 30, O)
        box(x, y, 39, 170, 1, "#ffecbb")
        l = y - 150 - 2600 * z
        box(x, l, 244, 54, 18, "#ff7b12")
        box(x, l, 43, 54, 4, W)
        for s in [-1, 1]:
            h = x + s * 71
            d.ellipse((h - 73, l - 153, h + 73, l - 36), outline=W, width=29)
        if z:
            for j in range(44):
                a = j * 2.4
                r = (270 + j % 9 * 47) * z
                q = x + r * cos(a)
                h = 1060 + r * sin(a) + 400 * (u - 0.5) ** 2
                d.line(
                    (q, h, q + 18 * sin(a + 8 * u), h + 26 * cos(a + 8 * u)),
                    [G, O, P, W][j % 4],
                    11,
                )
            cy = 1390 - 405 * z + 17 * sin(8 * u) - 1300 * e((u - 1.77) / 0.41)
            box(506, cy, 369, 161, 46, "#ff8715")
            box(506, cy - 14, 369, 157, 46, O, W)
            txt(cy - 67, "CarburantRadar", 76, D)
            txt(cy + 52, "PLUS", 118, D, 506, 900)
    if 1.8 < t < 4.75:
        h = 1000 + 860 * (1 - e((t - 1.8) / 0.43)) - 1460 * e((t - 4.32) / 0.43)
        for r in [300, 222, 144, 65]:
            d.ellipse(
                (506 - r, h - r, 506 + r, h + r),
                fill="#16161f",
                outline="#704923",
                width=4,
            )
        for j in range(65):
            a = t * 5 - j * 0.017
            c = "#%02x%02x%02x" % (245 - j * 3, 166 - j * 2, 35)
            d.line((506, h, 506 + 298 * cos(a), h + 298 * sin(a)), c, 6)
        dot(506, h, 23, W)
        for j, (x, y) in enumerate([(367, -89), (664, -54), (540, 143)]):
            k = e((t - 2.32 - j * 0.49) / 0.27)
            if k:
                y += h - 93 * (1 - k) + 9 * sin(7 * t + j)
                dot(x, y, 57, O)
                d.polygon([(x - 48, y + 31), (x + 48, y + 31), (x, y + 90)], O)
                dot(x, y, 23, D)
    if t > 4.32:
        for i, s in enumerate(["Abonne-toi", "Lien en bio"]):
            u = t - 4.36 - i * 1.12
            x = 506 + 1100 * (1 - e(u / 0.38)) - 1220 * e((t - 7.56 - i * 0.09) / 0.34)
            y = 876 + 264 * i
            box(x, y, 394, 111, 40, "#16161f", "#454550")
            dot(x - 296, y, 49, G if u > 0.6 else P)
            txt(y - 25, s, 72, W, x + 58)
            txt(
                y + 51,
                ["@carburantradar", "Remplis le formulaire"][i],
                41,
                O,
                x + 58,
                600,
            )
            k = e((u - 0.59) / 0.28)
            if k:
                d.line(
                    [
                        (x - 321, y),
                        (x - 301, y + 19 * k),
                        (x - 301 + 34 * k, y + 19 * k - 42 * k),
                    ],
                    D,
                    11,
                )
            else:
                txt(y, str(i + 1), 52, W, x - 296)
        if 6.24 < t < 7.57:
            x = 506 + 23 * sin(7 * t)
            y = 1304 + 14 * cos(7 * t)
            d.polygon(
                [
                    (x - 20, y + 48),
                    (x - 19, y),
                    (x - 49, y),
                    (x, y - 42),
                    (x + 49, y),
                    (x + 19, y),
                    (x + 20, y + 48),
                ],
                G,
            )
    im.paste(header, (0, 0))
    im.paste(footer, (0, 1495))
    if 7.8 <= t < 11.30:
        txt(425, "INSCRIPTIONS", 108, W)
        txt(574, "OUVERTES", 135, O)
        y = 996 + 480 * (1 - e((t - 7.8) / 0.4)) + 10 * sin(7 * t)
        box(506, y, 291, 233, 45, W)
        box(506, y - 155, 291, 77, 34, O)
        txt(y - 155, info["jour"], 60, D)
        txt(y + 21, info["numero"], 179, D)
        txt(y + 158, info["mois"], 51, D)
        for x in [340, 672]:
            box(x, y - 232, 20, 45, 19, D)
        for j in range(10):
            a = t + j * pi / 5
            dot(506 + 359 * cos(a), y + 318 * sin(a), 8, O)
    box(506, 1425, 421, 65, 57, D)
    txt(
        1422,
        (
            "Lien en bio"
            if 7.8 <= t < 11.3
            else info["limite"] if t < 1.91 or t > 4.4 else "0 crédit dépensé"
        ),
        52,
        G,
    )
    txt(1555, "CarburantRadar Plus", 46, W, w=600)
    return im


def P0(u):
    return 1190 * (1 - e((u + 0.34) / 0.34)) if u < 0 else 1150 * e((u - 1.71) / 0.42)


def classement(info, progression):
    debut, fin = info["reglage"]
    ecart = info["centimes"]
    seuil = 200 / ecart  # 1 € de détour, réservoir de 50 L
    def transition(a, b):
        return (1 - cos(pi * min(1, max(0, (progression - a) / (b - a))))) / 2

    pct = debut + (seuil - debut) * transition(.09, .36)
    pct += (fin - seuil) * transition(.46, .83)
    pct = 5 * round(pct / 5)
    # Totaux en centimes, avec 50 centimes de trajet commun.
    proche = 50 + 180 * pct // 2
    loin = 150 + ((180 - ecart) * pct + 1) // 2
    return pct, proche, loin, transition(.39, .59)


def capsule(t, times, info):
    image = plan_capsule(t, times, info)
    reste = times[-1] - t
    if not info.get("animations") or reste >= .32:
        return image
    # Balayage dans le sens de la voiture, après la conclusion.
    depart = plan_capsule(0, times, info)
    if reste <= .025:
        return depart
    progression = (.32 - reste) / .295
    x = round(-240 + 1560 * (1 - cos(pi * progression)) / 2)
    pente = info.get("pente", 170)
    masque = Image.new("L", image.size)
    ImageDraw.Draw(masque).polygon([(-500, 0), (x + pente, 0), (x - pente, 1920), (-500, 1920)], 255)
    image.paste(depart, mask=masque)
    ImageDraw.Draw(image).line((x + pente, 0, x - pente, 1920), O, 24)
    return image


def plan_capsule(t, times, info):
    """Affichage synchronisé avec chaque phrase, deux lignes au maximum."""
    global d
    im = bg.copy()
    d = ImageDraw.Draw(im)
    i = sum(t >= a for a in times[1:-1])
    u = max(0, t - times[i])

    title, sub = info["ecrans"][i]
    box(506, 248, 430, 48, 48, O)
    txt(
        245,
        "ERREUR À ÉVITER" if info.get("erreurs") and 1 <= i <= 3 else
        info.get("titre", "DANS L’APPLI" if info["genre"] == "appli" else "ASTUCE"),
        40,
        D,
    )
    rows = [title]
    if font(79, 800).getlength(title) > 840 and " " in title:
        at = min(
            (j for j, c in enumerate(title) if c == " "),
            key=lambda j: abs(j - len(title) / 2),
        )
        rows = [title[:at], title[at + 1 :]]
    for j, line in enumerate(rows):
        txt(
            514 + 108 * (j - (len(rows) - 1) / 2) + 65 * (1 - e((u - 0.04 * j) / 0.34)),
            line,
            104 if len(rows) == 1 else 85,
            W,
        )
    txt(717, sub, 69, O)
    if i == 4 and info["genre"] == "economie":
        # Reproduire les pas de 5 % de Radar sans passer par le mode Plein.
        progression = u / max(.1, times[-1] - times[i])
        pct, proche, loin, swap = classement(info, progression)
        x = 150 + 712 * (pct - 5) / 95
        box(506, 886, 410, 106, 40, "#22222e", "#474755")
        litres = f"{pct / 2:g}".replace(".", ",")
        txt(843, "Quantité à acheter", 49, W, 382, 600)
        txt(843, f"{litres} L", 60, O, 779)
        d.line((150, 937, 862, 937), "#555565", 19)
        d.line((150, 937, x, 937), O, 19)
        dot(x, 937, 30, O)
        txt(1041, "Total avec trajet" if proche != loin else "Même coût avec trajet", 43, W)
        # Séparer les cartes avant de les croiser, puis les réaligner.
        spread = min(1, swap * 4, (1 - swap) * 4)
        vertical = min(1, max(0, 2 * swap - .5))
        for sign, nom, prix in ((-1, "Centre", proche), (1, "Jardins", loin)):
            cx = 506 + sign * 212 * spread
            cy = 1214 + sign * 74 * (1 - 2 * vertical)
            best = prix == min(proche, loin)
            box(cx, cy, 410 - 212 * spread, 63, 30,
                "#34281b" if best else "#22222e", O if best else "#474755")
            offset = 232 - 132 * spread
            size = round(54 - 15 * spread)
            txt(cy, nom, size, W, cx - offset)
            txt(cy, f"{prix / 100:.2f} €".replace(".", ","), size, O if best else W, cx + offset)
    elif i == 4:
        for j in range(3):
            radius = 55 + 176 * ((u * 0.62 + j / 3) % 1)
            d.ellipse(
                (506 - radius, 1070 - radius, 506 + radius, 1070 + radius),
                outline="#634d32",
                width=5,
            )
        for j in range(44):
            angle = 4 * t - j * 0.02
            d.line(
                (506, 1070, 506 + 225 * cos(angle), 1070 + 225 * sin(angle)),
                (245 - j * 4, 166 - j * 3, 35),
                6,
            )
        for j, (xx, yy) in enumerate([(394, 993), (639, 1032), (483, 1190)]):
            dot(xx, yy, 26 + 4 * sin(6 * t - j), O)
            dot(xx, yy, 10, D)
    elif info["genre"] == "economie":
        # Même réservoir de 50 L pour que les deux quantités restent comparables.
        petit, grand = info["volumes"]
        depart, arrivee = [(0, petit), (petit, petit), (petit, grand), (grand, grand)][i]
        progression = min(1, u / max(0.1, times[i + 1] - times[i]))
        niveau = (depart + (arrivee - depart) * e(progression * 1.4)) / 50
        box(506, 1080, 379, 142, 56, D, "#575466")
        box(898, 1080, 13, 46, 10, W)
        for j in range(10):
            x = 200 + j * 68
            box(x, 1080, 27, 105, 18, "#343240")
            h = min(1, max(0, 10 * niveau - j)) * 105
            if h > 1:
                box(x, 1185 - h, 27, h, min(h, 18), O if i != 3 else P)
        if i:
            nombre = info["gains"][0 if i == 1 else 1]
            for k in range(nombre):
                x = 506 + (k - (nombre - 1) / 2) * 114
                y = 1320 + 8 * sin(7 * t + k)
                if i < 3:
                    x -= 900 * (1 - e((u - (nombre - 1 - k) * 0.09) / 0.45))
                elif k == nombre - 1:
                    x += 810 * e((u - 0.1) / 0.65)
                dot(x, y, 47, O)
                dot(x, y, 41, D)
                dot(x, y, 36, O)
                txt(y, "€", 46, D, x)
    elif info["genre"] == "evolution":
        # Deux repères identiques à chaque plan, avec leur prix au litre.
        for j, x in enumerate(info["source"]["valeurs"]):
            visible = i > j
            y = 910 + 240 * j + 50 * (1 - e((u - .1 * j) / .4))
            actif = i == j + 1
            box(506, y, 410, 97, 32, O if actif else "#252535")
            couleur = D if actif else W
            if not visible:
                txt(y, info["ecrans"][j + 1][1], 48, W, 316)
                txt(y + 7 * sin(6 * t + j), "?", 72, O, 720)
                continue
            txt(y - 28, info["ecrans"][j + 1][1], 43, couleur, 316)
            txt(y + 32, f"{x['prix']:.3f} €/L".replace(".", ","), 41, couleur, 316, 600)
            txt(y, info["ecrans"][j + 1][0], 70, couleur if actif else O, 720)
        if i >= 2:
            baisse = info["source"]["ecart"] < 0
            y = 1030 + 7 * sin(6 * t)
            k = 1 if baisse else -1
            dot(506, y, 43, O)
            d.line([(506, y - 23 * k), (506, y + 19 * k)], D, 8)
            d.line([(486, y), (506, y + 21 * k), (526, y)], D, 8)
    elif info["genre"] == "duel":
        values = info["source"]["valeurs"]
        low = min(x["prix"] for x in values)
        for j, x in enumerate(values):
            reveal = e((t - times[j + 1]) / .45)
            winner = i >= 3 and x["prix"] == low
            y = 920 + 225 * j + 55 * (1 - e((t - times[0] - .15 * j) / .4))
            box(506, y, 413, 97, 32, "#352818" if winner else "#252535",
                O if winner else "#414151")
            city = info["ecrans"][j + 1][1]
            size = 48
            while font(size, 800).getlength(city) > 445:
                size -= 1
            txt(y - 12, city, size, W, 349)
            value = info["ecrans"][j + 1][0] if reveal else "?"
            txt(y - 12 + 14 * (1 - reveal), value, 48, O if winner or i == j + 1 else W, 756)
            d.line((140, y + 56, 872, y + 56), "#484858", 13)
            width = 732 * reveal * x["prix"] / max(v["prix"] for v in values)
            if width:
                d.line((140, y + 56, 140 + width, y + 56), O if winner or i == j + 1 else W, 13)
        for j in range(3):
            dot(416 + 90 * j, 1340 + 12 * sin(t * 7 - j), 10, O)
    elif info.get("animations") and i == 0:
        ouverture_auto(t, times[1], info["erreurs"])
    elif info.get("animations") and 1 <= i <= 3:
        p = min(1, u / max(.01, times[i + 1] - times[i]))
        illustrer_conseil(info["animations"][i - 1], p)
    elif info.get("demo") == "alerte":
        # Exemple de seuil, sans simuler une notification réelle.
        progress = e((t - times[2]) / max(.1, times[3] - times[2]))
        pct = 1 + round(2 * progress)
        y = 1030 + 8 * sin(4 * t)
        box(506, y, 415, 222, 42, "#252535")
        txt(y - 147, "Maison   •   Gazole   •   5 km", 47, W)
        txt(y - 45, f"{pct} % sous la moyenne", 58, O)
        d.line((160, y + 44, 852, y + 44), "#565662", 16)
        x = 160 + 692 * 2 * progress / 5
        d.line((160, y + 44, x, y + 44), O, 16)
        dot(x, y + 44, 29, O)
        txt(y + 134, "1 %", 41, W, 164)
        txt(y + 134, "6 %", 41, W, 848)
        if i >= 3:
            box(506, 1330, 410 * e((t - times[3]) / .32), 55, 24, O)
            if t - times[3] > .21:
                txt(1330, "Activer l’alerte", 50, D)
    elif info.get("demo") == "repere":
        selected = i >= 3
        y = 910 + 8 * sin(4 * t)
        box(506, y, 420, 85, 35, "#252535")
        x = 305 + 402 * e((t - times[2]) / .33)
        box(x, y, 199, 72, 30, O)
        txt(y, "Ma position", 46, D if x < 506 else W, 305)
        if selected:
            txt(y, "Travail", 50, D, 707)
        else:
            for offset, label in ((-25, "Saisir une"), (25, "adresse")):
                txt(y + offset, label, 45, D if x >= 506 else W, 707)
        if i == 2:
            for j, name in enumerate(("Maison", "Travail")):
                yy = 1100 + j * 155 + 45 * (1 - e((u - .09 * j) / .32))
                box(506, yy, 415, 66, 32, "#252535")
                txt(yy, name, 56, O if j else W)
        elif selected:
            radius = 145 * ((t - times[3]) % 1)
            d.ellipse((506-radius, 1190-radius, 506+radius, 1190+radius), outline=O, width=6)
            dot(506, 1190, 32, O)
            for dx, dy in ((-212, 43), (108, -72), (195, 91)):
                dot(506 + dx, 1190 + dy, 18, W)
    elif info.get("mode_radar"):
        # Démonstration du choix entre deux trajets fictifs.
        rapide = info["mode_radar"] == "Plus rapide"
        slide = e((t - times[2]) / .44)
        position = 1 - slide if rapide else slide
        box(506, 876, 418, 81, 39, "#252535")
        box(305 + 402 * position, 876, 199, 66, 30, O)
        for j, label in enumerate(("Plus rapide", "Moins cher")):
            txt(876, label, 49, D if j == round(position) else W, 305 + j * 402)
        for j, (minutes, prix) in enumerate(((5, 78), (15, 72))):
            y = 1060 + j * 146 + 25 * (1 - e((t - times[0] - .15 * j) / .4))
            active = j == round(position)
            box(506, y, 409, 62, 28, "#34281b" if active else "#22222e",
                O if active else "#474755")
            txt(y, f"{minutes} min", 61, O if active and not j else W, 294)
            txt(y, f"{prix} €", 61, O if active and j else W, 718)
        txt(1326, "Exemple • aller-retour inclus dans le prix", 39, W, w=600)
    else:
        for j in range(3):
            x = 270 + j * 236
            y = (
                1070
                - 42 * sin(pi * min(1, max(0, (u - 0.08 * j) / 0.5)))
                + 9 * sin(6 * t + j)
            )
            active = i >= j + 1
            dot(x, y, 96, O if active else "#393744")
            if active:
                k = e(u / 0.28) if i == j + 1 else 1
                if info.get("erreurs", info["ecrans"][0][0].startswith(("3 erreurs", "3 pièges"))):
                    for sign in (-1, 1):
                        d.line(
                            [
                                (x - 39, y - sign * 39),
                                (x - 39 + 78 * k, y + sign * (78 * k - 39)),
                            ],
                            D,
                            18,
                        )
                    continue
                d.line(
                    [
                        (x - 48, y),
                        (x - 12, y + 36 * k),
                        (x - 12 + 65 * k, y + 36 * k - 79 * k),
                    ],
                    D,
                    17,
                )
            else:
                txt(y, str(j + 1), 74, W, x)
    txt(1420, "CarburantRadar" if i < 4 else "carburantradar.fr", 54, O)
    return im
