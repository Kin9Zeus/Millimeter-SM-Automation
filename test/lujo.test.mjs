import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS, productById } from "../src/kinds.mjs";
import { loadKnowledge } from "../src/knowledge.mjs";
import { FINISHES, THICKNESS, LUXURY_RULES, finishPhrase, thicknessClause, thicknessFor } from "../src/luxury.mjs";
import { FURNITURE_STONE, validatePlan } from "../src/validate.mjs";
import { auditsThickness, buildPhotoPrompt, inspectPhoto, qaPrompt } from "../src/photo.mjs";
import { APPLICATIONS, applicationById, chooseDirectives } from "../src/variety.mjs";
import { chooseFormat, chooseTopic, rolesFor } from "../src/design.mjs";
import { chooseKinds } from "../src/kinds.mjs";

// Mobiliario de lujo con piedra delgada: el espesor de venta sale de los hechos, la tapa/zócalo/laterales no son piedra y el inspector audita el grosor.

const kb = loadKnowledge();
const MATS = kb.materials.map((m) => m.nombre);
const topic = (id) => kb.topicById.get(id);
const FURNITURE_APPS = APPLICATIONS.filter((a) => a.cat === "mobiliario");
const NEW_IDS = ["comoda", "credenza-alta", "zapatero", "mueble-bar-curvo"];
// Solo se pueden nombrar los espesores oficiales: 1 mm y 5 mm. Nada de cm (salvo «2–3 cm», la piedra tradicional) ni otros mm.
const badThickness = (text) => [...text.replace(/2–3 cm/g, "").matchAll(/(\d+(?:[.,]\d+)?)\s?(mm|cm)\b/gi)].filter((m) => m[2].toLowerCase() !== "mm" || !["1", "5"].includes(m[1])).map((m) => m[0]);
const nums = (s) => (String(s).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", "."));

const interiorSlide = (d) => ({ layout: "A", directive: d, scene: { stone_material: MATS[0], space: "a room", furniture_and_materials: "x", light: "y", camera: "z", stone_application: d.application } });
const studioSlide = (d) => ({ layout: "E", directive: d, scene: { stone_material: d.material } });
const dirFor = (id, kind, seed = id) => chooseDirectives({ count: 1, posts: {}, seed, topicApps: [id], kinds: [kind], topic: topic("frentes-abren-cierran"), materials: MATS })[0];

test("el espesor de venta de cada mueble sale de los hechos oficiales (curvo 1 mm; plano 1 a 5 mm)", () => {
  const f = (id) => kb.byId.get(id).text;
  assert.match(f("app-curvas"), /1 mm/); assert.match(f("app-mobiliario"), /1 y 5 mm/);
  for (const t of Object.values(THICKNESS)) for (const id of t.facts) assert.ok(kb.byId.has(id), id);
  // Cada cifra de espesor que el bot escribe en un prompt existe en la base.
  const allowed = new Set(nums(kb.corpus));
  for (const t of Object.values(THICKNESS)) for (const n of nums(t.mm)) assert.ok(allowed.has(n), `${n} mm no figura en la base`);
  assert.equal(thicknessFor({ curved: true }).mm, "1"); assert.equal(thicknessFor({}).mm, "1 to 5");
  assert.match(thicknessClause({ curved: true }), /1 mm thick/); assert.match(thicknessClause({}), /1 to 5 mm thick/);
});

test("ningún prompt de mueble habla de otro espesor ni pide tapa, zócalo o laterales de piedra", () => {
  for (const p of PRODUCTS) {
    assert.doesNotMatch(p.en, /stone top|stone plinth|stone base/i, p.id);
    if (/\btop\b/.test(p.en)) assert.match(p.en, /top that is not stone/, p.id);
    const d = dirFor(p.id, "estudio", `e-${p.id}`);
    const pr = buildPhotoPrompt(studioSlide(d), kb);
    assert.match(pr, new RegExp(`${p.curved ? "1" : "1 to 5"} mm thick in reality`), p.id);
    assert.match(pr, /ONLY its closed fronts are clad in thin stone cladding/); assert.match(pr, /NEVER stone/);
    assert.match(pr, /FINISH: /); assert.match(pr, /LUXURY CRAFT/);
    // Solo se nombran los espesores oficiales (1 y 5 mm): nada de 2 cm, 10 mm, 1 cm…
    assert.deepEqual(badThickness(pr), [], p.id); assert.doesNotMatch(pr, /inch|centimet/i, p.id);
  }
  for (const a of FURNITURE_APPS) {
    const d = dirFor(a.id, "interior", `i-${a.id}`);
    assert.equal(d.cat, "mobiliario", a.id);
    const pr = buildPhotoPrompt(interiorSlide(d), kb);
    assert.match(pr, /ONLY its closed doors and drawer fronts are clad in thin stone cladding/, a.id);
    assert.match(pr, /The top, sides and plinth are NOT stone/, a.id); assert.match(pr, /FINISH: /, a.id); assert.match(pr, /mm thick in reality/, a.id);
    assert.deepEqual(badThickness(pr), [], a.id);
  }
  // Un mueble curvo declara 1 mm; uno plano, 1 a 5 mm.
  assert.match(buildPhotoPrompt(interiorSlide(dirFor("isla-curva", "interior")), kb), /1 mm thick in reality/);
  assert.match(buildPhotoPrompt(interiorSlide(dirFor("comoda", "interior")), kb), /1 to 5 mm thick in reality/);
});

test("los acabados de lujo no son de piedra, no nombran marcas y evitan palabras que invitan al bloque o al canto", () => {
  assert.ok(FINISHES.length >= 8); assert.equal(new Set(FINISHES.map((f) => f.id)).size, FINISHES.length);
  for (const f of FINISHES) {
    const en = finishPhrase(f, "plinth");
    assert.doesNotMatch(en, /\b(stone|marble|travertine|slab|block|solid|thick|waterfall|edge|open)\b/i, f.id);
    assert.doesNotMatch(en, /\b(minotti|poliform|molteni|b&b|roche|bobois|hermes|armani|cassina|flexform)\b/i, f.id);
    assert.match(en, /no handles|finger grooves/, f.id);
  }
  assert.match(LUXURY_RULES, /hairline reveals/); assert.match(LUXURY_RULES, /NEVER stone/); assert.doesNotMatch(LUXURY_RULES, /paper-thin|razor-thin|bookmatch/i);
});

test("cada mueble recibe un acabado (interior y estudio), los muros no, y los acabados no se repiten dentro del post ni seguidos", () => {
  for (const id of NEW_IDS) {
    const a = applicationById.get(id), p = productById.get(id);
    assert.ok(a && p, id); assert.equal(a.cat, "mobiliario"); assert.match(a.en, /closed/); assert.match(p.en, /closed/);
    assert.doesNotMatch(a.en + p.en, /\b(solid|block|slab|monolith|chunky|waterfall|thick|open)\b/i, id);
  }
  assert.equal(productById.get("mueble-bar-curvo").curved, true);
  assert.ok(!productById.get("comoda").curved);
  const wall = chooseDirectives({ count: 1, posts: {}, seed: "w1", topicApps: ["tv-wall"], kinds: ["interior"], topic: topic("tv-wall"), materials: MATS })[0];
  assert.equal(wall.finish, null);
  const posts = {};
  const seen = new Set();
  let prev = null, repeats = 0;
  for (let n = 0; n < 120; n++) {
    const date = `2029-02-${String(n).padStart(4, "0")}`;
    const dirs = chooseDirectives({ count: 3, posts, seed: date, topicApps: ["comoda", "credenza-alta", "zapatero", "aparador"], kinds: ["estudio", "interior", "estudio"], topic: topic("credenzas-altas"), materials: MATS });
    const ids = dirs.map((d) => d.finishId);
    assert.ok(ids.every(Boolean), "todo mueble lleva acabado");
    assert.equal(ids[0], ids[2], `${date}: el mismo mueble de estudio cambia de acabado`);
    assert.notEqual(ids[0], ids[1], `${date}: el interior repite el acabado del estudio`);
    if (ids[0] === prev) repeats++;
    prev = ids.at(-1); ids.forEach((i) => seen.add(i));
    posts[date] = { status: "published", date, publishedAt: date, slides: dirs.map((directive) => ({ directive })) };
  }
  assert.equal(seen.size, FINISHES.length, "todos los acabados se usan");
  assert.ok(repeats <= 6, `el acabado del último mueble se repite al inicio del siguiente post ${repeats} de 120 veces`);
});

test("el acabado respeta la base de cada pieza: las colgadas y las de patas no reciben zócalo, y todo el post comparte el acabado de su mueble", () => {
  for (const p of PRODUCTS) {
    const d = dirFor(p.id, "estudio", `base-${p.id}`);
    const pr = buildPhotoPrompt(studioSlide(d), kb);
    if (p.base === "plinth") assert.match(d.finish, /a recessed plinth in /, p.id);
    else { assert.doesNotMatch(d.finish, /plinth/, p.id); assert.doesNotMatch(pr, /plinth in /, p.id); }
    if (p.base === "wall") assert.match(pr, /hangs on the backdrop wall/, p.id);
  }
  // Interior: el mismo criterio según la aplicación.
  for (const a of FURNITURE_APPS) {
    const d = dirFor(a.id, "interior", `ib-${a.id}`);
    const wall = /wall-(mounted|hung)/.test(a.en);
    assert.equal(/plinth in /.test(d.finish), !wall && productById.get(a.id)?.base !== "legs", `${a.id}: ${d.finish}`);
    if (wall) assert.doesNotMatch(buildPhotoPrompt(interiorSlide(d), kb), /plinth in /, a.id);
  }
  // Un mueble por post: la foto de estudio y el plano muestran el mismo mueble con el mismo acabado.
  for (let n = 0; n < 40; n++) {
    const ds = chooseDirectives({ count: 3, posts: {}, seed: `same-${n}`, topicApps: ["comoda", "credenza-alta", "zapatero"], kinds: ["estudio", "interior", "plano"], topic: topic("credenzas-altas"), materials: MATS });
    assert.equal(ds[0].product.id, ds[2].product.id); assert.equal(ds[0].finishId, ds[2].finishId); assert.equal(ds[0].finish, ds[2].finish);
    assert.notEqual(ds[1].finishId, ds[0].finishId);
  }
});

test("el inspector audita el espesor del mueble (estudio y interior de mueble) y no los muros, texturas ni manos", () => {
  assert.ok(auditsThickness("E", { kind: "estudio" })); assert.ok(auditsThickness("M", { kind: "plano" })); assert.ok(auditsThickness("A", { furniture: true }));
  for (const [l, o] of [["A", {}], ["C", { furniture: true }], ["G", { furniture: true }], ["I", { kind: "manos", furniture: true }]]) assert.ok(!auditsThickness(l, o), `${l}`);
  for (const q of [qaPrompt("E", { kind: "estudio" }), qaPrompt("M", { kind: "plano" }), qaPrompt("A", { furniture: true })]) {
    assert.match(q, /AUDITORÍA DE ESPESOR/); assert.match(q, /"grosor": "delgado"\|"grueso"/);
    assert.match(q, /voladizo/); assert.match(q, /inglete/); assert.match(q, /cascada/); assert.match(q, /1 a 5 mm/); assert.match(q, /NO se ve de lujo/);
  }
  assert.doesNotMatch(qaPrompt("A"), /AUDITORÍA DE ESPESOR/); assert.doesNotMatch(qaPrompt("A"), /"grosor"/); assert.doesNotMatch(qaPrompt("A"), /NO se ve de lujo/);
  assert.doesNotMatch(qaPrompt("C", { furniture: true }), /AUDITORÍA DE ESPESOR/);
});

test("inspectPhoto: la auditoría «grueso» rechaza aunque ok=true; un mueble se reintenta una vez si el inspector falla; lo demás no", async () => {
  const buf = Buffer.from("x");
  const judge = (...answers) => { const calls = []; const fn = async (req) => { calls.push(req); const a = answers.shift(); if (a instanceof Error) throw a; return a; }; fn.calls = calls; return fn; };
  // «grueso» con ok=true → rechazo con corrección para el siguiente intento.
  let j = judge({ ok: true, issues: [], grosor: "grueso" });
  let r = await inspectPhoto(buf, "E", null, "estudio", true, j);
  assert.equal(r.ok, false); assert.equal(r.grosor, "grueso"); assert.match(r.issues.join(" "), /1–5 mm cladding/);
  // «delgado» → aprobado y registrado.
  r = await inspectPhoto(buf, "A", null, "interior", true, judge({ ok: true, issues: [], grosor: "delgado" }));
  assert.deepEqual(r, { ok: true, issues: [], grosor: "delgado" });
  // Sin el campo no se inventa un veredicto: queda «sin dato» (no se rechaza por omisión del modelo, pero el registro lo dice).
  r = await inspectPhoto(buf, "A", null, "interior", true, judge({ ok: true, issues: [] }));
  assert.equal(r.ok, true); assert.equal(r.grosor, "sin dato");
  // El inspector falla una vez: se reintenta y se usa la segunda respuesta.
  j = judge(new Error("503"), { ok: false, issues: ["thick top"], grosor: "grueso" });
  r = await inspectPhoto(buf, "E", null, "estudio", true, j);
  assert.equal(j.calls.length, 2); assert.equal(r.ok, false);
  // Falla dos veces: se acepta con advertencia (como antes), tras dos intentos.
  j = judge(new Error("503"), new Error("503"));
  r = await inspectPhoto(buf, "E", null, "estudio", true, j);
  assert.equal(j.calls.length, 2); assert.equal(r.ok, true); assert.equal(r.skipped, true);
  // Un muro no se audita ni se reintenta.
  j = judge(new Error("503"));
  r = await inspectPhoto(buf, "A", null, "interior", false, j);
  assert.equal(j.calls.length, 1); assert.equal(r.skipped, true);
  r = await inspectPhoto(buf, "A", null, "interior", false, judge({ ok: true, issues: [] }));
  assert.equal(r.grosor, undefined);
});

test("los temas nuevos de mobiliario usan hechos y aplicaciones oficiales, no citan proyectos reales y solo hablan de 1 y 5 mm", () => {
  const ids = ["comodas-cajones", "credenzas-altas", "recibidor-ordenado", "bar-curvo", "ebanisteria-fina", "mueble-un-milimetro"];
  for (const id of ids) {
    const t = topic(id);
    assert.ok(t, id);
    for (const f of t.facts) assert.ok(kb.byId.has(f), `${id} → ${f}`);
    assert.ok(!t.facts.some((f) => f.startsWith("proyecto-")), `${id}: no cita proyectos reales`);
    for (const a of t.apps) assert.equal(applicationById.get(a)?.cat, "mobiliario", `${id} → ${a}`);
    assert.ok(["1 mm", "1 y 5 mm", "1 a 5 mm"].includes(t.espesor), `${id}: espesor ${t.espesor}`);
    for (const g of t.dato_grande) assert.ok(["1 mm", "1 y 5 mm", "1 a 5 mm"].includes(g), `${id}: dato ${g}`);
  }
  // Auditoría de TODOS los temas con muebles: «1 mm» solo si todos los muebles del tema son curvos (app-curvas); un tema que es solo mobiliario
  // nunca declara un espesor distinto de los vendidos (1 y 5 mm). Así ningún post afirma un grosor que el mueble real no tiene.
  assert.equal(topic("bar-curvo").espesor, "1 mm");
  for (const tp of kb.topics) {
    const apps = tp.apps ?? [];
    const furn = apps.filter((a) => applicationById.get(a)?.cat === "mobiliario");
    if (!furn.length) continue;
    const allCurved = furn.every((a) => productById.get(a)?.curved);
    if (tp.espesor === "1 mm") { assert.ok(allCurved, `${tp.id}: dice «1 mm» pero tiene muebles de frente plano`); assert.ok(tp.facts.includes("app-curvas"), `${tp.id}: «1 mm» sin el hecho app-curvas`); }
    if (furn.length === apps.length && !allCurved) assert.ok(["1 y 5 mm", "1 a 5 mm"].includes(tp.espesor), `${tp.id}: espesor ${tp.espesor}`);
    for (const g of tp.dato_grande.filter((x) => /\bmm\b/.test(x))) assert.ok(["1 mm", "1 y 5 mm", "1 a 5 mm", "5 mm"].includes(g), `${tp.id}: ${g}`);
  }
});

test("con más muebles el feed sigue alternando: mobiliario ≈ un tercio de los interiores y los muros no desaparecen", () => {
  const posts = {};
  const cnt = {};
  let interiors = 0;
  for (let d = 0; d < 250; d++) {
    const date = `2028-03-${String(d).padStart(4, "0")}`;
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
  assert.ok(furniture >= 0.27 && furniture <= 0.5, `mobiliario ${(furniture * 100).toFixed(1)} %`);
  assert.ok(walls >= 0.15 && walls <= 0.35, `muros ${(walls * 100).toFixed(1)} %`);
});

test("el validador rechaza que la escena de un mueble pida tapa, laterales o zócalo de piedra, cascada o losa; los muros y las negaciones no se tocan", () => {
  for (const bad of ["a marble countertop with a waterfall edge", "white marble top and a stone plinth", "a travertine worktop", "a thick slab island", "stone sides"]) assert.match(bad, FURNITURE_STONE, bad);
  for (const ok of ["warm oak worktop and brass pendant lamps", "a bowl of fruit on the oak top", "a stone fireplace in the background"]) assert.doesNotMatch(ok, FURNITURE_STONE, ok);
  const a = applicationById.get("isla-curva");
  const mk = (furn) => ({
    angle: "Isla de cocina curva", fact_ids: ["app-mobiliario", "app-curvas"],
    caption: { problem: "Un mueble de piedra casi siempre es pesado y difícil de mover.", solution: "Con MILLIMETER los frentes son piedra natural de 1 a 5 mm.", bullets: ["Frentes que abren y cierran", "1 a 5 mm de espesor", "Formatos a medida", "Piedra 100 % natural"], cta_question: "¿Qué mueble estás diseñando?", hashtags: ["#Mobiliario", "#Interiorismo", "#Arquitectura"] },
    slides: [{ eyebrow: "Mobiliario a medida", title1: "Piedra que abre", title2: "y cierra.", subtitle: "Frentes de piedra natural en muebles a medida.", alt_text: "Un mueble a medida con frentes de piedra natural cerrados.", scene: { stone_material: "Dark Emperador", stone_application: a.en, space: a.spaces[0], furniture_and_materials: furn, light: "soft morning sun", camera: "straight-on view at eye level" } }],
  });
  const ctx = (cat) => ({ kb, roles: ["gancho"], layouts: ["E"], recent: [], directives: [{ kind: "interior", cat, material: "Dark Emperador", application: a.en, space: a.spaces[0] }] });
  const bad = validatePlan(mk("warm oak floor, a marble countertop with a waterfall edge"), ctx("mobiliario"));
  assert.ok(bad.problems.some((x) => /solo los frentes cerrados son de piedra/.test(x)), bad.problems.join(" | "));
  assert.deepEqual(validatePlan(mk("warm oak floor, an oak worktop and no stone top"), ctx("mobiliario")).problems, []);
  // En un muro no aplica (una pared de piedra puede tener un «stone top» en otra parte de la escena).
  assert.ok(!validatePlan(mk("warm oak floor, a marble countertop with a waterfall edge"), ctx("muros")).problems.some((x) => /solo los frentes/.test(x)));
});

test("las piezas de diseño (silueta con forma) existen como aplicación y como mueble, siguen la regla de piel delgada y pesan más que las cajas lisas", () => {
  const design = PRODUCTS.filter((p) => p.design);
  assert.ok(design.length >= 8);
  for (const p of design) {
    const a = applicationById.get(p.id);
    assert.ok(a, `${p.id} como aplicación`); assert.equal(a.cat, "mobiliario"); assert.match(a.en, /closed/); assert.match(p.en, /closed/);
    assert.doesNotMatch(a.en + p.en, /\b(solid|block|slab|monolith|chunky|waterfall|thick|open)\b/i, p.id);
    if (p.base === "wall") { assert.match(p.en, /wall-mounted/); assert.match(a.en, /wall-mounted/); }
    assert.match(buildPhotoPrompt(interiorSlide(dirFor(p.id, "interior", `d-${p.id}`)), kb), new RegExp(`${p.curved ? "1" : "1 to 5"} mm thick in reality`), p.id);
  }
  // En un feed sin tema, los muebles de diseño salen más de lo que les tocaría por número.
  const cnt = { design: 0, plain: 0 };
  for (let n = 0; n < 400; n++) {
    const d = chooseDirectives({ count: 1, posts: {}, seed: `ds-${n}`, kinds: ["interior"], materials: MATS })[0];
    if (d.cat !== "mobiliario") continue;
    cnt[productById.get(d.appId)?.design ? "design" : "plain"]++;
  }
  const share = cnt.design / (cnt.design + cnt.plain), nominal = design.length / FURNITURE_APPS.length;
  assert.ok(share > nominal, `diseño ${(share * 100).toFixed(0)} % de los muebles frente a ${(nominal * 100).toFixed(0)} % nominal`);
});
