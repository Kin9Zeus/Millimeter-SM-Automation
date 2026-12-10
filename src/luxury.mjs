// Mobiliario de lujo con piedra DELGADA. Dos cosas viven aquí:
//  1. THICKNESS: el espesor con el que MILLIMETER vende cada tipo de mueble, tomado solo de los hechos oficiales
//     (app-curvas: superficies curvas de 1 mm; app-mobiliario: mobiliario de 1 y 5 mm). Una prueba lo compara con facts.json.
//  2. FINISHES y LUXURY_RULES: la factura fina de la ebanistería (juntas milimétricas, veta continua, tapas y zócalos que NO son de piedra).
// Toda la piedra de un mueble son sus frentes y laterales (el hecho app-mobiliario dice «frentes de piedra»); la tapa y el zócalo son de otro
// material porque es justo ahí donde el modelo dibuja una losa de 2–3 cm, que es lo que MILLIMETER dice NO ser.

/** Espesor de venta por tipo de mueble. `facts`: hechos que lo respaldan. */
export const THICKNESS = {
  curved: { mm: "1", label: "1 mm", facts: ["app-curvas", "app-mobiliario"] },
  flat: { mm: "1 to 5", label: "1 a 5 mm", facts: ["app-mobiliario"] },
};
export const thicknessFor = (item) => (item?.curved ? THICKNESS.curved : THICKNESS.flat);

/** Fragmento de prompt con el espesor de ese mueble. Se junta con la regla del cliente (sin cantos ni espesor visibles). */
export const thicknessClause = (item) => `The stone cladding is ${thicknessFor(item).mm} mm thick in reality, which reads as ONE flat, rigid, continuous surface; the real thickness is never shown.`;

/**
 * Acabados de lujo (por pieza, elegidos por código): material de la tapa y los laterales (`body`), metal del zócalo (`metal`) y herraje (`hardware`).
 * NINGUNO es de piedra y ninguno nombra marcas ni diseñadores. Sin tiradores o con gargantas en la madera para no dibujar el canto de la puerta.
 * El zócalo solo se nombra si la pieza tiene zócalo (`base: "plinth"`): una pieza colgada o con patas ya lo describe su propio texto.
 */
export const FINISHES = [
  { id: "roble-ahumado", name: "roble ahumado", body: "smoked oak top and sides with a fine straight grain", metal: "blackened bronze", hardware: "push-latch fronts with no handles" },
  { id: "nogal-laton", name: "nogal y latón", body: "walnut top and sides", metal: "brushed brass", hardware: "push-latch fronts with no handles" },
  { id: "laca-hueso", name: "laca blanco hueso", body: "satin bone-white lacquer top and sides", metal: "satin nickel", hardware: "push-latch fronts with no handles" },
  { id: "laca-carbon", name: "laca carbón", body: "matte charcoal lacquer top and sides", metal: "blackened steel", hardware: "push-latch fronts with no handles" },
  { id: "roble-acanalado", name: "roble acanalado", body: "fluted pale oak top and sides", metal: "pale oak", hardware: "push-latch fronts with no handles" },
  { id: "bronce", name: "bronce oscuro", body: "slim top and frame in blackened bronze", metal: "blackened bronze", hardware: "push-latch fronts with no handles" },
  { id: "ebano", name: "nogal ébano", body: "ebonised walnut top and sides with a fine pronounced grain", metal: "brushed brass", hardware: "push-latch fronts with no handles" },
  { id: "verde-bosque", name: "laca verde bosque", body: "deep forest-green lacquer top and sides", metal: "brushed brass", hardware: "push-latch fronts with no handles" },
  { id: "marfil-bronce", name: "laca marfil y bronce", body: "ivory lacquer top and sides with a fine blackened-bronze trim line around the top", metal: "blackened bronze", hardware: "push-latch fronts with no handles" },
  { id: "roble-claro", name: "roble claro", body: "pale natural oak top and sides", metal: "matte black steel", hardware: "recessed finger grooves cut into the wood instead of handles" },
];
export const finishById = new Map(FINISHES.map((f) => [f.id, f]));

/** Frase de acabado según la base de la pieza: plinth (zócalo), legs (patas) o wall (colgada). */
export function finishPhrase(finish, base = "plinth") {
  const f = typeof finish === "string" ? finishById.get(finish) : finish;
  if (!f) return null;
  const foot = base === "plinth" ? `, a recessed plinth in ${f.metal}` : "";
  return `${f.body}${foot}, and ${f.hardware}`;
}

/** Factura fina que se pide en TODO mueble (interior y estudio). Sin nombres de marca. */
export const LUXURY_RULES =
  "LUXURY CRAFT: bespoke high-end cabinetmaking of the finest quality. Perfectly aligned hairline reveals of identical width between every door and drawer; veining that flows continuously across neighbouring closed fronts; slender, refined proportions; crisp rigid geometry; a flawless satin finish with soft natural highlights on the stone. " +
  "The top and the plinth are NEVER stone: they are the wood, lacquer or metal of the finish. It reads as an expensive heirloom piece, never as flat-pack, laminate, printed or plastic.";

/** Línea de acabado para el prompt (vacía si el plan es anterior a los acabados). */
export const finishLine = (slide) => {
  const f = slide?.directive?.finish ?? null;
  return f ? `FINISH: ${f}.` : "";
};
