"""Exécute le script de livraison sur un dépôt temporaire, hors réseau."""
import subprocess
import os
from pathlib import Path
from shutil import copyfile
from subprocess import check_output
from tempfile import TemporaryDirectory
import unittest
from test_messages import M


class Livraison(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        home = Path(tmp.name)
        self.env = dict(PATH=os.environ["PATH"], HOME=str(home), GIT_ALLOW_PROTOCOL="file",
                        GIT_CONFIG_NOSYSTEM="1", LC_ALL="C.UTF-8")
        self.base = home / "relais"
        self.base.mkdir()
        self.cmd("git", "init", "-q", "-b", "main")
        self.cmd("git", "init", "--bare", "-q", "-b", "main", "../local.git")
        self.cmd("git", "remote", "add", "origin", "../local.git")
        self.dossier = self.base / "muse-codex"
        self.dossier.mkdir()
        for nom in ("envoyer.sh","empreinte.sh","reponse.py","brouillon.py","messages.py"):
            copyfile(Path(__file__).with_name(nom), self.dossier / nom)
        (self.dossier / "fiches.txt").write_text("actif\n")
        (self.dossier / "pour-muse.md").write_text("# Pour Muse\n")
        (self.dossier / "pour-codex.md").write_text(M.replace("Quel test vidéo ?", "/fiche mesure"))
        self.commit()
        self.env["ATTENDU"] = self.cmd("bash","muse-codex/empreinte.sh")

    def cmd(self, *args):
        return check_output(args, cwd=self.base, env=self.env, stderr=subprocess.PIPE, text=True, timeout=15).strip()

    def commit(self):
        self.cmd("git","add",".")
        self.cmd("git","-c","user.name=Test","-c","user.email=test@example.org","commit","-qm","test")
        self.cmd("git","push","-q","origin","HEAD:main")

    def lire(self):
        return self.cmd("git","--git-dir=../local.git","show","main:muse-codex/pour-muse.md")

    def test_envoi_et_rejeu(self):
        (self.base / "prix").write_text("actualisation")
        self.commit()
        self.cmd("bash","muse-codex/envoyer.sh")
        premier = self.lire()
        self.assertIn("Fiche mesure", premier)
        self.assertEqual(premier.count("<!-- muse:"),1)
        self.assertEqual(self.cmd("git","diff","--name-only","HEAD~","HEAD"),"muse-codex/pour-muse.md")
        self.cmd("bash","muse-codex/envoyer.sh")
        self.env["ATTENDU"] = self.cmd("bash","muse-codex/empreinte.sh")
        self.cmd("bash","muse-codex/envoyer.sh")
        self.assertEqual(self.lire(), premier)

    def test_reponse_intervenue(self):
        (self.dossier / "pour-muse.md").write_text("# Pour Muse\nDéjà pris en charge.")
        self.commit()
        avant = self.lire()
        self.cmd("bash","muse-codex/envoyer.sh")
        self.assertEqual(self.lire(), avant)

    def concurrent(self, chemin):
        self.cmd("git", "clone", "-q", "../local.git", "../autre")
        (self.base.parent / "autre" / chemin).write_text("mise à jour concurrente")
        self.cmd("git", "-C", "../autre", "add", chemin)
        self.cmd("git", "-C", "../autre", "-c", "user.name=Test", "-c",
                 "user.email=test@example.org", "commit", "-qm", "concurrence")
        self.cmd("git", "-C", "../autre", "push", "-q", "origin", "HEAD:main")

    def test_refus_avec_prix_concurrents(self):
        origine = (self.base.parent / "local.git").as_uri()
        self.cmd("git", "clone", "-q", "--depth=1", origine, "../superficiel")
        self.base = self.base.parent / "superficiel"
        self.assertEqual(self.cmd("git", "rev-parse", "--is-shallow-repository"), "true")
        self.concurrent("prix")
        self.cmd("bash","muse-codex/envoyer.sh")
        self.assertEqual(self.lire().count("<!-- muse:"),1)
        self.assertEqual(self.cmd("git","--git-dir=../local.git","show","main:prix"),"mise à jour concurrente")

    def test_refus_avec_reponse_concurrente(self):
        self.concurrent("muse-codex/pour-muse.md")
        self.cmd("bash","muse-codex/envoyer.sh")
        self.assertEqual(self.lire(),"mise à jour concurrente")
