import sharp from "sharp";
import { PHOTO_BRIEF } from "./compose.mjs";
import { cfg, log, logError } from "./config.mjs";
import { generateImage, generateJson } from "./gemini.mjs";
import { saveRejected } from "./image.mjs";
import { LUXURY_RULES, finishLine, thicknessClause } from "./luxury.mjs";
import { productById } from "./kinds.mjs";
import { applicationById } from "./variety.mjs";

// Bloque REALISM RULES del prompt maestro del cliente: va en TODOS los prompts de imagen.
const REALISM_RULES =
  "REALISM RULES: The stone reads as one monolithic surface, never tiles or multiple slabs, no visible lines, seams, joints or divisions. " +
  "Flat, rigid, perfectly installed stone with no visible stone edges, no cut edges and no thickness visible anywhere. " +
  "No bending, folding, peeling, rolling, paper-like or floating stone. Doors and cabinet fronts are closed.";
// Mobiliario (islas, muebles de baño, consolas, gabinetes curvos o colgados…): es ebanistería con una PIEL delgada de piedra, nunca un bloque.
// Sin esto el modelo dibuja un monolito macizo de mármol (no se ve ningún canto, así que el inspector de cantos no lo detecta).
const FURNITURE_RULES =
  "REALISM RULES: The piece is cabinetry with a wooden carcass, NEVER a solid block, slab or monolith of stone, with no thick top and no stone plinth. ONLY its closed doors and drawer fronts are clad in thin stone cladding only a few millimetres thick (between 1 and 5 mm): each front reads as one continuous surface with uninterrupted veining, never tiles or multiple slabs, with no visible lines, seams or joints except the hairline gaps between separate closed doors and drawers. The top, the sides and the plinth are NOT stone. " +
  "Rigid, perfectly installed stone (curved only as a finished cladding on a rigid curved form) with no visible stone edges, no cut edges and no thickness visible anywhere. " +
  "No bending, folding, peeling, rolling, paper-like or floating stone. Doors and cabinet fronts are closed. " +
  "A wall-mounted piece is fixed flush to the wall with a soft shadow gap beneath it, never floating in the air. " + LUXURY_RULES;
const NO_PEOPLE = "No people, no hands.";
/** Pieza de mobiliario (los planes guardados antes de existir `cat` se reconocen por su appId). */
export const isFurnitureSlide = (slide) => slide.directive?.cat === "mobiliario" || applicationById.get(slide.directive?.appId)?.cat === "mobiliario";

// Pieza con Oscar: la identidad sale de la foto de referencia (siempre la PRIMERA imagen que recibe el modelo).
export const PERSON_RULES =
  "PERSON: Include exactly ONE person in the scene: the man shown in REFERENCE IMAGE 1 (Oscar, from the MILLIMETER team). " +
  "He must be unmistakably the SAME real person, a perfect likeness: replicate his facial identity exactly (face shape and jawline, eyes and eye shape, eyebrows, nose, lips and smile, ears, hairline and short dark textured hair, light beard stubble and mustache, skin tone and skin texture, age and build). " +
  "Do NOT beautify, idealize, slim, age, de-age or alter any facial feature; no generic model face. " +
  "His face is clearly visible, well lit and in sharp focus, looking at the camera or in a natural three-quarter view. Natural, relaxed, confident pose that fits the space (standing beside the stone feature, leaning lightly on furniture, or seated), as in a real editorial portrait shot on location. " +
  "OUTFIT: he wears EXACTLY the same clothes and accessories as in REFERENCE IMAGE 1: same garments, same colors, same fabric texture and pattern, same tie and pocket square if present, same watch and ring if present, same fit. Do NOT change, simplify or restyle the outfit. " +
  "He occupies roughly 30-50% of the frame height and does NOT hide the stone feature: the stone remains the hero. Natural hands with five fingers; his hands do not touch stone edges. " +
  "Use REFERENCE IMAGE 1 ONLY for the person's identity and outfit: ignore its studio backdrop, lighting, stool and framing. No other people.";

const NO_TEXT = "ABSOLUTELY NO text, letters, numbers, logos, watermarks, captions, labels or signage anywhere in the image. The photograph is full-bleed: it fills the entire frame edge to edge with NO white or cream borders, margins, bars, letterboxing or frames.";
const STYLE = "Photorealistic luxury architectural photograph for a high-end natural stone brand, vertical 3:4, quiet luxury, editorial minimalist style, generous negative space, Architectural Digest style, true-to-life materials, reflections and physics.";
const PALETTE = "Palette: beige, sand, travertine, cream, warm oak and brushed brass accents.";

// Fotos que no son un interior: mueble en estudio y manos con una muestra. La escena sale de la directiva (no del modelo de texto).
const STUDIO_STYLE = "Photorealistic high-end product photograph of a bespoke furniture piece in a clean photo studio, vertical 3:4, editorial catalog style, true-to-life materials, crisp focus and physically correct soft shadows.";
const STUDIO_NO_TEXT = "ABSOLUTELY NO text, letters, numbers, logos, watermarks, labels or signage anywhere in the image. The seamless backdrop continues to all four edges of the image: no frame, border, vignette bars or letterboxing.";
const DESK_STYLE = "Photorealistic editorial photograph inside a quiet-luxury architecture and design studio, vertical 3:4, soft natural daylight, shallow depth of field, true-to-life materials and physics.";

function kindPrompt(slide, mat, brief) {
  const d = slide.directive;
  if (d.kind === "manos") {
    return [
      DESK_STYLE,
      `SCENE: ${d.desk}.`,
      `STONE: ${mat.nombre} natural stone (${mat.look}), one flat rigid continuous surface with uninterrupted veining, seen from directly above and running past the frame on ALL four sides, so that only its top face is visible and NO edge, corner, side or thickness of the stone can be seen anywhere in the image.`,
      "HANDS: only fingertips or at most a hand enter the frame from its edge, cropped at the wrist: NO forearm beyond the wrist, NO torso, NO shoulders, NO face, NO head and no other people anywhere in the frame. Natural anatomy with exactly five fingers on each hand. The hands rest on or touch the sample lightly and never bend, fold or flex the stone." + (slide.simplified ? " Only ONE hand enters the frame." : ""),
      "PAPER: any paper, tracing paper, notebook or fabric is blank: no printed lines, drawings or text on it.",
      `COMPOSITION: ${brief}`,
      NO_TEXT, "Palette: warm neutrals, pale oak, linen and soft daylight.",
    ].join("\n\n");
  }
  const p = d.product;
  // Una pieza colgada no tiene zócalo: «a la altura del zócalo» pasa a la altura media.
  const camera = slide.simplified ? "perfectly straight-on frontal view at mid-height of the piece" : p.base === "wall" ? d.angle.replace("at plinth height", "at mid-height") : d.angle;
  return [
    STUDIO_STYLE,
    `SUBJECT: a ${p.en}. It is cabinetry with a wooden carcass; ONLY its closed fronts are clad in thin stone cladding only a few millimetres thick, ONE continuous surface of ${mat.nombre} (${mat.look}) with uninterrupted veining, never a solid block of stone. ${thicknessClause(productById.get(p.id))} ${finishLine(slide)} Every other part (top, sides, plinth, legs, carcass) is wood, lacquer or metal, NEVER stone. All doors and drawers are CLOSED and flush, with no handles or only tiny flush pulls. ${p.base === "wall" ? "The piece is complete, entirely inside the frame, and hangs on the backdrop wall, fixed to it, with the floor visible beneath it." : "The piece is complete, entirely inside the frame and stands on the floor."}`,
    `BACKDROP: ${d.backdrop}. STAGING: ${d.stage}. Nothing else in the frame.`,
    `COMPOSITION: ${brief} Camera: ${camera}.`,
    FURNITURE_RULES, NO_PEOPLE, STUDIO_NO_TEXT,
  ].join("\n\n");
}

export function buildPhotoPrompt(slide, kb, { person = false } = {}) {
  const mat = kb.materialByName.get(slide.scene.stone_material);
  const brief = slide.macroFallback ? PHOTO_BRIEF.C : PHOTO_BRIEF[slide.layout];
  if (slide.layout === "C" || slide.layout === "G" || slide.macroFallback) {
    return [
      `${STYLE}`,
      `SUBJECT: extreme close-up of ${mat.nombre} natural ${mat.tipo === "travertino" ? "travertine" : "marble"}: ${mat.look}. One continuous surface filling the entire frame. Only the stone itself: no room, no furniture, no fixtures, no objects, no surroundings.`,
      `COMPOSITION: ${brief}`,
      REALISM_RULES, NO_PEOPLE, NO_TEXT, PALETTE,
    ].join("\n\n");
  }
  if (slide.directive?.kind && slide.directive.kind !== "interior") return kindPrompt(slide, mat, brief);
  const s = slide.scene;
  const furniture = isFurnitureSlide(slide);
  // Último intento antes del primer plano: misma idea, composición más sencilla (un solo mueble, plano frontal) para que sea más fácil de lograr sin juntas.
  const camera = slide.simplified ? "straight-on medium shot at eye level, simple uncluttered composition with one main piece of furniture" : s.camera;
  return [
    `${STYLE}`,
    `COMPOSITION: ${brief} Camera: ${camera}.`,
    `SCENE: ${s.space}. ${s.furniture_and_materials}. Light: ${s.light}. ${furniture
      ? `The ${s.stone_application} is bespoke cabinetry with a wooden carcass: only its closed doors and drawer fronts are clad in thin stone cladding only a few millimetres thick, ONE continuous surface of ${mat.nombre} (${mat.look}), veining uninterrupted across each front, never a solid block of stone. ${thicknessClause(productById.get(slide.directive?.appId))} ${finishLine(slide)} The top, sides and plinth are NOT stone. The cabinetry is the hero but stays a furniture piece of normal proportions.`
      : `The ${s.stone_application} is ONE single giant continuous panel of ${mat.nombre} (${mat.look}), floor to ceiling and side to side, veining uninterrupted: absolutely no joints, seams or divisions.`} Every other surface (floor, ceiling, walls, any worktop that is not part of the cabinetry) is NOT stone: use warm oak wood and smooth plaster, so no stone joints or tile grids appear anywhere in the frame.`,
    furniture ? FURNITURE_RULES : REALISM_RULES, person ? PERSON_RULES : NO_PEOPLE, NO_TEXT, slide.directive?.palette ? `${slide.directive.style ? `Interior style: ${slide.directive.style}. ` : ""}Palette: ${slide.directive.palette}.` : PALETTE,
  ].join("\n\n");
}

// Regla central del cliente: la piedra es una lámina de 1 a 5 mm, jamás un bloque ni una losa tradicional (2–3 cm). Un modelo de visión no mide
// milímetros, pero sí reconoce las marcas de la piedra gruesa: voladizos, cantos biselados o en inglete, cascadas, zócalos y tapas de piedra.
const THICK_BLOCK = "El mueble se ve como un BLOQUE macizo de piedra o como piedra tradicional de 2–3 cm: una tapa de piedra (con voladizo, canto biselado, redondeado o en inglete), un lateral o canto «en cascada», un zócalo o pedestal de piedra, una isla o consola «de una sola pieza» de mármol, o cualquier canto, remate o grosor de piedra que se vea de más de unos pocos milímetros. La piedra debe verse como un revestimiento delgado (1 a 5 mm) solo en los frentes de un mueble de carpintería; la tapa, los laterales y el zócalo son de madera, laca o metal.";
const LUXURY_LOOK = "El mueble NO se ve de lujo: frentes con veta repetida, impresa o de aspecto laminado, rendijas desiguales o puertas desalineadas, tiradores voluminosos, proporciones toscas o aspecto de plástico o de mueble prefabricado.";
/** ¿Esta inspección audita el espesor del mueble? (mobiliario en estudio o interior de mueble; no muros, texturas ni manos). */
export const auditsThickness = (layout, { kind = "interior", furniture = false } = {}) => kind === "estudio" || kind === "plano" || (furniture && layout !== "C" && layout !== "G" && kind !== "manos");
const AUDIT_LINE = `AUDITORÍA DE ESPESOR (obligatoria): en "grosor" responde "grueso" si la piedra parece más gruesa que un revestimiento de 1 a 5 mm (es decir, si cumple la falla 9) y "delgado" si no.\n`;
const JSON_TAIL = (audit) => `Responde SOLO JSON: {"ok": true|false, "issues": ["falla concreta y cómo corregirla en el prompt, en inglés"]${audit ? ', "grosor": "delgado"|"grueso"' : ""}}`;

const QA_SYSTEM ="Eres un inspector de calidad de fotografía de arquitectura para una marca de piedra natural de lujo. Rechazas solo fallas que un espectador notaría claramente al ver la publicación en el feed: los detalles menores de herrajes, texturas o sombras NO son motivo de rechazo.";

const PEOPLE_RULE = "5. Hay personas, manos o figuras deformes.";
const AVATAR_RULE = "5. Debe aparecer EXACTAMENTE una persona y debe ser inequívocamente la MISMA persona de la SEGUNDA imagen (foto de referencia de identidad). Rechaza si sus rasgos faciales no coinciden (forma de la cara, ojos, cejas, nariz, boca, orejas, cabello, barba, tono de piel, edad), si su ropa no es la misma de la referencia (prendas, colores, corbata y accesorios visibles), si hay más de una persona, si la cara está tapada, borrosa o de espaldas, si las manos o el cuerpo están deformes, o si la persona tapa la piedra protagonista. Sé estricto con el parecido: un rostro solo parecido o genérico NO vale.";

/** Reglas del inspector para las fotos de mueble en estudio (fondo blanco liso: no se aplican las de bordes blancos ni la de espesor de una pared). */
function studioQaPrompt(layout, kind) {
  return `Inspecciona esta imagen (será la foto de un mueble a medida con frentes de piedra natural, en un estudio de fondo liso, para una publicación de Instagram). Rechaza (ok=false) si ocurre CUALQUIERA de estas fallas:
1. Hay texto, letras, números, logotipos o marcas de agua visibles.
2. Los frentes o la tapa de piedra muestran juntas, líneas de unión, baldosas o varias placas (las vetas naturales NO son juntas, ni las rendijas finas entre puertas o cajones cerrados).
3. La piedra se ve gruesa (cantos de placa visibles), o hay puertas o cajones abiertos mostrando espesor.
4. La piedra aparece doblada, plegada, enrollada o flotando (un mueble fijado a la pared con una sombra debajo NO está flotando; sí lo está una pieza de piedra desprendida del mueble).
9. ${THICK_BLOCK}
10. ${LUXURY_LOOK}
5. Hay personas, manos o figuras.
6. Objetos claramente deformes o físicamente imposibles (geometría rota, perspectiva imposible, reflejos incoherentes). Detalles menores NO cuentan.
7. El mueble aparece CORTADO por el borde del cuadro, o NO está sobre un fondo de estudio liso (se ve una habitación, paredes con detalles u otros muebles).
${kind === "plano" ? "8. La vista no es frontal (perspectiva muy inclinada) o el mueble ocupa casi todo el alto del cuadro: debe verse centrado, entero y con mucho fondo vacío alrededor.\n" : ""}${layout === "E" ? "8. La franja superior (30 % de la altura) NO es una zona clara, despejada y lisa donde pueda ponerse texto oscuro.\n" : ""}${AUDIT_LINE}${JSON_TAIL(true)}`;
}

const HANDS_RULE = "5. Deben verse ÚNICAMENTE una o dos manos y antebrazos. Rechaza si se ve un rostro, una cabeza, un torso u otra persona, si hay más de dos manos, o si las manos son deformes (dedos de más o de menos, dedos fusionados, articulaciones imposibles).";

export function qaPrompt(layout, { person = false, kind = "interior", furniture = false } = {}) {
  if (kind === "estudio" || kind === "plano") return studioQaPrompt(layout, kind);
  if (kind === "manos") person = false;
  return `Inspecciona ${person ? "la PRIMERA imagen" : "esta imagen"} (será la base de una publicación de Instagram). Rechaza (ok=false) si ocurre CUALQUIERA de estas fallas:
1. Hay texto, letras, números, logotipos o marcas de agua visibles.
2. Las superficies de piedra muestran juntas, líneas de unión, baldosas, retículas o varias placas (las vetas naturales NO son juntas, ni las rendijas finas entre puertas o cajones cerrados de un mueble, ni el encuentro pared-suelo; sí lo son las líneas rectas que dividen una superficie continua de piedra).
3. La piedra se ve gruesa: cantos de placa visibles, puertas o frentes abiertos mostrando espesor, bordes con grosor.
4. La piedra aparece doblada, plegada, enrollada, levantada como papel o flotando (un mueble fijado a la pared con una sombra debajo NO está flotando; sí lo está una pieza de piedra desprendida del mueble o de la pared).${auditsThickness(layout, { kind, furniture }) ? "\n9. " + THICK_BLOCK + "\n10. " + LUXURY_LOOK : ""}
${person ? AVATAR_RULE : kind === "manos" ? HANDS_RULE : PEOPLE_RULE}
8. La foto NO ocupa todo el cuadro: tiene márgenes, franjas o bordes blancos/crema/oscuros a los lados, arriba o abajo (letterboxing) o está enmarcada.
6. Objetos claramente deformes o físicamente imposibles (muebles fusionados, geometría rota, perspectiva imposible, reflejos incoherentes). Detalles menores NO cuentan.
${layout === "C" || layout === "G" ? "7. NO es una textura pura de piedra a cuadro completo (se ve una habitación, mueble, grifo, objeto, borde o fondo).\n" : ""}${layout === "E" ? "7. La franja superior (30 % de la altura) NO es una zona clara, despejada y lisa donde pueda ponerse texto oscuro.\n" : ""}${layout === "A" || layout === "H" ? "7. El tercio inferior tiene detalles importantes o muy cargados (se cubrirá con un degradado oscuro o una tarjeta de texto).\n" : ""}${auditsThickness(layout, { kind, furniture }) ? AUDIT_LINE : ""}${JSON_TAIL(auditsThickness(layout, { kind, furniture }))}`;
}

export async function inspectPhoto(buffer, layout, avatar = null, kind = "interior", furniture = false, judge = generateJson) {
  const audit = auditsThickness(layout, { kind, furniture });
  // Un mueble no se da por bueno sin auditoría de espesor: si el inspector falla, se reintenta una vez antes de aceptar con advertencia.
  const tries = audit ? 2 : 1;
  for (let n = 1; n <= tries; n++) {
    try {
      const v = await judge({ system: QA_SYSTEM, prompt: qaPrompt(layout, { person: Boolean(avatar), kind, furniture }), temperature: 0, images: avatar ? [buffer, avatar] : [buffer] });
      const issues = Array.isArray(v.issues) ? v.issues.map(String) : [];
      let ok = v.ok === true;
      // La auditoría de espesor manda: si el inspector da el visto bueno pero marca la piedra como «gruesa», se rechaza igualmente.
      const g = String(v.grosor ?? "").toLowerCase();
      const grosor = audit ? (g.startsWith("grue") ? "grueso" : g.startsWith("delg") ? "delgado" : "sin dato") : null;
      if (grosor === "grueso" && ok) { ok = false; issues.push("The stone reads thicker than a 1–5 mm cladding: keep the stone ONLY on the closed fronts as a thin continuous skin, with the top, sides and plinth in wood, lacquer or metal, and no visible stone edge, overhang or slab."); }
      return { ok, issues, ...(audit ? { grosor } : {}) };
    } catch (e) {
      if (n < tries) { logError(`Inspección de imagen no disponible (${e.message}); se reintenta.`); continue; }
      logError(`Inspección de imagen no disponible (${e.message}); se acepta con advertencia.`);
      return { ok: true, issues: [], skipped: true };
    }
  }
}

export class BudgetError extends Error {}

/**
 * Red de seguridad contra el letterbox: si la IA entrega la foto con franjas laterales perfectamente uniformes
 * (desviación ≈ 0 en toda la altura), se recortan. Una pared real siempre tiene ruido > 1,2, así que no se toca contenido.
 */
export async function trimSideBars(buffer, { maxFraction = 0.15, maxStd = 1.2 } = {}) {
  const { data, info } = await sharp(buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const colStd = (x) => {
    let sum = 0, sq = 0;
    for (let y = 0; y < h; y++) { const v = data[y * w + x]; sum += v; sq += v * v; }
    const mean = sum / h;
    return Math.sqrt(Math.max(0, sq / h - mean * mean));
  };
  const limit = Math.floor(w * maxFraction);
  let left = 0, right = 0;
  while (left < limit && colStd(left) < maxStd) left++;
  while (right < limit && colStd(w - 1 - right) < maxStd) right++;
  if (left < 8 && right < 8) return { buffer, trimmed: false };
  const pad = 4; // pequeño margen extra para quitar el borde suavizado
  const x0 = left ? left + pad : 0, x1 = w - (right ? right + pad : 0);
  const out = await sharp(buffer).extract({ left: x0, top: 0, width: x1 - x0, height: h }).jpeg({ quality: 95 }).toBuffer();
  return { buffer: out, trimmed: true, removed: { left: x0, right: w - x1 } };
}

/**
 * Genera la foto de una pieza y la inspecciona; si falla, regenera con correcciones concretas (como pide el prompt
 * maestro: «correcciones puntuales en lugar de regenerar a ciegas»). `budget` = { used, max } compartido por el post.
 */
export async function generateCheckedPhoto({ slide, kb, refs = [], avatar = null, budget, index = 0, date = "x", maxAttempts = cfg.maxGenerationsPerSlide }) {
  const kind = slide.directive?.kind ?? "interior";
  let base = buildPhotoPrompt(slide, kb, { person: Boolean(avatar) });
  // La referencia solo aporta material y lenguaje de diseño; sin esto el modelo copia la escena de la primera pieza.
  if (refs.length) base += `\n\n${avatar ? "REFERENCE IMAGE 2" : "REFERENCE IMAGE"}: use it ONLY for the stone material, color palette and design language. Show a completely DIFFERENT space, different furniture, a different camera angle and a different composition. Do NOT repeat or copy the reference scene${avatar ? "" : ", and do not include any person from it"}.`;
  const inputs = avatar ? [avatar, ...refs] : refs; // la foto de Oscar va SIEMPRE primero: el prompt la llama REFERENCE IMAGE 1
  let extra = "";
  let lastIssues = [];
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (budget.used >= budget.max) throw new BudgetError(`Tope diario de imágenes alcanzado (${budget.max}).`);
    budget.used++;
    const g = await generateImage(base + extra, inputs);
    // Un fondo de estudio blanco y liso tiene columnas «sin ruido»: recortarlas como letterbox se comería la foto.
    const t = kind === "interior" ? await trimSideBars(g.buffer) : { trimmed: false };
    if (t.trimmed) { log(`Se recortaron franjas laterales de la foto (${t.removed.left}px izq., ${t.removed.right}px der.).`); g.buffer = t.buffer; }
    const qa = await inspectPhoto(g.buffer, slide.layout, avatar, slide.macroFallback ? "interior" : kind, !slide.macroFallback && isFurnitureSlide(slide));
    if (qa.ok) {
      if (attempt > 1) log(`Foto aprobada tras ${attempt} intentos.`);
      if (qa.grosor) log(`Auditoría de espesor del mueble: ${qa.grosor}${qa.grosor === "sin dato" ? " (el inspector no devolvió el campo)" : ""}.`);
      return { buffer: g.buffer, model: g.model, attempts: attempt, qaSkipped: Boolean(qa.skipped), ...(qa.grosor ? { grosor: qa.grosor } : {}) };
    }
    lastIssues = qa.issues;
    try { saveRejected(date, index + 1, g.buffer); } catch { /* diagnóstico opcional */ }
    log(`Foto rechazada por el inspector (intento ${attempt}):`, qa.issues);
    extra = `\n\nFIX THESE PROBLEMS FROM THE PREVIOUS ATTEMPT, keeping everything else: ${qa.issues.join("; ")}`;
    // El inspector suele repetir «juntas visibles»: tras el primer rechazo se acota la superficie de piedra para que sea una sola pieza lisa.
    if (avatar) extra += " The person MUST be an exact likeness of REFERENCE IMAGE 1: copy his real facial features precisely and keep exactly the same outfit as in the reference.";
    const thin = " The stone must read as thin cladding 1 to 5 mm thick, ONLY on the closed fronts of a wooden cabinet, never a solid block: no visible edges, no overhang, no thick top, and the top, sides and plinth are wood, lacquer or metal, NOT stone.";
    extra += kind === "interior"
      ? (isFurnitureSlide(slide)
        ? " Keep the cabinetry a normal-proportioned furniture piece with each front clad in ONE smooth, uninterrupted layer of thin stone cladding, and keep every other surface non-stone." + thin
        : " Make the stone feature ONE smooth, uninterrupted surface of moderate size (do not show large expanses of stone wall or stone floor) and keep every other surface non-stone.")
      : " Keep every stone surface ONE smooth, uninterrupted panel with no joints, no visible edges and no thickness." + (kind === "estudio" || kind === "plano" ? thin : "");
  }
  throw new Error(`La foto de la pieza ${slide.layout} no pasó el control de calidad tras ${maxAttempts} intentos: ${lastIssues.join("; ")}`);
}
