"""Install the skill from the unpacked CoreStudio distribution, without network access."""
import argparse
from pathlib import Path
import shutil
import tempfile


def main():
    parser = argparse.ArgumentParser(description="Установка навыка CoreStudio в профиль текущего пользователя")
    parser.add_argument("--client", required=True, choices=("codex", "claude"))
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / "cuestage"
    if not (root / "SKILL.md").is_file() or root.is_symlink() or any(p.is_symlink() for p in root.rglob("*")):
        parser.error("Распакуйте архив целиком и запустите install.py из его корня.")
    target = Path.home() / (".agents" if args.client == "codex" else ".claude") / "skills" / "cuestage"
    if target.exists() or target.is_symlink():
        parser.exit(1, f"Папка {target} уже существует. Файлы сохранены без изменений. Для обновления перенесите предыдущую копию в другое место.\n")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        built = Path(tmp) / "cuestage"
        shutil.copytree(root, built, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".DS_Store"))
        built.rename(target)
    print(f"Навык CoreStudio установлен в {target}. Откройте новый чат с агентом.")


if __name__ == "__main__":
    main()
