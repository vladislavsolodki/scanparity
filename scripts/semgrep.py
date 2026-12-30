"""Opt-in extraction of the reviewed Semgrep CE native files. No pip or host installation."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import platform
import re
import shutil
import stat
import urllib.request
import zipfile

# Official manylinux_2_34_x86_64 wheels, wheel SHA-256, native manifest SHA-256.
WHEELS = {
    "1.190.0": (
        "https://files.pythonhosted.org/packages/3f/42/7f8434f18c4a915ef59b444d074ad8a57cbec65d45df284f21654f94789d/"
        "semgrep-1.190.0-cp310.cp311.cp312.cp313.cp314.cp315.py310.py311.py312.py313.py314.py315-none-manylinux_2_34_x86_64.whl",
        "6a93bd55b979c9bbb9297bc30d6df287e38ddb77fc4102ea03247075d751cadb",
        "f27291b10528657ed15b5bfe7b077474c1281db971318d78acad3a7a7ffa3764",
    ),
    "1.189.0": (
        "https://files.pythonhosted.org/packages/0b/79/02f1fcff3b474a5f46d3502f51c894bf4f1d99e401061474b0bf4cb723f0/"
        "semgrep-1.189.0-cp310.cp311.cp312.cp313.cp314.cp315.py310.py311.py312.py313.py314.py315-none-manylinux_2_34_x86_64.whl",
        "9e811f0c93b0ca03a3c7400aa9ba9626ff665ca077172070a0d0f97c45f88739",
        "88df9405561fd96e7fd85b5c2e603aeacee2ae977d5f7ae7154237adfcc1186b",
    ),
    "1.173.0": (
        "https://files.pythonhosted.org/packages/32/ea/dbcdc05e4954be743f8f87a8feb41eabd3a2d13bd34687bfaae864a2c315/"
        "semgrep-1.173.0-cp310.cp311.cp312.cp313.cp314.py310.py311.py312.py313.py314-none-manylinux_2_34_x86_64.whl",
        "cb21aa06246bdd79d3e9e7f9118ec7baecb1be39cf89c46e07af13b4128d7b79",
        "ef268c6326eb1249517ff50138683f58fde9ab73add12a6fd024ced79724194f",
    ),
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    with urllib.request.build_opener(NoRedirect).open(url, timeout=90) as response:
        return response.read(80_000_000)


def native_members(archive, version):
    prefix = f"semgrep-{version}.data/purelib/semgrep/bin/"
    members = {}
    for entry in archive.infolist():
        if not entry.filename.startswith(prefix):
            continue
        name = entry.filename[len(prefix):]
        if name == "__init__.py":
            continue
        if not re.fullmatch(r"semgrep-core|libs/lib[A-Za-z0-9._+-]+", name):
            raise ValueError("Unexpected native path")
        limit = 280_000_000 if name == "semgrep-core" else 8_000_000
        if (not stat.S_ISREG(entry.external_attr >> 16) or name in members
                or not 0 < entry.file_size <= limit or entry.orig_filename != entry.filename):
            raise ValueError("Unsafe native member")
        members[name] = entry
    if len(members) != 27 or "semgrep-core" not in members:
        raise ValueError("Incomplete native inventory")
    return members


def extract(payload, directory, version, expected):
    (directory / "libs").mkdir(mode=0o700)
    files = []
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        members = native_members(archive, version)
        for name in sorted(members, key=lambda n: (n != "semgrep-core", n)):
            output = directory / name
            with archive.open(members[name]) as source, output.open("xb") as target:
                shutil.copyfileobj(source, target, 1024 * 1024)
            with output.open("rb") as saved:
                files.append([name, hashlib.file_digest(saved, "sha256").hexdigest()])
    encoded = json.dumps(files, separators=(",", ":")).encode()
    if hashlib.sha256(encoded).hexdigest() != expected:
        raise ValueError("Unexpected native manifest")
    for name in members:
        (directory / name).chmod(0o500)


def provision(directory, version):
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise ValueError("Linux x86-64 required")
    directory = directory.absolute()
    if directory.parent.resolve(strict=True) != directory.parent or any(c in str(directory) for c in ":;$"):
        raise ValueError("Use a trusted, direct destination path")
    url, checksum, expected = WHEELS[version]
    # Ownership starts only after exclusive creation. Never remove an existing destination.
    directory.mkdir(mode=0o700)
    try:
        payload = download(url)
        if hashlib.sha256(payload).hexdigest() != checksum:
            raise ValueError("Unexpected wheel checksum")
        extract(payload, directory, version, expected)
    except BaseException:
        shutil.rmtree(directory)
        raise
    return directory / "semgrep-core"


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--version", choices=WHEELS, default="1.189.0")
    parser.add_argument("--extract-approved-wheel", type=Path, required=True, metavar="NEW_DIRECTORY")
    args = parser.parse_args()
    print(provision(args.extract_approved_wheel, args.version))


if __name__ == "__main__":
    main()
