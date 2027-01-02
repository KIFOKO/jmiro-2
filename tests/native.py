"""Integration checks with Fedora's WebKitWebDriver and a throwaway Tauri profile."""

import sqlite3, base64, json, os, socket, subprocess, tempfile, time, wave
from pathlib import Path
import requests

binary = Path("src-tauri/target/release/jmiro-2").resolve()
with tempfile.TemporaryDirectory() as tmp:
    profile = Path(tmp) / "test"
    env = dict(
        os.environ,
        JMIRO_PROFILE=str(profile),
        XDG_DATA_HOME=str(Path(tmp) / "data"),
        TAURI_WEBVIEW_AUTOMATION="true",
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    driver = subprocess.Popen(["WebKitWebDriver", f"--port={port}"], env=env)
    base = f"http://127.0.0.1:{port}/session"

    def post(end, data):
        r = requests.post(base + end, json=data, timeout=25)
        val = r.json()["value"]
        if not r.ok:
            raise RuntimeError(val)
        return val

    def js(s, *args):
        return post("/execute/sync", dict(script=s, args=args))

    def wait(expr):
        for _ in range(120):
            if js("return !!(" + expr + ")"):
                return
            time.sleep(0.1)
        raise AssertionError(
            (expr, js("return [document.title,document.body.innerText.slice(-250)]"))
        )

    def press(code):
        js("window.dispatchEvent(new KeyboardEvent('keydown',{code:arguments[0],key:arguments[0],bubbles:true}))", code)
        js("window.dispatchEvent(new KeyboardEvent('keyup',{code:arguments[0],key:arguments[0],bubbles:true}))", code)

    def click(title):
        selector = (
            (".video " if title == "Воспроизвести" else "") + '[title="' + title + '"]'
        )
        node = post("/element", {"using": "css selector", "value": selector})
        post("/element/" + next(iter(node.values())) + "/click", {})

    def add(file, expr):
        data = base64.b64encode(file.read_bytes()).decode()
        js(
            """
          const input=document.querySelector('input[type=file]'), dt=new DataTransfer();
          dt.items.add(new File([Uint8Array.from(atob(arguments[1]),s=>s.charCodeAt(0))],arguments[0],{type:arguments[2]}));
          input.files=dt.files;
          input.dispatchEvent(new Event('change',{bubbles:true}));
        """,
            file.name,
            data,
            {
                ".gif": "image/gif",
                ".webm": "video/webm",
                ".png": "image/png",
                ".pdf": "application/pdf",
            }.get(file.suffix, ""),
        )
        wait(expr)
        wait('document.body.innerText.includes("Сохранено") || document.querySelector(".roomStatus")?.innerText.includes("Подключено")')
        print("OK", file.name, flush=True)

    try:
        time.sleep(0.25)
        session = post(
            "",
            dict(
                capabilities=dict(
                    alwaysMatch={
                        "webkitgtk:browserOptions": {"binary": str(binary), "args": []}
                    }
                )
            ),
        )
        base += "/" + session["sessionId"]
        wait('window.isTauri && document.querySelector(".world")')
        assert js('return document.querySelectorAll(".object").length') == 13
        assert js("return location.protocol") == "tauri:"
        click("Светлая тема")
        wait('document.querySelector("main.light")')
        add(
            Path("public/logo.png"),
            'document.querySelector("img[src^=blob]")?.naturalWidth',
        )
        add(
            Path("tests/media/test.gif"),
            'document.querySelector("[data-kind=gif] img")?.naturalWidth',
        )
        click("Пауза")
        wait('document.querySelector("[data-kind=gif] canvas")?.width===176')
        add(
            Path("tests/bench/triangle.gltf"),
            'document.querySelector(".model canvas") && document.querySelector(".model select")',
        )
        click("Вращать модель")
        press("ArrowRight")
        press("Space")
        wait('document.querySelector(".model.active button[title=Пауза]")')
        add(
            Path("tests/media/test.webm"),
            'document.querySelector("video")?.readyState>=1',
        )
        click("Воспроизвести")
        wait('document.querySelector("video").currentTime>0')
        press("Space")
        wait('document.querySelector("video").paused')
        audio = Path(tmp) / "sample.wav"
        with wave.open(str(audio), "wb") as stream:
            stream.setparams((1, 1, 8000, 0, "NONE", "NONE"))
            stream.writeframes(bytes([128]) * 64000)
        add(audio, 'document.querySelector("audio")?.readyState>=1')
        press("ArrowRight")
        wait('document.querySelector("audio").currentTime >= 4.9')
        press("Space")
        wait('document.querySelector("audio").currentTime > 5.1')
        press("Space")
        wait('document.querySelector("audio").paused')
        print("OK playback keys")
        text = Path(tmp) / "sample.txt"
        text.write_text("Local office import")
        add(text, 'document.querySelector(".paper canvas")')
        click("На весь экран")
        wait('document.fullscreenElement && document.querySelector(".presenting")')
        wait('document.querySelector(".presenting .tools").getAnimations().length===0')
        click("Рисование (B)")
        wait(
            'getComputedStyle(document.querySelector(".pageInk")).pointerEvents!=="none"'
        )
        post(
            "/actions",
            {
                "actions": [
                    {
                        "type": "pointer",
                        "id": "mouse",
                        "parameters": {"pointerType": "mouse"},
                        "actions": [
                            {"type": "pointerMove", "x": 650, "y": 400, "duration": 50},
                            {"type": "pointerDown", "button": 0},
                            {
                                "type": "pointerMove",
                                "x": 710,
                                "y": 445,
                                "duration": 180,
                            },
                            {"type": "pointerUp", "button": 0},
                        ],
                    }
                ]
            },
        )
        wait('document.querySelector(".pageInk path")')
        click("Свернуть")
        wait("!document.fullscreenElement")
        print("OK fullscreen and ink")
        add(
            Path("tests/bench/slides.pdf"),
            'document.querySelectorAll(".paper canvas").length===2',
        )
        press("ArrowRight")
        wait('document.body.innerText.includes("2 / 2")')
        wait('document.body.innerText.includes("Сохранено") || document.querySelector(".roomStatus")?.innerText.includes("Подключено")')
        post("/refresh", {})
        wait(
            'document.querySelector("main.light") && document.querySelectorAll(".paper canvas").length===2 && document.querySelector(".model canvas") && document.body.innerText.includes("2 / 2")'
        )
        assert (
            len(
                json.loads((profile / "workspace.json").read_text())["workspace"][
                    "boards"
                ][0]["blocks"]
            )
            == 20
        )
        assert js('return document.querySelectorAll(".pageInk path").length') == 1
        print("OK reload")
        js("""
          document.querySelector(".stage").dispatchEvent(new WheelEvent("wheel", {
            bubbles: true, ctrlKey: true, deltaY: -240,
            clientX: innerWidth / 2, clientY: innerHeight / 2
          }));
        """)
        wait('document.querySelector(".zoom").textContent === "800%"')
        wait('document.querySelector(".model canvas").width > 2000')
        wait('[...document.querySelectorAll(".paper canvas")].every(c => Math.max(c.width, c.height) > 3000)')
        assert js("""
          const sheets = [...document.querySelectorAll(".sheet")];
          return sheets.length === 2 && sheets.every(sheet => {
            const page = sheet.getBoundingClientRect();
            const box = sheet.parentElement.getBoundingClientRect();
            return page.width <= box.width + 1 && page.height <= box.height + 1;
          });
        """)
        click("Масштаб 100%")
        wait('document.querySelector(".zoom").textContent === "100%"')
        print("OK zoom")
        js("""
          const stage = document.querySelector(".stage");
          window.cameraX = () => new DOMMatrix(document.querySelector(".world").style.transform).e;
          window.beforePan = cameraX();
          const point = (type, x) => stage.dispatchEvent(new PointerEvent(type, {
            bubbles: true, button: 2, clientX: x, clientY: 400
          }));
          point("pointerdown", 300);
          requestAnimationFrame(() => {
            point("pointermove", 420);
            point("pointerup", 420);
          });
        """)
        wait("cameraX() > beforePan + 140")
        js('window.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape"}))')
        stopped = js("return cameraX()")
        time.sleep(0.15)
        assert js("return cameraX()") == stopped
        print("OK pan")
        click("Поиск на доске")
        wait('document.querySelector(".boardSearch input")')
        js("""
          const field = document.querySelector(".boardSearch input");
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "office import");
          field.dispatchEvent(new Event("input", {bubbles:true}));
        """)
        wait('document.querySelector(".boardSearch mark")')
        assert js('return document.querySelector(".boardSearch nav").innerText.includes("sample.txt")')
        click("Закрыть поиск")
        click("Реакции на весь экран")
        click("Реакция 🔥")
        wait('document.querySelector(".burst")')
        wait('!document.querySelector(".burst")')
        print("OK local document search and emoji")

        def fill(selector, value):
            js("""
              const field = document.querySelector(arguments[0])
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, arguments[1]);
              field.dispatchEvent(new Event("input", {bubbles:true}))
            """,selector,value)
        def button(name):
            # The collaboration dialog disables its fieldset while fetching roles.
            wait(f'[...document.querySelectorAll("button:enabled")].some(b=>b.innerText.trim()==={json.dumps(name)})')
            js('return [...document.querySelectorAll("button:enabled")].find(b=>b.innerText.trim()===arguments[0]).click()', name)
        server = subprocess.Popen(["node","server/server.mjs"],env=dict(os.environ,HOST='127.0.0.1',PORT='0',JMIRO_DATA=tmp+'/server'),stdout=subprocess.PIPE,text=True)
        try:
            port = server.stdout.readline().strip().split()[-1]
            code = server.stdout.readline().strip().split()[-1]
            click("Все доски")
            button("Совместная работа")
            wait('document.querySelector(".serverPanel input")')
            fill('.serverPanel input', 'http://127.0.0.1:'+port)
            fill('.serverPanel input[placeholder="Имя устройства"]','Linux')
            fill('.serverPanel input[type=password]',code)
            button("Подключиться")
            wait("document.querySelector('.serverPanel input[maxlength]') && !document.querySelector('.serverPanel input[type=password]')")
            fill('.serverPanel input[maxlength="150"]','Linux board')
            button("Создать общую доску")
            wait('document.querySelector(".roomStatus.online")')
            add(Path("public/logo.png"),'document.querySelector("img[src^=blob]")?.naturalWidth')
            wait('document.querySelector(".roomStatus").innerText.includes("Подключено")')
            with sqlite3.connect(tmp+'/server/boards.sqlite') as db:
                rows = db.execute("SELECT blocks FROM boards").fetchone()
                assert json.loads(rows[0])[0]['src'].startswith('remote:')
            js('document.querySelector(".roomStatus").click()')
            wait("document.querySelector('.serverPanel .tabs')")
            button('Доступ')
            button('Пригласить')
            wait("document.querySelector('.serverPanel input[readonly]')")
            js('document.querySelector(".serverPanel [title=Закрыть]").click()')
        finally:
            server.terminate()
            server.wait()
        wait('document.querySelector(".roomStatus.offline")')
        press("KeyN")
        # A dropped connection keeps the toolbar visible but disables editing.
        assert js('return !!document.querySelector("[inert] .leftbar")')
        assert js('return !document.querySelector(".stage [data-kind=sticky], .stage textarea")')
        print("OK native server, upload, invite, disconnect")
    finally:
        if "/session/" in base:
            requests.delete(base, timeout=5)
        driver.terminate()
        driver.wait(timeout=5)
