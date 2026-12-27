"""Correspondance des deux boîtes publiques, sans interprétation des consignes."""
import hashlib
import re
from dataclasses import dataclass

ENTETE = re.compile(r"^## ([0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9-]+) — .+$", re.M)
DATE = re.compile(r"^Date et heure de Paris — (.+)$", re.M)


@dataclass(frozen=True)
class Message:
    sujet: str
    date: str
    texte: str

    @property
    def cle_question(self):
        questions = re.findall(r"^Question ou proposition — (.+)$", self.texte, re.M)
        if len(questions) != 1:
            return None
        question = " ".join(questions[0].lower().split()).replace(" ?", "?")
        source = "\n".join((self.sujet, self.date, question))
        return hashlib.sha256(source.encode()).hexdigest()[:24]

    @property
    def identifiant(self):
        return hashlib.sha256(self.texte.encode()).hexdigest()[:24]


def blocs(page):
    if len(page) > 2_000_000:
        raise ValueError("Boîte à archiver")
    for bloc in re.split(r"(?m)(?=^## )", page):
        if not bloc.startswith("## "):
            continue
        titre = ENTETE.match(bloc)
        dates = DATE.findall(bloc)
        if not titre or len(dates) != 1:
            raise ValueError("Message à vérifier manuellement")
        yield Message(titre[1], dates[0].strip().replace(", ", " à "), bloc.strip())


def attentes(entree, sortie):
    recus, reponses = list(blocs(entree)), list(blocs(sortie))
    clos = {m.sujet for m in recus + reponses if re.search(r"^Résolu *$", m.texte, re.M)}
    vus = set()
    for msg in recus:
        if msg.sujet in clos or msg.identifiant in vus:
            continue
        vus.add(msg.identifiant)
        if not re.search(r"^Auteur — Muse *$", msg.texte, re.M):
            continue
        if re.search(r"^Résolu *$", msg.texte, re.M):
            continue
        if not re.search(r"^Question ou proposition — .+", msg.texte, re.M):
            continue
        if re.search(r"^Question ou proposition — .*?(aucune question|pas de question|sans réponse attendue|aucune réponse|ne pas répondre)", msg.texte, re.M | re.I):
            continue
        for rep in reponses:
            if rep.sujet != msg.sujet:
                continue
            marque = f"<!-- muse:{msg.identifiant} -->"
            if marque in rep.texte or (msg.cle_question and f"<!-- question:{msg.cle_question} -->" in rep.texte):
                break
            # Compatibilité avec les réponses antérieures aux marqueurs.
            refs = re.findall(r"^En réponse à — Muse, (.+)$", rep.texte, re.M)
            if "<!-- muse:" not in rep.texte and msg.date in [d.strip().replace(", ", " à ") for d in refs]:
                if sum(m.sujet == msg.sujet and m.date == msg.date for m in recus) != 1:
                    raise ValueError("Référence horaire ambiguë")
                break
        else:
            yield msg
