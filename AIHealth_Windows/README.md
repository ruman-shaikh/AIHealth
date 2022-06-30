# AIHealth for Windows

The original project explored how a patient could make sense of stored measurements and discuss an experimental result with a clinician. The desktop app uses Java Swing for a role-based view of profiles, patient lists, medical data and analysis.

## Start the client

1. Follow the [server setup](../README.md#run-locally). Keep the server running.
2. Use JDK 11 or 17 and Gradle 7. From this directory run `gradle run`. Gradle resolves Gson from Maven Central.
3. Choose Doctor or Patient and enter the corresponding [demo username](../README.md#run-locally) and the password selected during initialization.

The default endpoint is http://127.0.0.1:5000. Set the AIHEALTH_URL environment variable before launching to change it. Use HTTPS for any non-loopback endpoint. Use synthetic data only.

## Walkthrough

**Doctor.** Profile shows name, age, contact details, specialty and institute. Patient List loads the assigned profiles. Show List refreshes the table and the patient selector in Analysis Tools.

**Patient.** Profile shows the patient's details. Medical Data retrieves the structured fields. Open Available Analysis to compare models for that account. The patient selector contains only the current account.

**Analysis.** Choose a condition and select Compare models. Each model returns its own class. A positive label is the positive training class for that dataset. Disagreement is visible. If a required value is missing or invalid the app lists the affected fields and withholds both results. Validation results shows the sample counts and balanced accuracy for each holdout. These scores do not measure confidence in a particular patient's result.

Use Others to log out. If the server restarts or a session expires, close the portal and sign in again.

## How it works

[Main](src/main/java/AIHealth/Main.java) opens the role selector. Login creates a [HealthApi](src/main/java/AIHealth/HealthApi.java) session. [Requests](src/main/java/AIHealth/Requests.java) runs network operations on SwingWorker and updates the UI on the event thread. [DoctorPortal](src/main/java/AIHealth/DoctorPortal.java) and [PatientPortal](src/main/java/AIHealth/PatientPortal.java) share the [analysis panel](src/main/java/AIHealth/Analysis.java).

The 2021 version queried MySQL through JDBC and launched a local Python process with 23 measurements for a kidney disease random forest. Database access, feature selection and model execution now live behind Flask. The desktop needs no MySQL credentials, Python installation or model file. The code keeps the original Swing forms and replaces their analysis panels at runtime.
