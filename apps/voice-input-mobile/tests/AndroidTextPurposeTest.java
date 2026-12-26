import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import expo.modules.voicetext.VoiceTextNativeModuleKt;
import okhttp3.OkHttpClient;
import okhttp3.Response;

import javax.net.ssl.SSLContext;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.LinkedBlockingQueue;

// Run on a host JVM with the compiled voice-text-native module and its OkHttp runtime.
public class AndroidTextPurposeTest {
  private static final String HEADER = "X-Voice-Refinement-Purpose";
  private static final String FOCUSED = "focused-voice-refinement";
  private static final String AUTH = "Bearer synthetic-test-only";
  private static final byte[] BODY = """
      {"headers":{"X-Voice-Refinement-Purpose":"focused-voice-refinement","X-Caller-Header":"ignored"}}
      """.getBytes(StandardCharsets.UTF_8);

  public static void main(String[] args) throws Exception {
    var directory = Files.createTempDirectory("voice-text-purpose-");
    var store = directory.resolve("loopback.p12");
    try {
      var keytool = Path.of(System.getProperty("java.home"), "bin", "keytool").toString();
      var password = "loopback-test-only";
      var generate = new ProcessBuilder(keytool, "-genkeypair", "-alias", "loopback", "-keyalg", "EC",
          "-dname", "CN=127.0.0.1", "-ext", "SAN=ip:127.0.0.1", "-validity", "1",
          "-storetype", "PKCS12", "-keystore", store.toString(), "-storepass", password).inheritIO().start();
      if (generate.waitFor() != 0) throw new AssertionError("loopback certificate generation failed");
      for (var property : List.of("javax.net.ssl.keyStore", "javax.net.ssl.trustStore")) {
        System.setProperty(property, store.toString());
        System.setProperty(property + "Password", password);
      }
      checkPosts();
    } finally {
      Files.deleteIfExists(store);
      Files.deleteIfExists(directory);
    }
  }

  private static void checkPosts() throws Exception {
    var received = new LinkedBlockingQueue<List<String>>();
    var client = new OkHttpClient();
    var server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    try {
      server.setHttpsConfigurator(new HttpsConfigurator(SSLContext.getDefault()));
      server.createContext("/v1/chat/completions", exchange -> {
        try {
          var headers = exchange.getRequestHeaders();
          received.add(List.copyOf(headers.getOrDefault(HEADER, List.of())));
          boolean valid = "POST".equals(exchange.getRequestMethod()) && AUTH.equals(headers.getFirst("Authorization"))
              && "application/json".equals(headers.getFirst("Content-Type"))
              && headers.getFirst("X-Caller-Header") == null
              && Arrays.equals(BODY, exchange.getRequestBody().readAllBytes());
          exchange.sendResponseHeaders(valid ? 204 : 400, -1);
        } finally {
          exchange.close();
        }
      });
      server.start();
      var url = "https://127.0.0.1:" + server.getAddress().getPort() + "/v1/chat/completions";
      for (boolean focused : List.of(false, true, false)) {
        var request = VoiceTextNativeModuleKt.buildTextModelPost(url, AUTH, BODY, focused);
        try (Response response = client.newCall(request).execute()) {
          var expected = focused ? List.of(FOCUSED) : List.of();
          var actual = received.remove();
          if (response.code() != 204 || !expected.equals(actual)) {
            throw new AssertionError("HTTP " + response.code() + ", purpose expected " + expected + ", received " + actual);
          }
        }
      }
      System.out.println("Kotlin/OkHttp loopback HTTPS: settings [], automatic [" + FOCUSED + "], settings [] PASS");
    } finally {
      server.stop(0);
      client.connectionPool().evictAll();
      client.dispatcher().executorService().shutdown();
    }
  }
}
