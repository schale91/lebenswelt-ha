/// <reference path="../pb_data/types.d.ts" />
// Erledigt melden (ab 0.50.0): Claude-Sitzungen aus anderen Projekten melden, was Alex dort erledigt hat.
// Body {titel, aufwand?, energie?, bereich?, erledigt_am?, quelle?, schluessel?}, Antwort {ok, id, schluessel, aufgabe,
// xp_erwartet, hinweis}. Nur die volle Lebenswelt, nicht die Fitness-Welt und nicht gekoppelte Geräte.
// Regeln in erledigt.js, Anleitung in ERLEDIGT_MELDEN.md.
routerAdd("POST", "/api/lebenswelt/erledigt", (e) => {
  const h = require(`${__hooks}/hilfen.js`)
  if (h.quelle(e) === "geraet") return e.json(403, { fehler: "Nicht erlaubt." })
  const ich = h.benutzer(e)
  if (!ich) return e.json(401, h.KEINE_PERSON)
  if (h.profilVon(ich) === "fitness") return e.json(403, { fehler: "Erledigt melden gibt es nur in der vollen Lebenswelt." })
  const E = require(`${__hooks}/erledigt.js`)
  const jetzt = Date.now()
  const p = E.pruefeEingabe(e.requestInfo().body || {}, jetzt)
  if (p.fehler) return e.json(400, { ok: false, fehler: p.fehler })
  let zustand = null
  try {
    const r = h.spielstandVon(e.app, ich.id)
    const roh = r ? JSON.parse(toString(r.get("daten")) || "null") : null
    zustand = roh && roh.state && typeof roh.state === "object" ? roh.state : roh
  } catch (_) {
    zustand = null
  }
  let antwort = null
  e.app.runInTransaction((tx) => {
    antwort = E.melde(tx, ich.id, p.werte, zustand, jetzt, () => "claude" + $security.randomString(20).toLowerCase())
  })
  return e.json(200, antwort)
})
