import CoreMIDI
import Foundation

/// A MIDI port as the web page sees it.
struct MIDIPortInfo {
    let id: String
    let name: String
    let manufacturer: String

    var dictionary: [String: String] { ["id": id, "name": name, "manufacturer": manufacturer] }
}

/// CoreMIDI access for the web page: lists ports, delivers incoming messages with
/// their exact CoreMIDI timestamps, and sends (optionally scheduled) messages.
///
/// Times crossing the bridge are "host milliseconds": mach_absolute_time converted
/// to ms. The page's Web MIDI shim maps them onto performance.now().
final class MIDIBridge {
    /// Called on the main queue with a port id and its messages, each `[hostMs, byte, byte, ...]`.
    var onReceive: ((String, [[Double]]) -> Void)?
    /// Called on the main queue when devices are plugged in or removed.
    var onPortsChanged: (() -> Void)?

    private var client = MIDIClientRef()
    private var inputPort = MIDIPortRef()
    private var outputPort = MIDIPortRef()
    private var connected: [MIDIEndpointRef: String] = [:] // source → port id
    private let lock = NSLock()

    private static let timebase: (numer: Double, denom: Double) = {
        var info = mach_timebase_info_data_t()
        mach_timebase_info(&info)
        return (Double(info.numer), Double(info.denom))
    }()

    static func hostMs(fromTicks ticks: UInt64) -> Double {
        Double(ticks) * timebase.numer / timebase.denom / 1_000_000
    }

    static func ticks(fromHostMs ms: Double) -> UInt64 {
        UInt64(max(0, ms) * 1_000_000 * timebase.denom / timebase.numer)
    }

    static func nowMs() -> Double { hostMs(fromTicks: mach_absolute_time()) }

    init() {
        MIDIClientCreateWithBlock("Piano Coach" as CFString, &client) { [weak self] notification in
            guard notification.pointee.messageID == .msgSetupChanged else { return }
            DispatchQueue.main.async {
                self?.connectSources()
                self?.onPortsChanged?()
            }
        }
        MIDIInputPortCreateWithProtocol(client, "Input" as CFString, ._1_0, &inputPort) { [weak self] list, refCon in
            self?.handle(list, source: MIDIEndpointRef(UInt(bitPattern: refCon)))
        }
        MIDIOutputPortCreate(client, "Output" as CFString, &outputPort)
        connectSources()
    }

    // MARK: Ports

    var inputs: [MIDIPortInfo] {
        (0..<MIDIGetNumberOfSources()).map { Self.info(MIDIGetSource($0), prefix: "in") }
    }

    var outputs: [MIDIPortInfo] {
        (0..<MIDIGetNumberOfDestinations()).map { Self.info(MIDIGetDestination($0), prefix: "out") }
    }

    private static func info(_ endpoint: MIDIEndpointRef, prefix: String) -> MIDIPortInfo {
        var uid: Int32 = 0
        MIDIObjectGetIntegerProperty(endpoint, kMIDIPropertyUniqueID, &uid)
        return MIDIPortInfo(
            id: "\(prefix)-\(uid)",
            name: stringProperty(endpoint, kMIDIPropertyDisplayName) ?? "MIDI device",
            manufacturer: stringProperty(endpoint, kMIDIPropertyManufacturer) ?? ""
        )
    }

    private static func stringProperty(_ obj: MIDIObjectRef, _ key: CFString) -> String? {
        var value: Unmanaged<CFString>?
        guard MIDIObjectGetStringProperty(obj, key, &value) == noErr, let v = value else { return nil }
        return v.takeRetainedValue() as String
    }

    /// Listen to every source. Cheap, and the page decides which one it uses.
    private func connectSources() {
        lock.lock()
        defer { lock.unlock() }
        let current = (0..<MIDIGetNumberOfSources()).map { MIDIGetSource($0) }
        for (source, _) in connected where !current.contains(source) {
            MIDIPortDisconnectSource(inputPort, source)
            connected[source] = nil
        }
        for source in current where connected[source] == nil {
            connected[source] = Self.info(source, prefix: "in").id
            MIDIPortConnectSource(inputPort, source, UnsafeMutableRawPointer(bitPattern: UInt(source)))
        }
    }

    // MARK: Receiving

    /// Universal MIDI Packet words per message type (top 4 bits of the first word).
    private static let wordsForType = [1, 1, 1, 2, 2, 4, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4]

    private func handle(_ list: UnsafePointer<MIDIEventList>, source: MIDIEndpointRef) {
        lock.lock()
        let portId = connected[source]
        lock.unlock()
        guard let portId else { return }

        var messages: [[Double]] = []
        for packet in list.unsafeSequence() {
            let ts = packet.pointee.timeStamp
            let ms = ts == 0 ? Self.nowMs() : Self.hostMs(fromTicks: ts)
            let words = Self.words(of: packet)
            var i = 0
            while i < words.count {
                let w = words[i]
                let type = Int(w >> 28)
                if let bytes = Self.midi1Bytes(w, type: type) {
                    messages.append([ms] + bytes.map(Double.init))
                }
                i += Self.wordsForType[type]
            }
        }
        guard !messages.isEmpty else { return }
        DispatchQueue.main.async { [weak self] in self?.onReceive?(portId, messages) }
    }

    private static func words(of packet: UnsafePointer<MIDIEventPacket>) -> [UInt32] {
        let count = Int(packet.pointee.wordCount)
        let offset = MemoryLayout<MIDIEventPacket>.offset(of: \.words)!
        let base = UnsafeRawPointer(packet).advanced(by: offset).assumingMemoryBound(to: UInt32.self)
        return Array(UnsafeBufferPointer(start: base, count: count))
    }

    /// MIDI 1.0 bytes for a UMP word: system messages (type 1) and channel voice (type 2).
    private static func midi1Bytes(_ w: UInt32, type: Int) -> [UInt8]? {
        let status = UInt8((w >> 16) & 0xFF)
        let d1 = UInt8((w >> 8) & 0x7F)
        let d2 = UInt8(w & 0x7F)
        switch type {
        case 0x1:
            switch status {
            case 0xF1, 0xF3: return [status, d1]
            case 0xF2: return [status, d1, d2]
            default: return [status]
            }
        case 0x2:
            switch status & 0xF0 {
            case 0xC0, 0xD0: return [status, d1]
            default: return [status, d1, d2]
            }
        default:
            return nil // sysex and MIDI 2.0 messages aren't used
        }
    }

    // MARK: Sending

    /// Send MIDI 1.0 bytes to an output. `atHostMs` schedules delivery; 0 means now.
    func send(portId: String, bytes: [UInt8], atHostMs: Double) {
        guard let index = outputs.firstIndex(where: { $0.id == portId }) else { return }
        let destination = MIDIGetDestination(index)
        var words: [UInt32] = []
        var i = 0
        while i < bytes.count {
            let status = bytes[i]
            guard status >= 0x80 else { i += 1; continue } // skip stray data bytes
            let length: Int
            switch status {
            case 0xC0...0xDF, 0xF1, 0xF3: length = 2
            case 0xF0, 0xF4...0xFF: length = 1 // sysex unsupported; real-time is 1 byte
            case 0xF2: length = 3
            default: length = 3
            }
            let d1 = i + 1 < bytes.count && length > 1 ? UInt32(bytes[i + 1]) : 0
            let d2 = i + 2 < bytes.count && length > 2 ? UInt32(bytes[i + 2]) : 0
            let type: UInt32 = status >= 0xF0 ? 0x1 : 0x2
            if status != 0xF0 { words.append(type << 28 | UInt32(status) << 16 | d1 << 8 | d2) }
            i += length
        }
        guard !words.isEmpty else { return }
        if words.count > 60 { words = Array(words.prefix(60)) }

        let time: MIDITimeStamp = atHostMs > 0 ? Self.ticks(fromHostMs: atHostMs) : 0
        var list = MIDIEventList()
        withUnsafeMutablePointer(to: &list) { listPtr in
            var packet = MIDIEventListInit(listPtr, ._1_0)
            for word in words {
                var w = word
                // A MIDIEventList holds 64 words; the page sends one or two messages at a time.
                packet = MIDIEventListAdd(listPtr, MemoryLayout<MIDIEventList>.size, packet, time, 1, &w)
            }
            MIDISendEventList(outputPort, destination, listPtr)
        }
    }
}
