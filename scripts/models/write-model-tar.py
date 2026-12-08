import sys
import tarfile
from pathlib import Path


def main():
    archive_path, metadata_path, export_path, *models = sys.argv[1:]
    paths = [Path(metadata_path), *(Path(export_path) / name for name in models)]
    with tarfile.open(archive_path, "w", format=tarfile.USTAR_FORMAT) as archive:
        for path in paths:
            info = archive.gettarinfo(str(path), f"z-anatomy/{path.name}")
            if not info.isfile():
                raise ValueError(f"Expected a regular file: {path}")
            info.uid = info.gid = info.mtime = 0
            info.uname = info.gname = ""
            info.mode = 0o644
            with path.open("rb") as source:
                archive.addfile(info, source)


if __name__ == "__main__":
    main()
