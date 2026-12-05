#!/usr/bin/env python3
"""Empacota exclusivamente código público rastreado, com hashes e extração verificada.

Não acessa OneDrive, tokens, dados do navegador nem qualquer API financeira.
O pacote não contém .git, arquivos de trabalho locais ou tipos de arquivo financeiros.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import subprocess
import zipfile

SCHEMA = "controle-financeiro-audit-source-v1"
MAX_FILE_SIZE = 20 * 1024 * 1024
ROOT_EXPLICIT = {"README.md", "AGENTS.md", ".gitignore", ".gitattributes", "manifest.webmanifest"}
ROOT_SUFFIXES = {".js", ".cjs", ".mjs", ".html", ".css", ".svg", ".py"}
SUBTREE_SUFFIXES = {
    "construction": {".js", ".cjs", ".html", ".css"},
    "tests": {".js", ".cjs", ".py", ".html", ".css"},
    "scripts": {".js", ".cjs", ".py"},
    "tools": {".py", ".js", ".cjs"},
    "vendor": {".js", ".mjs", ".txt"},
    "docs": {".md"},
}
FORBIDDEN_PARTS = {".git", "private", "backups", "node_modules", ".env", "__pycache__", ".venv"}
REQUIRED = {
    "index.html", "app.js", "app-state.js", "sac-engine.js",
    "tests/core.test.cjs", "tests/browser-runtime.cjs",
    "vendor/pdf.mjs", "vendor/pdf.worker.mjs", "vendor/xlsx.full.min.js",
    ".github/workflows/ci.yml", "README.md", "AGENTS.md",
}
FIXED_DATE = (1980, 1, 1, 0, 0, 0)


def git(*args: str) -> bytes:
    return subprocess.check_output(["git", *args])


def allowed(name: str) -> bool:
    p = PurePosixPath(name)
    parts = p.parts
    if not parts or name.startswith("/") or "\\" in name or any(
        part in FORBIDDEN_PARTS or part in {"", ".", ".."} or part.startswith(".env")
        for part in parts
    ):
        return False
    if len(parts) == 1:
        return name in ROOT_EXPLICIT or p.suffix in ROOT_SUFFIXES
    if parts[:2] == (".github", "workflows"):
        return len(parts) == 3 and p.suffix in {".yml", ".yaml"}
    return parts[0] in SUBTREE_SUFFIXES and p.suffix in SUBTREE_SUFFIXES[parts[0]]


def tracked_files(root: Path) -> list[str]:
    names = [part.decode("utf-8") for part in git("ls-files", "-z").split(b"\0") if part]
    selected = sorted(name for name in names if allowed(name))
    missing = REQUIRED.difference(selected)
    if missing:
        raise ValueError(f"Arquivos necessários ausentes: {sorted(missing)}")
    if len(selected) < 100:
        raise ValueError("Lista de fontes inesperadamente curta; revisão necessária")
    for name in selected:
        p = root / name
        if not p.is_file() or p.is_symlink() or p.stat().st_size > MAX_FILE_SIZE:
            raise ValueError(f"Arquivo inválido, simbólico ou grande demais: {name}")
    return selected


def entry(name: str, data: bytes) -> tuple[zipfile.ZipInfo, bytes]:
    info = zipfile.ZipInfo(name, FIXED_DATE)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    info.create_system = 3
    return info, data


def verify_archive(archive: Path, extracted: Path | None = None) -> dict:
    with zipfile.ZipFile(archive, "r") as zf:
        if zf.testzip() is not None:
            raise ValueError("CRC inválido no ZIP")
        names = zf.namelist()
        if len(names) != len(set(names)) or "audit-manifest.json" not in names:
            raise ValueError("Nomes repetidos ou manifesto ausente")
        manifest = json.loads(zf.read("audit-manifest.json"))
        if manifest.get("schema") != SCHEMA:
            raise ValueError("Schema de manifesto não reconhecido")
        described = {item["path"]: item for item in manifest["files"]}
        if set(described) != set(names) - {"audit-manifest.json"}:
            raise ValueError("Lista de arquivos diverge do manifesto")
        for name in names:
            if name != "audit-manifest.json" and not allowed(name):
                raise ValueError(f"Arquivo fora da lista permitida: {name}")
            if PurePosixPath(name).is_absolute() or ".." in PurePosixPath(name).parts:
                raise ValueError(f"Caminho inseguro: {name}")
            if name in described:
                data = zf.read(name)
                if hashlib.sha256(data).hexdigest() != described[name]["sha256"] or len(data) != described[name]["bytes"]:
                    raise ValueError(f"Hash ou tamanho divergente: {name}")
        if extracted is not None:
            extracted.mkdir(parents=True, exist_ok=False)
            zf.extractall(extracted)
            for name in described:
                if hashlib.sha256((extracted / name).read_bytes()).hexdigest() != described[name]["sha256"]:
                    raise ValueError(f"Falha na extração: {name}")
        return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default="dist", type=Path)
    parser.add_argument("--extract-to", type=Path, help="Extrair uma cópia isolada e conferir hashes")
    args = parser.parse_args()

    root = Path.cwd().resolve()
    if subprocess.run(["git", "diff", "--quiet"], check=False).returncode or subprocess.run(
        ["git", "diff", "--cached", "--quiet"], check=False
    ).returncode:
        raise ValueError("Existem arquivos rastreados modificados; pacote deve refletir o commit")

    commit = git("rev-parse", "HEAD").decode().strip()
    tree = git("rev-parse", "HEAD^{tree}").decode().strip()
    files = tracked_files(root)
    manifest = {"schema": SCHEMA, "repository": "Djanilton/controle-financeiro",
                "commit": commit, "tree": tree, "files": []}
    items: list[tuple[zipfile.ZipInfo, bytes]] = []
    for name in files:
        data = (root / name).read_bytes()
        manifest["files"].append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        items.append(entry(name, data))
    encoded = (json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()
    items.append(entry("audit-manifest.json", encoded))

    output = args.output_dir.resolve()
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"auditoria-fonte-{commit}.zip"
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=7, allowZip64=True) as zf:
        for info, data in items:
            zf.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=7)

    verified = verify_archive(archive, args.extract_to.resolve() if args.extract_to else None)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    (output / f"auditoria-fonte-{commit}.sha256").write_text(f"{digest}  {archive.name}\n", encoding="utf-8")
    print(json.dumps({"result": "PASS", "sha": commit, "tree": tree,
                      "files": len(verified["files"]), "zip": str(archive),
                      "zip_sha256": digest}, ensure_ascii=False))


if __name__ == "__main__":
    main()
