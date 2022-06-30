package AIHealth;

import com.google.gson.Gson;
import com.google.gson.JsonParseException;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Blocking calls. Requests.java runs these off the Swing event thread. */
public final class HealthApi {
    private static final Gson JSON = new Gson();
    private final String base;
    private final String token;
    public final Profile profile;

    public static final class Profile {
        public String username, role, fname, lname, ph_no, address, specialization, institute_name;
        public int age;
        public String name() { return fname + " " + lname; }
    }

    private static final class Reply {
        String token;
        Profile profile;
        List<Profile> patients;
        Map<String, String> values, predictions;
        List<String> missing_or_invalid;
        Map<String, Task> tasks;
    }

    private static final class Task {
        String title, metric;
        int held_out;
        Map<String, Double> scores;
    }

    private HealthApi(String base, Reply reply) {
        this.base = base;
        token = reply.token;
        profile = reply.profile;
    }

    public static HealthApi login(String base, String role, String username, String password)
            throws IOException {
        base = base.trim().replaceAll("/+$", "");
        URL server = URI.create(base).toURL();
        if (server.getUserInfo() != null || server.getQuery() != null || server.getRef() != null ||
            (!"https".equals(server.getProtocol()) && !("http".equals(server.getProtocol()) &&
              Arrays.asList("localhost", "127.0.0.1").contains(server.getHost())))) {
            throw new IOException("Use HTTPS or the local demo server.");
        }
        Map<String,String> body = new HashMap<>();
        body.put("username", username);
        body.put("role", role);
        body.put("password", password);
        Reply reply = request(base + "/api/login", null, body);
        if (reply.token == null || reply.profile == null) throw new IOException("Invalid login response.");
        return new HealthApi(base, reply);
    }

    private static Reply request(String url, String token, Map<String,String> body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) URI.create(url).toURL().openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(5000);
            c.setReadTimeout(10000);
            if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(JSON.toJson(body).getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = c.getResponseCode();
            if (status == 401) throw new IOException("Please check your login or sign in again.");
            if (status != 200) throw new IOException("Request failed (HTTP " + status + ").");
            try (Reader reader = new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8)) {
                Reply result = JSON.fromJson(reader, Reply.class);
                if (result == null) throw new IOException("Empty response.");
                return result;
            } catch (JsonParseException invalid) {
                throw new IOException("Unexpected response format.");
            }
        } finally {
            c.disconnect();
        }
    }

    public void logout() throws IOException {
        request(base + "/api/logout", token, Collections.emptyMap());
    }

    public List<Profile> patients() throws IOException {
        return request(base + "/api/patients", token, null).patients;
    }

    private static String lines(Map<String,?> data) {
        StringBuilder result = new StringBuilder();
        for (Map.Entry<String,?> entry : data.entrySet())
            result.append(entry.getKey()).append(": ").append(entry.getValue()).append("\n");
        return result.toString();
    }

    public String measurements(String username) throws IOException {
        return lines(request(base + "/api/measurements", token,
                             Collections.singletonMap("username", username)).values);
    }

    public String predict(String task, String username) throws IOException {
        Reply reply = request(base + "/api/predictions/" + task, token,
                              Collections.singletonMap("username", username));
        if (!reply.missing_or_invalid.isEmpty())
            return "Cannot score this record. Missing or invalid fields:\n" +
                   String.join(", ", reply.missing_or_invalid);
        return lines(reply.predictions);
    }

    public String catalog() throws IOException {
        StringBuilder text = new StringBuilder("Experimental models. Single holdout split.\n");
        for (Task task : request(base + "/api/models", token, null).tasks.values()) {
            text.append("\n").append(task.title).append("\n").append(task.metric)
                .append(" (n = ").append(task.held_out).append(")\n").append(lines(task.scores));
        }
        return text.toString();
    }
}
