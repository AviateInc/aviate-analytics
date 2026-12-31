"""Package a published desktop client for Windows compressed-folder extraction."""

import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def desktop_settings(app_origin: str, allow_loopback_http: bool) -> str | None:
    if not app_origin:
        return None
    url = urlsplit(app_origin)
    loopback = url.hostname in {"localhost", "127.0.0.1", "::1"}
    allowed_scheme = url.scheme == "https" or (
        url.scheme == "http" and loopback and allow_loopback_http
    )
    if (
        not allowed_scheme
        or not url.hostname
        or url.username is not None
        or url.password is not None
        or url.path not in ("", "/")
        or url.query
        or url.fragment
        or any(char.isspace() for char in url.netloc)
        or not 1 <= (url.port if url.port is not None else 443) <= 65535
    ):
        raise ValueError("The Analytics server must be an HTTPS origin. HTTP is available only for a local pilot.")
    return json.dumps({"appOrigin": f"{url.scheme}://{url.netloc}", "allowLoopbackHttp": allow_loopback_http})


def package(source: Path, destination: Path, settings: str | None) -> int:
    source = source.resolve(strict=True)
    destination = destination.resolve()
    if source in destination.parents:
        raise ValueError("Write the ZIP outside the publish folder.")
    required = ("Aviate Analytics.exe", "analytics.desktop.example.json")
    for name in required:
        if not (source / name).is_file():
            raise FileNotFoundError(source / name)

    files = sorted(
        path
        for path in source.rglob("*")
        if path.is_file() and path.name.lower() != "analytics.desktop.json"
    )
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, suffix=".zip", delete=False) as staging:
        staging_path = Path(staging.name)

    try:
        with ZipFile(staging_path, "w", allowZip64=False) as archive:
            for path in files:
                entry = ZipInfo.from_file(path, path.relative_to(source).as_posix())
                entry.create_system = 0
                entry.external_attr = 0x20
                entry.compress_type = ZIP_DEFLATED
                with path.open("rb") as original, archive.open(entry, "w") as member:
                    shutil.copyfileobj(original, member)
            if settings is not None:
                entry = ZipInfo("analytics.desktop.json")
                entry.create_system = 0
                entry.external_attr = 0x20
                archive.writestr(entry, settings, compress_type=ZIP_DEFLATED)
        with ZipFile(staging_path) as archive:
            failed = archive.testzip()
            if failed is not None:
                raise ValueError(f"ZIP integrity check failed for {failed}.")
        os.replace(staging_path, destination)
    finally:
        staging_path.unlink(missing_ok=True)
    return len(files) + (settings is not None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("publish_folder", type=Path)
    parser.add_argument("zip_file", type=Path)
    parser.add_argument("--app-origin", default="")
    parser.add_argument("--allow-loopback-http", action="store_true")
    args = parser.parse_args()
    try:
        settings = desktop_settings(args.app_origin, args.allow_loopback_http)
    except ValueError as error:
        parser.error(str(error))
    count = package(args.publish_folder, args.zip_file, settings)
    print(f"Packaged and verified {count} files in {args.zip_file}.")
