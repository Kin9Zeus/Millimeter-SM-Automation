import { cfg } from "./config.mjs";
import { rng } from "./design.mjs";

// =====================================================================================================================
// TIPOS DE PIEZA. Hasta ahora todas las fotos eran interiores: el feed se veía igual aunque cambiaran la escena y el diseño gráfico.
// Cada pieza tiene además un TIPO que decide QUÉ se muestra (no solo cómo):
//   interior  la piedra aplicada en un espacio real (lo de siempre)
//   estudio   un mueble a medida solo, sobre fondo de estudio blanco
//   plano     el mueble + su plano técnico con cotas (el plano lo dibuja el código, no la IA)
//   manos     primer plano de la piedra con una mano que traza una veta con un lápiz (sin rostro, sin taller ni obra)
//   info      infografía dibujada por código con cifras de la base (sin foto, sin costo de imagen)
// Todo lo que lleva números sale de código y de la base oficial; el modelo solo redacta los textos.
// =====================================================================================================================

export const KINDS = [
  { id: "interior", name: "Interior", weight: 4.5 },
  { id: "estudio", name: "Mueble en fondo blanco", weight: 2.4 },
  { id: "plano", name: "Mueble con plano y cotas", weight: 1.7 },
  { id: "manos", name: "Manos con la piedra", weight: 1.5 },
  { id: "info", name: "Infografía", weight: 1.7 },
];
export const KIND_IDS = KINDS.map((k) => k.id);

/** Tipo de una pieza guardada (los planes anteriores a esta función no lo tienen: eran todos interiores). */
export const kindOf = (slide) => slide?.directive?.kind ?? "interior";
/** Tipos cuya foto es un mueble en estudio (fondo liso, sin habitación). */
export const isStudioKind = (kind) => kind === "estudio" || kind === "plano";

/**
 * Muebles a medida que se muestran solos (frentes cerrados de piedra; el resto de la pieza NO es piedra).
 * `dims` son MEDIDAS DE REFERENCIA de un diseño ilustrativo, en mm (valores habituales de cada tipo de mueble). NO son una especificación
 * de MILLIMETER: el plano las rotula como tales, porque todo se fabrica a medida (hecho peso-5) y el trabajo incluye planos de taller (proyecto-planos).
 * `id` coincide con el de la aplicación oficial de mobiliario, para compartir la memoria de lo ya publicado.
 */
export const PRODUCTS = [
  { id: "aparador", name: "aparador", en: "low sideboard with three closed full-height stone doors on a slim recessed plinth", dims: { w: 1800, h: 750, d: 450 }, doors: 3, drawers: 0, base: "plinth" },
  { id: "isla", name: "isla de cocina", en: "freestanding kitchen island with four closed stone-fronted doors on a slim recessed plinth and a slim top that is not stone", dims: { w: 2400, h: 900, d: 1000 }, doors: 4, drawers: 0, base: "plinth" },
  { id: "vanity", name: "mueble de baño", en: "bathroom vanity cabinet with two closed stone doors on a slim recessed plinth and a slim top that is not stone, no sink and no taps visible", dims: { w: 1200, h: 850, d: 500 }, doors: 2, drawers: 0, base: "plinth" },
  { id: "consola", name: "consola", en: "console cabinet with two closed stone doors on four slim black steel legs", dims: { w: 1400, h: 800, d: 350 }, doors: 2, drawers: 0, base: "legs" },
  { id: "mesitas", name: "mesita de noche", en: "single bedside cabinet with two closed stone drawer fronts on a slim recessed plinth", dims: { w: 500, h: 450, d: 400 }, doors: 0, drawers: 2, base: "plinth" },
  { id: "mueble-bar", name: "mueble bar", en: "tall bar cabinet with two closed stone doors on a slim recessed plinth", dims: { w: 1000, h: 1100, d: 450 }, doors: 2, drawers: 0, base: "plinth" },
  { id: "mueble-tv", name: "mueble de TV", en: "low media unit with three closed stone fronts on slim black steel legs", dims: { w: 2000, h: 500, d: 450 }, doors: 3, drawers: 0, base: "legs" },
  { id: "armario", name: "armario", en: "freestanding wardrobe with two closed full-height stone doors on a slim recessed plinth", dims: { w: 1000, h: 2100, d: 600 }, doors: 2, drawers: 0, base: "plinth" },
  // ---- Variedad de mobiliario (curvo y suspendido). Misma regla: el mueble es ebanistería con una piel DELGADA de piedra, nunca un bloque. ----
  // `curved`: el plano con cotas dibuja un rectángulo, así que las piezas curvas no se usan en ese tipo. `base: "wall"`: fijado a la pared, sin patas ni zócalo.
  { id: "isla-curva", name: "isla de cocina curva", en: "freestanding curved kitchen island whose rounded front is made of four closed stone-clad doors, on a slim recessed plinth and a slim top that is not stone", dims: { w: 2600, h: 900, d: 1100 }, doors: 4, drawers: 0, base: "plinth", curved: true },
  { id: "vanity-colgante", name: "mueble de baño suspendido", en: "wall-mounted bathroom vanity cabinet with two closed stone-clad drawer fronts, fixed to the wall with a soft shadow gap beneath, no sink and no taps visible", dims: { w: 1000, h: 500, d: 480 }, doors: 0, drawers: 2, base: "wall" },
  { id: "vanity-curvo", name: "mueble de baño curvo suspendido", en: "curved wall-mounted bathroom vanity cabinet with a rounded front of closed stone-clad doors, fixed to the wall with a soft shadow gap beneath, no sink and no taps visible", dims: { w: 1200, h: 500, d: 450 }, doors: 2, drawers: 0, base: "wall", curved: true },
  { id: "gabinete-curvo", name: "gabinete curvo colgado", en: "wall-hung curved cabinet with two closed rounded stone-clad doors, fixed to the wall with a soft shadow gap beneath", dims: { w: 1200, h: 600, d: 350 }, doors: 2, drawers: 0, base: "wall", curved: true },
  { id: "aparador-curvo", name: "aparador curvo", en: "curved sideboard with a rounded front of three closed stone-clad doors on a slim recessed plinth", dims: { w: 1800, h: 800, d: 450 }, doors: 3, drawers: 0, base: "plinth", curved: true },
  { id: "consola-curva", name: "consola curva", en: "curved console cabinet with a rounded front of two closed stone-clad doors on a slim recessed plinth", dims: { w: 1400, h: 850, d: 350 }, doors: 2, drawers: 0, base: "plinth", curved: true },
  { id: "mueble-tv-colgante", name: "mueble de TV suspendido", en: "wall-mounted low media unit with three closed stone-clad fronts, fixed to the wall with a soft shadow gap beneath", dims: { w: 2000, h: 400, d: 400 }, doors: 3, drawers: 0, base: "wall" },
  { id: "mesitas-colgantes", name: "mesita de noche colgada", en: "single wall-mounted bedside cabinet with two closed stone-clad drawer fronts, fixed to the wall with a soft shadow gap beneath", dims: { w: 500, h: 250, d: 350 }, doors: 0, drawers: 2, base: "wall" },
  { id: "isla-vestidor", name: "isla de vestidor", en: "dressing room island unit with four closed stone-clad drawer fronts on a slim recessed plinth", dims: { w: 1800, h: 900, d: 700 }, doors: 0, drawers: 4, base: "plinth" },
  // ---- Variedad y lujo: ebanistería de frentes planos o curvos. Solo los FRENTES son de piedra; tapa, laterales y zócalo, del acabado. ----
  { id: "comoda", name: "cómoda", en: "chest of four closed stone-clad drawer fronts of equal height on a slim recessed plinth", dims: { w: 1200, h: 900, d: 500 }, doors: 0, drawers: 4, base: "plinth" },
  { id: "credenza-alta", name: "credenza alta", en: "tall credenza with four closed full-height stone-clad doors on a slim recessed plinth", dims: { w: 1600, h: 1400, d: 450 }, doors: 4, drawers: 0, base: "plinth" },
  { id: "zapatero", name: "mueble de recibidor", en: "tall entry cabinet with two closed full-height stone-clad doors on a slim recessed plinth", dims: { w: 900, h: 1800, d: 350 }, doors: 2, drawers: 0, base: "plinth" },
  // ---- Diseño: siluetas con forma (pastilla, media luna, ondulado, cilindro, óvalo, cóncavo, arcos, volúmenes escalonados). `design: true` pesa más. ----
  // La forma está en la silueta, nunca en el espesor: sigue siendo carpintería con una piel delgada solo en los frentes.
  { id: "isla-pildora", name: "isla de cocina en forma de pastilla", en: "freestanding pill-shaped kitchen island with a fully rounded front and ends made of five closed stone-clad doors, on a slim recessed plinth and a slim top that is not stone", dims: { w: 2800, h: 900, d: 1100 }, doors: 5, drawers: 0, base: "plinth", curved: true, design: true },
  { id: "consola-media-luna", name: "consola de media luna", en: "demilune console cabinet with a convex half-moon front of two closed stone-clad doors on a slim recessed plinth", dims: { w: 1200, h: 850, d: 400 }, doors: 2, drawers: 0, base: "plinth", curved: true, design: true },
  { id: "aparador-ondulado", name: "aparador ondulado", en: "serpentine sideboard whose front flows in one gentle S-curve across four closed stone-clad doors, on a slim recessed plinth", dims: { w: 2000, h: 800, d: 500 }, doors: 4, drawers: 0, base: "plinth", curved: true, design: true },
  { id: "mueble-cilindrico", name: "mueble bar cilíndrico", en: "cylindrical bar cabinet shaped like a short column, with a fully curved front of two closed stone-clad doors on a slim recessed plinth", dims: { w: 700, h: 1200, d: 700 }, doors: 2, drawers: 0, base: "plinth", curved: true, design: true },
  { id: "mesita-ovoide", name: "mesita de noche ovalada", en: "oval bedside cabinet with a rounded front of two closed stone-clad drawer fronts on a slim recessed plinth", dims: { w: 550, h: 500, d: 400 }, doors: 0, drawers: 2, base: "plinth", curved: true, design: true },
  { id: "vanity-concavo", name: "mueble de baño cóncavo suspendido", en: "wall-mounted bathroom vanity cabinet with a concave curved front of two closed stone-clad drawer fronts, fixed to the wall with a soft shadow gap beneath, no sink and no taps visible", dims: { w: 1100, h: 450, d: 450 }, doors: 0, drawers: 2, base: "wall", curved: true, design: true },
  { id: "credenza-arcos", name: "credenza de arcos", en: "credenza with three closed arch-topped stone-clad doors of identical shape, on a slim recessed plinth", dims: { w: 1800, h: 900, d: 450 }, doors: 3, drawers: 0, base: "plinth", design: true },
  { id: "composicion-escalonada", name: "composición escalonada colgada", en: "wall-mounted composition of three staggered cabinet volumes of different heights with closed stone-clad fronts, fixed to the wall with a soft shadow gap beneath", dims: { w: 1800, h: 900, d: 350 }, doors: 3, drawers: 0, base: "wall", design: true },
  { id: "mueble-bar-curvo", name: "mueble bar curvo", en: "curved bar cabinet with a rounded front of two closed stone-clad doors on a slim recessed plinth", dims: { w: 1200, h: 1100, d: 450 }, doors: 2, drawers: 0, base: "plinth", curved: true },
];
export const productById = new Map(PRODUCTS.map((p) => [p.id, p]));
const PRODUCT_APPS = new Set(PRODUCTS.map((p) => p.id));

/** Fondos de estudio (lo pedido: muebles en fondo blanco). */
export const BACKDROPS = [
  "pure white seamless studio backdrop and floor with a soft natural contact shadow under the piece",
  "bright white seamless studio backdrop with a very soft gradient of light and a gentle shadow on the floor",
  "warm off-white seamless backdrop, barely warm, with a soft contact shadow",
  "white seamless backdrop with a soft diagonal window-light shadow falling across the floor",
  "white seamless backdrop on a glossy white floor with a faint soft reflection of the piece",
  "very light grey seamless studio backdrop with an even soft light",
  "pale warm limewash plaster backdrop, plain and seamless, with soft diffuse gallery light",
  "soft greige seamless backdrop with a very gentle gradient of light and a soft contact shadow",
  "pale sand-coloured seamless backdrop lit by soft window light from the side",
  "bright white seamless backdrop with a long soft shadow of a window frame falling across the floor",
];
export const ANGLES = [
  "straight-on frontal view at mid-height of the piece, symmetrical",
  "three-quarter view from the left that shows the depth of the piece",
  "three-quarter view from the right that shows the depth of the piece",
  "slightly elevated three-quarter view that shows the top and the front",
  "low frontal view at plinth height that gives the piece presence",
];
/** El plano necesita una vista casi ortogonal para que el dibujo y la foto se lean juntos. */
export const PLANO_ANGLE = "perfectly straight-on frontal elevation at the mid-height of the piece, orthographic-like with no perspective distortion, centered";
export const STAGES = [
  "the piece stands alone, nothing else in the frame",
  "the piece stands alone, nothing else in the frame",
  "one small ceramic vase with a single dry branch stands on top of the piece",
  "one slim table lamp with a linen shade stands on top of the piece",
  "one low bronze tray with a small candle stands on top of the piece",
  "one small sculptural bronze object stands on top of the piece",
  "a low stack of two plain linen-bound books with no lettering and a small ceramic bowl stand on top of the piece",
  "one slim glass vase with a single white flower stem stands on top of the piece",
  "one small round bronze dish with a single smooth pebble stands on top of the piece",
];

/** Mesas de trabajo del profesional: solo manos y antebrazos; la muestra siempre de frente para que no se vea ningún canto. */
export const DESKS = [
  "macro view: the stone surface fills the entire frame edge to edge; the tip of a fine pencil and the fingertips of one hand enter from the bottom edge and trace one vein of the stone",
  "macro view: the stone surface fills the entire frame edge to edge; the fingertips of one hand rest lightly on it at the lower edge, in soft raking light",
  "macro view: the stone surface fills the entire frame edge to edge; the index finger of one hand enters from the bottom-right edge and points at the veining",
  "macro view: the stone surface fills the entire frame edge to edge; the fingertips of two hands enter from the bottom corners and rest on the surface, in warm lamp light",
  "macro view: the stone surface fills the entire frame edge to edge; the tip of a thin brass pen enters from the right edge and touches one vein, with a very soft shadow",
];

/**
 * Infografías dibujadas por código (compose.mjs). `needs`: hechos que debe citar el tema para que las cifras del dibujo estén respaldadas.
 * Las cifras del dibujo son las de esos hechos (una prueba lo comprueba contra la base).
 */
export const INFO_VARIANTS = [
  { id: "espesor", name: "espesor a escala: piedra tradicional de 2 cm frente a 5 mm y 1 mm", needs: ["concepto-4"] },
  { id: "peso", name: "peso por m² a escala: 63–73 kg frente a 15–20 kg y menos de 5 kg", needs: ["peso-1", "peso-2", "peso-3"] },
];
/** Un tema admite el gráfico si ya cita sus hechos o si es de datos, concepto o huella (el brief le pide al modelo citar esos hechos en fact_ids). */
export const infoVariantsFor = (topic) => INFO_VARIANTS.filter((v) => v.needs.every((id) => (topic?.facts ?? []).includes(id)) || ["dato", "concepto", "huella"].includes(topic?.tipo));

/**
 * Tipos permitidos para un tema: el producto o el gráfico deben tener sentido con lo que el tema cuenta.
 * `plano` solo si está activado (KIND_PLANO): sus cotas son de referencia y el cliente debe validar la ficha antes de publicarlas.
 */
export function eligibleKinds(topic, { plano = cfg.kinds.plano } = {}) {
  const out = ["interior"];
  const apps = topic?.apps ?? [];
  const tipo = topic?.tipo;
  const productOk = !apps.length || apps.some((id) => PRODUCT_APPS.has(id));
  if (productOk && tipo !== "salud" && tipo !== "contacto") out.push("estudio");
  // El plano dibuja un rectángulo: una pieza curva no cabe en él, así que un tema solo de muebles curvos no lo admite.
  const planoOk = !apps.length || apps.some((id) => PRODUCT_APPS.has(id) && !productById.get(id).curved);
  if (plano && planoOk && tipo !== "salud") out.push("plano");
  if (["contacto", "material", "concepto", "dato", "huella"].includes(tipo)) out.push("manos");
  if (infoVariantsFor(topic).length) out.push("info");
  return out;
}

const KIND_CAP = { estudio: 2, plano: 1, manos: 1, info: 1 }; // máximo por post; interior no tiene tope

/**
 * Tipo de cada pieza. Cada tipo parte de su peso base, atenuado por cuántas de las últimas 6 piezas ya lo usaron, para que el feed
 * no se quede en un solo tipo. `history` = directivas de los posts recientes (la más reciente primero).
 * Una idea del cliente (`free`) siempre es interior: la idea ya fija qué se muestra.
 */
export function chooseKinds({ roles, topic, history = [], seed, free = false, plano = cfg.kinds.plano }) {
  if (free) return roles.map(() => "interior");
  const r = rng(`kinds:${seed}`);
  const allowed = new Set(eligibleKinds(topic, { plano }));
  const recent = history.map((d) => d.kind ?? "interior").slice(0, 6);
  const out = [];
  for (let i = 0; i < roles.length; i++) {
    const ahead = [...out.slice().reverse(), ...recent].slice(0, 6);
    const weights = KINDS.map((k) => {
      if (!allowed.has(k.id)) return 0;
      if (k.id !== "interior" && out.filter((x) => x === k.id).length >= KIND_CAP[k.id]) return 0;
      let w = k.weight / (1 + ahead.filter((x) => x === k.id).length * 0.55);
      if (k.id === "manos" && roles[i] === "material") w *= 2; // la pieza «material» de un carrusel pide una muestra
      if (k.id === "info" && roles[i] === "dato") w *= 2; // y la pieza «dato», un gráfico
      if (k.id === "info" && i === 0 && roles.length > 1) w *= 0.4; // la portada de un carrusel, mejor con imagen
      return w;
    });
    let x = r() * weights.reduce((s, w) => s + w, 0);
    let kind = "interior";
    for (let j = 0; j < KINDS.length; j++) if ((x -= weights[j]) <= 0) { kind = KINDS[j].id; break; }
    out.push(kind);
  }
  return out;
}
