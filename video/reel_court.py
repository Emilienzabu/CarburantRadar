"""Génération locale uniquement, sans publication ni réservation."""

from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, json, subprocess
from datetime import datetime
import requests
from PIL import Image
import controle_publication as controle
from courts import scenarios as sc
from courts.bande_son import mix
from courts.dessin import route, cadeau, capsule
from planning_quotidien import RACINE, fiches_communes, data_fr


def scenario(args):
    now = datetime.now(sc.PARIS)
    if args.format == "astuce":
        return sc.astuce(args.variante)
    if args.format == "concours":
        r = requests.post(
            "https://carburant-proxy.emilienzabukovec09.workers.dev/plus/contest/status",
            json={},
            headers={"Origin": "https://carburantradar.fr"},
            timeout=15,
        )
        r.raise_for_status()
        return sc.concours(r.json(), now)
    villes = json.loads((RACINE / "generator/villes.json").read_text())["villes"]
    selection = [v for v in villes if v["slug"] == args.ville and v["pays"] == "france"]
    if len(selection) != 1:
        raise ValueError("Commune inconnue")
    stations, _ = data_fr.load()
    for sujet, f in fiches_communes(selection, stations, now):
        if sujet.carburant == args.carburant:
            return sc.ville(f, sujet.carburant)
    raise ValueError("Pas assez de stations à comparer")


def normaliser_audio(film):
    """Retouche AAC seulement. Le contrôle final reste obligatoire."""
    erreurs = controle.verifier_audio(film)
    if not set(erreurs).intersection({"crete_audio_trop_haute", "loudness_hors_plage"}):
        return None
    corrige = film.with_suffix(".normalise.mp4")
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(film),
        "-c:v",
        "copy",
        "-af",
        "loudnorm=I=-15:TP=-2:LRA=7",
        "-ar",
        "48000",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "faststart",
        "-use_editlist",
        "0",
        str(corrige),
    ]
    subprocess.run(cmd, check=True)
    corrige.replace(film)
    return cmd


def rendre(info, model, dossier, slot=None):
    mode = info["type"]
    dessiner = {"concours": cadeau, "capsule": capsule}.get(mode, route)
    with TemporaryDirectory() as tmp:
        p = Path(tmp)
        times = mix(mode, p, info["voix"], model, boucle=bool(info.get("animations")), piste=info.get("piste"))
        film = p / "reel.mp4"
        cmd = [
            "ffmpeg",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            "1080x1920",
            "-r",
            "60",
            "-i",
            "-",
            "-i",
            str(p / "mix.wav"),
            "-c:v",
            "libx264",
            "-threads",
            "3",
            "-preset",
            "ultrafast",
            "-crf",
            "17",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "faststart",
            "-use_editlist",
            "0",
            str(film),
        ]
        planche = Image.new("RGB", (216 * (len(times) - 1), 384))
        for j, (a, b) in enumerate(zip(times, times[1:])):
            img = dessiner((a + b) / 2, times, info)
            if j == 0:
                img.save(p / "couverture.jpg", quality=95)
            planche.paste(img.resize((216, 384)), (216 * j, 0))
        planche.save(p / "controle.jpg", quality=92)
        with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
            for j in range(round(times[-1] * 60)):
                proc.stdin.write(dessiner(j / 60, times, info).tobytes())
        if proc.returncode:
            raise RuntimeError("Encodage interrompu")
        correction = normaliser_audio(film)
        manifest = p / "reel.manifeste.json"
        trace = controle.construire_manifeste(
            film, cmd, format_video=mode, slot_id=slot
        )
        if correction:
            trace["correction_audio"] = correction
        controle.ecrire_manifeste(manifest, trace)
        result = controle.valider_avant_publication(
            film, manifest, format_court=mode, exiger_slot=slot is not None
        )
        if not result.accepte:
            raise controle.RenduRefuse(result.erreurs)
        (p / "legende.txt").write_text(info["legende"])
        (p / "scenario.json").write_text(
            json.dumps(
                dict(info, temps=times, version="ambre-v1"),
                ensure_ascii=False,
                indent=2,
            )
        )
        import shutil

        shutil.copytree(p, dossier, ignore=shutil.ignore_patterns("*.wav"))
        print(dossier, times, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("format", choices=["ville", "astuce", "concours"])
    parser.add_argument("--modele", type=Path, required=True)
    parser.add_argument("--sortie", type=Path, required=True)
    parser.add_argument("--ville")
    parser.add_argument("--carburant", choices=sc.FUEL, default="gazole")
    parser.add_argument("--variante", type=int, default=0)
    args = parser.parse_args()
    rendre(scenario(args), args.modele, args.sortie)
