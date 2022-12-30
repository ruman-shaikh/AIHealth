"""Fetch public training files separately. See DATA.md for attribution."""
import hashlib
import io
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

DATA = Path(__file__).with_name("data")
SOURCES = {
    "heart": ("45/heart+disease", "processed.cleveland.data",
              "a74b7efa387bc9d108d7d0115d831fe9b414b29ae7124f331b622b4efa0427c8"),
    "liver": ("225/ilpd+indian+liver+patient+dataset", "Indian Liver Patient Dataset (ILPD).csv",
              "84feac16488de5cf89bd22bd802c77f25841fe93e9ddd32355683e94d46c3425"),
    "diabetes": ("529/early+stage+diabetes+risk+prediction+dataset", "diabetes_data_upload.csv",
                 "7889d9d0beb7dd1ccc58da99f72763f16afb259b5dbbaa086f8195366ff66137"),
}


def download():
    DATA.mkdir(exist_ok=True)
    for key, (path, member, digest) in SOURCES.items():
        url = f"https://archive.ics.uci.edu/static/public/{path}.zip"
        with urlopen(url, timeout=60) as response, ZipFile(io.BytesIO(response.read())) as archive:
            payload = archive.read(member)
        if hashlib.sha256(payload).hexdigest() != digest:
            raise ValueError(f"Unexpected content for {key}. Check the source before training.")
        (DATA / f"{key}.csv").write_bytes(payload)
        print("Downloaded", key)


if __name__ == "__main__":
    download()
