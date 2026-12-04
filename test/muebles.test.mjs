import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS, eligibleKinds, productById } from "../src/kinds.mjs";
import { loadKnowledge } from "../src/knowledge.mjs";
import { buildPhotoPrompt, isFurnitureSlide, qaPrompt } from "../src/photo.mjs";
import { APPLICATIONS, applicationById, chooseDirectives } from "../src/variety.mjs";
import { chooseFormat, chooseTopic, rolesFor } from "../src/design.mjs";
import { chooseKinds } from "../src/kinds.mjs";

// Variedad de mobiliario (isla curva, mueble de baño, consola, gabinete curvo colgado…) con la regla del cliente: la piedra es una lámina
// delgada sobre carpintería, JAMÁS un bloque grueso.

const kb = loadKnowledge();
const MATS = kb.materials.map((m) => m.nombre);
const topic = (id) => kb.topicById.get(id);
const NEW_IDS = ["isla-curva", "vanity-colgante", "vanity-curvo", "gabinete-curvo", "aparador-curvo", "consola-curva", "mueble-tv-colgante", "mesitas-colgantes", "isla-vestidor"];
const BLOCKY = /\b(solid|block|slab|monolith|monolithic|chunky|waterfall|thick|thickness|open|opened|visible edge)\b/i;

test("el catálogo de mobiliario cubre isla, vanity, isla curva, consola y gabinete curvo colgado, siempre como piel delgada y frentes cerrados", () => {
  for (const id of NEW_IDS) {
    const a = applicationById.get(id), p = productById.get(id);
    assert.ok(a && p, `${id} debe existir como aplicación y como mueble de estudio`);
    assert.equal(a.cat, "mobiliario", id);
    assert.match(a.en, /closed/i, id);
    assert.match(p.en, /closed/i, id);
  }
  // Nada del catálogo de mobiliario (ni de aplicaciones ni de estudio) puede pedir un bloque, losa o tapa gruesa.
  for (const a of APPLICATIONS.filter((x) => x.cat === "mobiliario")) assert.doesNotMatch(a.en, BLOCKY, a.id);
  for (const p of PRODUCTS) assert.doesNotMatch(p.en, BLOCKY, p.id);
  // Lo pedido por el cliente.
  for (const id of ["isla", "isla-curva", "vanity", "consola", "gabinete-curvo"]) assert.ok(applicationById.has(id), id);
  // Las piezas colgadas se fijan a la pared: nunca «flotan».
  for (const p of PRODUCTS.filter((x) => x.base === "wall")) assert.match(p.en, /wall-(mounted|hung)/, p.id);
  for (const p of PRODUCTS) assert.doesNotMatch(p.en, /floating/i, p.id);
});

test("los temas nuevos de mobiliario usan solo aplicaciones y hechos oficiales y no mezclan muros", () => {
  const nuevos = ["isla-curva", "vanity-colgante", "gabinetes-curvos", "aparadores-curvos", "muebles-suspendidos", "isla-vestidor", "frentes-abren-cierran"].map(topic);
  for (const t of nuevos) {
    assert.ok(t, "tema existente");
    for (const id of t.facts) assert.ok(kb.byId.has(id), `${t.id} → ${id}`);
    // Un proyecto real (Wittman) no puede ser tema de un mueble generado con IA: la política prohíbe simular proyectos.
    assert.ok(!t.facts.some((id) => id.startsWith("proyecto-")), `${t.id}: no cita proyectos reales`);
    for (const id of t.apps) assert.equal(applicationById.get(id)?.cat, "mobiliario", `${t.id} → ${id}`);
  }
});

test("el prompt de un mueble describe carpintería con piel delgada, no un panel de pared ni un bloque", () => {
  const d = chooseDirectives({ count: 1, posts: {}, seed: "mb", topicApps: ["isla-curva"], kinds: ["interior"], topic: topic("isla-curva"), materials: MATS })[0];
  assert.equal(d.cat, "mobiliario");
  const slide = { layout: "A", directive: d, scene: { stone_material: MATS[0], space: "a modern kitchen", furniture_and_materials: "x", light: "y", camera: "z", stone_application: d.application } };
  assert.ok(isFurnitureSlide(slide));
  const p = buildPhotoPrompt(slide, kb);
  assert.match(p, /thin stone cladding only a few millimetres thick/); assert.match(p, /never a solid block/);
  // La regla maestra del cliente se conserva palabra por palabra: sin cantos ni espesor visibles.
  assert.match(p, /no visible stone edges, no cut edges and no thickness visible anywhere/); assert.match(p, /Doors and cabinet fronts are closed/);
  assert.doesNotMatch(p, /paper-thin|razor-thin/);
  assert.doesNotMatch(p, /floor to ceiling and side to side/); assert.doesNotMatch(p, /one monolithic surface/i);
  assert.match(p, /wall-mounted piece is fixed flush to the wall/);
  // Un plan guardado antes de existir `cat` se reconoce por su appId.
  assert.ok(isFurnitureSlide({ directive: { appId: "consola" } }));
  // Los muros siguen igual.
  const wall = chooseDirectives({ count: 1, posts: {}, seed: "mw", topicApps: ["tv-wall"], kinds: ["interior"], topic: topic("tv-wall"), materials: MATS })[0];
  const wp = buildPhotoPrompt({ layout: "A", directive: wall, scene: { stone_material: MATS[0], space: "s", furniture_and_materials: "x", light: "y", camera: "z", stone_application: wall.application } }, kb);
  assert.match(wp, /floor to ceiling and side to side/); assert.doesNotMatch(wp, /thin stone cladding/);
});

test("el mueble de estudio colgado se fija a la pared y el de suelo se apoya en el suelo; ambos con la regla de piel delgada", () => {
  const dir = (id) => chooseDirectives({ count: 1, posts: {}, seed: `st-${id}`, topicApps: [id], kinds: ["estudio"], topic: topic("gabinetes-curvos"), materials: MATS })[0];
  const wall = dir("gabinete-curvo");
  assert.equal(wall.product.base, "wall");
  const wp = buildPhotoPrompt({ layout: "E", directive: wall, scene: { stone_material: wall.material } }, kb);
  assert.match(wp, /hangs on the backdrop wall/); assert.doesNotMatch(wp, /stands on the floor/); assert.match(wp, /thin stone cladding only a few millimetres thick/); assert.match(wp, /no thickness visible anywhere/); assert.doesNotMatch(wp, /paper-thin|razor-thin/);
  assert.doesNotMatch(wp, /at plinth height/);
  const floor = dir("aparador-curvo");
  assert.match(buildPhotoPrompt({ layout: "E", directive: floor, scene: { stone_material: floor.material } }, kb), /stands on the floor/);
});

test("el inspector rechaza el bloque macizo en muebles (interior y estudio), pero no en muros, texturas ni manos, y no confunde un mueble colgado con una pieza flotando", () => {
  // Un muro, una columna o una chimenea de piedra NO deben rechazarse por «bloque»: la regla solo se activa para mobiliario.
  assert.doesNotMatch(qaPrompt("A"), /BLOQUE macizo/);
  assert.doesNotMatch(qaPrompt("A", { furniture: false }), /BLOQUE macizo/);
  for (const q of [qaPrompt("A", { furniture: true }), qaPrompt("E", { kind: "estudio" }), qaPrompt("M", { kind: "plano" })]) {
    assert.match(q, /BLOQUE macizo/); assert.match(q, /revestimiento delgado/);
    assert.match(q, /fijado a la pared/);
  }
  for (const q of [qaPrompt("C", { furniture: true }), qaPrompt("G", { furniture: true }), qaPrompt("I", { kind: "manos", furniture: true })]) assert.doesNotMatch(q, /BLOQUE macizo/);
  assert.match(qaPrompt("A", { furniture: true }), /fijado a la pared/);
});

test("el plano con cotas nunca recibe un mueble curvo", () => {
  // Tema solo de muebles curvos: el plano no es elegible (dibuja un rectángulo).
  assert.ok(!eligibleKinds({ ...topic("gabinetes-curvos"), apps: ["gabinete-curvo", "vanity-curvo"] }, { plano: true }).includes("plano"));
  assert.ok(eligibleKinds(topic("muebles-suspendidos"), { plano: true }).includes("plano"));
  for (let n = 0; n < 200; n++) {
    const d = chooseDirectives({ count: 3, posts: {}, seed: `pl-${n}`, topicApps: topic("muebles-suspendidos").apps, kinds: ["estudio", "plano", "interior"], topic: topic("muebles-suspendidos"), materials: MATS });
    for (const x of d.filter((y) => y.product)) assert.ok(!productById.get(x.product.id).curved, `seed ${n}: ${x.product.id}`);
  }
  // Sin tema, el post con plano tampoco elige un mueble curvo.
  for (let n = 0; n < 200; n++) {
    const d = chooseDirectives({ count: 2, posts: {}, seed: `pn-${n}`, kinds: ["plano", "estudio"], materials: MATS });
    for (const x of d) assert.ok(!productById.get(x.product.id).curved, `seed ${n}: ${x.product.id}`);
  }
});

test("el mobiliario pesa más que antes frente a los muros en el feed (la queja era «mucha pared»)", () => {
  const posts = {};
  const cnt = {};
  let interiors = 0;
  for (let d = 0; d < 250; d++) {
    const date = `2028-01-${String(d).padStart(4, "0")}`;
    const { topic: t } = chooseTopic(kb, posts, date);
    const count = chooseFormat(date).count;
    const roles = rolesFor(count);
    const hist = Object.values(posts).flatMap((p) => p.slides.map((s) => s.directive)).reverse().slice(0, 10);
    const kinds = chooseKinds({ roles, topic: t, history: hist, seed: date });
    const dirs = chooseDirectives({ count, posts, seed: date, topicApps: t.apps ?? [], kinds, topic: t, materials: MATS });
    posts[date] = { status: "published", date, publishedAt: date, topicId: t.id, slides: dirs.map((directive) => ({ directive })) };
    for (const x of dirs) if (x.kind === "interior") { interiors++; cnt[x.cat] = (cnt[x.cat] ?? 0) + 1; }
  }
  const furniture = cnt.mobiliario / interiors, walls = cnt.muros / interiors;
  assert.ok(furniture >= 0.27, `mobiliario ${(furniture * 100).toFixed(1)} % de los interiores (antes ≈ 15 %)`);
  assert.ok(walls >= 0.15 && walls <= 0.35, `los muros siguen presentes: ${(walls * 100).toFixed(1)} %`);
});

test("las aplicaciones de mobiliario pasan las reglas de escena del validador (si no, ese día no habría publicación)", async () => {
  const { validatePlan } = await import("../src/validate.mjs");
  const mk = (a) => ({
    angle: "Mobiliario a medida", fact_ids: ["app-mobiliario", "peso-2"],
    caption: { problem: "Un mueble de piedra casi siempre es pesado y difícil de mover.", solution: "Con MILLIMETER los frentes son piedra natural de 1 a 5 mm.", bullets: ["Frentes que abren y cierran", "1 a 5 mm de espesor", "Formatos a medida", "Piedra 100 % natural"], cta_question: "¿Qué mueble estás diseñando?", hashtags: ["#Mobiliario", "#Interiorismo", "#Arquitectura"] },
    slides: [
      { eyebrow: "Mobiliario a medida", title1: "Piedra que abre", title2: "y cierra.", subtitle: "Frentes de piedra natural en muebles a medida.", alt_text: "Un mueble a medida con frentes de piedra natural cerrados.", scene: { stone_material: "Dark Emperador", stone_application: a.en, space: a.spaces[0], furniture_and_materials: "warm oak floor and linen curtains", light: "soft morning sun", camera: "straight-on view at eye level" } },
      { eyebrow: "Peso", title1: "Hasta 90 % menos", title2: "de peso.", subtitle: "Menos carga sobre la estructura.", alt_text: "Textura de piedra natural a cuadro completo.", big: "90 %", bigLabel: "menos peso", scene: { stone_material: "Dark Emperador" } },
      { eyebrow: "Tu proyecto", title1: "Cuéntanos qué", title2: "estás proyectando.", subtitle: "Revisamos el detalle constructivo contigo.", alt_text: "Muestra circular de piedra natural.", scene: { stone_material: "Dark Emperador" } },
    ],
  });
  for (const a of APPLICATIONS.filter((x) => x.cat === "mobiliario")) {
    const r = validatePlan(mk(a), { kb, roles: ["gancho", "dato", "cta"], layouts: ["E", "C", "G"], recent: [], directives: [{ kind: "interior", material: "Dark Emperador", application: a.en, space: a.spaces[0] }] });
    assert.deepEqual(r.problems, [], a.id);
  }
});
