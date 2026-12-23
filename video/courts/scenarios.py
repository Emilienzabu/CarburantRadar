from datetime import datetime, timedelta
from decimal import Decimal as D, ROUND_HALF_UP
from zoneinfo import ZoneInfo
from num2words import num2words
import re

PARIS = ZoneInfo("Europe/Paris")
FUEL = {
    "gazole": ("Gazole", "gazole"),
    "e10": ("SP95-E10", "sans plomb quatre-vingt-quinze E dix"),
    "sp95": ("SP95", "sans plomb quatre-vingt-quinze"),
}


def mots(n):
    return num2words(n, lang="fr")


SEUIL_LITRE = D("0.100")


def ecart_admis(a, b):
    return abs(D(str(a)) - D(str(b))) >= SEUIL_LITRE


def ville(f, code, variante=0, *, demander_ville=False):
    label, oral = FUEL[code]
    nom = f["commune"]
    n = f["stations"]
    bas, haut = map(lambda x: D(str(x)), (f["prix_litre"], f["prix_max"]))
    delta = ((haut - bas) * 50).quantize(D(".01"), rounding=ROUND_HALF_UP)
    if n < 2 or haut - bas < SEUIL_LITRE or bas <= 0:
        raise ValueError("Écart non exploitable")
    euros = int(delta)
    cent = int((delta - euros) * 100)
    gain = (mots(euros) + (" euros" if euros > 1 else " euro") if euros else "") + (
        (" " + mots(cent) + (" centimes" if cent > 1 else " centime")) if cent else ""
    )
    montant = str(delta).removesuffix(".00").replace(".", ",") + " €"
    prix = f"{bas:.3f}".replace(".", ",") + " €/L"
    rue, lieu = f["adresse"].rsplit(", ", 1)
    rue = rue.title().replace(" De ", " de ").replace(" Du ", " du ")
    for abbr, complet in (
        ("bd", "boulevard"),
        ("av", "avenue"),
        ("rte", "route"),
        ("pl", "place"),
        ("chem", "chemin"),
    ):
        rue = re.sub(rf"\b{abbr}\b\.?\s*", complet + " ", rue, flags=re.I)
    rue = " ".join(rue.split())
    adresse = re.sub(r"\b1er\b", "premier", rue, flags=re.I)
    adresse = re.sub(r"\b(St|Ste)(?=[ .-]|$)\.?", lambda m: "Sainte" if len(m[1]) == 3 else "Saint", adresse, flags=re.I)
    adresse = re.sub(r"\b(RN|RD|D|N)\s*(?=\d)", lambda m: "départementale " if m[1].lower().endswith("d") else "nationale ", adresse, flags=re.I)
    adresse = re.sub(r"^(\d+)\s*[-–]\s*(\d+)\b", r"\1 à \2", adresse)
    adresse = re.sub(r"\b(\d+)(bis|ter)\b", r"\1 \2", adresse, flags=re.I)
    adresse = re.sub(r"\b\d+\b", lambda m: mots(int(m[0])), adresse)
    date = datetime.fromisoformat(f["verifie_le"]).astimezone(PARIS)
    date_str = date.strftime("%d/%m/%Y")
    localisation = (
        "Au " + nom[3:]
        if nom.startswith("Le ")
        else "Aux " + nom[4:] if nom.startswith("Les ") else "À " + nom
    )
    phrase = f"{localisation}, {gain.strip()} d’écart sur cinquante litres de {oral} !"
    if variante:
        phrase = f"{gain.strip()} d’écart pour cinquante litres de {oral}, {localisation[0].lower() + localisation[1:]} !"
    return dict(
        type="ville",
        question_finale="prochaine_ville" if demander_ville else "prix_local",
        variante="montant" if variante else "ville",
        titre=nom.upper() + " / " + label.upper(),
        carburant=label,
        date=date_str,
        voix=[
            phrase,
            f"La moins chère des {mots(n)} stations ?",
            adresse + ".",
            "Sur Carburant Radar, tu compares les prix près de toi.",
        ],
        ecrans=[
            (montant, "d’écart sur 50 L", f"{n} stations comparées", ""),
            ("Où payer", "le moins cher ?", prix, f"Sur {n} stations comparées"),
            (prix, localisation[0].lower() + localisation[1:], rue, lieu),
            (
                "Les prix",
                "près de toi",
                "CarburantRadar",
                "Quelle ville ensuite ?" if demander_ville else "Quel prix près de toi ?",
            ),
        ],
        legende=f"{nom} • {montant} d’écart sur 50 L de {label}.\nMinimum parmi {n} stations avec un prix récent au {date_str} • {prix}.\n{rue}, {lieu}.\n{'Quelle ville ensuite ?' if demander_ville else 'Tu le paies combien près de chez toi ?'}\ncarburantradar.fr\n#CarburantRadar #Carburant #{label.replace('-','')} #"
        + re.sub(r"\W", "", nom),
        source=f,
    )


def astuce(variante):
    partage = [
        ("à ton pote qui traque", "les bons plans !"),
        ("à ton pote qui veut", "toujours économiser !"),
        ("au plus économe", "de tes potes !"),
    ][variante % 3]
    return dict(
        type="astuce",
        titre="EXEMPLE",
        partage=partage,
        voix=[
            "Tu ferais un détour pour économiser deux euros ?",
            "Si le trajet te coûte trois euros,",
            "tu perds un euro !",
            "L’appli Carburant Radar fait le calcul pour toi.",
            "Envoie ça " + " ".join(partage),
        ],
        ecrans=[
            ("2 €", "Ça vaut le détour ?", "", ""),
            ("3 €", "pour le détour", "", ""),
            ("1 €", "perdu", "", ""),
            ("L’appli", "calcule le coût du trajet", "CarburantRadar", ""),
        ],
        legende="Tu ferais le détour pour 2 € ? Si le trajet coûte 3 €, tu perds 1 €. Compare sur carburantradar.fr.\nEnvoie ça "
        + " ".join(partage)
        + "\n#CarburantRadar #Économies #Carburant",
    )


def concours(status, now):
    debut, fin = [
        datetime.fromtimestamp(status[k] / 1000, PARIS) for k in ("opensAt", "closesAt")
    ]
    if (
        status["open"] is not True
        or not debut <= now < fin
        or any((fin.hour, fin.minute, fin.second, fin.microsecond))
    ):
        raise ValueError("Concours fermé ou horaire incompatible")
    dernier = fin - timedelta(days=1)
    jour = "lundi mardi mercredi jeudi vendredi samedi dimanche".split()[
        dernier.weekday()
    ]
    mois = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()[
        dernier.month - 1
    ]
    date = f"{jour} {dernier.day} {mois}"
    voix = date.replace(
        str(dernier.day), "premier" if dernier.day == 1 else mots(dernier.day)
    )
    return dict(
        type="concours",
        source=status,
        jour=jour.upper(),
        numero=str(dernier.day),
        mois=mois.upper(),
        limite=f"Jusqu’au {dernier.day} {mois} inclus",
        voix=[
            "Gagne un mois de Carburant Radar Plusse !",
            "Relance tes recherches sans dépenser un seul crédit !",
            "Abonne-toi, puis inscris-toi via le lien en bio !",
            f"Les inscriptions sont ouvertes jusqu’au {voix} inclus !",
        ],
        legende=f"Un mois de CarburantRadar Plus à gagner ! Abonne-toi à @carburantradar et inscris-toi via le lien en bio jusqu’au {date} inclus (heure de Paris). Abonnement vérifié avant le tirage.\nhttps://carburantradar.fr/concours/\n#CarburantRadar #Concours #Carburant",
    )
