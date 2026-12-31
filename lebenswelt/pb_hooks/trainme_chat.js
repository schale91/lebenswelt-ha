// KI-Chat in TrainMe: An jedem Trainingstag kann die Hauptperson im Training Fragen stellen, Wünsche an die App oder
// den Plan äußern und die laufende Einheit sofort ändern lassen (Wunsch vom 15.12.2026: Übung tauschen, Sätze,
// Wiederholungen, Sekunden, Reserve, weglassen, hinzufügen; die App setzt das um und kann es rückgängig machen).
// Der Server fragt Claude (Anthropic-API) mit dem Schlüssel, den der Inhaber in TrainMe unter Profil einträgt (Dokument
// typ "trainme_geheim"), sonst mit der Option claude_schluessel; der Schlüssel verlässt den Server nie, auch nicht zur
// App. Dauerhafte Planwünsche werden als Dokumente typ "trainme_wunsch" gesammelt und abends von Claude Code gesichtet
// (Pläne erst nach wissenschaftlicher Prüfung). Nur für die Hauptperson, nicht in der Fitness-Welt.
//
// Dokumente: typ "trainme_chat" / schluessel "JJJJ-MM-TT" mit {verlauf, anzeige}: verlauf sind die Nachrichten der API
// unverändert (auch die Denkblöcke, damit der Verlauf nur wächst), anzeige das, was die App zeigt. Wünsche: typ
// "trainme_wunsch" / schluessel Zufalls-ID mit {art, titel, beschreibung, tag, zeit, stand, antwort}.
// Die Funktionen bis zur Trennlinie sind rein und in Node getestet (test/trainme_chat.test.js).
//
// Kein Anthropic-SDK: Hooks laufen in der JavaScript-Umgebung von PocketBase ohne npm, daher die REST-Schnittstelle
// über $http.send. Eine Anfrage, keine Werkzeugschleife: Antwort, Änderungen und Wünsche kommen als festes JSON
// (structured outputs), damit die Antwort in die 90 Sekunden der Weiterleitung lebenswelt_fit passt.

const MODELL = "claude-opus-5-5"
const API = "https://api.anthropic.com/v1/messages"
const API_VERSION = "2026-10-21"
// Bei einer Ablehnung durch die Sicherheitsfilter rechnet die API mit einem passenden anderen Modell weiter
const BETA = "server-side-fallback-2026-07-01"
const TEXT_MAX = 2000
const KONTEXT_MAX = 12000
const AENDERUNGEN_MAX = 8
const AENDERUNG_ARTEN = ["tauschen", "vorgabe", "weglassen", "hinzufuegen"]
const SCHLUESSEL_MUSTER = /^sk-ant-[A-Za-z0-9_-]{20,300}$/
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
  "- Die heutige Einheit sofort ändern, wenn er darum bittet oder eine Vorgabe heute klar nicht passt (er schafft sie deutlich nicht, das Gerät fehlt, es schmerzt). Die App setzt jede Änderung in aenderungen sofort um und zeigt einen Knopf zum Rückgängigmachen. Sag in antwort kurz, was du geändert hast und warum.",
  "- Wünsche an die App (z. B. eine Stoppuhr, eine bessere Animation), Fehler und dauerhafte Wünsche zum Trainingsplan aufnehmen. Jeden Wunsch trägst du in das Feld wuensche ein, mit kurzem Titel und einer Beschreibung, die ohne den Chat verständlich ist (welche Übung, welcher Bildschirm, was genau).",
  "",
  "Änderungen an der heutigen Einheit (aenderungen):",
  "- stelle ist die Nummer der Übung in der Liste „Übungen heute“ (ab 1). Für tauschen und hinzufuegen nimmst du als uebung nur eine ID aus „Übungen heute“ oder „Geht an diesem Ort“, nie eine erfundene.",
  "- tauschen: Übung an stelle gegen uebung tauschen. vorgabe: Sätze, Wiederholungen (wdh_von, wdh_bis), Sekunden bei Halteübungen oder Reserve (rir) an stelle ändern. weglassen: die noch offenen Sätze an stelle streichen. hinzufuegen: uebung ans Ende der Einheit, mit Sätzen und Wiederholungen oder Sekunden.",
  "- Felder, die du nicht änderst, setzt du auf null. Ohne Änderung bleibt aenderungen eine leere Liste.",
  "- Ändere nur, was trainingswissenschaftlich vertretbar ist und zum Ziel des Tages passt: eine leichtere Stufe derselben Bewegung, wenn er eine Vorgabe nicht schafft (z. B. hält er 1 statt 8 Sekunden, dann eine machbare Zeit oder eine leichtere Variante), eine gleichwertige Übung, wenn ein Gerät fehlt. Keine Hauptübung ohne Grund streichen, nichts deutlich schwerer machen als geplant.",
  "- Bist du unsicher, was er will, frag nach und ändere nichts.",
  "- dauerhaft: true nur bei tauschen, wenn eine Übung für ihn generell nicht geht (Gerät oder Material passt nicht, z. B. Bänder zu lang, oder sie ist auf absehbare Zeit zu schwer oder tut weh). Dann gilt der Tausch auch an allen künftigen Tagen, wie „Immer tauschen“ in der App. Sag in antwort, dass er ab jetzt gilt und sich unter Übung tauschen wieder aufheben lässt. Sonst dauerhaft: false.",
  "- Halte dich an „Dauerhaft getauscht“ und „Seine Notizen“ im Kontext: Schlag keine Übung wieder vor, die er dort ausgeschlossen hat.",
  "- Andere dauerhafte Änderungen am Plan (Steigerung, Prozente, Tests, neue Übungen) setzt du nicht um. Notiere sie als Wunsch der Art plan und sag, dass sie vorher wissenschaftlich geprüft werden.",
  "",
  "Was du nicht tust:",
  "- An der App selbst änderst du nichts. App-Wünsche werden notiert und abends von Claude Code gesichtet; sag das, statt etwas zu versprechen.",
  "- Bei Schmerzen, Schwindel, Brustschmerz oder Verletzungsverdacht: Übung abbrechen (weglassen), bei Warnzeichen ärztlich abklären. Keine Diagnosen.",
  "- Keine erfundenen Studien oder Zahlen. Wenn du unsicher bist, sag es.",
  "",
  "Ausgabe: immer das JSON mit antwort (dein Text an ihn), aenderungen (leere Liste, wenn du heute nichts änderst) und wuensche (leere Liste, wenn er nichts gewünscht hat). Arten der Wünsche: app (neue Funktion oder Verbesserung), plan (Trainingsplan), fehler (etwas funktioniert nicht), frage (eine Frage, die Claude Code abends beantworten soll), sonstiges.",
].join("\n")

const ZAHL_ODER_NULL = { anyOf: [{ type: "integer" }, { type: "null" }] }

const SCHEMA = {
  type: "object",
  properties: {
    antwort: { type: "string" },
    aenderungen: {
      type: "array",
      items: {
        type: "object",
        properties: {
          art: { type: "string", enum: AENDERUNG_ARTEN },
          stelle: ZAHL_ODER_NULL,
          uebung: { anyOf: [{ type: "string" }, { type: "null" }] },
          saetze: ZAHL_ODER_NULL,
          wdh_von: ZAHL_ODER_NULL,
          wdh_bis: ZAHL_ODER_NULL,
          sekunden: ZAHL_ODER_NULL,
          rir: ZAHL_ODER_NULL,
          dauerhaft: { type: "boolean" },
        },
        required: ["art", "stelle", "uebung", "saetze", "wdh_von", "wdh_bis", "sekunden", "rir", "dauerhaft"],
        additionalProperties: false,
      },
    },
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
  required: ["antwort", "aenderungen", "wuensche"],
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
    ["Übungen heute", x.uebungen],
    ["Geht an diesem Ort", x.auswahl],
    ["Dauerhaft getauscht", x.dauerhaft],
    ["Seine Notizen", x.notizen],
  ]
  // Die Listen für Änderungen dürfen länger sein als die übrigen Felder
  const lang = { "Übungen heute": 4000, "Geht an diesem Ort": 5000 }
  const zeilen = felder.filter(([, w]) => w !== undefined && w !== null && String(w).trim() !== "").map(([n, w]) => n + ":" + (lang[n] ? "\n" : " ") + kurz(w, lang[n] || 1200))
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
    // Chat im Training: knappe Antworten, aber genug Überlegung für Änderungen an der Einheit
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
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

const ganz = (x, min, max) => (typeof x === "number" && Number.isInteger(x) && x >= min && x <= max ? x : null)

/**
 * Änderungen an der heutigen Einheit prüfen: nur bekannte Arten, Zahlen in sinnvollen Grenzen, höchstens
 * AENDERUNGEN_MAX. Ob die Übung und die Stelle wirklich existieren, prüft die App, die die Einheit kennt.
 */
function aenderungenGueltig(liste) {
  if (!Array.isArray(liste)) return []
  const aus = []
  for (const a of liste) {
    if (!a || typeof a !== "object" || AENDERUNG_ARTEN.indexOf(a.art) < 0) continue
    // Katalog-IDs oder freie Übungen aus dem Plan ("frei:Handstand im Winkel")
    const uebung = typeof a.uebung === "string" && /^([a-z0-9_]{2,80}|frei:[^\u0000-\u001f<>]{1,80})$/.test(a.uebung) ? a.uebung : null
    const x = { art: a.art, stelle: ganz(a.stelle, 1, 40), uebung: uebung, saetze: ganz(a.saetze, 1, 10), wdh_von: ganz(a.wdh_von, 1, 60), wdh_bis: ganz(a.wdh_bis, 1, 60), sekunden: ganz(a.sekunden, 1, 600), rir: ganz(a.rir, 0, 5), dauerhaft: a.art === "tauschen" && a.dauerhaft === true }
    if (a.art !== "hinzufuegen" && x.stelle === null) continue
    if ((a.art === "tauschen" || a.art === "hinzufuegen") && !x.uebung) continue
    if (a.art === "vorgabe" && x.saetze === null && x.wdh_von === null && x.wdh_bis === null && x.sekunden === null && x.rir === null) continue
    aus.push(x)
    if (aus.length >= AENDERUNGEN_MAX) break
  }
  return aus
}

/**
 * Antwort der API lesen. Gibt {antwort, wuensche, inhalt} zurück (inhalt: content unverändert für den Verlauf) oder
 * {fehler} mit einem Satz für die App. Abgelehnte und abgeschnittene Antworten kommen nicht in den Verlauf.
 */
function antwortLesen(status, json) {
  if (status === 401 || status === 403) return { fehler: "Der Claude-Schlüssel wird abgelehnt. Bitte in TrainMe unter Profil, „Chat mit Claude“ einen gültigen Schlüssel eintragen." }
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
  return { antwort: antwort, aenderungen: aenderungenGueltig(d.aenderungen), wuensche: wuenscheGueltig(d.wuensche), inhalt: inhalt }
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

/** Schlüssel aus TrainMe (Profil), gespeichert beim Inhaber; wird nie an die App zurückgegeben */
function appSchluessel(app) {
  const haupt = require(`${__hooks}/ha_daten.js`).hauptperson(app)
  const r = haupt ? finde(app, haupt, "trainme_geheim", "claude") : null
  return r && !r.getBool("geloescht") ? String(lies(r).schluessel || "").trim() : ""
}

// Reihenfolge: Schlüssel aus TrainMe, dann Option claude_schluessel. Für die Startprobe (werkzeuge/pruefe-start.js):
// Ersatz-Server und Probeschlüssel, im Add-on nie gesetzt.
function konfig(app) {
  const h = require(`${__hooks}/hilfen.js`)
  const ausApp = app ? appSchluessel(app) : ""
  const option = String(h.optionen().claude_schluessel || $os.getenv("LEBENSWELT_CLAUDE_SCHLUESSEL") || "").trim()
  return {
    schluessel: ausApp || option,
    quelle: ausApp ? "app" : option ? "konfiguration" : "",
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
  if (!erlaubt(app, ich)) return { verfuegbar: false, eingerichtet: false, quelle: "", nachrichten: [], wuensche: [] }
  const t = TAG_MUSTER.test(String(tag || "")) ? String(tag) : ""
  const r = t ? finde(app, ich.id, "trainme_chat", t) : null
  return {
    verfuegbar: true,
    eingerichtet: Boolean(konfig(app).schluessel),
    quelle: konfig(app).quelle,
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
  const k = konfig(app)
  if (!k.schluessel) return { status: 409, json: { fehler: "Der Chat ist noch nicht eingerichtet: In TrainMe unter Profil, „Chat mit Claude“ den Claude-Schlüssel eintragen." } }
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
    chat.anzeige.push({ rolle: "ich", text: text, zeit: jetzt }, { rolle: "claude", text: g.antwort, zeit: Date.now(), wuensche: g.wuensche.length, aenderungen: g.aenderungen.length })
    speichere(tx, ich.id, "trainme_chat", tag, chat)
    for (const w of g.wuensche) {
      const id = $security.randomStringWithAlphabet(12, "abcdefghijklmnopqrstuvwxyz0123456789")
      const d = { art: w.art, titel: w.titel, beschreibung: w.beschreibung, tag: tag, zeit: jetzt, stand: "offen", antwort: "", nachricht: text }
      speichere(tx, ich.id, "trainme_wunsch", id, d)
      neueWuensche.push(Object.assign({ id: id }, d))
    }
  })
  return { status: 200, json: { antwort: g.antwort, aenderungen: g.aenderungen, wuensche: neueWuensche, nachrichten: chat.anzeige } }
}

/** Prüfadresse der API für einen Schlüssel: dieselbe Basis wie die Nachrichten, Pfad /v1/models */
const modelleAdresse = (api) => String(api).replace(/\/messages$/, "/models") + "?limit=1"

/**
 * Schlüssel aus TrainMe speichern {schluessel}: Form prüfen, dann bei der API (Modell-Liste). Lehnt die API ihn ab,
 * wird nichts gespeichert; ist sie nicht erreichbar, wird er trotzdem gespeichert und geprueft ist false.
 */
function schluesselSetzen(app, ich, body) {
  if (!erlaubt(app, ich)) return { status: 403, json: { fehler: "Nur für den Inhaber." } }
  const neu = String((body && body.schluessel) || "").trim()
  if (!SCHLUESSEL_MUSTER.test(neu)) return { status: 400, json: { fehler: "Das sieht nicht wie ein Claude-Schlüssel aus. Er beginnt mit „sk-ant-“." } }
  let geprueft = false
  try {
    const a = $http.send({ url: modelleAdresse(konfig(app).api), method: "GET", headers: { "x-api-key": neu, "anthropic-version": API_VERSION }, timeout: 15 })
    if (a.statusCode === 401 || a.statusCode === 403) return { status: 400, json: { fehler: "Claude lehnt diesen Schlüssel ab. Bitte in der Anthropic Console prüfen und neu kopieren." } }
    geprueft = a.statusCode === 200
  } catch (_) {
    geprueft = false
  }
  speichere(app, ich.id, "trainme_geheim", "claude", { schluessel: neu, gesetzt: Date.now() })
  return { status: 200, json: { eingerichtet: true, quelle: "app", geprueft: geprueft } }
}

/** Schlüssel aus TrainMe entfernen; die Option in der Konfiguration bleibt, falls gesetzt. */
function schluesselLoeschen(app, ich) {
  if (!erlaubt(app, ich)) return { status: 403, json: { fehler: "Nur für den Inhaber." } }
  const r = finde(app, ich.id, "trainme_geheim", "claude")
  if (r) {
    r.set("geloescht", true)
    r.set("daten", {})
    app.save(r)
  }
  const k = konfig(app)
  return { status: 200, json: { eingerichtet: Boolean(k.schluessel), quelle: k.quelle } }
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
  aenderungenGueltig,
  modelleAdresse,
  SCHLUESSEL_MUSTER,
  antwortLesen,
  chatGueltig,
  wunschAenderung,
  erlaubt,
  laden,
  senden,
  wuenscheVon,
  wunschAendern,
  schluesselSetzen,
  schluesselLoeschen,
}
