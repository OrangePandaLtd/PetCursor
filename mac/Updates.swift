import Foundation

struct ReleaseManifest: Decodable {
    let version: String
    let url: URL

    static func read(_ data: Data) throws -> Self {
        guard data.count <= 64 * 1024,
              let release = try? JSONDecoder().decode(Self.self, from: data),
              components(of: release.version) != nil, isHTTPS(release.url) else {
            throw UpdateError.invalidManifest
        }
        return release
    }

    func isNewer(than installed: String) -> Bool {
        guard let latest = Self.components(of: version), let current = Self.components(of: installed) else { return false }
        return current.lexicographicallyPrecedes(latest)
    }

    private static func components(of version: String) -> [Int]? {
        let fields = version.split(separator: ".", omittingEmptySubsequences: false)
        let numbers = fields.compactMap { Int($0) }
        guard (1...3).contains(fields.count), fields.count == numbers.count,
              fields.allSatisfy({ !$0.isEmpty && $0.utf8.allSatisfy { (48...57).contains($0) } }) else { return nil }
        return numbers + Array(repeating: 0, count: 3 - numbers.count)
    }

    static func isHTTPS(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.isEmpty == false && url.user == nil && url.password == nil
    }
}

private enum UpdateError: LocalizedError {
    case invalidManifest, invalidResponse

    var errorDescription: String? {
        switch self {
        case .invalidManifest: "Манифест должен содержать версию и HTTPS-ссылку в полях version и url."
        case .invalidResponse: "Сервер не вернул манифест по HTTPS."
        }
    }
}

final class UpdateCheck: NSObject, URLSessionTaskDelegate {
    func localManifest(at url: URL) throws -> ReleaseManifest {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        return try ReleaseManifest.read(handle.read(upToCount: 64 * 1024 + 1) ?? Data())
    }

    func fetch(_ url: URL, completion: @escaping (Result<ReleaseManifest, Error>) -> Void) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = 10
        configuration.timeoutIntervalForResource = 20
        let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
        let task = session.dataTask(with: url) { data, response, error in
            let result = Result { () throws -> ReleaseManifest in
                if let error { throw error }
                guard let response = response as? HTTPURLResponse, (200...299).contains(response.statusCode),
                      let url = response.url, ReleaseManifest.isHTTPS(url), let data else { throw UpdateError.invalidResponse }
                return try ReleaseManifest.read(data)
            }
            DispatchQueue.main.async { completion(result) }
        }
        task.resume()
        session.finishTasksAndInvalidate()
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(request.url.map(ReleaseManifest.isHTTPS) == true ? request : nil)
    }
}
