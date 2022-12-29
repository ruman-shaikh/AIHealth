# AIHealth for Windows

This branch preserves the Java Swing desktop client and its matching Flask server. The [web application](https://github.com/ruman-shaikh/AIHealth/tree/master) is maintained on master.

A Windows desktop and Python server for exploring structured health records with machine learning. A doctor can review assigned patients. A patient can see their own measurements. Both can compare two classifiers for each of four conditions.

The example accounts are synthetic. The models classify patterns in historical datasets and have no clinical validation. Never use this demo with real patient data or for care decisions.

| Component | Purpose |
| --- | --- |
| [Windows app](AIHealth_Windows/README.md) | Java Swing login, profiles, patient list, measurements and analysis |
| [Server](DBServer/hello_name.py) | Flask JSON API, session checks and access to the local SQLite demo |
| [Model guide](DBServer/DATA.md) | Kidney, heart, liver and diabetes features, data sources and evaluation |
| [Android archive](https://github.com/ruman-shaikh/AIHealth/tree/android-app) | Historical Android app, last maintained June 2, 2021 |

## Run locally

Use Python 3.10+ in a virtual environment. From the repository root, install the dependencies, download the public training datasets and initialize the demo once.

```sh
python -m venv .venv
# On Windows PowerShell use .venv\Scripts\Activate.ps1
# On Linux or macOS use source .venv/bin/activate
python -m pip install -r DBServer/requirements.txt
python DBServer/download_data.py
python DBServer/hello_name.py --init
python DBServer/hello_name.py
```

Choose a disposable demo password at the prompt. Start the [desktop client](AIHealth_Windows/README.md) in another terminal. The server trains eight classifiers on startup and listens at http://127.0.0.1:5000. Subsequent runs need only the last command. This creates a new SQLite database and leaves older MySQL installations untouched.

| Account | Role | Try this |
| --- | --- | --- |
| doctor | Doctor | Open Patient List and compare models for the assigned patient. |
| patient | Patient | View the complete example record and run all four tasks. |
| other | Patient | Open analysis to see which inputs are missing. This account is outside the doctor's assignment. |

## Verify

```sh
python -m unittest discover -s DBServer -v
python DBServer/MLServer.py
```

The test suite uses a temporary database. The second command reports balanced accuracy and confusion matrices for a fixed holdout. Training datasets are separate from the app's synthetic records.

## Server contract

Send JSON to POST requests. After login send the returned token in the Authorization header as a Bearer token. Sessions expire after 30 minutes or a server restart.

| Method and path | Request or result |
| --- | --- |
| POST /api/login | Supply username, password and role (doctor or patient). Returns token and profile. |
| GET /api/patients | Returns the doctor's assigned patient profiles. |
| POST /api/measurements | Supply username. Returns authorized structured values. |
| GET /api/models | Lists features, holdout counts, scores and confusion matrices. |
| POST /api/predictions/{task} | Supply username. Choose ckd, heart, liver or diabetes. Returns predictions or missing fields. |
| POST /api/logout | Revokes the current token. |

The development server is for one local process. There is no live EHR connection. See [legacy notes](DBServer/legacy/README.md) for the original research files.
