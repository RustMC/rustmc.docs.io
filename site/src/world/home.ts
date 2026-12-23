/*
 * Starts the 3D world on the home page and ties it to the page's controls.
 *
 * The page is complete without any of this: if WebGL 2 is missing or something
 * fails, the still picture stays and the text reads as before.
 */
import * as THREE from "three";
import status from "../data/status.json";
import { addAnimals } from "./animals";
import { fetchFile } from "./common";
import { Crabs, floorBelow } from "./crabs";
import { Director } from "./director";
import { Engine, HALF, type Quality } from "./engine";
import { Explorer } from "./explore";
import { Flight } from "./flight";
import { addLife } from "./life";
import { Race } from "./race";
import { Sound } from "./sound";
import { Stages } from "./stages";
import { Tnt } from "./tnt";
import info from "./world.json";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const seconds = (text: string) => parseFloat(text);
/** Whether the style sheet leaves an element on the page at this size. */
const shown = (element: HTMLElement) => element.getClientRects().length > 0;

export function runHome() {
  const root = document.documentElement;
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) =>
    button.addEventListener("click", async () => {
      await navigator.clipboard.writeText(button.dataset.copy!);
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy"), 1500);
    }),
  );
  // The film also plays where the 3D world cannot run; where it can, the world rests meanwhile.
  let rest = (_: boolean) => {};
  const film = document.querySelector<HTMLDialogElement>("#film"), video = film?.querySelector("video");
  if (film && video) {
    document.querySelectorAll("[data-film]").forEach((b) => b.addEventListener("click", () => {
      film.showModal();
      rest(true);
      video.currentTime = 0;
      video.play().catch(() => {});
    }));
    film.querySelector("button")!.addEventListener("click", () => film.close());
    film.addEventListener("click", (e) => e.target === film && film.close());
    film.addEventListener("close", () => {
      video.pause();
      rest(false);
    });
  }
  const threads = document.querySelectorAll<HTMLButtonElement>("[data-threads]");
  const ours = $<HTMLOutputElement>("ours"), theirs = $<HTMLOutputElement>("theirs");
  let race: Race | null = null;
  const pick = (which: "many" | "few") => {
    const { rustmc, official } = status.loading[which];
    threads.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.threads === which)));
    const cells: Record<string, string> = { "rustmc-mem": rustmc["Peak memory"], "rustmc-cpu": rustmc["CPU time"], "official-mem": official["Peak memory"], "official-cpu": official["CPU time"] };
    for (const [cell, text] of Object.entries(cells)) document.querySelector(`[data-cell="${cell}"]`)!.textContent = text;
    ours.textContent = rustmc["Full view"];
    theirs.textContent = official["Full view"];
    [ours, theirs].forEach((o) => o.parentElement!.classList.add("done"));
    if (race) {
      race.seconds = [seconds(rustmc["Full view"]), seconds(official["Full view"])];
      race.start();
    }
  };
  threads.forEach((b) => b.addEventListener("click", () => pick(b.dataset.threads as "many" | "few")));

  const canvas = $<HTMLCanvasElement>("world"), loading = $("loading");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = matchMedia("(pointer: coarse)").matches;
  const fail = (reason: string) => {
    console.warn("The 3D world is off:", reason);
    root.classList.remove("live");
    root.classList.add("still");
    loading.classList.add("over");
  };
  const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance", stencil: false });
  if (!gl) return fail("no WebGL 2");

  // Graphics built into the processor get the lighter picture.
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  const card = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const strong = !phone && /nvidia|geforce|rtx|radeon (rx|pro)|apple m\d|intel.*arc/i.test(card);
  const quality: Quality = phone
    ? { strong: false, bushy: false, shadows: false, maxScale: 1.1, sharp: 1.6, samples: 0 }
    : strong
      ? { strong, bushy: true, shadows: true, maxScale: 2, sharp: 2, samples: 4 }
      : { strong, bushy: true, shadows: true, maxScale: 1, sharp: 2, samples: 0 };
  let engine: Engine;
  try {
    engine = new Engine(canvas, import.meta.env.BASE_URL.replace(/\/?$/, "/"), quality, remembered());
  } catch (error) {
    return fail(String(error));
  }
  engine.onLevel = remember;
  // Phones and tablets show no loading: the picture stays until the world is whole.
  engine.rising = shown(loading);
  engine.onFail = (reason) => {
    engine.stop();
    if (explorer.active) explorer.leave();
    flight.leave();
    fail(reason);
  };
  // The graphics card can be taken away, for example by a driver update.
  canvas.addEventListener("webglcontextlost", () => engine.onFail?.("the graphics card stopped answering"));
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  const director = new Director(engine, [...document.querySelectorAll<HTMLElement>("[data-scene]")], still);
  const explorer = new Explorer(engine, canvas);
  const flight = new Flight(engine);
  const tnt = new Tnt(engine);
  const sound = new Sound();
  const stages = new Stages(engine);
  /** Somebody flies or walks, so the page does not move the camera. */
  const away = () => explorer.active || flight.active;
  const crabs = new Crabs(engine);
  race = new Race(engine);
  if (still) engine.uniforms.wind.value = 0;

  /* Loading. */
  const [doing, count] = [loading.querySelector("span")!, loading.querySelector("b")!];
  const show = (what: string, part: number, text: string) => {
    doing.textContent = what;
    count.textContent = text;
    loading.style.setProperty("--part", String(part));
    loading.setAttribute("aria-valuenow", String(Math.round(part * 100)));
  };
  engine.onComing = (part) => show("Fetching the world", part, `${Math.round(part * 100)}%`);
  engine.onChunks = (loaded, total) => {
    show("Loading chunks", loaded / total, `${loaded} of ${total}`);
    if (loaded > 40 && engine.rising) root.classList.add("live");
  };
  engine.onReady = ({ lightMs, meshMs }) => {
    root.classList.add("live");
    loading.classList.add("over");
    $("meshed").textContent = `Rust draws this page too: a small Rust program lit these blocks in ${(lightMs / 1000).toFixed(1)} s and found the faces to show in ${(meshMs / 1000).toFixed(1)} s, just now, in your browser.`;
    prepareStages();
    if (!still) addLife(engine);
    addAnimals(engine);
    document.querySelectorAll<HTMLElement>("[data-flight]").forEach((b) => (b.hidden = false));
    $("again").hidden = false;
    if (!phone) document.querySelectorAll<HTMLElement>("[data-explore]").forEach((b) => (b.hidden = false));
    crabs.load(base).then(settle).catch((e) => console.warn("no crabs:", e));
  };

  /** Only where the section is on the page: phones leave it out, a wider window can bring it back. */
  const prepareStages = () => shown($("stages")) && stages.prepare();

  /** Puts the crabs where the camera will find them. */
  function settle() {
    // One big crab greets visitors from the top of the sign.
    const [x0, base0, z0, , tall] = info.sign;
    const greeter = crabs.add(7);
    // The right leg of the M is four blocks wide, 96 blocks in from the left.
    greeter.root.position.set(x0 + 98 - HALF, base0 + tall + info.minY, z0 + 2 - HALF);
    greeter.root.rotation.y = -0.15;
    greeter.play("idle");
    for (const [x, z] of [[-106, 150], [-98, 158], [-92, 140], [-110, 132], [-60, 120], [-40, 108], [-15, 112], [-120, 165]]) crabs.wander(x, z, 2.2);
    // Miners at the mouths of the caves that the plan and the start look into.
    for (const [x, from, z, turn, scale] of [[118, 0, 194, 0.5, 5], [130, -2, 190, -0.7, 4], [122, -36, 192, 0.3, 5], [-116, -44, 195, 0.6, 3.4]]) {
      const y = floorBelow(engine, x, from, z);
      if (y === null) continue;
      const miner = crabs.add(scale);
      miner.root.position.set(x, y, z);
      miner.root.rotation.y = turn;
      miner.light(0.25, 0.35);
      miner.play("mine");
    }
  }

  /* Day and night. */
  const hour = $<HTMLInputElement>("hour");
  const setHour = (value: number, now = false) => {
    hour.value = String(value);
    engine.setHour(value, now);
  };
  setHour(root.dataset.sky === "night" ? 1 : 0.36, true);
  hour.addEventListener("input", () => engine.setHour(+hour.value));
  document.addEventListener("sky", (e) => setHour((e as CustomEvent<boolean>).detail ? 1 : 0.36));

  /* The race starts when it is reached, once, and again on request. */
  let raced = false;
  race.onTick = ([a, b], [doneA, doneB]) => {
    ours.textContent = `${a.toFixed(2)} s`;
    theirs.textContent = `${b.toFixed(2)} s`;
    ours.parentElement!.classList.toggle("done", doneA);
    theirs.parentElement!.classList.toggle("done", doneB);
  };
  $("again").addEventListener("click", () => race!.start());

  /* What changes with the place in the page. */
  const steps = document.querySelectorAll<HTMLElement>(".steps li");
  const marks = document.querySelectorAll<HTMLElement>(".depth li");
  const heightOut = $("height");
  director.onScene = (name) => {
    marks.forEach((m) => m.classList.toggle("now", m.dataset.for === name));
  };
  const pointer = new THREE.Vector2(0, 0), ray = new THREE.Raycaster(), spot = new THREE.Vector3(0, 0, 206);
  const glass = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HALF);
  addEventListener("pointermove", (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true });
  let lastStep = -1, lastHeight = NaN;
  engine.onFrame.push((dt, time) => {
    const weight = (name: string) => director.weight[name] ?? 0;
    const inRace = weight("race");
    if (inRace > 0.92 && !raced && engine.loaded >= info.chunks && !away()) {
      raced = true;
      race!.start();
    }
    if (race!.running && (inRace < 0.5 || away())) {
      race!.stop();
      ours.textContent = `${race!.seconds[0]} s`;
      theirs.textContent = `${race!.seconds[1]} s`;
    }
    if (inRace === 0) raced = false;

    const step = director.scene === "stages" ? director.progress * 4 : director.scene === "race" ? 0 : 3.99;
    stages.show(away() ? 0 : weight("stages"), step, dt);
    const current = Math.min(3, Math.floor(step));
    if (current !== lastStep) {
      lastStep = current;
      steps.forEach((s, i) => s.classList.toggle("now", i === current));
    }

    const under = engine.camera.position.y < 40 ? 1 : 0;
    sound.step(dt, away() ? under : THREE.MathUtils.smoothstep(50 - director.height, 0, 60), engine.uniforms.night.value);
    if (tnt.shake > 0 && explorer.active) {
      engine.camera.position.x += (Math.random() - 0.5) * tnt.shake * 0.5;
      engine.camera.position.y += (Math.random() - 0.5) * tnt.shake * 0.5;
    }
    if (flight.active) return;
    // Underground the daylight fades and the pointer becomes a torch.
    const y = explorer.active ? 100 : director.height;
    const deep = explorer.active ? 0 : THREE.MathUtils.smoothstep(60 - y, 0, 75) * (1 - weight("end"));
    engine.uniforms.daylight.value = 1 - deep * 0.55;
    const torch = engine.uniforms.torch.value as THREE.Vector4;
    if (deep > 0) {
      ray.setFromCamera(pointer, engine.camera);
      const hit = ray.ray.intersectPlane(glass, new THREE.Vector3());
      if (hit) spot.lerp(hit.setZ(HALF + 5), Math.min(1, dt * 10));
      torch.set(spot.x, spot.y, spot.z, deep * (1.5 + 0.1 * Math.sin(time * 9) + 0.06 * Math.sin(time * 23)));
    } else if (!tnt.flashing) torch.w = 0;
    const rounded = Math.round(y);
    if (rounded !== lastHeight) {
      lastHeight = rounded;
      heightOut.textContent = `Y ${rounded}`;
    }
  });

  /* Walking around. */
  const hud = $("hud"), where = $("where"), slots = hud.querySelectorAll(".hotbar li");
  drawTiles(base, hud).catch(() => {});
  let back = 0;
  document.querySelectorAll("[data-explore]").forEach((b) => b.addEventListener("click", () => {
    back = scrollY;
    explorer.enter();
  }));
  const setAway = (active: boolean) => {
    director.enabled = !active;
    root.classList.toggle("exploring", active);
    if (!active) scrollTo({ top: back, behavior: "instant" });
  };
  explorer.onChange = (active) => {
    setAway(active);
    hud.hidden = !active;
    if (!active) tnt.clear();
  };
  explorer.onThrow = () => tnt.throw(engine.camera.position, engine.camera.getWorldDirection(new THREE.Vector3()));
  tnt.onBang = (strength) => sound.bang(strength);

  /* Flying through the caves. */
  const ride = $("ride"), bar = ride.querySelector("i")!, depthOut = ride.querySelector("output")!;
  document.querySelectorAll("[data-flight]").forEach((b) => b.addEventListener("click", () => {
    back = scrollY;
    flight.enter();
  }));
  ride.querySelector("button")!.addEventListener("click", () => flight.leave());
  flight.onChange = (active) => {
    setAway(active);
    ride.hidden = !active;
    if (active) ride.querySelector("button")!.focus();
  };
  flight.onPlace = (part, y) => {
    bar.style.transform = `scaleX(${part})`;
    depthOut.textContent = `Y ${y}`;
  };

  /* Something for the curious. */
  let typed = "";
  document.addEventListener("keydown", (e) => {
    if (e.key.length !== 1 || (e.target as HTMLElement).closest("input, textarea")) return;
    typed = (typed + e.key.toLowerCase()).slice(-4);
    if (typed === "crab") crabs.dance();
  });

  /* Sound. */
  const speaker = $<HTMLButtonElement>("sound");
  speaker.hidden = false;
  speaker.addEventListener("click", () => speaker.setAttribute("aria-pressed", String(sound.toggle())));
  explorer.onSlot = (slot) => slots.forEach((s, i) => s.classList.toggle("now", i === slot));
  explorer.onPlace = (x, y, z, facing) => {
    where.textContent = `XYZ ${x} ${y} ${z}\nChunk ${x >> 4} ${z >> 4}, facing ${facing}\nSeed ${info.seed}, RustMC ${info.version}`;
  };

  addEventListener("resize", () => {
    engine.resize();
    director.measure();
    prepareStages();
  });
  new ResizeObserver(() => director.measure()).observe(document.body);
  rest = (resting) => {
    resting ? engine.stop() : engine.start();
    sound.rest(resting);
  };
  document.addEventListener("visibilitychange", () => rest(document.hidden || !!film?.open));
  engine.start();
  if (import.meta.env.DEV || location.hash === "#debug") Object.assign(window, { engine, director, race, flight, tnt });
}

/*
 * How much detail this device could draw smoothly, kept for the next visit so
 * that the world is smooth from its first picture. Only a small number, and
 * only in this browser; some browsers refuse to keep anything.
 */
const KEPT = "detail";
function remembered() {
  try {
    return Number(localStorage.getItem(KEPT));
  } catch {
    return 0;
  }
}
function remember(level: number) {
  try {
    localStorage.setItem(KEPT, String(level));
  } catch {}
}

/** Lays the block tiles out as one tall picture for the hotbar. */
async function drawTiles(base: string, hud: HTMLElement) {
  const data = new Uint8ClampedArray(await (await fetchFile(base + "world/textures.bin")).arrayBuffer());
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] === 128) {
      // Grass is stored grey; give it the colour of a plain.
      data[i] *= 0.56;
      data[i + 1] *= 0.73;
      data[i + 2] *= 0.31;
      data[i + 3] = 255;
    }
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = data.length / 64;
  canvas.getContext("2d")!.putImageData(new ImageData(data, 16, canvas.height), 0, 0);
  hud.style.setProperty("--tiles", `url(${canvas.toDataURL()})`);
}
