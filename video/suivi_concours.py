"""Une édition validée occupe un seul créneau normal du soir."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import unicodedata

URL = "https://carburant-proxy.emilienzabukovec09.workers.dev/video/contest-result"
PARIS = ZoneInfo("Europe/Paris")


def lire(session):
    r = session.get(URL, timeout=20, allow_redirects=False)
    if r.status_code != 200:
        raise RuntimeError(f"Vérification concours indisponible (HTTP {r.status_code})")
    return r.json()


def choisir(d, jour, lignes, publications):
    if not d:
        return None
    debut = datetime.fromtimestamp(d["opensAt"]/1000, PARIS).date()
    fin = datetime.fromtimestamp(d["closesAt"]/1000, PARIS).date()
    if not fin <= jour < fin + timedelta(days=10):
        return None
    sujet = "concours-" + debut.isoformat()
    ids = {x["id_video"] for x in lignes if x.get("sujet")==sujet}
    if ids:
        if len(ids)!=1:
            print("::error::Plusieurs créneaux réservés pour ce concours, aucun renvoi.")
        for slot in ids:
            for plateforme in ("youtube", "instagram"):
                refs = {p.get("video_id") for p in publications if p.get("id_video")==slot
                        and p.get("plateforme")==plateforme and p.get("video_id")}
                if len(refs)!=1:
                    print(f"::warning::{slot} concours {plateforme} : reçu absent ou ambigu, aucun renvoi.")
                else:
                    print(f"{slot} concours {plateforme} : reçu confirmé.")
        return None
    if d.get("ready") is not True:
        print("::warning::Concours clos, validation du gagnant ou envoi du code en attente.")
        return None
    nom = d.get("name")
    if (not isinstance(nom,str) or not 2<=len(nom)<=30 or not any(c.isalnum() for c in nom)
            or any(c not in '_. -' and unicodedata.category(c)[0] not in 'LMN' for c in nom)):
        raise ValueError("Pseudo public invalide")
    return nom, debut, sujet


def auditer(reservations, publications, mesures, maintenant):
    """Contrôle après archivage, sans aucun chemin vers l'envoi."""
    incidents = []
    vus = set()
    for r in reservations:
        ref = r.get("sujet") or ""
        if not ref.startswith("concours-"):
            continue
        slot = r["id_video"]
        age = (maintenant.astimezone(PARIS).date()-datetime.fromisoformat(slot[:10]).date()).days
        if not 0 <= age <= 30:
            continue
        if ref in vus:
            incidents.append(f"{slot} : édition réservée plusieurs fois")
        vus.add(ref)
        for plateforme in ("youtube", "instagram"):
            recus = [p for p in publications if p.get("id_video")==slot and p.get("plateforme")==plateforme]
            if len(recus)!=1 or not recus[0].get("video_id") or recus[0].get("sha256")!=r["sha256"]:
                incidents.append(f"{slot} {plateforme} : reçu manquant, divergent ou multiple")
                continue
            p = recus[0]
            delai = maintenant - datetime.fromisoformat(p["publie_le"].replace("Z","+00:00"))
            if delai >= timedelta(hours=36) and not any(
                m.get("plateforme")==plateforme and m.get("video_id")==p["video_id"]
                and isinstance(m.get("vues"),int) for m in mesures
            ):
                incidents.append(f"{slot} {plateforme} : aucune mesure disponible après 36 h")
            else:
                print(f"{slot} concours {plateforme} : référence et empreinte confirmées.")
    return incidents
