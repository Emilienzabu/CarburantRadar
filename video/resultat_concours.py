from pathlib import Path
from math import sin, cos, pi
from random import Random
import json
import numpy as np
from PIL import Image,ImageDraw
import animations as an
from rendu import Renderer,Fonts
from controle_publication import valider_avant_publication, sha256_fichier
from metadonnees_video import ecrire_fiche

mois = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split()
amber = '#ffb12d'
ivory = '#fff6e8'
muted = '#b7b2ac'
class Concours(Renderer):
    def __init__(self, nom, edition, scenes):
        self.nom = nom
        self.edition = edition
        self.scenes = scenes
        self.total = scenes[-1]['start'] + scenes[-1]['dur']
        self.fonts = Fonts(Path('video/fonts'))
        y,x = np.ogrid[:1920,:1080]
        halo = np.maximum(0,1-((x-530)/670)**2-((y-1040)/780)**2)**2
        self.bg = Image.fromarray(np.stack([15+40*halo,17+15*halo,22+2*halo],axis=2).astype("uint8"))
        rng = Random(21)
        self.sparkles = [(rng.uniform(-1,1),rng.uniform(-1,1),rng.uniform(.2,1)) for _ in range(28)]

    def text(self,d,y,text,size,color=ivory,x=540,anchor='mt'):
        while self.fonts.get('bold',size).getlength(text)>860:
            size-=2
        d.text((x,y),text,font=self.fonts.get('bold',size),fill=color,anchor=anchor)

    def cadeau(self,img,t,center,scale):
        d=ImageDraw.Draw(img)
        opened=an.progression(t,.12,.58)
        lift=opened*(165+10*sin(t*4.4))
        cx,cy=center
        def p(x,y):
            return cx+x*scale,cy+y*scale
        def poly(points,color):
            d.polygon([p(*point) for point in points],fill=color)
        for index,(dx,dy,phase) in enumerate(self.sparkles):
            progress=(opened*(.6+.4*phase))
            x,y=p(dx*(220+180*progress),dy*(90+240*progress)-55)
            r=(3+5*phase)*scale
            if (index+t*5)%9<6:
                d.ellipse((x-r,y-r,x+r,y+r),fill=('#ffba50','#ffe6ab','#bb6b19')[index%3])
        d.ellipse((*p(-234,178),*p(245,231)),fill='#211810')
        poly([(-181,6),(52,56),(179,-14),(179,143),(49,219),(-181,160)],'#b54d08')
        poly([(-181,6),(52,56),(49,219),(-181,160)],'#e67512')
        poly([(-181,6),(-55,-81),(179,-14),(52,56)],'#ffb137')
        poly([(-157,2),(-55,-61),(153,-10),(52,35)],'#75330d')
        poly([(-130,-3),(-53,-52),(121,-8),(52,22)],'#ffa820')
        poly([(-82,28),(-30,39),(-31,199),(-83,184)],'#ffc958')
        poly([(97,31),(132,12),(131,171),(96,192)],'#f5a735')
        poly([(-204,-19-lift),(45,38-lift),(197,-43-lift),(196,-4-lift),(45,78-lift),(-204,20-lift)],'#d36a13')
        poly([(-204,-19-lift),(-63,-102-lift),(197,-43-lift),(45,38-lift)],'#ffb833')
        poly([(-95,8-lift),(-47,20-lift),(92,-66-lift),(44,-78-lift)],'#ffdc7f')
        for side in (-1,1):
            points=[(side*9,-37-lift),(side*28,-85-lift),(side*83,-118-lift),
                    (side*127,-98-lift),(side*119,-69-lift),(side*45,-38-lift)]
            poly(points,'#ffcb64')
            poly([(side*22,-44-lift),(side*65,-96-lift),(side*101,-97-lift),
                  (side*94,-78-lift),(side*49,-56-lift)],'#9e480d')
        d.ellipse((*p(-22,-67-lift),*p(24,-32-lift)),fill='#ffe099')

    def frame(self,t):
        i=max(i for i,s in enumerate(self.scenes) if s['start']<=t)
        u=t-self.scenes[i]['start']
        img=self.bg.copy()
        d=ImageDraw.Draw(img)
        self.text(d,213,'CarburantRadar',50)
        a=t-self.scenes[1]['start']
        d.rounded_rectangle((160,1500,920,1507),4,'#42362b')
        d.rounded_rectangle((160,1500,161+759*t/self.total,1507),4,amber)
        if i==3:
            self.text(d,390,'Merci à tous !',100,amber)
            self.text(d,540,'On se retrouve au prochain concours.',46)
            self.cadeau(img,u,(540,1000+15*sin(u*5)),1.12)
            self.text(d,1360,'@carburantradar',60)
        else:
            if not i:
                self.text(d,375,'Qui remporte',92)
                self.text(d,500,'1 mois de Plus ?',105,amber)
                self.text(d,1350,self.edition,36,muted)
            else:
                self.text(d,350,'Bravo !',78)
                self.text(d,465,self.nom,round(94+26*an.progression(a,0,.24)),amber)
                self.text(d,635,'1 mois de CarburantRadar Plus',46)
            self.cadeau(img,max(0,a+.12),(540+12*sin(t*5),1050+12*sin(t*6)),1.20+.05*sin(t*5))
            if i==2:
                y=1340+round(40*(1-an.progression(u,0,.25)))
                d.rounded_rectangle((160,y,920,y+108),40,amber)
                self.text(d,y+32,'Code envoyé par e-mail',44,'#211810')
        return img

def rendre_resultat(nom, date, slot, sortie, sujet):
    # Repères du mix validé, sans nom prononcé.
    temps = [0, 2.4223356, 5.970839, 8.2886848, 11.3727891]
    scenes = [dict(start=a, dur=b-a) for a,b in zip(temps,temps[1:])]
    edition = f"{mois[date.month-1]} {date.year}"
    video = Concours(nom, "CONCOURS   /   "+edition.upper(), scenes)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    video.encode(str(Path(__file__).parent/'resultat/resultat-mix.wav'), str(sortie))
    manifeste = sortie.with_suffix('.manifeste.json')
    manifeste.write_text(json.dumps(dict(schema_version=1, format='concours', slot_id=slot,
        render_width=1080, render_height=1920, upscaled_from_low_resolution=False,
        source_canvases=[dict(width=1080,height=1920)], final_mp4_sha256=sha256_fichier(sortie))))
    test = valider_avant_publication(sortie, manifeste, exiger_slot=True, format_court='concours')
    if not test.accepte:
        raise RuntimeError(test.erreurs)
    ecrire_fiche(sortie, id_video=slot, categorie='avantage', villes=[], carburant=None,
        sujet=sujet, musique=0, voix='fr_FR-siwis-medium', identite_visuelle='ambre-v1',
        montage='concours', accroche='Qui remporte un mois de CarburantRadar Plus ?',
        conclusion='Merci à tous, et à bientôt pour le prochain concours !',
        question_finale=None, variante=None, creneau=slot.split(':')[1], experience=None)
    titre = f"Résultat du concours CarburantRadar Plus • {edition}"
    texte = titre+" 🎁\nLe code a été envoyé par e-mail. Merci à tous pour votre participation ! #CarburantRadar"
    return titre, texte, texte
