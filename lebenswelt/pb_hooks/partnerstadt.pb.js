/// <reference path="../pb_data/types.d.ts" />
// Partnerstadt besuchen (Wunsch von Alex, 07.12.2026): Alex und Papa sehen sich gegenseitig ihre Stadt in Elbe Springs
// an, nur lesend. Antworten nur mit der Whitelist aus partnerstadt.js (Stadtplan und was die Szene zum Zeichnen braucht,
// Vorname, Level, Einwohnerzahl). Nur für angemeldete Personen des Haushalts; gekoppelte Geräte (Lebenswelt Fit) wie bei
// den anderen Routen über ihren Geräteschlüssel, TrainMe-Geräte erreichen die Route nicht (geraete.js, pfadErlaubt).

/** Partner: alle anderen Personen mit Spielstand, erst die andere Welt, dann wer zuletzt gespielt hat (höchstens 12) */
routerAdd("GET", "/api/lebenswelt/partnerstadt", (e) => {
  const h = require(`${__hooks}/hilfen.js`)
  const P = require(`${__hooks}/partnerstadt.js`)
  const ich = h.benutzer(e)
  if (!ich) return e.json(401, h.KEINE_PERSON)
  const lies = (r) => {
    try {
      return JSON.parse(toString(r.get("daten")) || "null")
    } catch (_) {
      return null
    }
  }
  const standVon = (id) => {
    for (const s of ["stand", "stand_geraet"]) {
      try {
        const d = e.app.findFirstRecordByFilter("dokumente", "besitzer = {:b} && typ = 'einsatzwelt' && schluessel = {:s} && geloescht = false", { b: id, s: s })
        return lies(d)
      } catch (_) {
        // nächster Schlüssel
      }
    }
    return null
  }
  const andere = e.app.findRecordsByFilter("spielstaende", "benutzer != '' && benutzer != {:b}", "-zeit", 200, 0, { b: ich.id })
  const sortiert = P.sortiere(
    andere.map((r) => ({ r: r, profil: r.getString("profil"), zeit: r.getInt("zeit") })),
    h.profilVon(ich),
  ).slice(0, 12)
  const partner = sortiert.map((x) => P.partnerKurz({ id: x.r.getString("benutzer"), name: x.r.getString("name"), daten: lies(x.r), stand: standVon(x.r.getString("benutzer")) }))
  return e.json(200, { partner: partner })
})

/** Stadt eines Partners zum Ansehen (nie die eigene, nie etwas zum Ändern) */
routerAdd("GET", "/api/lebenswelt/partnerstadt/{id}", (e) => {
  const h = require(`${__hooks}/hilfen.js`)
  const P = require(`${__hooks}/partnerstadt.js`)
  const ich = h.benutzer(e)
  if (!ich) return e.json(401, h.KEINE_PERSON)
  const id = String(e.request.pathValue("id") || "")
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || id === ich.id) return e.json(404, { fehler: "Partnerstadt nicht gefunden." })
  const r = h.spielstandVon(e.app, id)
  if (!r) return e.json(404, { fehler: "Partnerstadt nicht gefunden." })
  const lies = (x) => {
    try {
      return JSON.parse(toString(x.get("daten")) || "null")
    } catch (_) {
      return null
    }
  }
  let stand = null
  for (const s of ["stand", "stand_geraet"]) {
    try {
      stand = lies(e.app.findFirstRecordByFilter("dokumente", "besitzer = {:b} && typ = 'einsatzwelt' && schluessel = {:s} && geloescht = false", { b: id, s: s }))
      break
    } catch (_) {
      // nächster Schlüssel
    }
  }
  return e.json(200, P.partnerStadt({ id: id, name: r.getString("name"), daten: lies(r), stand: stand }))
})
