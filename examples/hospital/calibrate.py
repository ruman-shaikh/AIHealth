"""Build aggregate benchmarks. Never export source identifiers or patient rows."""
import argparse
import json
import sys
from pathlib import Path
from urllib.request import urlopen
from shutil import copyfileobj

import pandas as pd

SOURCES = {
    "cost.csv": "https://data.cms.gov/sites/default/files/2026-10/1be4ec08-6d9d-4e05-b871-c4d74fe81089/CostReport_2022_Final.csv",
    "admissions.gz": "https://physionet.org/files/mimic-iv-demo/2.2/hosp/admissions.csv.gz",
    "labevents.gz": "https://physionet.org/files/mimic-iv-demo/2.2/hosp/labevents.csv.gz",
    "icu.gz": "https://physionet.org/files/eicu-crd-demo/2.0.1/patient.csv.gz",
    "lab.gz": "https://physionet.org/files/eicu-crd-demo/2.0.1/lab.csv.gz",
}


def download(directory):
    directory.mkdir(parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        target = directory / name
        if not target.exists():
            print("Fetching", name, file=sys.stderr)
            temp = target.with_suffix(".part")
            with urlopen(url, timeout=120) as src, temp.open("wb") as dst:
                copyfileobj(src, dst)
            temp.replace(target)


def describe(values):
    values = pd.to_numeric(values, errors="coerce").dropna()
    return dict(n=len(values), mean=round(float(values.mean()), 3),
                p25=round(float(values.quantile(.25)), 3),
                median=round(float(values.median()), 3),
                p75=round(float(values.quantile(.75)), 3))


def benchmarks(directory, cohort):
    def read(name):
        return pd.read_csv(directory / (name + ".gz"), low_memory=False)

    def duration(end, start):
        return (pd.to_datetime(end) - pd.to_datetime(start)).dt.total_seconds()

    admission = read("admissions")
    labs = read("labevents")
    icu, results = read("icu"), read("lab")
    generated = pd.read_csv(cohort / "observations.csv")
    summaries = {}
    for name, item, codes in [("glucose", 50931, ["2339-0", "2345-7"]),
                              ("creatinine", 50912, ["38483-4", "2160-0"])]:
        summaries[name] = {
            "mimic": describe(labs[(labs.itemid == item) & (labs.valueuom == "mg/dL")].valuenum),
            "eicu": describe(results[(results.labname == name) &
                                     (results.labmeasurenamesystem == "mg/dL")].labresult),
            "synthea": describe(generated[generated.CODE.isin(codes) &
                                          (generated.UNITS == "mg/dL")].VALUE)}
    costs = pd.read_csv(directory / "cost.csv", dtype=str, encoding="latin1")
    hospital = costs[costs["Provider CCN"] == "220086"].iloc[0]  # Beth Israel Deaconess
    return {
        "mimic_days": describe(duration(admission.dischtime, admission.admittime) / 86400),
        "icu_hours": describe(icu.unitdischargeoffset / 60),
        "labs_mg_dl": summaries,
        "cms": {"beds": int(hospital["Number of Beds"]),
                "discharges": int(hospital["Total Discharges (V + XVIII + XIX + Unknown)"])}}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    cli.add_argument("cohort_csv", type=Path)
    cli.add_argument("--download", action="store_true")
    args = cli.parse_args()
    if args.download:
        download(args.directory)
    print(json.dumps(benchmarks(args.directory, args.cohort_csv), indent=2, allow_nan=False))
