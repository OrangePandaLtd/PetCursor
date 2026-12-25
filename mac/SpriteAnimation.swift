import Foundation

enum PetSound: String, CaseIterable {
    case meow, purr, tap, tapRight, tapBoth, fall, roll, sleep

    var category: SoundCategory {
        switch self {
        case .meow: .voice
        case .tap, .tapRight, .tapBoth: .clicks
        case .roll: .movement
        case .purr, .fall: .shake
        case .sleep: .sleep
        }
    }
}

enum SpritePose: String {
    case run, walk, idle, tap, sleep, drag, roll, sit, stretch, meow, purr
    case bothPaws, lieDown, wake, spinFall, rightPaw, loading

    func row(direction: Int) -> Int {
        switch self {
        case .run: direction
        case .walk: 23 + direction
        case .idle: 8
        case .tap: 9
        case .sleep: 10
        case .drag: 11
        case .roll: 12
        case .sit: 13
        case .stretch: 14
        case .meow: 15
        case .purr: 16
        case .bothPaws: 17
        case .lieDown: 18
        case .wake: 19
        case .spinFall: 20
        case .rightPaw: 21
        case .loading: 22
        }
    }

    var framesPerSecond: Double {
        switch self {
        case .run: 15
        case .walk: 11
        case .tap, .roll, .wake, .spinFall, .rightPaw, .bothPaws: 20
        case .lieDown, .stretch, .meow, .purr: 8
        case .drag, .loading: 12
        case .idle, .sit: 6
        case .sleep: 3
        }
    }

    var loops: Bool {
        switch self {
        case .run, .walk, .idle, .sleep, .drag, .loading: true
        default: false
        }
    }

    var sound: PetSound? {
        switch self {
        case .tap, .rightPaw, .bothPaws: .tap
        case .roll: .roll
        case .meow: .meow
        case .purr: .purr
        case .spinFall: .fall
        case .sleep: .sleep
        default: nil
        }
    }
}

struct CatFrame: Equatable {
    let row: Int
    let column: Int
    let mirrored: Bool
    var pawDirection: Int? = nil
}

struct SpriteAnimation {
    private static let stretchAfter = 15.0
    var sleepSeconds = 30.0
    var sensitivity = 1.0
    private(set) var pose: SpritePose = .idle
    private(set) var direction = 2
    private(set) var startedSound: PetSound?
    private var movementSpeed = 0.0

    var showsDynamicMarker: Bool {
        switch pose {
        case .run, .roll, .spinFall, .purr: true
        case .walk, .drag: movementSpeed >= 100
        default: false
        }
    }

    private var facingLeft = false
    private var point: CGPoint?
    private var lastUpdate: Double?
    private var movementPose: SpritePose?
    private var lastMovement = 0.0
    private var poseStart = 0.0
    private var downAt: CGPoint?
    private var heldSince = 0.0
    private var dragging = false
    private var action: (pose: SpritePose, end: Double, pawDirection: Int?)?
    private var actionStarted = false
    private var pendingTypingUntil = -Double.infinity
    private var volumeReactionUntil = -Double.infinity
    private var horizontalSign = 0
    private var horizontalDistance = 0.0
    private var lastHorizontalTime = -Double.infinity
    private var reversals: [(time: Double, distance: Double)] = []
    private var nextShakeTime = 0.0

    mutating func press(at position: CGPoint, right: Bool, both: Bool = false, now: Double) {
        guard downAt == nil else { return }
        let dx = position.x - (point?.x ?? position.x)
        let dy = position.y - (point?.y ?? position.y)
        let pawDirection = hypot(dx, dy) >= 0.75 ? movementDirection(dx: dx, dy: dy) : direction
        downAt = position
        heldSince = now
        react(both ? .bothPaws : right ? .rightPaw : .tap, now: now, pawDirection: pawDirection)
        resetShake()
    }

    mutating func scroll(now: Double) {
        guard canReact(now: now) else { return }
        react(.roll, now: now)
    }

    mutating func typing(now: Double) {
        pendingTypingUntil = now + 0.9
    }

    mutating func cancelTyping() {
        pendingTypingUntil = -.infinity
        if action?.pose == .loading { action = nil }
    }

    mutating func volumeChanged(now: Double) {
        if let action, action.pose == .meow, now < action.end { return }
        volumeReactionUntil = now + 1.2
    }

    mutating func release(now: Double) {
        guard downAt != nil else { return }
        downAt = nil
        dragging = false
        lastMovement = now
        movementPose = nil
    }

    mutating func update(at position: CGPoint, buttons: Int, now: Double) -> CatFrame {
        if let action, now >= action.end {
            self.action = nil
        }
        let previous = point ?? position
        let elapsed = max(1.0 / 240, now - (lastUpdate ?? now))
        lastUpdate = now
        if point == nil {
            lastMovement = now
            poseStart = now
        }
        if buttons == 0 {
            release(now: now)
        } else {
            press(at: position, right: (buttons & 2) != 0, both: (buttons & 4) != 0, now: now)
        }
        point = position
        if let downAt, hypot(position.x - downAt.x, position.y - downAt.y) >= 5 {
            dragging = true
            action = nil
        }
        if now <= volumeReactionUntil, canReact(now: now) {
            volumeReactionUntil = -.infinity
            react(.meow, now: now)
        }

        if now <= pendingTypingUntil, canReact(now: now) {
            pendingTypingUntil = -.infinity
            react(.loading, now: now)
        }
        let dx = position.x - previous.x
        let dy = position.y - previous.y
        let distance = hypot(dx, dy)
        movementSpeed = distance >= 0.75 ? distance / elapsed : 0
        if distance >= 0.75 {
            lastMovement = now
            // Hysteresis avoids switching gaits on each timer tick near the cutoff.
            let runThreshold: Double = movementPose == .run ? 185 : 235
            movementPose = movementSpeed >= runThreshold ? .run : .walk
            direction = movementDirection(dx: dx, dy: dy)
            if [3, 4, 5].contains(direction) { facingLeft = true }
            if [0, 1, 7].contains(direction) { facingLeft = false }
            if pose == .sleep, action == nil, !dragging {
                react(.wake, now: now)
            }
            if buttons == 0, abs(dx) >= 2, abs(dx) >= abs(dy) {
                detectShake(dx: dx, now: now)
            }
        }

        let stationaryTime = now - lastMovement
        let nextPose: SpritePose
        if dragging {
            nextPose = .drag
        } else if let action {
            nextPose = action.pose
        } else if downAt != nil, now - heldSince >= 0.8 {
            nextPose = .loading
        } else if let movementPose, stationaryTime < 0.12 {
            nextPose = movementPose
        } else if sleepSeconds > 0, stationaryTime >= sleepSeconds {
            nextPose = .sleep
        } else if sleepSeconds > 0, stationaryTime >= max(0, sleepSeconds - 2) {
            nextPose = .lieDown
        } else if stationaryTime >= Self.stretchAfter,
                  stationaryTime < Self.stretchAfter + 8 / SpritePose.stretch.framesPerSecond {
            nextPose = .stretch
        } else if stationaryTime >= 3 {
            nextPose = .sit
        } else {
            nextPose = .idle
        }
        startedSound = nil
        if pose != nextPose || (actionStarted && action?.pose == nextPose) {
            pose = nextPose
            poseStart = now
            startedSound = pose.sound
        }
        actionStarted = false

        let ticks = Int(max(0, now - poseStart) * pose.framesPerSecond)
        return CatFrame(
            row: pose.row(direction: direction),
            column: pose.loops ? ticks % 8 : min(7, ticks),
            mirrored: pose != .run && pose != .walk && action?.pawDirection == nil && facingLeft,
            pawDirection: action?.pawDirection
        )
    }

    private func movementDirection(dx: CGFloat, dy: CGFloat) -> Int {
        let octant = Int((atan2(-dy, dx) / (.pi / 4)).rounded())
        return (octant + 8) % 8
    }

    private func canReact(now: Double) -> Bool {
        downAt == nil && now >= (action?.end ?? 0)
    }

    private mutating func react(_ pose: SpritePose, now: Double, pawDirection: Int? = nil) {
        action = (pose, now + 8 / pose.framesPerSecond, pawDirection)
        actionStarted = true
        lastMovement = now
    }

    private mutating func resetShake() {
        horizontalSign = 0
        horizontalDistance = 0
        reversals.removeAll(keepingCapacity: true)
    }

    private mutating func detectShake(dx: CGFloat, now: Double) {
        if now - lastHorizontalTime > 0.45 { resetShake() }
        lastHorizontalTime = now
        let sign = dx < 0 ? -1 : 1
        reversals.removeAll { now - $0.time > 0.45 }
        if horizontalSign != 0, sign != horizontalSign {
            if horizontalDistance >= 5 / sensitivity {
                reversals.append((now, horizontalDistance))
            }
            horizontalDistance = 0
        }
        horizontalSign = sign
        horizontalDistance += abs(dx)
        guard reversals.count >= 3, now >= nextShakeTime, canReact(now: now) else { return }
        let lastThree = reversals.suffix(3)
        guard let first = lastThree.first else { return }
        let travel = lastThree.reduce(0) { $0 + $1.distance }
        let hard = travel >= 78 / sensitivity && now - first.time <= 0.28
        react(hard ? .spinFall : .purr, now: now)
        nextShakeTime = now + 1.2
        resetShake()
    }
}
