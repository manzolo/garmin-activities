"""Inject known defects and prove the test suite catches each one.

Each run copies the whole project to a temporary folder (same layout, same tests), applies one
change and runs pytest there. The first run is the control: an identical copy must pass, or a
"caught" mutant would prove nothing.  Usage: python tests/mutations.py
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

MUTATIONS = [
    ("controllo: copia identica", None, None, None),
    ("gradi sbagliati", "app/fitparse.py", "SEMICIRCLE_DEG = 180.0 / 2**31", "SEMICIRCLE_DEG = 90.0 / 2**31"),
    ("niente fuso orario", "app/fitparse.py", '"start": start.astimezone(zone).isoformat()', '"start": start.isoformat()'),
    ("doppioni non tolti", "app/store.py", 'if s["id"] in activities:', "if False:"),
    ("precedente sbagliata", "app/store.py", 'ordered[pos - 1]["id"] if pos > 0', 'ordered[pos]["id"] if pos > 0'),
    ("estremi del tracciato persi", "app/fitparse.py", "keep[0] = keep[-1] = True", "keep[0] = True"),
    ("disco staccato cancella la cache", "app/store.py", "if sources:  # an unmounted", "if True:  # an unmounted"),
    ("file rovinato accettato", "app/fitparse.py", 'raise FitError(f"file illeggibile: {exc}") from exc', "return {}"),
    ("cache che guarda solo la data", "app/store.py", "sig = hashlib.sha1(path.read_bytes()).hexdigest()",
     "sig = f\"{path.stat().st_size}:{int(path.stat().st_mtime)}\""),
    ("tipo di file ignorato", "app/fitparse.py", 'if file_type not in (None, "activity", 4):', "if False:"),
]


def run(label, rel, old, new) -> bool:
    with tempfile.TemporaryDirectory() as tmp:
        dst = Path(tmp) / "project"
        shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache", "data"))
        if rel:
            f = dst / rel
            text = f.read_text()
            assert text.count(old) == 1, f"mutazione '{label}': testo da cambiare non trovato una sola volta"
            f.write_text(text.replace(old, new))
        r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-x", "-p", "no:warnings", "-p", "no:cacheprovider"],
                           cwd=dst, capture_output=True, text=True, env={**os.environ, "APP_AUTOSTART": "0"})
        return r.returncode == 0


def main() -> int:
    bad = 0
    for label, rel, old, new in MUTATIONS:
        passed = run(label, rel, old, new)
        if rel is None:
            ok = passed
            print(f"{'OK ' if ok else 'NO '} {label}: {'passa' if passed else 'FALLISCE (le mutazioni non valgono)'}")
            if not ok:
                return 2
        else:
            ok = not passed
            print(f"{'OK ' if ok else 'NO '} {label}: {'colta dai test' if ok else 'SFUGGITA ai test'}")
        bad += not ok
    print(f"\n{len(MUTATIONS) - 1 - bad} mutazioni colte su {len(MUTATIONS) - 1}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
