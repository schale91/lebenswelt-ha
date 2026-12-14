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
  assert.equal(k.output_config.effort, "low")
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
  assert.deepEqual(C.SCHEMA.required, ["antwort", "wuensche"])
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
