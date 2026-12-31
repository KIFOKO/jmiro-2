"""Measure both app process trees through Linux /proc. See docs/performance.md."""

from pathlib import Path
import tempfile, json, os, time, subprocess, shutil, statistics, sys, base64
import psutil

HERE = Path(__file__).resolve().parent
SCENES = ("empty", "cards", "media")
FILES = {
    "file:aaa": ("slides.pdf", "application/pdf"),
    "file:bbb": ("triangle.gltf", "model/gltf+json"),
}


def workspace(name):
    blocks = []

    def add(kind, x, y, w, h, **props):
        blocks.append(dict(id=str(len(blocks)), kind=kind, x=x, y=y, w=w, h=h, **props))

    if name == "cards":
        for i in range(2000):
            add(
                "sticky",
                (i % 50 - 25) * 134,
                (i // 50 - 20) * 98,
                120,
                84,
                text=f"Задача {i}",
                color="#ffe588",
                size=16,
            )
    if name == "media":
        for i, src in enumerate(("aurora", "kirkjufell", "puffin")):
            add("image", -565 + i * 380, -350, 350, 230, src="./" + src + ".webp")
        add("pdf", -560, -75, 540, 363, src="file:aaa", text="slides.pdf")
        add(
            "model",
            10,
            -75,
            500,
            355,
            src="file:bbb",
            text="triangle.gltf",
            thumb="./logo.png",
        )
    board = dict(
        id="bench", name=name, icon="📌", cam=dict(x=0, y=0, z=1), blocks=blocks
    )
    return dict(boards=[board], active="bench", light=False)


def prepare(folder, name):
    data = workspace(name)
    files = FILES if name == "media" else {}
    (folder / "workspace.json").write_text(json.dumps(dict(version=1, workspace=data)))
    (folder / "files").mkdir()
    for key, (filename, mime) in files.items():
        (folder / "files" / key[5:]).write_bytes(
            mime.encode() + b"\n" + (HERE / filename).read_bytes()
        )
    if not legacy:
        return [str(Path("src-tauri/target/release/jmiro-2").resolve())]
    # Paths to an unpacked, built 0.2.0 checkout and its Electron runtime.
    app = folder / "legacy"
    root = Path(os.environ["JMIRO_OLD"]).resolve()
    shutil.copytree(root / "desktop", app / "desktop")
    shutil.copytree(root / "dist", app / "dist")
    shutil.copy(root / "package.json", app)
    if (root / "node_modules").exists():
        (app / "node_modules").symlink_to(root / "node_modules")
    main = app / "desktop/main.cjs"
    code = (
        main.read_text()
        .replace("!!process.env.JMIRO_PROFILE", "false")
        .replace("!process.env.JMIRO_PROFILE", "true")
        .replace("win.maximize();", "")
    )
    code += '\nrequire("electron").app.on("web-contents-created",(_,c)=>c.on("console-message",(d)=>{console.log(d.message)}));'
    main.write_text(code)
    page = app / "dist/index.html"
    html = page.read_text()
    page.write_text('<script src="seed.js"></script>')
    seed = (
        'const r=indexedDB.open("jmiro",1); r.onupgradeneeded=()=>r.result.createObjectStore("data"); r.onsuccess=()=>{ const tx=r.result.transaction("data","readwrite"),s=tx.objectStore("data");s.put('
        + json.dumps(data)
        + ',"workspace");'
    )
    for key, (filename, mime) in files.items():
        b64 = base64.b64encode((HERE / filename).read_bytes()).decode()
        seed += f's.put(new Blob([Uint8Array.from(atob("{b64}"),c=>c.charCodeAt(0))],{{type:"{mime}"}}),"{key}");'
    (app / "dist/seed.js").write_text(seed + "tx.oncomplete=()=>window.close()};")
    cmd = [os.environ["ELECTRON"], str(app)]
    subprocess.run(cmd, env=env, check=True, timeout=20)
    page.write_text(html.replace("</body>", '<script src="work.js"></script></body>'))
    (app / "dist/work.js").write_text(
        'const report=s=>console.log("BENCH "+s);\n'
        + (HERE / "workload.js").read_text()
    )
    return cmd


def sample(root):
    processes = [root] + root.children(recursive=True)
    cpu = pss = 0
    for p in processes:
        try:
            t = p.cpu_times()
            cpu += t.user + t.system
            lines = Path(f"/proc/{p.pid}/smaps_rollup").read_text().splitlines()
            pss += int(next(l for l in lines if l.startswith("Pss:")).split()[1])
        except (ProcessLookupError, FileNotFoundError, psutil.NoSuchProcess):
            continue
    return (time.monotonic(), cpu, pss / 1024, len(processes))


def measure(cmd):
    start = time.monotonic()
    proc = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, text=True, env=env, start_new_session=True
    )
    root = psutil.Process(proc.pid)
    samples = []
    result = {}
    import threading, queue

    q = queue.Queue()

    def reader():
        for line in proc.stdout:
            if line.startswith("BENCH "):
                q.put(line[6:].strip())
            else:
                print(line.rstrip(), file=sys.stderr, flush=True)
        q.put("exit")

    threading.Thread(target=reader, daemon=True).start()
    try:
        while time.monotonic() - start < 45:
            try:
                msg = q.get(timeout=0.25)
            except queue.Empty:
                if samples:
                    samples.append(sample(root))
                continue
            if msg.startswith("ready "):
                assert msg.split()[1] == name, msg
                result.update(
                    ready_ms=round((time.monotonic() - start) * 1000), view=msg[6:]
                )
            elif msg == "idle":
                samples = [sample(root)]
            elif msg == "pan" or msg.startswith("done "):
                samples.append(sample(root))
                a, b = samples[0], samples[-1]
                seconds = b[0] - a[0]
                result["idle" if msg == "pan" else "pan"] = dict(
                    cpu=round(100 * (b[1] - a[1]) / seconds, 2),
                    pss=round(statistics.median(s[2] for s in samples), 1),
                    peak=round(max(s[2] for s in samples), 1),
                    processes=b[3],
                )
                if msg != "pan":
                    result.update(
                        raf_per_sec=round(int(msg.split()[1]) / seconds, 1),
                        seconds=round(seconds, 2),
                    )
                    return result
                samples = [b]
            else:
                raise RuntimeError(msg)
        raise TimeoutError(result)
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=5)


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("tauri", "electron"):
        raise SystemExit("run.py electron|tauri REPEATS [empty cards media]")
    legacy = sys.argv[1] == "electron"
    for _ in range(int(sys.argv[2])):
        for name in sys.argv[3:] or SCENES:
            with tempfile.TemporaryDirectory() as tmp:
                env = dict(
                    os.environ,
                    JMIRO_PROFILE=tmp,
                    JMIRO_BENCH="1",
                    XDG_DATA_HOME=str(Path(tmp) / "data"),
                )
                print(json.dumps(measure(prepare(Path(tmp), name))), flush=True)
