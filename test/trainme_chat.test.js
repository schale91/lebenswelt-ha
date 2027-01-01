// KI-Chat in TrainMe: Anfrage an die API, Antwort lesen, Wünsche prüfen: node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const C = require("../lebenswelt/pb_hooks/trainme_chat.js")

test("Kontext: bekannte Felder als Zeilen, leere und fremde fallen weg", () => {
  const t = C.kontextText({ datum: "2026-12-14", uebung: "Kniebeuge", satz: "2 von 3", leer: "", fremd: "x", plan: "" })
  assert.equal(t, "Datum: 2026-12-14\nAktuelle Übung: Kniebeuge\nSatz: 2 von 3")
  assert.equal(C.kontextText(null), "")
  assert.ok(C.kontextText({ plan: "a".repeat(10000) }).length <= 3000)
})

test("Nachricht: Kontext vorneweg, Text gekürzt", () => {
  const n = C.nutzerNachricht("x".repeat(5000), { datum: "2026-12-14" })
  assert.equal(n.role, "user")
  assert.equal(n.content.length, 2)
  assert.match(n.content[0].text, /^Kontext aus der App/)
  assert.equal(n.content[1].text.length, 2000)
  assert.equal(C.nutzerNachricht("Hallo", {}).content.length, 1)
})

test("Anfrage: Opus 5.5, adaptives Denken, festes JSON, Verlauf nur angehängt", () => {
  const alt = [{ role: "user", content: [{ type: "text", text: "a" }] }, { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: "{}" }] }]
  const neu = C.nutzerNachricht("b", {})
  const k = C.anfrageKoerper(alt, neu)
  assert.equal(k.model, "claude-opus-5-5")
  assert.deepEqual(k.thinking, { type: "adaptive" })
  assert.equal(k.output_config.effort, "medium")
  assert.equal(k.output_config.format.type, "json_schema")
  assert.equal(k.fallbacks, "default")
  assert.equal(k.temperature, undefined)
  assert.equal(k.messages.length, 3)
  assert.equal(k.messages[1], alt[1], "Denkblöcke gehen unverändert zurück")
  assert.equal(k.messages[2], neu)
  assert.equal(alt.length, 2, "der gespeicherte Verlauf wird nicht verändert")
  // Systemtext ist fest, damit der Zwischenspeicher greift und der Verlauf gültig bleibt
  assert.equal(C.anfrageKoerper([], neu).system[0].text, k.system[0].text)
})

test("Schema: alle Objekte geschlossen, alle Felder Pflicht", () => {
  assert.equal(C.SCHEMA.additionalProperties, false)
  assert.deepEqual(C.SCHEMA.required, ["antwort", "aenderungen", "wuensche"])
  const a = C.SCHEMA.properties.aenderungen.items
  assert.equal(a.additionalProperties, false)
  assert.deepEqual(a.required.slice().sort(), Object.keys(a.properties).sort())
  const w = C.SCHEMA.properties.wuensche.items
  assert.equal(w.additionalProperties, false)
  assert.deepEqual(w.required, ["art", "titel", "beschreibung"])
  assert.deepEqual(w.properties.art.enum, C.ARTEN)
})

const antwort = (d, extra) => Object.assign({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "text", text: JSON.stringify(d) }] }, extra || {})

test("Antwort lesen: Text und Wünsche, Inhalt bleibt für den Verlauf", () => {
  const j = antwort({ antwort: "Notiert.", wuensche: [{ art: "app", titel: "Stoppuhr", beschreibung: "Im Training eine Stoppuhr" }] })
  const g = C.antwortLesen(200, j)
  assert.equal(g.antwort, "Notiert.")
  assert.deepEqual(g.wuensche, [{ art: "app", titel: "Stoppuhr", beschreibung: "Im Training eine Stoppuhr" }])
  assert.equal(g.inhalt, j.content)
})

test("Antwort lesen: Ausweichmodell nach Ablehnung, der letzte Textblock zählt", () => {
  const j = { stop_reason: "end_turn", content: [{ type: "fallback", from: { model: "a" }, to: { model: "b" } }, { type: "text", text: JSON.stringify({ antwort: "Ok", wuensche: [] }) }] }
  assert.equal(C.antwortLesen(200, j).antwort, "Ok")
})

test("Antwort lesen: Fehler mit lesbarem Satz, nichts für den Verlauf", () => {
  assert.match(C.antwortLesen(401, {}).fehler, /Schlüssel/)
  assert.match(C.antwortLesen(529, {}).fehler, /ausgelastet/)
  assert.match(C.antwortLesen(400, { error: { message: "kaputt" } }).fehler, /HTTP 400: kaputt/)
  assert.match(C.antwortLesen(200, { stop_reason: "refusal", content: [] }).fehler, /nicht antworten/)
  assert.match(C.antwortLesen(200, antwort({ antwort: "x", wuensche: [] }, { stop_reason: "max_tokens" })).fehler, /zu lang/)
  assert.match(C.antwortLesen(200, { stop_reason: "end_turn", content: [{ type: "text", text: "kein json" }] }).fehler, /nicht lesbar/)
  assert.match(C.antwortLesen(200, antwort({ antwort: " ", wuensche: [] })).fehler, /keine Antwort/)
})

test("Wünsche: nur bekannte Arten mit Titel, höchstens fünf", () => {
  const liste = [{ art: "app", titel: "A", beschreibung: "x" }, { art: "unbekannt", titel: "B" }, { art: "plan", titel: " " }, null, ...Array(10).fill({ art: "fehler", titel: "C", beschreibung: "" })]
  const w = C.wuenscheGueltig(liste)
  assert.equal(w.length, 5)
  assert.equal(w[0].titel, "A")
  assert.equal(w[1].art, "fehler")
  assert.deepEqual(C.wuenscheGueltig("x"), [])
})

test("Wunsch ändern: nur bekannte Stände, Antwort gekürzt", () => {
  assert.deepEqual(C.wunschAenderung({ stand: "erledigt", antwort: "Ist in 0.50 drin." }), { stand: "erledigt", antwort: "Ist in 0.50 drin." })
  assert.equal(C.wunschAenderung({ stand: "weg" }), null)
  assert.equal(C.wunschAenderung({}), null)
  assert.equal(C.wunschAenderung({ antwort: "x".repeat(9000) }).antwort.length, 4000)
})

test("Gespeicherter Chat: kaputte Felder werden leer", () => {
  assert.deepEqual(C.chatGueltig(null), { verlauf: [], anzeige: [] })
  assert.deepEqual(C.chatGueltig({ verlauf: "x", anzeige: [{ rolle: "ich" }] }), { verlauf: [], anzeige: [{ rolle: "ich" }] })
})

test("Kontext: Übungsliste und Auswahl als eigene Blöcke, länger als die übrigen Felder", () => {
  const t = C.kontextText({ uebungen: "1. kniebeuge: Kniebeuge\n2. plank: Plank", auswahl: "x".repeat(4500) })
  assert.match(t, /^Übungen heute:\n1\. kniebeuge/)
  assert.match(t, /Geht an diesem Ort:\nx{4500}/)
})

test("Änderungen: nur bekannte Arten, Zahlen in Grenzen, Pflichtangaben je Art", () => {
  const n = { stelle: null, uebung: null, saetze: null, wdh_von: null, wdh_bis: null, sekunden: null, rir: null }
  const g = C.aenderungenGueltig([
    { ...n, art: "vorgabe", stelle: 1, sekunden: 3 },
    { ...n, art: "tauschen", stelle: 2, uebung: "ruderzug_kabel" },
    { ...n, art: "weglassen", stelle: 3 },
    { ...n, art: "hinzufuegen", uebung: "frei:Plank", saetze: 2, sekunden: 30 },
    { ...n, art: "vorgabe", stelle: 1, saetze: 99, rir: 9 },
    { ...n, art: "tauschen", stelle: 2 },
    { ...n, art: "tauschen", stelle: 2, uebung: "<script>" },
    { ...n, art: "weglassen" },
    { ...n, art: "loeschen", stelle: 1 },
    { ...n, art: "vorgabe", stelle: 1 },
    null,
  ])
  assert.deepEqual(g.map((a) => a.art), ["vorgabe", "tauschen", "weglassen", "hinzufuegen"])
  assert.equal(g[0].sekunden, 3)
  assert.equal(g[3].stelle, null)
  assert.deepEqual(C.aenderungenGueltig("x"), [])
  assert.equal(C.aenderungenGueltig(Array(20).fill({ ...n, art: "weglassen", stelle: 1 })).length, 8)
})

test("Änderungen: dauerhaft nur beim Tauschen und nur bei true", () => {
  const n = { stelle: 1, uebung: "hollow_hold", saetze: null, wdh_von: null, wdh_bis: null, sekunden: null, rir: null }
  const g = C.aenderungenGueltig([
    { ...n, art: "tauschen", dauerhaft: true },
    { ...n, art: "tauschen", dauerhaft: "ja" },
    { ...n, art: "tauschen" },
    { ...n, art: "weglassen", dauerhaft: true },
  ])
  assert.deepEqual(g.map((a) => a.dauerhaft), [true, false, false, false])
  assert.ok(C.SCHEMA.properties.aenderungen.items.required.includes("dauerhaft"))
  assert.match(C.SYSTEM, /dauerhaft: true nur bei tauschen/)
})

test("Kontext: dauerhafte Tausche und seine Notizen kommen mit", () => {
  const t = C.kontextText({ dauerhaft: "Tuck Front Lever mit Band → Tuck-Front-Lever-Negative", notizen: "29.12.: Bänder zu lang" })
  assert.match(t, /Dauerhaft getauscht: Tuck Front Lever mit Band/)
  assert.match(t, /Seine Notizen: 29\.12\.: Bänder zu lang/)
})

test("Antwort lesen: Änderungen kommen geprüft mit", () => {
  const g = C.antwortLesen(200, antwort({ antwort: "Auf 3 s gesenkt.", aenderungen: [{ art: "vorgabe", stelle: 1, uebung: null, saetze: null, wdh_von: null, wdh_bis: null, sekunden: 3, rir: null }, { art: "x" }], wuensche: [] }))
  assert.equal(g.aenderungen.length, 1)
  assert.equal(C.antwortLesen(200, antwort({ antwort: "Ok", wuensche: [] })).aenderungen.length, 0)
})

test("Schlüssel: Form und Prüfadresse", () => {
  assert.ok(C.SCHLUESSEL_MUSTER.test("sk-ant-api03-" + "a".repeat(40)))
  assert.ok(!C.SCHLUESSEL_MUSTER.test("sk-proj-" + "a".repeat(40)))
  assert.ok(!C.SCHLUESSEL_MUSTER.test("sk-ant-kurz"))
  assert.ok(!C.SCHLUESSEL_MUSTER.test("sk-ant-" + "a".repeat(30) + " x"))
  assert.equal(C.modelleAdresse("https://api.anthropic.com/v1/messages"), "https://api.anthropic.com/v1/models?limit=1")
})
