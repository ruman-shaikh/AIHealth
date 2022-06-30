package AIHealth;

import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.function.Consumer;
import javax.swing.*;

/** Perform network I/O off the Swing event thread. */
final class Requests {
    static <T> void run(JFrame frame, JButton trigger, Callable<T> task, Consumer<T> success) {
        trigger.setEnabled(false);
        new SwingWorker<T, Void>() {
            protected T doInBackground() throws Exception { return task.call(); }
            protected void done() {
                trigger.setEnabled(true);
                if (!frame.isShowing()) return;
                try {
                    success.accept(get());
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                } catch (ExecutionException error) {
                    JOptionPane.showMessageDialog(frame, error.getCause().getMessage(),
                            "AIHealth server", JOptionPane.WARNING_MESSAGE);
                }
            }
        }.execute();
    }

    static void logout(JFrame frame, JButton trigger, HealthApi api) {
        run(frame, trigger, () -> {
            api.logout();
            return true;
        }, ignored -> {
            frame.dispose();
            new InitialFrame().setVisible(true);
        });
    }
}
