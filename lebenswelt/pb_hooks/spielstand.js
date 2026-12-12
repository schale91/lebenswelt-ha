// Spielstand speichern: Regeln für PUT /api/lebenswelt/spielstand. Reine Funktion, in Node getestet.
//
// Optimistische Sperre (ab 0.57.0): Die App schickt mit `basis` die `zeit` des Serverstands, auf dem ihr Stand
// aufbaut (0, wenn der Server noch keinen hatte). Passt sie nicht zum gespeicherten Stand, hat inzwischen ein anderes
// Gerät (oder der Server selbst, z. B. das Kaufbuch) gespeichert: 409 mit dem gespeicherten Stand, die App übernimmt
// ihn. So überschreibt ein zweites offenes Gerät mit älterem Stand nicht mehr den neueren, nur weil es zuletzt speichert.
//
// Ohne `basis` (Apps vor dieser Version, Hilfen der Tests) gilt die alte Regel: angenommen, wenn `zeit` nicht älter
// ist als die gespeicherte.

/**
 * Prüft einen hochgeladenen Spielstand gegen den gespeicherten.
 * body: {zeit, daten, basis?}; gespeichert: Zeit des gespeicherten Stands oder null, wenn es keinen gibt.
 * Gibt {status: 400, fehler} | {status: 409, konflikt} | {status: 200, zeit} zurück; zeit ist die zu speichernde Zeit.
 */
function pruefe(body, gespeichert) {
  const b = body || {}
  const zeit = Number(b.zeit)
  if (!Number.isFinite(zeit) || zeit <= 0) return { status: 400, fehler: "zeit fehlt oder ist ungültig." }
  if (b.daten === null || typeof b.daten !== "object") return { status: 400, fehler: "daten muss ein Objekt sein." }
  const alt = gespeichert === null || gespeichert === undefined ? 0 : Number(gespeichert) || 0
  if (b.basis !== undefined && b.basis !== null) {
    const basis = Number(b.basis)
    if (!Number.isFinite(basis) || basis < 0) return { status: 400, fehler: "basis ist ungültig." }
    if (basis !== alt) return { status: 409, konflikt: "basis" }
    // Die gespeicherte Zeit steigt immer, auch wenn die Uhr des Geräts nachgeht: Apps ohne basis vergleichen nach ihr
    return { status: 200, zeit: Math.max(zeit, alt + 1) }
  }
  if (gespeichert !== null && gespeichert !== undefined && alt > zeit) return { status: 409, konflikt: "zeit" }
  return { status: 200, zeit: zeit }
}

module.exports = { pruefe }
