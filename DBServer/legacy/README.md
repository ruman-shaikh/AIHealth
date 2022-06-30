# Original experiments

The 2021 notebook, model artifact, SQL notes and standalone image client are retained for reference. The active server does not call them. The raw kidney CSV moved to [data](../data/).

The notebook encoded CKD as zero. Some original scripts interpreted one as CKD. Do not use those predictions, run the old clients against a live service, or load the serialized model. The current server fits a fresh pipeline with explicit class labels.
