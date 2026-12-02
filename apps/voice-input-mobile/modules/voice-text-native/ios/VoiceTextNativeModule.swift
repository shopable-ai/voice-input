import ExpoModulesCore
import Foundation
import Security

private enum VaultFailure: Error { case unavailable }
private struct StoredRecord: Codable {
  let descriptor: String
  let secret: String
}

// One non-synchronizing, device-only Keychain item; never UserDefaults/SQLite.
private final class TextVault {
  private let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "com.shopable.voiceinput.text-trial.v1",
    kSecAttrAccount as String: "active",
    kSecAttrSynchronizable as String: false
  ]
  func read() throws -> StoredRecord? {
    var q = query
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let code = SecItemCopyMatching(q as CFDictionary, &result)
    if code == errSecItemNotFound { return nil }
    guard code == errSecSuccess, let data = result as? Data, data.count <= 32768 else { throw VaultFailure.unavailable }
    return try JSONDecoder().decode(StoredRecord.self, from: data)
  }
  func save(_ record: StoredRecord) throws {
    let data = try JSONEncoder().encode(record)
    let changes: [String: Any] = [
      kSecValueData as String: data,
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    ]
    var code = SecItemUpdate(query as CFDictionary, changes as CFDictionary)
    if code == errSecItemNotFound {
      let attrs = query.merging(changes) { _, new in new }
      code = SecItemAdd(attrs as CFDictionary, nil)
    }
    guard code == errSecSuccess else { throw VaultFailure.unavailable }
  }
  func remove() throws {
    let code = SecItemDelete(query as CFDictionary)
    guard code == errSecSuccess || code == errSecItemNotFound else { throw VaultFailure.unavailable }
  }
}
private func service(_ descriptor: String) throws -> [String: Any] {
  guard descriptor.utf8.count <= 8192,
    let d = try JSONSerialization.jsonObject(with: Data(descriptor.utf8)) as? [String: Any],
    ["id","revision","credentialRevision","evidenceRef","dataPolicy"].allSatisfy({ (d[$0] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false }),
    let s = d["service"] as? [String: Any],
    let endpoint = s["endpoint"] as? String, let u = URLComponents(string: endpoint),
    u.scheme == "https", let host = u.host, !host.isEmpty, u.user == nil, u.password == nil, u.query == nil, u.fragment == nil,
    ["/chat/completions","/v1/chat/completions"].contains(u.percentEncodedPath),
    u.port == nil || (1...65535).contains(u.port!),
    s["contractId"] as? String == "chat-completions-json-edits-v1",
    let model = s["modelId"] as? String, !model.isEmpty,
    let location = s["location"] as? String, ["local","company"].contains(location),
    let auth = s["auth"] as? String, ["none","bearer"].contains(auth), location != "company" || auth == "bearer"
  else { throw VaultFailure.unavailable }
  return s
}
private func validSecret(_ s: [String: Any], _ secret: String) -> Bool {
  if s["auth"] as? String == "none" { return secret.isEmpty }
  return (1...4096).contains(secret.utf8.count) && secret.utf8.allSatisfy { (33...126).contains($0) }
}

// One ephemeral streamed upload. Only the first body stream is provided;
// redirects, authentication follow-ups and replacement body streams are refused.
private final class OneShot: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let lock = NSLock()
  private let promise: Promise
  private let onFinish: () -> Void
  private let request: URLRequest
  private var upload: Data?
  private let maxBytes: Int
  private let timeout: TimeInterval
  private var session: URLSession?
  private var task: URLSessionUploadTask?
  private var finished = false
  // Delegate queue is serial; these fields are only touched by its callbacks.
  private var response: HTTPURLResponse?
  private var data = Data()

  init(request: URLRequest, upload: Data, maxBytes: Int, timeout: TimeInterval, promise: Promise, onFinish: @escaping () -> Void) {
    self.request = request; self.upload = upload; self.maxBytes = maxBytes; self.timeout = timeout; self.promise = promise; self.onFinish = onFinish
  }
  func start() {
    lock.lock(); defer { lock.unlock() }
    if finished { return }
    let c = URLSessionConfiguration.ephemeral
    c.urlCache = nil; c.urlCredentialStorage = nil; c.httpCookieStorage = nil; c.httpShouldSetCookies = false
    c.requestCachePolicy = .reloadIgnoringLocalCacheData
    c.waitsForConnectivity = false
    c.timeoutIntervalForRequest = timeout; c.timeoutIntervalForResource = timeout
    let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
    let s = URLSession(configuration: c, delegate: self, delegateQueue: queue)
    session = s
    let t = s.uploadTask(withStreamedRequest: request)
    task = t; t.resume()
  }
  func finish(_ value: [String: Any]) {
    lock.lock()
    if finished { lock.unlock(); return }
    finished = true; upload = nil
    let s = session; session = nil; let t = task; task = nil
    lock.unlock()
    t?.cancel(); s?.invalidateAndCancel()
    onFinish()
    promise.resolve(value)
  }
  func cancel() { finish(["error":"cancelled"]) }
  func urlSession(_ session: URLSession, task: URLSessionTask, needNewBodyStream completionHandler: @escaping (InputStream?) -> Void) {
    lock.lock()
    let body = finished ? nil : upload
    upload = nil
    lock.unlock()
    if let body = body { completionHandler(InputStream(data: body)) }
    else { completionHandler(nil); finish(["error":"network-failed"]) }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil); finish(["error":"redirect-rejected"])
  }
  func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
      completionHandler(.performDefaultHandling, nil)
    } else { completionHandler(.cancelAuthenticationChallenge, nil) }
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge, completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
    if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
      completionHandler(.performDefaultHandling, nil)
    } else { completionHandler(.cancelAuthenticationChallenge, nil); finish(["error":"auth-rejected"]) }
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard let http = response as? HTTPURLResponse else { completionHandler(.cancel); finish(["error":"response-schema"]); return }
    let type = http.value(forHTTPHeaderField: "Content-Type") ?? ""
    if http.statusCode != 200 {
      completionHandler(.cancel); finish(["status":http.statusCode,"contentType":type,"body":""]); return
    }
    if let encoding = http.value(forHTTPHeaderField: "Content-Encoding"), encoding.lowercased() != "identity" {
      completionHandler(.cancel); finish(["error":"response-type"]); return
    }
    if response.expectedContentLength > Int64(maxBytes) {
      completionHandler(.cancel); finish(["error":"response-limit"]); return
    }
    self.response = http; completionHandler(.allow)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive bytes: Data) {
    if bytes.count > maxBytes - data.count { finish(["error":"response-limit"]); return }
    data.append(bytes)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if let e = error as? URLError {
      let code: String
      switch e.code {
      case .timedOut: code = "timeout"
      case .cancelled: code = "cancelled"
      case .secureConnectionFailed, .serverCertificateHasBadDate, .serverCertificateUntrusted, .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .clientCertificateRejected, .clientCertificateRequired: code = "network-tls"
      default: code = "network-failed"
      }
      finish(["error":code]); return
    }
    guard error == nil, let r = response, let body = String(data: data, encoding: .utf8) else { finish(["error":"response-json"]); return }
    finish(["status":r.statusCode,"contentType":r.value(forHTTPHeaderField: "Content-Type") ?? "","body":body])
  }
}

public final class VoiceTextNativeModule: Module {
  private let lock = NSLock()
  private let vault = TextVault()
  private var pending: String?
  private var worker: OneShot?
  private func detach(_ id: String? = nil) -> OneShot? {
    lock.lock(); defer { lock.unlock() }
    if let id = id, pending != id { return nil }
    pending = nil; let old = worker; worker = nil; return old
  }
  private func access<T>(_ f: () throws -> T) throws -> T {
    lock.lock(); defer { lock.unlock() }
    do { return try f() } catch { throw VaultFailure.unavailable }
  }
  public func definition() -> ModuleDefinition {
    Name("VoiceTextNative")
    AsyncFunction("load") { () throws -> String? in
      try self.access { try self.vault.read()?.descriptor }
    }
    AsyncFunction("save") { (descriptor: String, secret: String) in
      self.detach()?.cancel()
      try self.access {
        guard validSecret(try service(descriptor), secret) else { throw VaultFailure.unavailable }
        try self.vault.save(StoredRecord(descriptor: descriptor, secret: secret))
      }
    }
    AsyncFunction("remove") {
      self.detach()?.cancel()
      try self.access { try self.vault.remove() }
    }
    AsyncFunction("read") { (binding: String) throws -> String in
      try self.access {
        guard let r = try self.vault.read(), r.descriptor == binding else { throw VaultFailure.unavailable }
        return r.secret
      }
    }
    Function("reserve") { (id: String) -> Bool in
      self.lock.lock(); defer { self.lock.unlock() }
      guard self.pending == nil, !id.isEmpty, id.count <= 100 else { return false }
      self.pending = id; return true
    }
    Function("cancel") { (id: String) in self.detach(id)?.cancel() }
    AsyncFunction("request") { (id: String, binding: String, endpoint: String, authorization: String, body: String, timeoutMs: Int, maxBytes: Int, promise: Promise) in
      let bytes = Data(body.utf8)
      guard bytes.count <= 256 * 1024, (1...131072).contains(maxBytes), (100...10000).contains(timeoutMs) else {
        self.detach(id)?.cancel(); promise.resolve(["error":"request-limit"]); return
      }
      self.lock.lock()
      guard self.pending == id, self.worker == nil else {
        self.lock.unlock(); promise.resolve(["error":"cancelled"]); return
      }
      do {
        guard let record = try self.vault.read(), record.descriptor == binding else { throw VaultFailure.unavailable }
        let s = try service(binding)
        let expected = s["auth"] as? String == "bearer" ? "Bearer " + record.secret : ""
        guard s["endpoint"] as? String == endpoint, expected == authorization, validSecret(s, record.secret), let url = URL(string: endpoint) else { throw VaultFailure.unavailable }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: Double(timeoutMs)/1000)
        req.httpMethod = "POST"; req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        req.setValue(String(bytes.count), forHTTPHeaderField: "Content-Length")
        if !authorization.isEmpty { req.setValue(authorization, forHTTPHeaderField: "Authorization") }
        let w = OneShot(request: req, upload: bytes, maxBytes: maxBytes, timeout: Double(timeoutMs)/1000, promise: promise) { [weak self] in _ = self?.detach(id) }
        self.worker = w; self.lock.unlock(); w.start()
      } catch {
        self.pending = nil; self.lock.unlock(); promise.resolve(["error":"credential-unavailable"])
      }
    }
    OnDestroy { self.detach()?.cancel() }
  }
}
