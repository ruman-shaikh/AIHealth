"""Build aggregate benchmarks. Never export source identifiers or patient rows."""
import argparse
import gzip
import json
from pathlib import Path
from urllib.request import urlopen
from shutil import copyfileobj

import pandas as pd

HERE = Path(__file__).parent
SOURCES = json.loads((HERE / "sources.json").read_text())


def download(directory):
    directory.mkdir(parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        target = directory / name
        if not target.exists():
            print("Fetching", name)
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

    def facility(name, key="Facility ID"):
        data = pd.read_csv(directory / (name + ".csv"), dtype=str, encoding="latin1")
        return data[data[key] == "220086"]

    def duration(end, start):
        return (pd.to_datetime(end) - pd.to_datetime(start)).dt.total_seconds()

    admission = read("admissions")
    labs = read("labevents")
    lag = duration(labs.storetime, labs.charttime) / 60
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
    mapping = {}
    for name in SOURCES:
        if not name.endswith("ndjson.gz"):
            continue
        key = name.split(".")[0]
        kind = "Encounter" if key.startswith("Encounter") else key.replace("Labevents", "")
        count = 0
        with gzip.open(directory / name) as f:
            for line in f:
                record = json.loads(line)
                if record["resourceType"] != kind or (kind != "Patient" and "subject" not in record):
                    raise ValueError("Unexpected FHIR structure in " + key)
                count += 1
        mapping[key] = count
    counts = {}
    for name in SOURCES:
        if name.endswith(".gz") and "ndjson" not in name:
            counts[name[:-3]] = sum(len(rows) for rows in
                                    pd.read_csv(directory / name, chunksize=50000, usecols=[0]))
    claims = pd.read_csv(directory / "syn.zip", dtype=str)
    costs = facility("cost", "Provider CCN").iloc[0]
    drg = facility("drg", "Rndrng_Prvdr_CCN")
    ed = facility("edinfo")
    hrrp = facility("readmissions")
    return {
        "source_rows": counts, "mimic_fhir": mapping,
        "mimic_days": describe(duration(admission.dischtime, admission.admittime) / 86400),
        "chart_to_store_minutes": describe(lag[lag >= 0]),
        "icu_hours": describe(icu.unitdischargeoffset / 60),
        "icu_facilities": int(icu.hospitalid.nunique()),
        "labs_mg_dl": summaries,
        "synpuf": {"segments": len(claims), "claims": int(claims.CLM_ID.nunique()),
                   "beneficiaries": int(claims.DESYNPUF_ID.nunique())},
        "cms": {
            "facility": facility("hospital").iloc[0]["Facility Name"],
            "beds": int(costs["Number of Beds"]),
            "discharges": int(costs["Total Discharges (V + XVIII + XIX + Unknown)"]),
            "medicare_discharges": int(facility("medicare", "Rndrng_Prvdr_CCN").iloc[0].Tot_Dschrgs),
            "drgs": drg.sort_values("Tot_Dschrgs", key=pd.to_numeric, ascending=False)
                       .head(5)[["DRG_Cd", "DRG_Desc", "Tot_Dschrgs"]].to_dict("records"),
            "op18b_minutes": int(ed[ed["Measure ID"] == "OP_18b"].iloc[0].Score),
            "readmission_ratios": dict(zip(hrrp["Measure Name"], hrrp["Excess Readmission Ratio"]))}}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("directory", type=Path)
    cli.add_argument("cohort_csv", type=Path)
    cli.add_argument("--download", action="store_true")
    args = cli.parse_args()
    if args.download:
        download(args.directory)
    print(json.dumps(benchmarks(args.directory, args.cohort_csv), indent=2, allow_nan=False))
