import re
import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import resample_poly, butter, sosfilt

R = 48000


def texte_piper(phrase):
    """Adapter la diction de Siwis sans modifier les textes publiés."""
    phrase = re.sub(r"\bReims\b", "Rince", phrase, flags=re.I)
    phrase = phrase.replace("E10 ou SP98", "E dix ou sans plomb quatre-vingt-dix-huit")
    phrase = phrase.replace("sans plomb quatre-vingt-quinze E dix", "sans plomb E dix")
    return re.sub(r"\bcinq stations\b", "cink stations", phrase)


def rythme_boucle(duree):
    # Terminer sur un nombre pair de temps pour conserver le contretemps.
    temps = 2 * max(1, round(duree / (.465 * 2)))
    return temps, duree / temps


def mix(name, path, lines, model, *, boucle=False, piste=None):
    from piper import PiperVoice, SynthesisConfig
    import wave

    voice = PiperVoice.load(str(model))
    for i, line in enumerate(lines):
        with wave.open(str(path / f"{i}.wav"), "wb") as out:
            voice.synthesize_wav(
                texte_piper(line), out, syn_config=SynthesisConfig(length_scale=0.91)
            )
    m = np.zeros(R * 40)
    v = m.copy()
    fx = m.copy()
    starts = []
    start = 0.08
    for i in range(len(lines)):
        starts.append(start)
        r, x = read(path / f"{i}.wav")
        x = x / 32768
        a = np.where(abs(x) > 0.01)[0]
        x = resample_poly(x[max(0, a[0] - 900) : a[-1] + 1200], R, r)
        x = sosfilt(butter(2, 95, fs=R, btype="high", output="sos"), x)
        j = int(start * R)
        v[j : j + len(x)] = np.tanh(x * 0.24 / x.std()) * 0.69
        start += len(x) / R + 0.045
    T = max(7.25, round(start + 0.29, 2))

    rng = np.random.default_rng(22)

    def hit(dst, t, d, f, g, k=0):
        j = int(t * R)
        a = dst[j : j + int(d * R)]
        s = np.arange(len(a)) / R
        w = (
            np.sin(6.283 * (f * s + k * (1 - np.exp(-35 * s))))
            if f
            else rng.normal(size=len(s))
        )
        a += g * w * np.exp(-4 * s / d) * np.minimum(s * 600, 1)

    if boucle:
        T = round(T * 60) / 60
        temps, pas = rythme_boucle(T)
    else:
        temps, pas = int(T * 2.15), .465
    grille = {1: [98, 123.47, 82.4, 110], 2: [110, 130.81, 98, 87.31],
              3: [87.31, 110, 130.81, 98]}[piste or (1 if name == "ville" else 2)]
    for b in range(temps):
        t = b * pas
        f = grille[b // 4 % 4]
        hit(m, t, 0.31, 53, 0.16, 3)
        hit(m, t + pas / 2 if boucle else t + .23, 0.07, 0, 0.022)
        if b % 2:
            hit(m, t, 0.12, 0, 0.042)
        for n in [2, 3, 5]:
            hit(m, t + pas / 4 if boucle else t + .116, 0.32, n * f, 0.032)
        hit(m, t + (pas * .69 if boucle else .32), 0.27, f * (1 if b % 2 else 2), 0.079)
    for t in starts:
        hit(fx, t, 0.22, 144, 0.11, 8)
        for j in range(3):
            hit(fx, t + 0.09 * j + 0.1, 0.24, 660 * 1.2**j, 0.043, -1)
    for t in np.arange(starts[1], starts[2], 0.14):
        hit(fx, t, 0.07, 755, 0.037, 3)
    fin = round(T * R)
    if boucle:
        # Prolonger la résonance musicale au début, sans répéter la voix.
        suite = m[fin:fin + R]
        m[:len(suite)] += suite
    a = (m + v + fx)[:fin]
    if not boucle:
        a[-18000:] *= np.linspace(1, 0, 18000)
    write(path / "mix.wav", R, (a * 26500 / abs(a).max()).astype("int16"))
    return starts + [T]
