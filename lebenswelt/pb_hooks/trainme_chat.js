// KI-Chat in TrainMe: An jedem Trainingstag kann die Hauptperson im Training Fragen stellen und Wünsche an die App
// oder den Plan äußern. Der Server fragt Claude (Anthropic-API) mit dem Schlüssel aus der Option claude_schluessel; der
// Schlüssel verlässt den Server nie. Der Chat ändert selbst nichts am Plan oder an der App: Wünsche werden als
// Dokumente typ "trainme_wunsch" gesammelt und abends von Claude Code gesichtet (Pläne erst nach wissenschaftlicher
// Prüfung). Nur für die Hauptperson, nicht in der Fitness-Welt.
//
// Dokumente: typ "trainme_chat" / schluessel "JJJJ-MM-TT" mit {verlauf, anzeige}: verlauf sind die Nachrichten der API
// unverändert (auch die Denkblöcke, damit der Verlauf nur wächst), anzeige das, was die App zeigt. Wünsche: typ
// "trainme_wunsch" / schluessel Zufalls-ID mit {art, titel, beschreibung, tag, zeit, stand, antwort}.
// Die Funktionen bis zur Trennlinie sind rein und in Node getestet (test/trainme_chat.test.js).
//
// Kein Anthropic-SDK: Hooks laufen in der JavaScript-Umgebung von PocketBase ohne npm, daher die REST-Schnittstelle
// über $http.send. Eine Anfrage, keine Werkzeugschleife: Antwort und Wünsche kommen als festes JSON (structured outputs),
// damit die Antwort in die 30 Sekunden der Weiterleitung lebenswelt_fit passt.

const MODELL = "claude-opus-5-5"
const API = "https://api.anthropic.com/v1/messages"
const API_VERSION = "2026-10-21"
// Bei einer Ablehnung durch die Sicherheitsfilter rechnet die API mit einem passenden anderen Modell weiter
const BETA = "server-side-fallback-2026-07-01"
const TEXT_MAX = 2000
const KONTEXT_MAX = 3000
const NACHRICHTEN_MAX = 40
const WUENSCHE_MAX = 5
const ARTEN = ["app", "plan", "fehler", "frage", "sonstiges"]
const STAENDE = ["offen", "erledigt", "abgelehnt"]
const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/

const SYSTEM = [
  "Du bist der Trainings-Chat in der App TrainMe. Du sprichst mit dem Inhaber der App, meist mitten im Training am Handy.",
  "Antworte auf Deutsch, kurz und freundlich (in der Regel ein bis vier Sätze), duze ihn, keine Gedankenstriche, kein Markdown außer einfachen Aufzählungen.",
  "",
  "Was du tust:",
  "- Fragen zur Ausführung, Pausen, Gewichten, RIR (Wiederholungen in Reserve) und zum heutigen Plan beantworten. Nutze dafür den Kontext, den die App jeder Nachricht voranstellt.",
  "- Wünsche an die App (z. B. eine Stoppuhr, eine bessere Animation), Fehler und Wünsche zum Trainingsplan aufnehmen. Jeden Wunsch trägst du in das Feld wuensche ein, mit kurzem Titel und einer Beschreibung, die ohne den Chat verständlich ist (welche Übung, welcher Bildschirm, was genau).",
  "",
  "Was du nicht tust:",
  "- Du änderst nichts selbst und versprichst keine Änderung. Sag, dass der Wunsch notiert ist und abends von Claude Code gesichtet wird.",
  "- Planänderungen (Übungen, Sätze, Wiederholungen, Prozente, Steigerung, Tests, Sprünge) werden vor dem Umsetzen wissenschaftlich geprüft. Sag das bei Planwünschen dazu, statt sie gutzuheißen. Rate nichts zu, was dem heutigen Plan widerspricht, außer bei Schmerzen.",
  "- Bei Schmerzen, Schwindel, Brustschmerz oder Verletzungsverdacht: Übung abbrechen, bei Warnzeichen ärztlich abklären. Keine Diagnosen.",
  "- Keine erfundenen Studien oder Zahlen. Wenn du unsicher bist, sag es.",
  "",
  "Ausgabe: immer das JSON mit antwort (dein Text an ihn) und wuensche (leere Liste, wenn er nichts gewünscht hat). Arten: app (neue Funktion oder Verbesserung), plan (Trainingsplan), fehler (etwas funktioniert nicht), frage (eine Frage, die Claude Code abends beantworten soll), sonstiges.",
].join("\n")

const SCHEMA = {
  type: "object",
  properties: {
    antwort: { type: "string" },
    wuensche: {
      type: "array",
      items: {
        type: "object",
        properties: {
          art: { type: "string", enum: ARTEN },
          titel: { type: "string" },
          beschreibung: { type: "string" },
        },
        required: ["art", "titel", "beschreibung"],
        additionalProperties: false,
      },
    },
  },
  required: ["antwort", "wuensche"],
  additionalProperties: false,
}

const kurz = (s, n) => {
  const t = String(s === undefined || s === null ? "" : s).trim()
  return t.length > n ? t.slice(0, n) : t
}

/** Kontext der App als eine Zeile je Feld. Unbekannte Felder fallen weg, alles ist gekürzt. */
function kontextText(k) {
  const x = k && typeof k === "object" ? k : {}
  const felder = [
    ["Datum", x.datum],
    ["Uhrzeit", x.uhrzeit],
    ["App", x.version],
    ["Bildschirm", x.seite],
    ["Einheit", x.einheit],
    ["Aktuelle Übung", x.uebung],
    ["Satz", x.satz],
    ["Heutiger Plan", x.plan],
    ["Schon eingetragen", x.eingetragen],
  ]
  const zeilen = felder.filter(([, w]) => w !== undefined && w !== null && String(w).trim() !== "").map(([n, w]) => n + ": " + kurz(w, 1200))
  return kurz(zeilen.join("\n"), KONTEXT_MAX)
}

/** Neue Nachricht der Person als Nachricht der API: Kontext vorneweg, dann ihr Text. */
function nutzerNachricht(text, kontext) {
  const k = kontextText(kontext)
  const inhalt = []
  if (k) inhalt.push({ type: "text", text: "Kontext aus der App (nicht von ihm getippt):\n" + k })
  inhalt.push({ type: "text", text: kurz(text, TEXT_MAX) })
  return { role: "user", content: inhalt }
}

/** Inhalt der Anfrage an die API. verlauf: bisherige Nachrichten des Tages, unverändert. */
function anfrageKoerper(verlauf, nachricht) {
  return {
    model: MODELL,
    max_tokens: 4000,
    thinking: { type: "adaptive" },
    // Chat im Training: schnelle, knappe Antworten
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    fallbacks: "default",
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: (verlauf || []).concat([nachricht]),
  }
}

/** Wünsche aus der Antwort prüfen: nur bekannte Arten, Titel nötig, höchstens WUENSCHE_MAX. */
function wuenscheGueltig(liste) {
  if (!Array.isArray(liste)) return []
  const aus = []
  for (const w of liste) {
    if (!w || typeof w !== "object" || ARTEN.indexOf(w.art) < 0) continue
    const titel = kurz(w.titel, 120)
    if (!titel) continue
    aus.push({ art: w.art, titel: titel, beschreibung: kurz(w.beschreibung, 2000) })
    if (aus.length >= WUENSCHE_MAX) break
  }
  return aus
}

/**
 * Antwort der API lesen. Gibt {antwort, wuensche, inhalt} zurück (inhalt: content unverändert für den Verlauf) oder
 * {fehler} mit einem Satz für die App. Abgelehnte und abgeschnittene Antworten kommen nicht in den Verlauf.
 */
function antwortLesen(status, json) {
  if (status === 401 || status === 403) return { fehler: "Der Claude-Schlüssel wird abgelehnt. Bitte in der App „Lebenswelt Datenbank“ unter Konfiguration prüfen." }
  if (status === 429 || status === 529) return { fehler: "Claude ist gerade ausgelastet. Bitte gleich noch einmal versuchen." }
  if (status !== 200 || !json || typeof json !== "object") {
    const grund = json && json.error && json.error.message ? ": " + kurz(json.error.message, 200) : ""
    return { fehler: "Claude hat nicht geantwortet (HTTP " + status + grund + ")." }
  }
  if (json.stop_reason === "refusal") return { fehler: "Darauf kann der Chat nicht antworten. Formulier die Frage bitte anders." }
  if (json.stop_reason === "max_tokens") return { fehler: "Die Antwort war zu lang und wurde abgebrochen. Bitte noch einmal kürzer fragen." }
  const inhalt = Array.isArray(json.content) ? json.content : []
  const texte = inhalt.filter((b) => b && b.type === "text" && typeof b.text === "string")
  if (!texte.length) return { fehler: "Claude hat keine Antwort geschickt." }
  let d
  try {
    d = JSON.parse(texte[texte.length - 1].text)
  } catch (_) {
    return { fehler: "Die Antwort von Claude war nicht lesbar." }
  }
  const antwort = kurz(d && d.antwort, 4000)
  if (!antwort) return { fehler: "Claude hat keine Antwort geschickt." }
  return { antwort: antwort, wuensche: wuenscheGueltig(d.wuensche), inhalt: inhalt }
}

/** Gespeicherten Chat eines Tages bereinigen. */
function chatGueltig(d) {
  const x = d && typeof d === "object" ? d : {}
  return { verlauf: Array.isArray(x.verlauf) ? x.verlauf : [], anzeige: Array.isArray(x.anzeige) ? x.anzeige : [] }
}

/** Änderung an einem Wunsch durch Claude Code am Abend: Stand und Antwort. */
function wunschAenderung(body) {
  const b = body && typeof body === "object" ? body : {}
  const aus = {}
  if (b.stand !== undefined) {
    if (STAENDE.indexOf(b.stand) < 0) return null
    aus.stand = b.stand
  }
  if (b.antwort !== undefined) aus.antwort = kurz(b.antwort, 4000)
  return Object.keys(aus).length ? aus : null
}

// ---------- ab hier mit PocketBase ----------

// Für die Startprobe (werkzeuge/pruefe-start.js): Ersatz-Server und Probeschlüssel. Im Add-on nie gesetzt.
function konfig() {
  const h = require(`${__hooks}/hilfen.js`)
  return {
    schluessel: String(h.optionen().claude_schluessel || $os.getenv("LEBENSWELT_CLAUDE_SCHLUESSEL") || "").trim(),
    api: String($os.getenv("LEBENSWELT_CLAUDE_API") || API),
  }
}

/** Nur die Hauptperson (Inhaber von TrainMe), nicht die Fitness-Welt. */
function erlaubt(app, ich) {
  const x = require(`${__hooks}/ha_daten.js`)
  const haupt = x.hauptperson(app)
  return Boolean(ich && haupt && ich.id === haupt)
}

function finde(app, besitzer, typ, schluessel) {
  try {
    return app.findFirstRecordByFilter("dokumente", "besitzer = {:b} && typ = {:t} && schluessel = {:s}", { b: besitzer, t: typ, s: schluessel })
  } catch (_) {
    return null
  }
}

function lies(r) {
  try {
    return JSON.parse(toString(r.get("daten")) || "{}")
  } catch (_) {
    return {}
  }
}

function speichere(app, besitzer, typ, schluessel, daten) {
  let r = finde(app, besitzer, typ, schluessel)
  if (!r) {
    r = new Record(app.findCollectionByNameOrId("dokumente"))
    r.set("besitzer", besitzer)
    r.set("typ", typ)
    r.set("schluessel", schluessel)
  }
  r.set("geloescht", false)
  r.set("daten", daten)
  app.save(r)
  return r
}

function wunschAlsJson(r) {
  return Object.assign({ id: r.getString("schluessel") }, lies(r))
}

function wuenscheVon(app, besitzer, nurOffen) {
  const liste = app.findRecordsByFilter("dokumente", "besitzer = {:b} && typ = 'trainme_wunsch' && geloescht = false", "-created", 200, 0, { b: besitzer }).map(wunschAlsJson)
  return nurOffen ? liste.filter((w) => (w.stand || "offen") === "offen") : liste
}

/** Stand für die App: ob der Chat geht, die Nachrichten des Tages und die Wünsche der letzten Zeit. */
function laden(app, ich, tag) {
  if (!erlaubt(app, ich)) return { verfuegbar: false, eingerichtet: false, nachrichten: [], wuensche: [] }
  const t = TAG_MUSTER.test(String(tag || "")) ? String(tag) : ""
  const r = t ? finde(app, ich.id, "trainme_chat", t) : null
  return {
    verfuegbar: true,
    eingerichtet: Boolean(konfig().schluessel),
    nachrichten: r ? chatGueltig(lies(r)).anzeige : [],
    wuensche: wuenscheVon(app, ich.id, false).slice(0, 30),
  }
}

/** Neue Nachricht: Claude fragen, Antwort und Wünsche speichern. Gibt {status, json} zurück. */
function senden(app, ich, body) {
  if (!erlaubt(app, ich)) return { status: 403, json: { fehler: "Der Chat ist nur für den Inhaber freigeschaltet." } }
  const b = body && typeof body === "object" ? body : {}
  const tag = String(b.tag || "")
  if (!TAG_MUSTER.test(tag)) return { status: 400, json: { fehler: "tag fehlt (JJJJ-MM-TT)." } }
  const text = kurz(b.text, TEXT_MAX)
  if (!text) return { status: 400, json: { fehler: "Die Nachricht ist leer." } }
  const k = konfig()
  if (!k.schluessel) return { status: 409, json: { fehler: "Der Chat ist noch nicht eingerichtet: In Home Assistant in der App „Lebenswelt Datenbank“ unter Konfiguration den Claude-Schlüssel eintragen." } }
  const r = finde(app, ich.id, "trainme_chat", tag)
  const chat = chatGueltig(r ? lies(r) : null)
  if (chat.anzeige.filter((n) => n && n.rolle === "ich").length >= NACHRICHTEN_MAX) return { status: 429, json: { fehler: "Für heute sind genug Nachrichten im Chat. Morgen geht es weiter." } }
  const nachricht = nutzerNachricht(text, b.kontext)
  let a
  try {
    a = $http.send({
      url: k.api,
      method: "POST",
      body: JSON.stringify(anfrageKoerper(chat.verlauf, nachricht)),
      headers: { "x-api-key": k.schluessel, "anthropic-version": API_VERSION, "anthropic-beta": BETA, "content-type": "application/json" },
      timeout: 90,
    })
  } catch (err) {
    return { status: 502, json: { fehler: "Claude ist nicht erreichbar. Hat Home Assistant gerade Internet?" } }
  }
  const g = antwortLesen(a.statusCode, a.json)
  if (g.fehler) return { status: 502, json: { fehler: g.fehler } }
  const jetzt = Date.now()
  const neueWuensche = []
  app.runInTransaction((tx) => {
    chat.verlauf.push(nachricht, { role: "assistant", content: g.inhalt })
    chat.anzeige.push({ rolle: "ich", text: text, zeit: jetzt }, { rolle: "claude", text: g.antwort, zeit: Date.now(), wuensche: g.wuensche.length })
    speichere(tx, ich.id, "trainme_chat", tag, chat)
    for (const w of g.wuensche) {
      const id = $security.randomStringWithAlphabet(12, "abcdefghijklmnopqrstuvwxyz0123456789")
      const d = { art: w.art, titel: w.titel, beschreibung: w.beschreibung, tag: tag, zeit: jetzt, stand: "offen", antwort: "", nachricht: text }
      speichere(tx, ich.id, "trainme_wunsch", id, d)
      neueWuensche.push(Object.assign({ id: id }, d))
    }
  })
  return { status: 200, json: { antwort: g.antwort, wuensche: neueWuensche, nachrichten: chat.anzeige } }
}

/** Wunsch ändern (Stand, Antwort), z. B. nach der abendlichen Durchsicht. */
function wunschAendern(app, ich, id, body) {
  if (!erlaubt(app, ich)) return { status: 403, json: { fehler: "Nur für den Inhaber." } }
  const aenderung = wunschAenderung(body)
  if (!aenderung) return { status: 400, json: { fehler: "stand (offen, erledigt, abgelehnt) oder antwort nötig." } }
  const r = finde(app, ich.id, "trainme_wunsch", String(id || ""))
  if (!r) return { status: 404, json: { fehler: "Wunsch nicht gefunden." } }
  const d = Object.assign(lies(r), aenderung, { geaendert: Date.now() })
  r.set("daten", d)
  app.save(r)
  return { status: 200, json: wunschAlsJson(r) }
}

module.exports = {
  MODELL,
  ARTEN,
  STAENDE,
  SYSTEM,
  SCHEMA,
  NACHRICHTEN_MAX,
  kontextText,
  nutzerNachricht,
  anfrageKoerper,
  wuenscheGueltig,
  antwortLesen,
  chatGueltig,
  wunschAenderung,
  erlaubt,
  laden,
  senden,
  wuenscheVon,
  wunschAendern,
}
