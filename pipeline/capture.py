#!/usr/bin/env python3
"""Capture real RustMC terrain.

Why: every landscape on the site is terrain a RustMC server really generated,
not an imitation. This starts a private RustMC release build on loopback, joins
it as an ordinary offline client, decodes the chunk packets it sends and stores
the block states as one array.

  python3 capture.py SEED PORT RADIUS OUT.npz [X Z]

OUT.npz: states uint16 [y+64][z][x], biomes uint8 [y/4][z/4][x/4], light,
origin (block x, z), seed.
"""
import hashlib, json, os, socket, struct, subprocess, sys, threading, time, zlib
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent.parent
CACHE = HERE / ".cache"
DATA = Path(os.environ["RUSTMC_DATA"])  # see "Make the parts again" in README.md
BINARY = CACHE / "rel/rustmc-v0.3.0-mc26.3-linux-x86_64/rustmc-server"
PACKETS = json.loads((DATA / "vanilla-data/reports/packets.json").read_text())
STATE_BITS = 15
SECTIONS = 24

seed, port, radius, out = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
target = (int(sys.argv[5]), int(sys.argv[6])) if len(sys.argv) > 6 else None


def pid(state, bound, name):
    return PACKETS[state][bound]["minecraft:" + name]["protocol_id"]


def varint(n):
    n &= 0xFFFFFFFF
    o = b""
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            o += bytes([b | 0x80])
        else:
            return o + bytes([b])


def rv(buf, i=0):
    n = s = 0
    while True:
        b = buf[i]
        i += 1
        n |= (b & 0x7F) << s
        s += 7
        if not b & 0x80:
            return n, i


def string(t):
    t = t.encode()
    return varint(len(t)) + t


def container(b, i, size, max_palette, direct):
    """A paletted container: returns ids and the next offset."""
    bits = b[i]
    i += 1
    if bits == 0:
        v, i = rv(b, i)
        return np.full(size, v, np.uint32), i
    palette = None
    if bits <= max_palette:
        n, i = rv(b, i)
        palette = np.empty(n, np.uint32)
        for k in range(n):
            palette[k], i = rv(b, i)
    else:
        bits = direct
    per = 64 // bits
    words = -(-size // per)
    w = np.frombuffer(b, ">u8", words, i).astype(np.uint64)
    i += words * 8
    shifts = np.arange(per, dtype=np.uint64) * np.uint64(bits)
    ids = ((w[:, None] >> shifts) & np.uint64((1 << bits) - 1)).reshape(-1)[:size].astype(np.uint32)
    return (palette[ids] if palette is not None else ids), i


def decode(b, biome_bits):
    cx, cz = struct.unpack(">ii", b[:8])
    n, i = rv(b, 8)
    for _ in range(n):
        _, i = rv(b, i)
        k, i = rv(b, i)
        i += 8 * k
    _, i = rv(b, i)
    states = np.empty((SECTIONS, 4096), np.uint16)
    biomes = np.empty((SECTIONS, 64), np.uint8)
    for s in range(SECTIONS):
        i += 4
        states[s], i = container(b, i, 4096, 8, STATE_BITS)
        biomes[s], i = container(b, i, 64, 3, biome_bits)
    return cx, cz, states.reshape(384, 16, 16), biomes.reshape(96, 4, 4)


run = CACHE / f"run-{port}"
run.mkdir(parents=True, exist_ok=True)
name = "Surveyor"
u = bytearray(hashlib.md5(b"OfflinePlayer:" + name.encode()).digest())
u[6] = u[6] & 0x0F | 0x30
u[8] = u[8] & 0x3F | 0x80
(run / "server.toml").write_text(f"""schema_version = 1
[server]
registry_manifest = "{DATA}/preview-registries.toml"
registry_table = "{DATA}/chunk-registry-26.3.json"
registries_report = "{DATA}/vanilla-data/reports/registries.json"
bind_address = "127.0.0.1"
port = {port}
online_mode = false
view_distance = {radius}
game_mode = "creative"
seed = {seed}
world_dir = "{run}/world-{seed}"
""")
server = subprocess.Popen([str(BINARY), "--run", str(run / "server.toml")], stdin=subprocess.PIPE,
                          stdout=open(run / "out.log", "w"), stderr=subprocess.STDOUT, cwd=run)
try:
    for _ in range(100):
        try:
            s = socket.create_connection(("127.0.0.1", port), timeout=30)
            break
        except OSError:
            time.sleep(0.1)
    f = s.makefile("rb", 1 << 20)
    th = None

    def send(p, body=b""):
        d = varint(p) + body
        if th is not None:
            d = varint(len(d)) + zlib.compress(d) if len(d) >= th else varint(0) + d
        s.sendall(varint(len(d)) + d)

    def recv():
        n = sh = 0
        while True:
            b = f.read(1)
            if not b:
                raise SystemExit("connection closed: " + (run / "out.log").read_text()[-600:])
            n |= (b[0] & 0x7F) << sh
            sh += 7
            if not b[0] & 0x80:
                break
        p = f.read(n)
        if th is not None:
            dl, j = rv(p)
            p = zlib.decompress(p[j:]) if dl else p[j:]
        k, j = rv(p)
        return k, p[j:]

    send(0, varint(777) + string("localhost") + struct.pack(">H", port) + varint(2))
    send(0, string(name) + bytes(u))
    while True:
        k, b = recv()
        if k == pid("login", "clientbound", "login_compression"):
            th = rv(b)[0]
        elif k == pid("login", "clientbound", "login_finished"):
            break
    C = lambda n: pid("configuration", "clientbound", n)
    S = lambda n: pid("configuration", "serverbound", n)
    send(pid("login", "serverbound", "login_acknowledged"))
    send(S("client_information"), string("en_us") + bytes([radius]) + varint(0) + b"\1\x7f" + varint(1) + b"\0\1" + varint(0))
    names = []
    while True:
        k, b = recv()
        if k == C("select_known_packs"):
            send(S("select_known_packs"), varint(1) + string("minecraft") + string("core") + string("26.3"))
        elif k == C("keep_alive"):
            send(S("keep_alive"), b)
        elif k == C("registry_data"):
            n, i = rv(b)
            if b[i:i + n] == b"minecraft:worldgen/biome":
                i += n
                count, i = rv(b, i)
                for _ in range(count):
                    n, i = rv(b, i)
                    names.append(b[i:i + n].decode())
                    i += n
                    has = b[i]
                    i += 1
                    if has:
                        names = None  # inline data: ids still follow order, names unknown
                        break
                names = names or []
        elif k == C("finish_configuration"):
            break
    send(S("finish_configuration"))
    biome_bits = 7 if len(names) > 64 or not names else 6
    sb = lambda n: pid("play", "serverbound", n)
    cb = {v["protocol_id"]: n[10:] for n, v in PACKETS["play"]["clientbound"].items()}
    want = (2 * radius + 1) ** 2
    raw, centre, moved = {}, None, target is None
    need = None
    end = time.time() + 50
    stop = threading.Event()

    def ticks():
        while not stop.is_set():
            try:
                send(sb("client_tick_end"))
            except OSError:
                return
            time.sleep(0.05)

    lock = threading.Lock()
    plain = send

    def send(p, body=b""):
        with lock:
            plain(p, body)

    threading.Thread(target=ticks, daemon=True).start()
    t0 = time.time()
    while time.time() < end:
        k, b = recv()
        n = cb[k]
        if n == "level_chunk_with_light":
            raw[struct.unpack(">ii", b[:8])] = b
            if moved and need is not None and need <= raw.keys():
                break
        elif n == "chunk_batch_finished":
            send(sb("chunk_batch_received"), struct.pack(">f", 64.0))
        elif n == "keep_alive":
            send(sb("keep_alive"), b)
        elif n == "player_position":
            t, i = rv(b)
            x, y, z = struct.unpack(">ddd", b[i:i + 24])
            send(sb("accept_teleportation"), varint(t) + b[i:i + 24] + b[i + 48:i + 56])
            send(sb("player_loaded"))
            if target and not moved:
                server.stdin.write(f"op {name}\ngamemode creative {name}\ntp {name} {target[0]} 200 {target[1]}\n".encode())
                server.stdin.flush()
                moved = True
            else:
                centre = (int(x // 16), int(z // 16))
                r = radius - 1  # corners at the full radius are not always sent
                need = {(centre[0] + dx, centre[1] + dz) for dx in range(-r, r + 1) for dz in range(-r, r + 1)}
    took = time.time() - t0
    stop.set()
    missing = need - raw.keys()
    if missing:
        print("missing", len(missing), "of", len(need), file=sys.stderr)
    r = radius - 1
    side = 2 * r + 1
    states = np.zeros((384, side * 16, side * 16), np.uint16)
    biomes = np.zeros((96, side * 4, side * 4), np.uint8)
    for key in need & raw.keys():
        cx, cz, st, bi = decode(raw[key], biome_bits)
        ox, oz = cx - centre[0] + r, cz - centre[1] + r
        states[:, oz * 16:oz * 16 + 16, ox * 16:ox * 16 + 16] = st
        biomes[:, oz * 4:oz * 4 + 4, ox * 4:ox * 4 + 4] = bi
    np.savez_compressed(out, states=states, biomes=biomes, seed=seed,
                        origin=[(centre[0] - r) * 16, (centre[1] - r) * 16], biome_names=np.array(names))
    print(f"seed {seed}: {len(raw)} chunks in {took:.1f} s, origin {(centre[0]-r)*16},{(centre[1]-r)*16}")
finally:
    try:
        server.stdin.write(b"stop\n")
        server.stdin.flush()
        server.wait(10)
    except Exception:
        server.kill()
