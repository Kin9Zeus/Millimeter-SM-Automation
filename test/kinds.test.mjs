import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { cfg } from "../src/config.mjs";
import { INFO_DATA, PLANO_BOX, PLANO_LEGEND, THEME_IDS, composeSlide, planGeometry } from "../src/compose.mjs";
import { withDirectives } from "../src/content.mjs";
import { chooseLayouts, rolesFor } from "../src/design.mjs";
import { AVATAR_LAYOUTS, pickAvatarSlide } from "../src/avatar.mjs";
import { ANGLES, BACKDROPS, DESKS, INFO_VARIANTS, KINDS, PRODUCTS, STAGES, chooseKinds, eligibleKinds as eligibleKindsRaw, infoVariantsFor, kindOf, productById } from "../src/kinds.mjs";
import { loadKnowledge } from "../src/knowledge.mjs";
import { buildPhotoPrompt, qaPrompt } from "../src/photo.mjs";
import { validatePlan } from "../src/validate.mjs";
import { chooseDirectives, directiveHistory } from "../src/variety.mjs";

const kb = loadKnowledge();
const MATS = kb.materials.map((m) => m.nombre);
const numbersIn = (s) => (String(s).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));
const corpusNumbers = new Set(numbersIn(kb.corpus));
const topic = (id) => kb.topicById.get(id);
// Las pruebas de elegibilidad y de variedad trabajan con el plano activado; el valor por defecto (apagado) se prueba aparte.
const eligibleKinds = (t) => eligibleKindsRaw(t, { plano: true });

test("los catálogos de tipos de pieza son coherentes y respetan el realismo", () => {
  assert.deepEqual(KINDS.map((k) => k.id), ["interior", "estudio", "plano", "manos", "info"]);
  assert.equal(cfg.kinds.plano, false, "el plano con cotas nace apagado hasta que el cliente valide la ficha");
  for (const list of [BACKDROPS, ANGLES, DESKS]) assert.equal(new Set(list).size, list.length);
  assert.ok(BACKDROPS.length >= 5 && ANGLES.length >= 4 && DESKS.length >= 5 && PRODUCTS.length >= 8);
  assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, PRODUCTS.length);
  for (const p of PRODUCTS) {
    assert.ok(productById.has(p.id));
    assert.ok(p.dims.w > 0 && p.dims.h > 0 && p.dims.d > 0 && p.dims.d <= p.dims.w * 1.2, p.id);
    assert.ok(p.doors + p.drawers > 0, `${p.id} necesita frentes`);
    assert.match(p.en, /closed/i, p.id); // frentes cerrados: la IA falla con puertas abiertas
    assert.doesNotMatch(p.en, /\b(open|opened|visible edge|thick)\b/i, p.id);
  }
  // La muestra de las manos siempre de frente: ningún canto ni espesor.
  for (const d of DESKS) assert.doesNotMatch(d, /(thick|thickness|edge|edges)/i, d);
  for (const s of STAGES) assert.doesNotMatch(s, /\b(stone|marble|travertine)\b/i, s);
});

test("las cifras de las infografías y de la ficha del plano existen en la base oficial", () => {
  const nums = [
    ...INFO_DATA.espesor.rows.flatMap((r) => numbersIn(r.value)),
    ...INFO_DATA.peso.bars.flatMap((b) => [...numbersIn(b.value), ...numbersIn(b.sub)]),
    ...PLANO_LEGEND.flatMap(numbersIn),
  ];
  assert.ok(nums.length >= 10);
  for (const n of nums) assert.ok(corpusNumbers.has(n), `la cifra ${n} no está en la base oficial`);
  // Las barras a escala son proporcionales a la cifra más alta de cada rango oficial.
  assert.deepEqual(INFO_DATA.peso.bars.map((b) => b.scale), [73, 20, 5]);
  assert.deepEqual(INFO_DATA.espesor.rows.map((r) => r.mm), [20, 5, 1]);
  // Cada variante exige que el tema cite los hechos que respaldan sus cifras.
  for (const v of INFO_VARIANTS) for (const id of v.needs) assert.ok(kb.byId.has(id), `${v.id} → ${id}`);
});

test("cada tema solo admite los tipos de pieza que tienen sentido con lo que cuenta", () => {
  assert.deepEqual(eligibleKinds(topic("puertas")), ["interior"], "puertas y paneles no son un mueble en estudio");
  assert.ok(eligibleKinds(topic("aparadores-consolas")).includes("estudio") && eligibleKinds(topic("aparadores-consolas")).includes("plano"));
  assert.ok(eligibleKinds(topic("comparativa")).includes("info"));
  assert.ok(infoVariantsFor(topic("cuanto-pesa")).some((v) => v.id === "peso"));
  assert.ok(!eligibleKinds(topic("contacto-proceso")).includes("estudio"), "un tema de contacto no muestra un mueble suelto");
  assert.ok(eligibleKinds(topic("contacto-proceso")).includes("manos") && eligibleKinds(topic("contacto-proceso")).includes("plano"));
  for (const t of kb.topics.filter((x) => x.tipo === "salud")) assert.ok(!eligibleKinds(t).some((k) => ["estudio", "plano"].includes(k)), t.id);
  // La infografía solo llega a temas de datos, concepto o huella, o a los que ya citan los hechos de sus cifras.
  for (const t of kb.topics) if (eligibleKinds(t).includes("info")) assert.ok(["dato", "concepto", "huella"].includes(t.tipo) || infoVariantsFor(t).length > 0, t.id);
  assert.ok(!eligibleKinds(topic("contacto-proceso")).includes("info") && !eligibleKinds(topic("puertas")).includes("info"));
});

test("chooseKinds: determinista, una idea del cliente es siempre interior y se respetan los topes por post", () => {
  const roles = rolesFor(6);
  const t = topic("aparadores-consolas");
  assert.deepEqual(chooseKinds({ roles, topic: t, seed: "x", plano: true }), chooseKinds({ roles, topic: t, seed: "x", plano: true }));
  assert.ok(chooseKinds({ roles, topic: t, seed: "x", free: true, plano: true }).every((k) => k === "interior"));
  for (let n = 0; n < 300; n++) {
    const k = chooseKinds({ roles, topic: t, seed: `cap-${n}`, plano: true });
    assert.ok(k.filter((x) => x === "estudio").length <= 2, `estudio ×${k.filter((x) => x === "estudio").length}`);
    for (const one of ["plano", "manos", "info"]) assert.ok(k.filter((x) => x === one).length <= 1, one);
  }
});

test("la variedad real: el feed ya no es solo interiores y cada tipo sale con frecuencia razonable", () => {
  const count = Object.fromEntries(KINDS.map((k) => [k.id, 0]));
  let total = 0;
  const posts = {};
  for (let n = 0; n < 300; n++) {
    const tp = kb.topics[n % kb.topics.length];
    const roles = rolesFor(1 + (n % 6) || 1);
    const kinds = chooseKinds({ roles, topic: tp, history: directiveHistory(posts), seed: `cov-${n}`, plano: true });
    const allowed = new Set(eligibleKinds(tp));
    for (const k of kinds) { assert.ok(allowed.has(k), `${tp.id}: ${k} no permitido`); count[k]++; total++; }
    posts[`p${n}`] = { status: "published", date: `2026-${String(1 + Math.floor(n / 28)).padStart(2, "0")}-${String(1 + (n % 28)).padStart(2, "0")}`, slides: kinds.map((k) => ({ directive: { kind: k } })) };
  }
  const share = (k) => count[k] / total;
  assert.ok(share("interior") > 0.3 && share("interior") < 0.65, `interior ${share("interior").toFixed(2)}`);
  for (const k of ["estudio", "plano", "manos", "info"]) assert.ok(share(k) > 0.04, `${k} solo ${(share(k) * 100).toFixed(1)} %`);
});

test("los layouts siguen al tipo: plano → M, infografía → N y ningún estudio o muestra cae en texturas ni cifras", () => {
  const seen = { estudio: new Set(), manos: new Set(), interior: new Set() };
  for (let n = 0; n < 600; n++) {
    const roles = rolesFor(6);
    const kinds = chooseKinds({ roles, topic: topic("comparativa"), seed: `lk-${n}`, plano: true });
    const layouts = chooseLayouts(roles, {}, `lk-${n}`, { kinds });
    layouts.forEach((l, i) => {
      if (kinds[i] === "plano") assert.equal(l, "M");
      else if (kinds[i] === "info") assert.equal(l, "N");
      else {
        assert.ok(!["M", "N"].includes(l), `${kinds[i]} con ${l}`);
        if (kinds[i] !== "interior") assert.ok(!["C", "G", "L"].includes(l), `${kinds[i]} con ${l}`);
        seen[kinds[i]]?.add(l);
      }
    });
  }
  assert.ok(seen.estudio.size >= 5 && seen.manos.size >= 5, "los estudios y las muestras usan varios layouts");
});

test("directivas de otros tipos: un mueble por post, sin habitación y con el gráfico que respalda el tema", () => {
  const t = topic("aparadores-consolas");
  const kinds = ["estudio", "plano", "interior", "estudio"];
  for (let n = 0; n < 100; n++) {
    const d = chooseDirectives({ count: 4, posts: {}, seed: `d-${n}`, topicApps: t.apps ?? [], kinds, topic: t, materials: MATS });
    assert.deepEqual(d.map((x) => x.kind), kinds);
    const pieces = d.filter((x) => x.product);
    assert.equal(new Set(pieces.map((x) => x.product.id)).size, 1, "el estudio y el plano muestran el mismo mueble");
    for (const x of pieces) {
      assert.ok(productById.has(x.product.id) && x.backdrop && x.angle && x.stage);
      assert.equal(x.arch, null); assert.equal(x.decor, null); assert.equal(x.space, null); assert.equal(x.application, null);
      assert.ok(MATS.includes(x.material));
    }
    const planoD = d.find((x) => x.kind === "plano");
    assert.match(planoD.angle, /straight-on frontal/);
    assert.match(planoD.stage, /alone/);
    assert.equal(d.find((x) => x.kind === "interior").kind, "interior");
    assert.ok(d.find((x) => x.kind === "interior").arch);
  }
  const t2 = topic("comparativa");
  const di = chooseDirectives({ count: 1, posts: {}, seed: "i", kinds: ["info"], topic: t2, materials: MATS })[0];
  assert.ok(infoVariantsFor(t2).some((v) => v.id === di.info.variant));
  const dm = chooseDirectives({ count: 1, posts: {}, seed: "m", kinds: ["manos"], topic: t2, materials: MATS })[0];
  assert.ok(DESKS.includes(dm.desk));
  // Una idea del cliente ignora los tipos: la idea ya fija qué se muestra.
  assert.ok(chooseDirectives({ count: 2, posts: {}, seed: "f", free: true, kinds: ["estudio", "info"] }).every((x) => x.kind === "interior"));
});

test("withDirectives: en los tipos que no son interior la escena se reduce al material", () => {
  const d = chooseDirectives({ count: 1, posts: {}, seed: "w", kinds: ["estudio"], topic: topic("aparadores-consolas"), materials: MATS })[0];
  assert.deepEqual(withDirectives({ stone_material: MATS[0], space: "x", camera: "y" }, d), { stone_material: MATS[0] });
});

test("prompts de imagen: el mueble va sobre fondo blanco, las manos sin rostro y la muestra de frente", () => {
  const dir = (kind) => chooseDirectives({ count: 1, posts: {}, seed: `pp-${kind}`, kinds: [kind], topic: topic("aparadores-consolas"), materials: MATS })[0];
  const studio = dir("estudio");
  const sP = buildPhotoPrompt({ layout: "E", directive: studio, scene: { stone_material: studio.material } }, kb);
  assert.ok(sP.includes(studio.product.en) && sP.includes(studio.backdrop) && sP.includes(studio.angle));
  assert.match(sP, /CLOSED/); assert.match(sP, /NOT stone/); assert.match(sP, /No people/); assert.doesNotMatch(sP, /warm oak wood and smooth plaster/);
  const manos = dir("manos");
  const mP = buildPhotoPrompt({ layout: "I", directive: manos, scene: { stone_material: manos.material } }, kb);
  assert.ok(mP.includes(manos.desk)); assert.match(mP, /no face/i); assert.match(mP, /NO edge/); assert.match(mP, /blank/);
  // La variante simplificada del estudio vuelve a una vista frontal.
  assert.match(buildPhotoPrompt({ layout: "E", directive: studio, simplified: true, scene: { stone_material: studio.material } }, kb), /perfectly straight-on frontal view/);
  // Si el estudio no pasa el control, el último recurso sigue siendo el primer plano de la piedra (sin mueble ni escritorio).
  const fb = buildPhotoPrompt({ layout: "M", directive: studio, macroFallback: true, scene: { stone_material: studio.material } }, kb);
  assert.match(fb, /extreme close-up/); assert.ok(!fb.includes(studio.product.en));
  // El inspector: el estudio no rechaza fondos blancos; las manos sí se esperan.
  assert.doesNotMatch(qaPrompt("E", { kind: "estudio" }), /bordes blancos|letterbox/i);
  assert.match(qaPrompt("M", { kind: "plano" }), /frontal/);
  assert.match(qaPrompt("I", { kind: "manos" }), /ÚNICAMENTE una o dos manos/);
  assert.doesNotMatch(qaPrompt("I", { kind: "manos" }), /Hay personas, manos/);
  assert.match(qaPrompt("A"), /Hay personas/); // el interior no cambió
});

const okPlan = (kind, over = {}) => ({
  angle: "Del plano a la pieza a medida", fact_ids: ["app-mobiliario", "proyecto-planos"],
  caption: { problem: "Antes cada mueble de piedra dependía de planos pesados.", solution: "Con MILLIMETER los frentes de 5 mm abren y cierran y se desarrollan a medida.", bullets: ["Frentes que abren y cierran", "Formatos a medida", "Planos de taller incluidos", "Misma piedra, otro peso"], cta_question: "¿Qué mueble estás diseñando?", hashtags: ["#Mobiliario", "#Diseño", "#PiedraNatural"] },
  slides: [{ eyebrow: "Mobiliario a medida", title1: "Del plano", title2: "a la pieza.", subtitle: "Frentes de piedra que abren y cierran.", alt_text: "Mueble con frentes de piedra y su plano técnico.", scene: { stone_material: MATS[0] }, ...over }],
});

test("validación: los tipos distintos de interior no exigen escena completa, pero siguen sin admitir medidas ni procesos inventados", () => {
  const kinds = ["estudio", "plano", "manos", "info"];
  for (const kind of kinds) {
    const directives = [{ kind, material: MATS[0] }];
    const ctx = { kb, roles: ["unico"], layouts: [{ estudio: "E", plano: "M", manos: "I", info: "N" }[kind]], recent: [], directives };
    assert.deepEqual(validatePlan(okPlan(kind), ctx).problems, [], kind);
    // Medidas inventadas: el número no está en la base.
    assert.ok(validatePlan(okPlan(kind, { subtitle: "Un aparador de 1800 mm de ancho." }), ctx).problems.some((p) => p.includes("1800")), kind);
    // Procesos de taller, cantera o instalación simulados.
    for (const bad of ["Así se instala en tu obra.", "Mira nuestro taller en acción.", "Nuestros instaladores lo montan."]) assert.ok(validatePlan(okPlan(kind, { subtitle: bad }), ctx).problems.some((p) => p.includes("no permitido")), bad);
    // La escena del modelo tampoco puede traer personas en los interiores... pero estos tipos ni la usan.
    assert.ok(validatePlan(okPlan(kind, { scene: { stone_material: "Inexistente" } }), ctx).problems.length > 0);
  }
});

test("el plano cabe en su caja para cada mueble y las cotas son las del diseño de referencia", () => {
  const box = PLANO_BOX;
  for (const p of PRODUCTS) {
    const m = { ...p, ...p.dims };
    const g = planGeometry(m, box);
    assert.ok(g.s > 0.05, `${p.id}: escala ${g.s}`);
    const right = g.mode === "side" ? g.px + m.w * g.s + 80 : g.ex + m.w * g.s + 80;
    const bottom = g.mode === "side" ? g.ey + Math.max(m.h, m.d) * g.s + 28 : g.py + m.d * g.s + 28;
    assert.ok(right <= box.x + box.w + 0.5, `${p.id}: se sale por la derecha (${right})`);
    assert.ok(bottom <= box.y + box.h + 0.5, `${p.id}: se sale por abajo (${bottom})`);
    assert.ok(g.ex >= box.x && g.ey >= box.y);
  }
});

test("los layouts M y N componen con todos los muebles, variantes y temas y entregan JPEG 1440×1920", async () => {
  const photo = await sharp({ create: { width: 1440, height: 1920, channels: 3, background: "#f6f6f4" } }).jpeg().toBuffer();
  const text = { eyebrow: "Mobiliario a medida · 1 y 5 mm", title1: "Frentes de piedra que", title2: "abren y cierran.", subtitle: "Piedra natural en frentes y puertas con herrajes estándar, peso compatible.", closing: "MILLIMETERSOUTHAMERICA.COM" };
  const check = async (layout, slide) => { const meta = await sharp(await composeSlide(layout === "N" ? null : photo, layout, slide)).metadata(); assert.deepEqual([meta.format, meta.width, meta.height], ["jpeg", 1440, 1920], `${layout}`); };
  for (const p of PRODUCTS) await check("M", { ...text, directive: { kind: "plano", product: { ...p, ...p.dims } }, look: { theme: THEME_IDS[PRODUCTS.indexOf(p) % THEME_IDS.length] } });
  for (const variant of INFO_VARIANTS.map((v) => v.id)) for (const theme of THEME_IDS) await check("N", { ...text, directive: { kind: "info", info: { variant } }, look: { theme } });
  await assert.rejects(() => composeSlide(photo, "M", { ...text, directive: { kind: "plano" } }), /directive\.product/);
});

test("planes guardados antes de los tipos de pieza se tratan como interiores", () => {
  assert.equal(kindOf({ layout: "B" }), "interior");
  assert.equal(kindOf({ directive: { appId: "tv-wall" } }), "interior");
  assert.deepEqual(directiveHistory({ a: { status: "published", date: "2026-11-01", slides: [{ directive: { appId: "tv-wall" } }] } }).map((d) => d.kind ?? "interior"), ["interior"]);
  const roles = rolesFor(3);
  const old = { a: { status: "published", date: "2026-11-01", slides: [{ layout: "B", directive: { appId: "tv-wall" } }] } };
  assert.equal(chooseKinds({ roles, topic: topic("comparativa"), history: directiveHistory(old), seed: "old", plano: true }).length, 3);
});

test("Oscar solo aparece en piezas de interior", () => {
  const on = { enabled: true, chance: 1, minGapDays: 4, forceNext: true };
  const slides = [{ layout: "E", directive: { kind: "estudio" } }, { layout: "M", directive: { kind: "plano" } }, { layout: "I", directive: { kind: "manos" } }, { layout: "N", directive: { kind: "info" } }];
  assert.equal(pickAvatarSlide({ slides, date: "2026-12-01", rand: () => 0, settings: on, available: true }), null);
  assert.ok(AVATAR_LAYOUTS.has("E"));
  slides.push({ layout: "B", directive: { kind: "interior" } });
  assert.equal(pickAvatarSlide({ slides, date: "2026-12-01", rand: () => 0, settings: on, available: true }), 4);
});

// ---- Flujo completo del plan con un modelo simulado: prompt, validación, escenas por tipo y layouts ----
test("createDailyPlan con todos los tipos: el prompt, la validación y las escenas funcionan de extremo a extremo", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const prev = { dir: cfg.dataDir, plano: cfg.kinds.plano };
  cfg.dataDir = mkdtempSync(join(tmpdir(), "mm-bot-kinds-")); // estado vacío, no el data/ local
  cfg.kinds.plano = true; // el flujo completo se prueba con todos los tipos
  const { createDailyPlan } = await import("../src/content.mjs");
  const grab = (text, re) => text.match(re)?.[1];

  // El «modelo»: lee la ESCENA OBLIGATORIA de cada pieza en el prompt y devuelve un plan válido que la respeta.
  const generate = async ({ system, prompt }) => {
    if (/auditor/i.test(system)) return { approved: true, issues: [] };
    const specs = prompt.split(/\n(?=\s{2}\d+\. rol )/).slice(1).map((blk) => blk.split("\n\n")[0]);
    const count = specs.length;
    const slides = specs.map((blk, i) => {
      const material = grab(blk, /scene\.stone_material = «([^»]+)»/) ?? MATS[0];
      const scene = { stone_material: material };
      if (/scene\.stone_application/.test(blk)) {
        Object.assign(scene, {
          stone_application: grab(blk, /scene\.stone_application = «([^»]+)»/), space: `${grab(blk, /scene\.space debe EMPEZAR por «([^»]+)»/)} with calm proportions`,
          furniture_and_materials: "a linen sofa and a low oak table", light: grab(blk, /scene\.light = «([^»]+)»/), camera: grab(blk, /scene\.camera = «([^»]+)»/),
        });
      }
      return { eyebrow: "Piedra natural", title1: `Titular número ${["uno", "dos", "tres", "cuatro", "cinco", "seis"][i]}`, title2: "con piedra real", subtitle: "Misma piedra, sin el espesor.", big: "90 %", bigLabel: "menos peso", alt_text: "Pieza de MILLIMETER con piedra natural.", scene };
    });
    return {
      angle: "Un ángulo nuevo para el post", fact_ids: ["concepto-1"], idea_notes: "",
      caption: { problem: `Antes la piedra pesaba demasiado: ${"a".repeat(1 + (prompt.length % 7))}.`, solution: "Con MILLIMETER la misma piedra llega en 1 a 5 milímetros.", bullets: ["Menos peso sobre la estructura", "Misma piedra natural", "Curvas y geometrías nuevas", "Instalación más rápida"], cta_question: "¿Qué estás proyectando?", hashtags: ["#Piedra", "#Diseño", "#Arquitectura"] },
      slides: slides.slice(0, count),
    };
  };

  const seenKinds = new Set();
  for (let n = 0; n < 60; n++) {
    const topicSeed = `smoke-${n}`;
    const plan = await createDailyPlan("2026-12-01", { seed: topicSeed, generateJson: generate });
    plan.slides.forEach((s, i) => {
      const kind = s.directive.kind;
      seenKinds.add(kind);
      assert.equal(s.kind, kind);
      if (kind === "plano") assert.equal(s.layout, "M");
      if (kind === "info") assert.equal(s.layout, "N");
      if (kind === "interior") assert.ok(s.directive.arch || s.fromIdea);
      if (kind !== "interior") { assert.deepEqual(Object.keys(s.scene), ["stone_material"]); assert.ok(MATS.includes(s.stoneMaterial)); }
      if (kind === "plano" || kind === "estudio") assert.ok(s.directive.product && productById.has(s.directive.product.id) && s.directive.backdrop);
      if (kind === "info") assert.ok(["espesor", "peso"].includes(s.directive.info.variant));
      assert.equal(s.look.theme === null, !["B", "D", "F", "G", "H", "I", "J", "K", "L", "M", "N"].includes(s.layout));
    });
  }
  for (const k of ["interior", "estudio", "plano", "manos", "info"]) assert.ok(seenKinds.has(k), `en 60 planes nunca salió «${k}»`);
  Object.assign(cfg, { dataDir: prev.dir }); cfg.kinds.plano = prev.plano;
});

test("con KIND_PLANO apagado (por defecto) el plano con cotas nunca sale", () => {
  assert.ok(!eligibleKindsRaw(topic("aparadores-consolas")).includes("plano"));
  assert.ok(eligibleKindsRaw(topic("aparadores-consolas"), { plano: true }).includes("plano"));
  for (let n = 0; n < 300; n++) assert.ok(!chooseKinds({ roles: rolesFor(6), topic: topic("aparadores-consolas"), seed: `off-${n}` }).includes("plano"));
});
