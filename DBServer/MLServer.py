"""Educational disease classification from structured demo records."""
from dataclasses import dataclass
from math import isfinite

import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from download_data import DATA

KIDNEY = "age bp sg al su bgr bu sc sod pot hemo pcv wc rc rbc pc pcc ba htn dm cad appet pe ane"
HEART = "age sex chest_pain resting_bp cholesterol fasting_sugar_gt_120 resting_ecg"
LIVER = "age sex bilirubin_total bilirubin_direct alk_phos alt ast protein albumin ag_ratio"
DIABETES = ("age sex polyuria polydipsia weight_loss weakness polyphagia genital_thrush "
            "blurred_vision itching irritability delayed_healing paresis stiffness alopecia obesity")


@dataclass
class Disease:
    title: str
    frame: pd.DataFrame
    target: pd.Series
    categories: list


def datasets():
    raw = pd.read_csv(DATA / "kidney_disease.csv")
    categories = KIDNEY.split()[14:]
    for column in categories + ["classification"]:
        raw[column] = raw[column].str.strip()
    yield "ckd", Disease("Chronic kidney disease", raw[KIDNEY.split()],
                         raw.classification.map({"ckd": 1, "notckd": 0}), categories)

    heart = pd.read_csv(DATA / "heart.csv", header=None, na_values="?")
    basic = heart.iloc[:, :7].copy()
    basic.columns = HEART.split()
    basic["sex"] = basic.sex.map({0: "Female", 1: "Male"})
    yield "heart", Disease("Heart disease (Cleveland)", basic,
                           heart[13].map({0: 0, 1: 1, 2: 1, 3: 1, 4: 1}),
                           ["sex", "chest_pain", "fasting_sugar_gt_120", "resting_ecg"])

    liver = pd.read_csv(DATA / "liver.csv", names=LIVER.split() + ["selector"])
    yield "liver", Disease("Liver disease", liver[LIVER.split()],
                           liver.selector.map({1: 1, 2: 0}), ["sex"])

    symptoms = pd.read_csv(DATA / "diabetes.csv", header=0, names=DIABETES.split() + ["label"])
    yield "diabetes", Disease("Diabetes symptom questionnaire", symptoms[DIABETES.split()],
                              symptoms.label.map({"Positive": 1, "Negative": 0}),
                              DIABETES.split()[1:])


def pipeline(numeric, categorical, estimator):
    transform = ColumnTransformer([
        ("numeric", make_pipeline(SimpleImputer(strategy="median"), StandardScaler()), numeric),
        ("categorical", make_pipeline(SimpleImputer(strategy="most_frequent"),
                                      OneHotEncoder(handle_unknown="ignore")), categorical),
    ])
    return make_pipeline(transform, estimator)


class Model:
    def __init__(self, disease):
        if disease.target.isna().any():
            raise ValueError("Unknown target label")
        # Keep identical feature vectors out of both sides of the split.
        data = disease.frame.assign(target=disease.target).drop_duplicates()
        data = data.drop_duplicates(subset=list(disease.frame), keep=False)
        target = data.pop("target")
        self.features = list(data)
        self.categories = {key: set(data[key].dropna()) for key in disease.categories}
        self.numeric = [key for key in data if key not in self.categories]
        x, xt, y, yt = train_test_split(data, target, stratify=target, random_state=42,
                                         test_size=0.25)
        self.estimators = {}
        scores, matrices = {}, {}
        for name, classifier in {
            "Random forest": RandomForestClassifier(n_estimators=100, class_weight="balanced",
                                                     random_state=42),
            "Logistic regression": LogisticRegression(class_weight="balanced", max_iter=1000),
        }.items():
            estimator = pipeline(self.numeric, disease.categories, classifier).fit(x, y)
            self.estimators[name] = estimator
            predicted = estimator.predict(xt)
            scores[name] = round(float(balanced_accuracy_score(yt, predicted)), 3)
            matrices[name] = confusion_matrix(yt, predicted, labels=[0, 1]).tolist()
        self.info = dict(title=disease.title, features=self.features, held_out=len(yt),
                         records=len(data), metric="balanced accuracy", scores=scores,
                         confusion_matrices=matrices)

    def predict(self, record):
        invalid = []
        for key in self.features:
            value = record.get(key)
            if key in self.numeric:
                valid = type(value) in (int, float) and isfinite(value)
            else:
                valid = type(value) in (int, float, str) and value in self.categories[key]
            if not valid:
                invalid.append(key)
        if invalid:
            return {"missing_or_invalid": invalid, "predictions": {}}
        row = pd.DataFrame([record], columns=self.features)
        predictions = {name: "positive" if estimator.predict(row)[0] == 1 else "negative"
                       for name, estimator in self.estimators.items()}
        return {"missing_or_invalid": [], "predictions": predictions}


def train():
    return {key: Model(disease) for key, disease in datasets()}


if __name__ == "__main__":
    for task, model in train().items():
        print(task, model.info["records"], model.info["held_out"], model.info["scores"],
              model.info["confusion_matrices"])
