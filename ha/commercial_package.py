"""Create a fresh HA add-on file archive for a commercial installation."""

import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
# Explicit file list. New integrations, secrets and temporary files never enter automatically.
FILES = (
    "command_line.yaml",
    "qiguang_miot.py",
    "custom_components/qiguang_presence/__init__.py",
    "custom_components/qiguang_presence/manifest.json",
    "custom_components/qiguang_presence/brand/icon.png",
    "custom_components/qiguang_presence/brand/icon@2x.png",
)


def package(output: Path) -> None:
    with ZipFile(output, "x", compression=ZIP_DEFLATED) as archive:
        for name in FILES:
            path = ROOT / name
            if path.resolve(strict=True) != path:
                raise ValueError(f"拒绝打包链接文件 {name}")
            archive.write(path, name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path, help="新建商用 HA 配套 zip，拒绝覆盖已有文件")
    package(parser.parse_args().output)
