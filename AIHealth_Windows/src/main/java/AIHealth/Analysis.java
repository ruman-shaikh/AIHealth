package AIHealth;

import java.awt.*;
import javax.swing.*;

/** Both portals use the same server-side classifiers and eligibility checks. */
final class Analysis extends JPanel {
    private final JTextArea output = new JTextArea(13, 48);
    private final JComboBox<String> patients = new JComboBox<>();
    private final JButton run = new JButton("Compare models");

    Analysis(JFrame frame, HealthApi api) {
        super(new BorderLayout(8, 8));
        setBorder(BorderFactory.createEmptyBorder(12, 12, 12, 12));
        JComboBox<String> tasks = new JComboBox<>(new String[]{
            "Chronic kidney disease", "Heart disease", "Liver disease", "Diabetes symptoms"
        });
        String[] keys = {"ckd", "heart", "liver", "diabetes"};
        JButton catalog = new JButton("Validation results");
        JPanel controls = new JPanel(new GridLayout(2, 2, 8, 8));
        controls.add(patients);
        controls.add(tasks);
        controls.add(run);
        controls.add(catalog);
        add(controls, BorderLayout.NORTH);
        output.setEditable(false);
        output.setLineWrap(true);
        output.setWrapStyleWord(true);
        output.setText("Choose a demo record and a condition to compare two classifiers.");
        add(new JScrollPane(output), BorderLayout.CENTER);
        add(new JLabel("Synthetic records only. These results cannot diagnose disease."), BorderLayout.SOUTH);
        if ("patient".equals(api.profile.role)) patients.addItem(api.profile.username);
        run.setEnabled(patients.getItemCount() > 0);
        run.addActionListener(e -> {
            String patient = (String) patients.getSelectedItem();
            String task = keys[tasks.getSelectedIndex()];
            String title = patient + " / " + tasks.getSelectedItem();
            Requests.run(frame, run, () -> api.predict(task, patient),
                         result -> showText(title + "\n\n" + result));
        });
        catalog.addActionListener(e -> Requests.run(frame, catalog, api::catalog, this::showText));
    }

    void setPatients(java.util.List<HealthApi.Profile> choices) {
        patients.removeAllItems();
        for (HealthApi.Profile item : choices) patients.addItem(item.username);
        run.setEnabled(!choices.isEmpty());
        showText(choices.isEmpty() ? "No patients assigned." : "Choose a patient and condition.");
    }

    private void showText(String text) {
        output.setText(text);
        output.setCaretPosition(0);
    }
}
