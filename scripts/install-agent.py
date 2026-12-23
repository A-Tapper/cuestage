"""Install a local CoreStudio skill and a private stdio server for one client."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
import warnings

BUNDLE = Path(__file__).resolve().parent


def stop(message):
    raise SystemExit(message)


def origin(raw):
    try:
        url = urlsplit(raw)
        local = url.hostname in {"127.0.0.1", "localhost", "::1"}
        if (url.hostname and url.port != 0 and url.username is None and not url.query
                and not url.fragment and url.path in ("", "/")
                and re.fullmatch(r"[A-Za-z0-9.\[\]:-]+", url.netloc)
                and (url.scheme == "https" or (local and url.scheme == "http"))):
            return url.scheme + "://" + url.netloc
    except ValueError:
        pass
    stop("Нужен адрес Studio без пути. Используйте HTTPS или локальный HTTP.")


def new_key(key):
    if not key:
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                key = getpass.getpass("Вставьте личный ключ Studio (ввод скрыт): ")
            except (getpass.GetPassWarning, EOFError):
                stop("Используйте интерактивный терминал или переменную CUESTAGE_TOKEN.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", key.strip()):
        stop("Неверный формат ключа CoreStudio.")
    return key.strip()


def write_profile(folder, url, key):
    # Each build is probed in a private staging directory before installation.
    with (folder / "profile.json").open("x", encoding="utf-8") as f:
        json.dump({"url": url, "token": key}, f)


def verify(node, folder):
    result = subprocess.run([node, str(BUNDLE / "check.mjs"), str(folder / "launch.mjs")],
                            timeout=40, cwd=folder)
    if result.returncode:
        stop("Подключение не подтверждено. Настройки сохранены без изменений.")


def cli_call(cmd):
    return subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          encoding="utf-8", timeout=25, cwd=Path.home())


def same_skill(path, source):
    # A separately installed, identical skill is reusable. Preserve all local edits.
    return (not path.is_symlink() and path.is_dir() and
            all(not p.is_symlink() for p in path.rglob("*")) and
            all((path / p.relative_to(source)).is_file() and
                (path / p.relative_to(source)).read_bytes() == p.read_bytes()
                for p in source.rglob("*") if p.is_file()))


def main():
    parser = argparse.ArgumentParser(description="CoreStudio для личного агента")
    parser.add_argument("--client", choices=["codex", "claude"], required=True)
    actions = parser.add_mutually_exclusive_group(required=True)
    actions.add_argument("--url", help="Адрес Studio при установке")
    actions.add_argument("--check", action="store_true", help="Проверить подключение")
    actions.add_argument("--renew", action="store_true", help="Обновить программу из этого комплекта и сохранить ключ для той же Studio")
    args = parser.parse_args()
    if os.name != "posix" or sys.version_info < (3, 9):
        stop("Автоустановка требует macOS или Linux и Python 3.9+. Используйте ручную настройку в Studio.")
    os.umask(0o077)
    token = os.environ.pop("CUESTAGE_TOKEN", None)
    node = shutil.which("node")
    cli = shutil.which(args.client)
    if not cli:
        stop("Установите команду " + args.client + " или используйте ручную настройку в Studio.")
    if not node or int(subprocess.check_output([node, "-p", "process.versions.node.split('.')[0]"])) < 22:
        stop("Для CoreStudio нужен Node.js 22 или новее.")
    home = Path.home()
    private = home / ".cuestage"
    folder = private / args.client
    skill = home / (".agents" if args.client == "codex" else ".claude") / "skills" / "cuestage"
    source = BUNDLE / "cuestage"
    if private.is_symlink() or folder.is_symlink():
        stop("Для установки нужна отдельная папка профиля без символических ссылок.")
    for directory in [private, folder]:
        if directory.exists() and (not directory.is_dir() or directory.stat().st_uid != os.getuid()
                                   or directory.stat().st_mode & 0o077):
            stop("Проверьте владельца и права 700 для " + str(directory))
    if not (BUNDLE / "check.mjs").is_file():
        stop("Распакуйте комплект целиком.")
    # Never pass a personal key to client configuration commands.
    found = cli_call([cli, "mcp", "get", "cuestage"])
    registered = found.returncode == 0
    launcher = str(folder / "launch.mjs")
    if not args.url:
        if (not registered or launcher not in found.stdout or not (skill / "SKILL.md").is_file()
                or not (folder / "profile.json").is_file() or (folder / "profile.json").is_symlink()):
            stop("В выбранном клиенте нет этой установки CoreStudio. Проверьте профиль и имя сервера.")
        if args.check:
            verify(node, folder)
            return
        url = origin(json.loads((folder / "profile.json").read_text())["url"])
    else:
        url = origin(args.url)
        if registered:
            stop("Подключение уже существует. Для проверки используйте --check, для обновления или замены ключа — --renew.")
        if "no mcp server named" not in (found.stderr + found.stdout).lower():
            stop("Не удалось проверить настройки клиента. Установка остановлена.")
        if folder.exists():
            # Left for the member to delete: it holds a key, perhaps for another Studio.
            stop("В клиенте нет сервера cuestage, но осталась папка прежней установки с ключом. Удалите "
                 + str(folder) + " и повторите команду.")
        if (not (source / "SKILL.md").is_file() or source.is_symlink()
                or any(p.is_symlink() for p in source.rglob("*"))):
            stop("Проверьте распакованный каталог навыка.")
        if skill.is_symlink() or (skill.exists() and not same_skill(skill, source)):
            stop("В папке навыка другая версия. Сохраните её отдельно перед установкой.")
    print("Studio:", url, flush=True)
    print("Ключ будет сохранён без шифрования в", folder, "с доступом только владельцу.", flush=True)
    key = new_key(token)
    private.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=private) as tmp:
        staged = Path(tmp) / "server"
        staged.mkdir()
        for file in ("launch.mjs", "server.mjs"):
            shutil.copyfile(BUNDLE / file, staged / file)
        write_profile(staged, url, key)
        verify(node, staged)
        if args.renew:
            for file in ("server.mjs", "launch.mjs", "profile.json"):
                os.replace(staged / file, folder / file)
        else:
            created_skill = False
            staged.rename(folder)
            try:
                if not skill.exists():
                    skill.parent.mkdir(parents=True, exist_ok=True)
                    with tempfile.TemporaryDirectory(dir=skill.parent) as work:
                        shutil.copytree(source, Path(work) / "cuestage")
                        (Path(work) / "cuestage").rename(skill)
                    created_skill = True
                scope = ["--scope", "user"] if args.client == "claude" else []
                added = cli_call([cli, "mcp", "add", *scope, "cuestage", "--", node, launcher])
                if added.returncode:
                    stop("Клиент не добавил сервер. Проверьте права и доступность CLI.")
            except BaseException:
                if created_skill:
                    shutil.rmtree(skill)
                shutil.rmtree(folder)
                raise
    print("Готово. Перезапустите клиент и попросите агента получить список оформлений CoreStudio.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        stop("Не удалось завершить настройку. Проверьте файлы, права и подключение к Studio.")
