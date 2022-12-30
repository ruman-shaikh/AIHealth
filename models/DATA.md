# Disease classification examples

Each task uses a separate training population. The service selects named inputs from a synthetic record. A missing, non-finite or unknown category prevents that task from returning a result. The demo assumes that field names, units and category codes already match the source dataset. It does not validate clinical ranges or convert units.

| Key | Inputs | Positive class |
| --- | --- | --- |
| ckd | 24 measurements and history fields including creatinine, hemoglobin, BP, urine findings, diabetes and hypertension | Explicit raw label ckd. The old numeric encoding is discarded. |
| heart | Age, sex, chest pain category, resting BP, cholesterol, elevated fasting sugar indicator and resting ECG | Cleveland target 1 to 4 versus 0. Angiography vessel count and other downstream tests are excluded. |
| liver | Age, sex, bilirubin, alkaline phosphatase, ALT, AST, protein, albumin and albumin/globulin ratio | ILPD selector 1 versus 2. |
| diabetes | Age, sex and 14 questionnaire responses including thirst, frequent urination and weight loss | Questionnaire class Positive versus Negative. This requires symptom information beyond a routine lab panel. |

These are cross-sectional classification exercises. None establishes a patient's probability of developing disease in a future time window.

## Data and attribution

- [Chronic Kidney Disease](https://archive.ics.uci.edu/dataset/336/chronic+kidney+disease), L. Rubini, P. Soundarapandian and P. Eswaran. The project retains its existing kidney CSV. The loader trims whitespace and ignores the record ID.
- [Heart Disease](https://doi.org/10.24432/C52P4X), Andras Janosi, William Steinbrunn, Matthias Pfisterer and Robert Detrano. Uses the processed Cleveland file.
- [ILPD](https://doi.org/10.24432/C5D02C), Bendi Ramana and N. Venkateswarlu. Uses the Indian Liver Patient Dataset.
- [Early Stage Diabetes Risk Prediction](https://doi.org/10.24432/C5VG8H), UCI Machine Learning Repository. Questionnaire records from Sylhet Diabetes Hospital, Bangladesh.

UCI publishes these datasets under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [downloader](download_data.py) retrieves the three additional files and checks each against a known digest. Keep downloaded data local. Exact feature names are in [MLServer.py](MLServer.py) and GET /api/models.

## Reading the results

We remove exact duplicates, then exclude identical input rows with conflicting labels. For example, 520 diabetes questionnaire rows become 251 unique examples. A fixed stratified split reserves 25% of each cleaned dataset. Numeric imputation and scaling, categorical imputation and one-hot encoding are fit on the training fold only. Random forest and logistic regression use class weighting.

Balanced accuracy averages sensitivity and specificity. Confusion matrices use actual labels as rows and predicted labels as columns, negative first. The first row contains true negatives and false positives. The second contains false negatives and true positives. Re-run the evaluation after dependency changes.

Small, selected cohorts and missing patient identifiers limit interpretation. A unique row is not necessarily a unique person. A high score on one random split does not establish generalization. There is no external validation, calibration, bias assessment or clinical safety evaluation.
