// Erledigt melden (Wunsch von Alex, 07.12.2026): Claude-Sitzungen in anderen Projekten melden über
// POST /api/lebenswelt/erledigt, was Alex dort erledigt hat. Eine passende offene Aufgabe wird abgeschlossen, sonst
// entsteht eine neue, schon erledigte Aufgabe. Die XP bucht die App beim nächsten Abgleich (gemeldet_von, xp_offen),
// einmal je Aufgabe über den Schlüssel aufgabe:<schluessel> im Spielstand. Die Aufgabe zählt als Nachweis der
// Sonntagsprüfung (xp_pruefung.js). Als Modul, weil PocketBase jeden Handler in einem eigenen Kontext ausführt.
// Anleitung für andere Sitzungen: lebenswelt/ERLEDIGT_MELDEN.md

const ERLEDIGT = "Erledigt"
const STD = 3600000
const TITEL_MAX = 200
const SCHLUESSEL_MUSTER = /^[A-Za-z0-9:_.-]{1,120}$/
const QUELLE_MUSTER = /^[a-z0-9_-]{1,40}$/
const ALT_TAGE = 31
const AEHNLICH_AB = 0.75
const FUELLWOERTER = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "und", "mit", "fuer", "zu", "zum", "zur", "am", "im", "an", "in", "von", "vom", "auf"])

const xpModul = () => require(`${__hooks}/aufgaben_xp.js`)
const vorgaenge = () => require(`${__hooks}/vorgaenge.js`)

/** Stunde in Ortszeit (MEZ/MESZ), wie vorgaenge.heute ohne Zeitzonendatenbank. */
function stundeLokal(ms) {
  const jahr = new Date(ms).getUTCFullYear()
  const letzterSonntag = (monat) => {
    const t = new Date(Date.UTC(jahr, monat + 1, 0, 1))
    t.setUTCDate(t.getUTCDate() - t.getUTCDay())
    return t.getTime()
  }
  const versatz = (ms >= letzterSonntag(2) && ms < letzterSonntag(9) ? 2 : 1) * STD
  return new Date(ms + versatz).getUTCHours()
}

/** Titel für den Vergleich: klein, Umlaute ausgeschrieben, ohne Satzzeichen und Füllwörter. */
function woerter(titel) {
  return String(titel || "")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !FUELLWOERTER.has(w))
}

/** Ähnlichkeit zweier Titel von 0 bis 1: gleiche Wörter (Jaccard), gleich nach Normalisierung ist 1. */
function aehnlichkeit(a, b) {
  const x = woerter(a)
  const y = woerter(b)
  if (!x.length || !y.length) return 0
  if (x.join(" ") === y.join(" ")) return 1
  const mx = new Set(x)
  const my = new Set(y)
  if (mx.size < 2 || my.size < 2) return 0
  let gemeinsam = 0
  for (const w of mx) if (my.has(w)) gemeinsam++
  return gemeinsam / (mx.size + my.size - gemeinsam)
}

/**
 * Prüft den Körper der Meldung. Ergebnis {fehler} oder {werte: {titel, aufwand?, energie?, bereich?, erledigt_am, quelle, schluessel?}}.
 */
function pruefeEingabe(body, jetzt) {
  const b = body && typeof body === "object" ? body : {}
  const X = xpModul()
  const titel = typeof b.titel === "string" ? b.titel.replace(/\s+/g, " ").trim() : ""
  if (!titel) return { fehler: "titel fehlt." }
  if (titel.length > TITEL_MAX) return { fehler: `titel ist zu lang (höchstens ${TITEL_MAX} Zeichen).` }
  const werte = { titel: titel }
  if (b.aufwand !== undefined && b.aufwand !== null && b.aufwand !== "") {
    if (X.AUFWAENDE.indexOf(b.aufwand) === -1) return { fehler: "aufwand: einer von " + X.AUFWAENDE.map((a) => `"${a}"`).join(", ") + "." }
    werte.aufwand = b.aufwand
  }
  if (b.energie !== undefined && b.energie !== null && b.energie !== "") {
    if (X.ENERGIEN.indexOf(b.energie) === -1) return { fehler: 'energie: "hoch", "mittel" oder "niedrig".' }
    werte.energie = b.energie
  }
  if (b.bereich !== undefined && b.bereich !== null && b.bereich !== "") {
    if (typeof b.bereich !== "string" || b.bereich.length > 100) return { fehler: "bereich: Name oder Schlüssel eines Bereichs (höchstens 100 Zeichen)." }
    werte.bereich = b.bereich.trim()
  }
  werte.erledigt_am = new Date(jetzt).toISOString()
  if (b.erledigt_am !== undefined && b.erledigt_am !== null && b.erledigt_am !== "") {
    const ms = Date.parse(String(b.erledigt_am))
    if (!isFinite(ms)) return { fehler: "erledigt_am: Zeitpunkt im ISO-Format, z. B. 2026-12-07T14:30:00+01:00." }
    if (ms > jetzt + 10 * 60000) return { fehler: "erledigt_am liegt in der Zukunft." }
    if (ms < jetzt - ALT_TAGE * 24 * STD) return { fehler: `erledigt_am ist älter als ${ALT_TAGE} Tage.` }
    werte.erledigt_am = new Date(ms).toISOString()
  }
  const quelle = b.quelle === undefined || b.quelle === null || b.quelle === "" ? "claude" : String(b.quelle).toLowerCase()
  if (!QUELLE_MUSTER.test(quelle)) return { fehler: "quelle: Kleinbuchstaben, Ziffern, - und _ (höchstens 40 Zeichen)." }
  werte.quelle = quelle
  if (b.schluessel !== undefined && b.schluessel !== null && b.schluessel !== "") {
    if (!SCHLUESSEL_MUSTER.test(String(b.schluessel))) return { fehler: "schluessel: Buchstaben, Ziffern, : _ . - (höchstens 120 Zeichen)." }
    werte.schluessel = String(b.schluessel)
  }
  return { werte: werte }
}

const tagVon = (iso) => vorgaenge().heute(Date.parse(iso))

/**
 * Was mit der Meldung geschieht, aus den Aufgaben der Person ({id, schluessel, daten}):
 * - "schon": dieselbe Meldung (schluessel) kam schon, oder eine ähnliche Aufgabe ist am selben Tag schon erledigt
 * - "abschliessen": offene Aufgabe mit diesem schluessel oder sehr ähnlichem Titel
 * - "neu": nichts Passendes
 */
function entscheide(liste, w) {
  if (w.schluessel) {
    const x = liste.find((d) => d.schluessel === w.schluessel || (d.daten && d.daten.meldung === w.schluessel))
    if (x) return { art: x.daten.status === ERLEDIGT ? "schon" : "abschliessen", doc: x }
  }
  const tag = tagVon(w.erledigt_am)
  const beste = (kandidaten) => {
    let treffer = null
    let punkte = 0
    for (const d of kandidaten) {
      const p = aehnlichkeit(w.titel, d.daten.titel)
      if (p >= AEHNLICH_AB && p > punkte) {
        treffer = d
        punkte = p
      }
    }
    return treffer
  }
  // Eigene, verschiedene Schlüssel heißen: zwei verschiedene Dinge (z. B. zweimal am Tag Müll rausgebracht)
  const andereMeldung = (d) => Boolean(w.schluessel && d.daten.meldung && d.daten.meldung !== w.schluessel)
  const schon = beste(liste.filter((d) => d.daten.status === ERLEDIGT && d.daten.erledigt_am && tagVon(String(d.daten.erledigt_am)) === tag && !andereMeldung(d)))
  if (schon) return { art: "schon", doc: schon }
  const offen = beste(liste.filter((d) => d.daten.status !== ERLEDIGT))
  if (offen) return { art: "abschliessen", doc: offen }
  return { art: "neu", doc: null }
}

/**
 * XP, die die App für diese Aufgabe voraussichtlich bucht: gleiche Formel und Tagesgrenze wie beim Abhaken
 * (eigeneHeute aus dem Spielstand). Ohne Pomodoro-Faktor, den kennt nur das Gerät.
 */
function xpErwartet(daten, zustand, tag, stunde) {
  const X = xpModul()
  const roh = X.xpFuerAufgabe({
    aufwand: daten.aufwand || X.schaetzeAufwand(daten.titel),
    energie: daten.energie || "mittel",
    unangenehm: daten.unangenehm === undefined || daten.unangenehm === null ? X.istUnangenehm(daten.titel) : Boolean(daten.unangenehm),
    mitZiel: false,
    frosch: daten.frosch === tag,
    erledigtVor11: stunde < 11,
  })
  const eh = (zustand && zustand.eigeneHeute) || null
  const bisher = eh && eh.datum === tag ? Number(eh.xp) || 0 : 0
  return { xp: X.mitTagesgrenze(bisher, roh), roh: roh, bisherHeute: bisher }
}

/** Bereich nach Schlüssel oder Titel (Groß- und Kleinschreibung egal). Gibt den Schlüssel zurück oder null. */
function findeBereich(bereiche, angabe) {
  if (!angabe) return null
  const klein = angabe.toLowerCase()
  const b = bereiche.find((d) => d.schluessel === angabe) || bereiche.find((d) => String((d.daten && d.daten.titel) || "").toLowerCase() === klein)
  return b ? b.schluessel : null
}

/** Daten einer neuen, erledigten Aufgabe. */
function neueAufgabe(w, bereich, jetztIso) {
  const d = { titel: w.titel, status: ERLEDIGT, erledigt_am: w.erledigt_am, quelle: w.quelle, gemeldet_von: w.quelle, xp_offen: true, heute: false, erstellt: jetztIso }
  d.aufwand = w.aufwand || xpModul().schaetzeAufwand(w.titel)
  if (w.energie) d.energie = w.energie
  if (bereich) d.bereich = bereich
  if (w.schluessel) d.meldung = w.schluessel
  return d
}

/** Offene Aufgabe als erledigt markieren (Status vorher bleibt für Wiederöffnen). */
function schliesseAb(alt, w) {
  const d = JSON.parse(JSON.stringify(alt || {}))
  d.status_vorher = d.status || null
  d.status = ERLEDIGT
  d.erledigt_am = w.erledigt_am
  d.gemeldet_von = w.quelle
  d.xp_offen = true
  d.heute = false
  if (!d.quelle) d.quelle = w.quelle
  if (!d.aufwand && w.aufwand) d.aufwand = w.aufwand
  if (!d.energie && w.energie) d.energie = w.energie
  if (w.schluessel) d.meldung = w.schluessel
  return d
}

/**
 * Meldung verarbeiten. app: PocketBase (oder Transaktion), besitzer: Person, w: geprüfte Werte, zustand: Spielstand
 * (state), neuerSchluessel: () => String. Ergebnis wie die Antwort der Route.
 */
function melde(app, besitzer, w, zustand, jetzt, neuerSchluessel) {
  const lies = (typ) =>
    app.findRecordsByFilter("dokumente", "besitzer = {:b} && geloescht = false && typ = {:t}", "-updated", 0, 0, { b: besitzer, t: typ }).map((r) => ({
      r: r,
      id: r.id,
      schluessel: r.getString("schluessel"),
      daten: JSON.parse(toString(r.get("daten")) || "{}"),
    }))
  const aufgaben = lies("aufgabe")
  const entscheidung = entscheide(aufgaben, w)
  const tag = vorgaenge().heute(jetzt)
  // Frosch-Bonus nach der Uhrzeit der Erledigung, wie die App beim Buchen einer Meldung
  const stunde = stundeLokal(Date.parse(w.erledigt_am))
  const hinweise = []
  let doc
  let daten
  if (entscheidung.art === "schon") {
    doc = entscheidung.doc
    return {
      ok: true,
      id: doc.id,
      schluessel: doc.schluessel,
      aufgabe: "schon erledigt",
      xp_erwartet: 0,
      hinweis: `„${doc.daten.titel}“ ist schon erledigt, keine weiteren XP.`,
    }
  }
  if (entscheidung.art === "abschliessen") {
    doc = entscheidung.doc
    daten = schliesseAb(doc.daten, w)
    doc.r.set("daten", daten)
    app.save(doc.r)
    hinweise.push(`Offene Aufgabe „${daten.titel}“ abgeschlossen.`)
  } else {
    let bereich = null
    if (w.bereich) {
      bereich = findeBereich(lies("bereich"), w.bereich)
      if (!bereich) hinweise.push(`Bereich „${w.bereich}“ unbekannt, ohne Bereich angelegt.`)
    }
    daten = neueAufgabe(w, bereich, new Date(jetzt).toISOString())
    const r = new Record(app.findCollectionByNameOrId("dokumente"))
    r.set("besitzer", besitzer)
    r.set("typ", "aufgabe")
    r.set("schluessel", w.schluessel || neuerSchluessel())
    r.set("daten", daten)
    r.set("geloescht", false)
    app.save(r)
    doc = { id: r.id, schluessel: r.getString("schluessel") }
    hinweise.push(`Neue erledigte Aufgabe „${daten.titel}“ angelegt.`)
  }
  const x = xpErwartet(daten, zustand, tag, stunde)
  if (x.xp < x.roh) hinweise.push(`Tagesgrenze von ${xpModul().TAGESGRENZE_EIGENE_AUFGABEN} XP für eigene Aufgaben: ${x.xp} statt ${x.roh} XP.`)
  hinweise.push("Die XP bucht die Lebenswelt beim nächsten Abgleich der App.")
  return {
    ok: true,
    id: doc.id,
    schluessel: doc.schluessel,
    aufgabe: entscheidung.art === "neu" ? "neu" : "abgeschlossen",
    xp_erwartet: x.xp,
    hinweis: hinweise.join(" "),
  }
}

module.exports = { pruefeEingabe, entscheide, aehnlichkeit, xpErwartet, findeBereich, neueAufgabe, schliesseAb, melde, stundeLokal, _intern: { woerter } }
