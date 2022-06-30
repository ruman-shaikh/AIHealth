# AIHealth for Android

**No longer maintained as of June 2, 2021.** This branch preserves the original Java Android app at its [last source revision](https://github.com/ruman-shaikh/AIHealth/commit/9b4d506b9c8869c80b27a89ecdd7db19192d18dd). The Windows app and maintained server are on [master](https://github.com/ruman-shaikh/AIHealth/tree/master).

AIHealth explored how patients could see their own information and discuss a machine learning result with a clinician. Clinicians could browse their assigned patients from the same app.

## Screen flow

1. [MainActivity](AIHealth/app/src/main/java/org/scorp/aihealth/MainActivity.java) selects Doctor or Patient. Login asks for the host and account details.
2. A doctor sees a profile and opens the patient list. PatientList requests the assigned records and PatientAdapter presents each name and username in a RecyclerView. Selecting a row opens that patient's dashboard.
3. A patient goes directly to the dashboard showing name, age and contact information. The prediction screen requests the experimental chronic kidney disease classification and displays the response.

## How the original app worked

Android activities exchanged patient and doctor objects through intents. Volley handled asynchronous HTTP requests and JSON responses. Flask handled login and patient queries against MySQL. For the CKD demonstration, Python loaded the measurements, applied a random forest on the server and returned a label. The phone did no model training.

The archived app sends credentials in cleartext URLs, logs sensitive values and relies on the old API. The old prediction path also appears to reverse the training labels. Do not enter real credentials, use patient information or act on its output. The current server does not support these legacy endpoints.

## Inspect the project

Open [AIHealth](AIHealth/) as a Gradle project in Android Studio. The [module configuration](AIHealth/app/build.gradle) specifies API 24 minimum (Android 7.0), API 29 target and Build Tools 29.0.3. The original toolchain used Android Gradle Plugin 3.6.1, Gradle 5.6.4 and Volley 1.1.1. Use your own SDK path in local.properties. Older dependency repositories may be unavailable.

The [layouts](AIHealth/app/src/main/res/layout/) match the workflows above. The [historical backend](https://github.com/ruman-shaikh/AIHealth/tree/9b4d506b9c8869c80b27a89ecdd7db19192d18dd/DBServer) is linked for source inspection only.
