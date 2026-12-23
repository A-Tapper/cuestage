#!/usr/bin/env python3
"""Restore the internal CoreStudio assets from the two local handoff directories.

python3 scripts/import-brand.py ai-for-managers/design-system \
    t-mobile-disrupt/template/design-system [--output apps/web/public/brand]

Only the files below are installed. Do not publish the generated directory.
"""

import argparse
import base64
import binascii
import subprocess
import sys
import re
from pathlib import Path

DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "apps/web/public/brand"

# Source paths are relative to ai-for-managers/design-system/kit/src/assets.
# The logo comes from t-mobile-disrupt/template/design-system/assets.
ILLUSTRATIONS = {
    "3d/gift-apps.webp": "3d/gift-apps.webp",
    "3d/sim-zero.webp": "3d/sim-zero.webp",
    "illus/hunter.webp": "illus/hunter.webp",
    "illus/day.webp": "illus/day.webp",
    "illus/inbox.webp": "illus/inbox.webp",
    "illus/guides.webp": "illus/guides.webp",
    "pattern-light.svg": "pattern-light.svg",
    "pattern-raster.webp": "pattern.webp",
    "logo-violet.png": "logo-violet.png",
    "3d/shields.webp": "3d/shields.webp",
    "3d/sim-infinity.webp": "3d/sim-infinity.webp",
    "illus/portrait.webp": "illus/portrait.webp",
    "cast/fogger-tamed.webp": "illus/fogger-tamed.webp",
    "illus/prep.webp": "illus/prep.webp",
    "illus/rehearsal.webp": "illus/rehearsal.webp",
    "illus/skill.webp": "illus/skill.webp",
    "spot/violet/question.webp": "spot/question.webp",
}


def collect(course: Path, bets: Path) -> dict[str, bytes]:
    src = course / "kit/src"
    assets = {dest: (src / "assets" / path).read_bytes()
              for path, dest in ILLUSTRATIONS.items()}
    assets["logo-yellow.png"] = (bets / "assets/brand/logo-yellow.png").read_bytes()

    css = (src / "fonts/fonts.css").read_text(encoding="utf-8")
    for face in re.findall(r"@font-face\s*\{([^}]*)\}", css, re.I):
        if not re.search(r"""font-family:\s*['"]?T-Sans['"]?\s*;""", face, re.I):
            continue
        weight = re.search(r"font-weight:\s*(400|500|700)\b", face)
        data = re.search(r"""data:font/woff2;base64,([A-Za-z0-9+/=]+)""", face)
        if not weight or not data:
            continue
        raw = base64.b64decode(data[1], validate=True)
        if not raw.startswith(b"wOF2"):
            raise ValueError(f"Повреждён WOFF2 для T-Sans {weight[1]}")
        assets[f"fonts/t-sans-{weight[1]}.woff2"] = raw
    for weight in (400, 500, 700):
        if f"fonts/t-sans-{weight}.woff2" not in assets:
            raise ValueError(f"В fonts.css нет встроенного T-Sans {weight}")
    return assets


def main() -> None:
    parser = argparse.ArgumentParser(description="Импорт локальных ресурсов CoreStudio")
    parser.add_argument("course", type=Path, help="ai-for-managers/design-system")
    parser.add_argument("bets", type=Path, help="t-mobile-disrupt/template/design-system")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT,
                        help="Целевая папка, по умолчанию apps/web/public/brand")
    parser.add_argument("--assets-only", action="store_true", help="Импортировать только шрифты и иллюстрации")
    args = parser.parse_args()
    try:
        # Check all inputs before writing any files. Leave unrelated files untouched.
        assets = collect(args.course, args.bets)
        if not args.assets_only:
            scripts = Path(__file__).resolve().parent
            subprocess.run([sys.executable, scripts / "import-originals.py", args.course, args.bets,
                            "--output", args.output], check=True)
            subprocess.run([sys.executable, scripts / "update-original-bindings.py",
                            args.output / "originals/catalog.json", "--check"], check=True)
        for name, content in assets.items():
            path = args.output / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
    except (OSError, ValueError, binascii.Error) as error:
        parser.error(str(error))
    print(f"Импортировано файлов: {len(assets)} → {args.output}")


if __name__ == "__main__":
    main()
