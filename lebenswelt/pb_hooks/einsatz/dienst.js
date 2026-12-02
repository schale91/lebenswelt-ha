// Anbindung der Simulation an PocketBase: Stand laden und speichern, Protokoll, Wetter aus Home Assistant.
// Wird in jedem Handler per require geladen (PocketBase führt Handler in eigenen Kontexten aus).

const R = require(`${__hooks}/einsatz/regelwerk.js`)
const S = require(`${__hooks}/einsatz/simulation.js`)
const P = require(`${__hooks}/einsatz/pegel.js`)
const M = require(`${__hooks}/einsatz/muell.js`)

const WELT = "einsatzwelt"
const AUSGABEN_MAX = 500
const WETTER_TAGE = 30

function finde(app, besitzer, typ, schluessel) {
  try {
    return app.findFirstRecordByFilter("dokumente", "besitzer = {:b} && typ = {:t} && schluessel = {:s}", { b: besitzer, t: typ, s: schluessel })
  } catch (_) {
    return null
  }
}

function lies(r) {
  return JSON.parse(toString(r.get("daten")) || "{}")
}

const A = require(`${__hooks}/einsatz/ablauf.js`)
const pruefeZahlen = A.pruefeZahlen
const gueltig = A.gueltig

function schreibe(app, besitzer, typ, schluessel, daten) {
  pruefeZahlen(daten)
  let r = finde(app, besitzer, typ, schluessel)
  if (!r) {
    r = new Record(app.findCollectionByNameOrId("dokumente"))
    r.set("besitzer", besitzer)
    r.set("typ", typ)
    r.set("schluessel", schluessel)
    r.set("geloescht", false)
  }
  r.set("daten", daten)
  app.save(r)
  return r
}

function wetterVerlauf(app, besitzer) {
  const r = finde(app, besitzer, WELT, "wetter")
  return r ? lies(r).verlauf || [] : []
}

/** Echte DWD-Warnungen der Person (Dokument „warnungen“, geschrieben vom Wetterabgleich). */
function warnungenVon(app, besitzer) {
  const r = finde(app, besitzer, WELT, "warnungen")
  return r ? lies(r).liste || [] : []
}

/** Verlauf des Elbpegels (Dokument „pegel“, geschrieben vom Wetterabgleich). */
function pegelVerlauf(app, besitzer) {
  const r = finde(app, besitzer, WELT, "pegel")
  return r ? lies(r) : null
}

/** Abfuhrtermine aus dem Abfallkalender (Dokument „abfall“, stündlich vom Abfallabgleich), null wenn unbekannt. */
function abfallTermine(app, besitzer) {
  const r = finde(app, besitzer, WELT, "abfall")
  return r ? lies(r).termine || null : null
}

/**
 * Private Karte der Person (Dokument typ "karte", schluessel "dorf"), geschrieben von der App. Sie ersetzt Straßennetz,
 * Lage der Orte und Bauplätze des öffentlichen Regelwerks. So steht die echte Karte nur in der eigenen Datenbank und
 * im privaten App-Repository, nie im öffentlichen Add-on. Ohne gültige Karte gilt die erfundene Karte des Regelwerks.
 */
const karten = {}
function regelwerkFuer(app, besitzer) {
  // Elbe Springs zuerst: Seit dem Neustart spielt das Einsatzspiel dort, die Karte kommt aus dem Stadtplan der App
  let r = finde(app, besitzer, "karte", "elbe")
  if (!r || r.getBool("geloescht")) r = finde(app, besitzer, "karte", "dorf")
  if (!r || r.getBool("geloescht")) return R
  // Gleiche Karte, gleiches Objekt: So rechnet die Simulation das Wegenetz nur nach einer Änderung neu
  const stand = r.id + "|" + String(r.get("updated"))
  if (karten[besitzer] && karten[besitzer].stand === stand) return karten[besitzer].R
  const neu = mitKarte(r)
  karten[besitzer] = { stand, R: neu }
  return neu
}

/** Liest die Karte aus dem Dokument und legt sie über das Regelwerk (karte.js). */
function mitKarte(r) {
  let k
  try {
    k = lies(r)
  } catch (_) {
    return R
  }
  return require(`${__hooks}/einsatz/karte.js`).mitKarte(R, k)
}

/** Level der Person aus den Skill-XP im gespeicherten Spielstand (wie levelAusXp in der App). */
function levelVon(app, besitzer) {
  try {
    const h = require(`${__hooks}/hilfen.js`)
    const r = h.spielstandVon(app, besitzer)
    const daten = r ? JSON.parse(toString(r.get("daten")) || "null") : null
    const xp = daten && daten.state && daten.state.skillXp ? Object.values(daten.state.skillXp).reduce((n, x) => n + (Number(x) || 0), 0) : 0
    return S.levelAusXp(xp)
  } catch (_) {
    return 0
  }
}

/**
 * Sperre für den Einsatzstand (ab 0.46.11). Jede Route liest den Stand, schreibt ihn bis jetzt fort und speichert ihn
 * wieder. Ohne Sperre überschrieb eine Abfrage, die vor einem Kauf gelesen hatte, den Kauf mit dem alten Stand: Die Münzen
 * waren abgebucht, das Gekaufte fehlte. In einer Transaktion laufen Lesen, Rechnen und Speichern am Stück; PocketBase
 * lässt Transaktionen nur nacheinander zu. fn bekommt die Datenbank der Transaktion und muss für alles Lesen und
 * Schreiben diese benutzen (ein Schreiben über die äußere Datenbank würde auf das Ende der eigenen Transaktion warten).
 * Push-Nachrichten gehen erst nach dem Speichern hinaus, damit die Datenbank nicht auf das Netz wartet.
 */
let nachher = null
function gesperrt(app, fn) {
  if (nachher) return fn(app) // schon in einer Sperre
  const liste = (nachher = [])
  let ergebnis
  try {
    app.runInTransaction((tx) => {
      ergebnis = fn(tx)
    })
  } finally {
    nachher = null
  }
  for (const f of liste) f(app)
  return ergebnis
}

/** In einer Sperre erst nach dem Speichern ausführen, sonst sofort. */
function danach(app, f) {
  if (nachher) nachher.push(f)
  else f(app)
}

/** Antwort einer Route, die den Einsatzstand ändert: fn(app) läuft in der Sperre und liefert [Status, Daten]. */
function antworte(e, fn) {
  const r = gesperrt(e.app, fn)
  return e.json(r[0], r[1])
}

/**
 * Stand laden, bis jetzt fortschreiben, Abgeschlossenes ins Protokoll verschieben, speichern. Immer in einer Sperre
 * aufrufen (gesperrt oder antworte), zusammen mit allem, was den Stand danach noch ändert und speichert.
 */
function aktuell(app, besitzer, jetzt) {
  const R = regelwerkFuer(app, besitzer)
  const r = finde(app, besitzer, WELT, "stand")
  let stand = r ? lies(r) : S.neuerStand(R, jetzt)
  if (!gueltig(stand)) {
    // Sollte nie vorkommen; damit die Einsatzwelt nicht dauerhaft stehen bleibt, Rest sichern und neu beginnen
    console.log("Einsatzspiel: ungültiger Stand, wird gesichert und neu angelegt")
    schreibe(app, besitzer, WELT, "defekt_" + jetzt, { roh: stand })
    stand = S.neuerStand(R, jetzt)
  }
  // Wetter, Warnungen, Pegel und Abfuhr gelten für das ganze Dorf (siehe umweltFuer)
  const f = A.fortschreiben(R, stand, umweltFuer(app, besitzer), jetzt)
  stand = f.stand
  meldeNeue(app, besitzer, f.neu, jetzt)
  erinnereTonne(app, besitzer, R, stand, jetzt)
  for (const e of stand.abgeschlossen) schreibe(app, besitzer, "einsatz", e.id, e)
  stand.abgeschlossen = []
  if (stand.ausgaben.length > AUSGABEN_MAX) stand.ausgaben = stand.ausgaben.slice(-AUSGABEN_MAX)
  schreibe(app, besitzer, WELT, "stand", stand)
  return { stand: stand, wetter: f.wetter, warnungen: f.warnungen }
}

/**
 * Umwelt der Einsatzwelt: Level der Person, dazu Wetterverlauf, DWD-Warnungen, Pegel und Abfuhrtermine. Diese
 * schreibt der Wetter- und Abfallabgleich je Person mit Welt auf dem Server; wessen Welt auf einem gekoppelten Handy
 * läuft (Lebenswelt Fit), bekommt die des Dorfes von der ersten Person mit Welt auf dem Server. Es ist dasselbe Dorf.
 */
function umweltFuer(app, besitzer) {
  let q = besitzer
  if (!finde(app, besitzer, WELT, "wetter")) q = besitzerMitWelt(app)[0] || besitzer
  return { level: levelVon(app, besitzer), warnungen: warnungenVon(app, q), wetter: wetterVerlauf(app, q), pegel: pegelVerlauf(app, q), abfall: abfallTermine(app, q) }
}

/** Push für neue Einsätze (höchstens drei, nur frische, nicht nach langer Pause alles nachholen). */
function meldeNeue(app, besitzer, neu, jetzt) {
  const frisch = neu.filter((e) => e.status !== "verfallen" && e.meldung >= jetzt - 5 * 60 * 1000).slice(0, 3)
  if (!frisch.length) return
  danach(app, (aussen) => {
    try {
      const p = require(`${__hooks}/push.js`)
      if (!p.eingerichtet()) return
      for (const e of frisch) {
        const art = R.EINSATZARTEN[e.art] || {}
        const wer = art.org === "polizei" ? "Polizei" : "Feuerwehr"
        const ort = S.ortName(R, e.ort)
        p.sende(aussen, besitzer, { titel: `Einsatz: ${art.stichwort || e.art}`, text: `${wer} alarmiert${ort ? " · " + ort : ""}. Schau zu, wie es läuft.`, kanal: "einsatz", id: e.id, ttl_s: Math.max(60, Math.round(((e.ende || e.verfall) - jetzt) / 1000)) })
      }
    } catch (err) {
      console.log("Einsatzspiel: Push fehlgeschlagen", err)
    }
  })
}

/** Push am Vorabend, wenn deine Tonne noch nicht an der Straße steht (einmal je Termin). */
function erinnereTonne(app, besitzer, R, stand, jetzt) {
  const T = M.erinnerungFaellig(R, stand, jetzt)
  if (!T) return
  stand.muell.termine[T.id].erinnert = true
  danach(app, (aussen) => {
    try {
      const p = require(`${__hooks}/push.js`)
      if (p.eingerichtet()) p.sende(aussen, besitzer, { titel: "Morgen: " + R.ABFALL.arten[T.art].name, text: "Tonne an die Straße stellen und in der Lebenswelt antippen.", kanal: "allgemein", id: "muell_" + T.id, ttl_s: Math.max(60, Math.round((T.abfuhr_ab - jetzt) / 1000)) })
    } catch (err) {
      console.log("Müllabfuhr: Push fehlgeschlagen", err)
    }
  })
}

function speichere(app, besitzer, stand) {
  schreibe(app, besitzer, WELT, "stand", stand)
}

/** Alle Personen mit einer Einsatzwelt (für den Minutentakt). */
function besitzerMitWelt(app) {
  try {
    return app.findRecordsByFilter("dokumente", "typ = {:t} && schluessel = 'stand'", "", 0, 0, { t: WELT }).map((r) => r.getString("besitzer"))
  } catch (_) {
    return []
  }
}

/**
 * Wetterlage aus der Wetter-Entität von Home Assistant ableiten.
 * Zustände nach der Wetter-Integration: sunny, clear-night, partlycloudy, cloudy, fog, rainy, pouring,
 * snowy, snowy-rainy, hail, lightning, lightning-rainy, windy, windy-variant, exceptional.
 */
function wetterAus(zustand, temperatur) {
  const t = Number(temperatur)
  const nass = ["rainy", "pouring", "snowy-rainy", "hail", "lightning-rainy"].indexOf(zustand) >= 0
  if (Number.isFinite(t) && t <= 0 && (nass || zustand === "fog")) return "glaette"
  if (zustand === "snowy") return "schnee"
  if (["lightning", "lightning-rainy", "windy", "windy-variant"].indexOf(zustand) >= 0) return "sturm"
  if (nass) return "nass"
  if (Number.isFinite(t) && t >= 28 && (zustand === "sunny" || zustand === "partlycloudy")) return "hitze"
  return "trocken"
}

/** Liest die Wetter-Entität und hängt eine Änderung an den Verlauf jeder Person an. */
function wetterAbgleich(app) {
  const h = require(`${__hooks}/hilfen.js`)
  const token = $os.getenv("SUPERVISOR_TOKEN")
  if (!token) return { ok: false, grund: "kein SUPERVISOR_TOKEN" }
  const entitaet = String(h.optionen().wetter_entitaet || "weather.forecast_home")
  let antwort
  try {
    antwort = $http.send({ url: "http://supervisor/core/api/states/" + entitaet, headers: { Authorization: "Bearer " + token }, timeout: 15 })
  } catch (err) {
    return { ok: false, grund: "Home Assistant nicht erreichbar: " + err }
  }
  if (antwort.statusCode !== 200) return { ok: false, grund: "HTTP " + antwort.statusCode }
  const j = antwort.json || {}
  const w = wetterAus(j.state, j.attributes && j.attributes.temperature)
  const jetzt = Date.now()
  const dwd = dwdWarnungen(h, token)
  const pegel = pegelMessung(h)
  for (const b of besitzerMitWelt(app)) {
    if (pegel) schreibe(app, b, WELT, "pegel", P.verlaufNeu(R, pegelVerlauf(app, b), pegel.t, pegel.cm))
    if (dwd) {
      // Warnungen sammeln (eine Warnung kann sich ändern: Stufe und Ende aktualisieren), nach 14 Tagen vergessen
      const liste = warnungenVon(app, b).filter((x) => x.bis > jetzt - WETTER_TAGE * 24 * 3600 * 1000)
      let geaendert = liste.length !== warnungenVon(app, b).length
      for (const n of dwd) {
        const alt = liste.find((x) => x.id === n.id)
        if (!alt) {
          liste.push(n)
          geaendert = true
        } else if (alt.bis !== n.bis || alt.stufe !== n.stufe) {
          alt.bis = n.bis
          alt.stufe = n.stufe
          geaendert = true
        }
      }
      if (geaendert) schreibe(app, b, WELT, "warnungen", { liste: liste })
    }
    const verlauf = wetterVerlauf(app, b).filter((e) => e.ab > jetzt - WETTER_TAGE * 24 * 3600 * 1000)
    if (!verlauf.length || verlauf[verlauf.length - 1].wetter !== w) {
      verlauf.push({ ab: jetzt, wetter: w })
      schreibe(app, b, WELT, "wetter", { verlauf: verlauf })
    }
  }
  return { ok: true, wetter: w, warnungen: dwd ? dwd.length : null, pegel: pegel ? pegel.cm : null }
}

/**
 * Elbpegel aus Home Assistant (Option pegel_entitaet, sonst der erste Sensor „…_wasserstand“ in cm). Gibt {t, cm}
 * zurück oder null. t ist die Zeit der Messung in Home Assistant, damit doppelte Lesungen nicht doppelt zählen.
 */
let pegelSensor = null
function pegelMessung(h) {
  let id = String(h.optionen().pegel_entitaet || "") || pegelSensor
  if (!id) {
    const alle = h.ha("/states") || []
    const z = alle.find((x) => /^sensor\..*_wasserstand$/.test(x.entity_id) && x.attributes && x.attributes.unit_of_measurement === "cm")
    if (!z) return null
    id = pegelSensor = z.entity_id
  }
  const z = h.ha("/states/" + id)
  const cm = z ? Number(z.state) : NaN
  // last_reported (seit HA 2024.3) zählt auch Meldungen mit gleichem Wert, sonst die letzte Änderung
  const t = z ? Date.parse(z.last_reported || z.last_updated || z.last_changed) : NaN
  return Number.isFinite(cm) && Number.isFinite(t) ? { t, cm } : null
}

/**
 * Abfuhrtermine der nächsten 14 Tage aus dem Abfallkalender (Option abfall_kalender, sonst der erste Kalender der
 * Integration Waste Collection Schedule) für alle Personen mit Einsatzwelt. Stündlich.
 */
let abfallKalender = null
function abfallAbgleich(app) {
  const h = require(`${__hooks}/hilfen.js`)
  let id = String(h.optionen().abfall_kalender || "") || abfallKalender
  if (!id) {
    const alle = h.ha("/states") || []
    const z = alle.find((x) => x.entity_id.indexOf("calendar.waste_collection_schedule") === 0)
    if (!z) return { ok: false, grund: "kein Abfallkalender gefunden" }
    id = abfallKalender = z.entity_id
  }
  const jetzt = Date.now()
  const von = new Date(jetzt - 24 * 3600 * 1000).toISOString()
  const bis = new Date(jetzt + 14 * 24 * 3600 * 1000).toISOString()
  const ereignisse = h.ha("/calendars/" + id + "?start=" + encodeURIComponent(von) + "&end=" + encodeURIComponent(bis), 20)
  if (!Array.isArray(ereignisse)) return { ok: false, grund: "Kalender " + id + " nicht lesbar" }
  const termine = M.termineAus(R, ereignisse)
  for (const b of besitzerMitWelt(app)) schreibe(app, b, WELT, "abfall", { kalender: id, stand: jetzt, termine })
  return { ok: true, kalender: id, termine: termine.length }
}

/**
 * Warnungen aus den Sensoren der Integration „DWD Weather Warnings“ (aktuelle Warnstufe und Vorwarnstufe). Option
 * warn_entitaet: einer der beiden Sensoren; ohne Option werden die Sensoren gesucht (Attribute region_id und
 * warning_count). Je Warnung: id, name (DWD-Ereignis), stufe, ab, bis. null, wenn es keine Sensoren gibt.
 */
let dwdSensoren = null
function dwdWarnungen(h, token) {
  const hole = (pfad) => {
    try {
      const a = $http.send({ url: "http://supervisor/core/api/states" + pfad, headers: { Authorization: "Bearer " + token }, timeout: 15 })
      return a.statusCode === 200 ? a.json : null
    } catch (_) {
      return null
    }
  }
  const option = String(h.optionen().warn_entitaet || "")
  let zustaende
  if (option) {
    const paar = [option, option.replace(/_aktuelle_warnstufe$/, "_vorwarnstufe").replace(/_current_warning_level$/, "_advance_warning_level")]
    zustaende = paar.filter((x, i) => i === 0 || x !== paar[0]).map((e) => hole("/" + e)).filter(Boolean)
  } else {
    if (!dwdSensoren) {
      const alle = hole("") || []
      dwdSensoren = alle.filter((z) => z.entity_id.indexOf("sensor.") === 0 && z.attributes && z.attributes.region_id !== undefined && z.attributes.warning_count !== undefined).map((z) => z.entity_id)
      if (!dwdSensoren.length) dwdSensoren = null
      return dwdSensoren ? S.dwdAus(alle.filter((z) => dwdSensoren.indexOf(z.entity_id) >= 0)) : null
    }
    zustaende = dwdSensoren.map((e) => hole("/" + e)).filter(Boolean)
  }
  return zustaende.length ? S.dwdAus(zustaende) : null
}


module.exports = { umweltFuer, abfallAbgleich, M, regelwerkFuer, aktuell, gesperrt, antworte, speichere, schreibe, finde, lies, besitzerMitWelt, wetterAbgleich, wetterAus, R, S }
