import { t } from "./i18n";
import { useFileKeys } from "./fileKeys";
import type { Editor } from "./editor";
import { useEffect, useRef, useState } from "react";
import { Box, Pause, Play, Rotate3D } from "lucide-react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { readFile } from "./storage";
import { thumbnail } from "./files";
import type { Block } from "./geometry";

async function loadModel(src: string, name: string) {
  const data = await (await readFile(src)).arrayBuffer();
  if (/\.obj$/i.test(name))
    return new OBJLoader().parse(new TextDecoder().decode(data));
  if (/\.stl$/i.test(name))
    return new T.Mesh(
      new STLLoader().parse(data),
      new T.MeshStandardMaterial({ color: 0xbad5f1 }),
    );
  const manager = new T.LoadingManager();
  manager.setURLModifier((url) => {
    if (!/^(blob:|data:)/.test(url))
      throw Error(t("Используйте автономный GLB"));
    return url;
  });
  const gltf = await new GLTFLoader(manager).parseAsync(data, "");
  gltf.scene.animations = gltf.animations;
  return gltf.scene;
}

export default function Model({
  ed,
  b,
  patch,
  ready,
  scale,
}: {
  ed: Editor;
  ready: () => void;
  scale: number;
  b: Block;
  patch: (change: Partial<Block>) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [active, toggle] = useState(false);
  const [error, setError] = useState(false);
  const [clips, setClips] = useState<string[]>([]);
  const [playing, play] = useState(false);
  const [index, pick] = useState(0);
  const controller = useRef<{
    controls: OrbitControls;
    mixer: T.AnimationMixer;
    object: T.Object3D;
    draw: () => void;
    resize: () => void;
  } | null>(null);
  useFileKeys(ed, b.id, (e) => {
    const c = controller.current;
    if (!c) return false;
    if (e.code === "Space") {
      if (!e.repeat) clips.length ? play(!playing) : toggle(!active);
      return true;
    }
    if (!["ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown"].includes(e.code))
      return false;
    const { object: camera, target } = c.controls;
    const orbit = new T.Spherical().setFromVector3(
      camera.position.clone().sub(target),
    );
    if (e.code === "ArrowLeft" || e.code === "ArrowRight")
      orbit.theta += e.code === "ArrowLeft" ? -0.15 : 0.15;
    else orbit.phi += e.code === "ArrowUp" ? -0.15 : 0.15;
    camera.position.setFromSpherical(orbit.makeSafe()).add(target);
    c.controls.update();
    return true;
  });
  const pixelScale = useRef(scale);
  useEffect(() => {
    pixelScale.current = scale;
    controller.current?.resize();
  }, [scale]);
  useEffect(() => {
    let dead = false,
      dispose = () => {};
    loadModel(b.src!, b.text!)
      .then((object) => {
        if (dead) return;
        const box = new T.Box3().setFromObject(object);
        if (box.isEmpty()) throw Error(t("Пустая сцена"));
        const scene = new T.Scene();
        const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
        const canvas = renderer.domElement;
        const el = host.current!;
        el.prepend(canvas);
        const cam = new T.PerspectiveCamera(42, 1, 0.01, 1000);
        const controls = new OrbitControls(cam, canvas);
        controls.enabled = false;
        controls.enablePan = false;
        controls.enableZoom = false;
        const holder = new T.Group();
        holder.add(object);
        holder.position.copy(box.getCenter(new T.Vector3())).negate();
        const root = new T.Group();
        root.add(holder);
        root.scale.setScalar(2 / box.getSize(new T.Vector3()).length());
        scene.add(root, new T.HemisphereLight(0xffffff, 0x8996aa, 2));
        const sun = new T.DirectionalLight(0xfff3dd, 2.4);
        sun.position.set(3, 5, 4);
        scene.add(sun);
        cam.position.set(1, 1, 3);
        controls.update();
        const mixer = new T.AnimationMixer(object);
        const draw = () => renderer.render(scene, cam);
        setClips(
          object.animations.map(
            (clip, i) => clip.name || t("Анимация ") + (i + 1),
          ),
        );
        const resize = () => {
          const width = el.clientWidth || 1,
            height = el.clientHeight || 1;
          cam.aspect = width / height;
          cam.updateProjectionMatrix();
          // Bound the antialiased WebGL buffers even at maximum zoom.
          const density = Math.min(
            Math.max(1.6, pixelScale.current),
            3072 / Math.max(width, height),
            Math.sqrt(5_000_000 / (width * height)),
          );
          renderer.setSize(width * density, height * density, false);
          draw();
        };
        controller.current = { controls, mixer, object, draw, resize };
        resize();
        ready();
        if (!b.thumb)
          thumbnail(canvas, canvas.width, canvas.height)
            .then((thumb) => {
              if (!dead) patch({ thumb });
            })
            .catch(() => {});
        const observer = new ResizeObserver(resize);
        observer.observe(el);
        controls.addEventListener("change", draw);
        dispose = () => {
          controller.current = null;
          observer.disconnect();
          controls.dispose();
          object.traverse((o) => {
            if (o instanceof T.Mesh) {
              o.geometry.dispose();
              for (const mat of [o.material].flat()) {
                for (const prop of Object.values(mat))
                  if (prop instanceof T.Texture) prop.dispose();
                mat.dispose();
              }
            }
          });
          renderer.dispose();
          renderer.forceContextLoss();
          canvas.remove();
        };
      })
      .catch(() => {
        if (!dead) {
          setError(true);
          ready();
        }
      });
    return () => {
      dead = true;
      dispose();
    };
  }, [b.src]);
  useEffect(() => {
    const c = controller.current;
    if (!c) return;
    c.controls.enabled = active;
    if (!clips.length) return;
    if (!playing) return;
    c.mixer.clipAction(c.object.animations[index]).play();
    let last = performance.now(),
      frame = 0;
    function animate(now: number) {
      if (!c) return;
      c.mixer.update(Math.min(0.1, (now - last) / 1000));
      c.draw();
      last = now;
      frame = requestAnimationFrame(animate);
    }
    animate(last);
    return () => cancelAnimationFrame(frame);
  }, [playing, active, clips, index]);
  return (
    <div
      ref={host}
      className={"model " + (active ? "active" : "")}
      data-interact={active || undefined}
    >
      {error ? (
        <span>{t("Не удалось открыть модель")}</span>
      ) : (
        !controller.current && <Box />
      )}
      {!error && (
        <div className="mediaControls" data-interact>
          <button
            title={t("Вращать модель")}
            className={active ? "chosen" : ""}
            onClick={() => toggle(!active)}
          >
            <Rotate3D />
          </button>
          {clips.length > 0 && (
            <>
              <button
                title={playing ? t("Пауза") : t("Запустить анимацию")}
                onClick={() => play(!playing)}
              >
                {playing ? <Pause /> : <Play />}
              </button>
              <select
                value={index}
                onChange={(e) => {
                  controller.current?.mixer.stopAllAction();
                  pick(+e.target.value);
                }}
              >
                {clips.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}
    </div>
  );
}
