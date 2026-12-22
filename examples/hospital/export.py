"""Write the interactive example to stdout as a self-contained HTML file."""
from pathlib import Path
import json

folder = Path(__file__).parent
profile = json.loads((folder / "benchmarks.json").read_text())
page = (folder / "flow.html").read_text()
script = (folder / "flow.js").read_text()
page = page.replace('<script src="flow.js"></script>', '<script>' + script + '</script>')
print(page.replace("fetch('benchmarks.json').then(r=>r.json()).then(init);",
                   "init(" + json.dumps(profile).replace("<", r"\u003c") + ");"))
