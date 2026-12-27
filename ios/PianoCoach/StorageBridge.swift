import Foundation

/// File-backed storage for the web page. Everything lives in the app's Documents
/// folder, which the Files app shows under On My iPad › Piano Coach, so it is
/// easy to back up or copy off.
///
///   Documents/Takes/<id>.json   one file per take
///   Documents/Data/<key>.json   app data such as lesson progress
///   Documents/Exports/<name>    files the user exported (e.g. .mid)
final class StorageBridge {
    private let fm = FileManager.default
    private let takes: URL
    private let exports: URL
    private let dataDir: URL

    init() {
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
        takes = docs.appendingPathComponent("Takes", isDirectory: true)
        exports = docs.appendingPathComponent("Exports", isDirectory: true)
        dataDir = docs.appendingPathComponent("Data", isDirectory: true)
        try? fm.createDirectory(at: takes, withIntermediateDirectories: true)
        try? fm.createDirectory(at: dataDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: exports, withIntermediateDirectories: true)
    }

    /// All takes, as parsed JSON objects.
    func listTakes() throws -> [Any] {
        let files = try fm.contentsOfDirectory(at: takes, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
        return files.compactMap { url in
            guard let data = try? Data(contentsOf: url) else { return nil }
            return try? JSONSerialization.jsonObject(with: data)
        }
    }

    func putTake(_ take: [String: Any]) throws {
        guard let id = take["id"] as? String, let url = takeURL(id) else { throw StorageError.badId }
        let data = try JSONSerialization.data(withJSONObject: take)
        try data.write(to: url, options: .atomic)
    }

    func deleteTake(_ id: String) throws {
        guard let url = takeURL(id) else { throw StorageError.badId }
        if fm.fileExists(atPath: url.path) { try fm.removeItem(at: url) }
    }

    /// A saved JSON document, or nil if there is none yet.
    func getData(_ key: String) throws -> Any? {
        guard let url = fileURL(dataDir, key) else { throw StorageError.badId }
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try JSONSerialization.jsonObject(with: data)
    }

    func putData(_ key: String, _ value: Any) throws {
        guard let url = fileURL(dataDir, key) else { throw StorageError.badId }
        try JSONSerialization.data(withJSONObject: value).write(to: url, options: .atomic)
    }

    /// Save an exported file; returns the name it was saved under.
    func saveExport(name: String, base64: String) throws -> String {
        guard let data = Data(base64Encoded: base64) else { throw StorageError.badData }
        let safe = name.replacingOccurrences(of: "/", with: "-")
        try data.write(to: exports.appendingPathComponent(safe), options: .atomic)
        return safe
    }

    private func takeURL(_ id: String) -> URL? { fileURL(takes, id) }

    /// Only allow ids that are plain file names (the page uses UUIDs and simple keys).
    private func fileURL(_ dir: URL, _ id: String) -> URL? {
        let ok = !id.isEmpty && id.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" }
        return ok ? dir.appendingPathComponent("\(id).json") : nil
    }

    enum StorageError: LocalizedError {
        case badId, badData
        var errorDescription: String? {
            switch self {
            case .badId: return "Invalid id"
            case .badData: return "Invalid file data"
            }
        }
    }
}
