// Startprobe des Add-ons: PocketBase mit den Hooks und Migrationen aus lebenswelt/ in einem leeren Datenordner starten,
// die wichtigsten Routen als lokale Person abfragen und das Protokoll auf Fehler prüfen. Fängt ab, was die Node-Tests
// nicht sehen: Hooks, die in der PocketBase-Laufzeit nicht laden, und Migrationen, die nicht durchlaufen.
// Aufruf: POCKETBASE=/pfad/zu/pocketbase node werkzeuge/pruefe-start.js
const { spawn } = require("node:child_process")
const { mkdtempSync, rmSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const net = require("node:net")

const ADDON = join(__dirname, "..", "lebenswelt")
const PERSON = "startprobe"
// Routen, die beim Öffnen der App und im Alltag laufen (GET), dazu der Lauf der Routinen (POST)
// Schlüssel, den die Probe wie TrainMe unter Profil einträgt
const APP_SCHLUESSEL = "sk-ant-probe-0123456789abcdefghij"
const ROUTEN = [
  ["GET", "/api/lebenswelt/ich"],
  ["GET", "/api/lebenswelt/dokumente"],
  ["GET", "/api/lebenswelt/spielstand"],
  ["GET", "/api/lebenswelt/familie"],
  // Partnerstadt (ab 0.51.0): Liste ohne Partner, fremde Stadt unbekannt (404), die eigene nie (404)
  ["GET", "/api/lebenswelt/partnerstadt", { pruefe: (j) => Array.isArray(j.partner) || "keine Partnerliste" }],
  ["GET", "/api/lebenswelt/partnerstadt/niemand", { status: 404 }],
  ["GET", "/api/lebenswelt/partnerstadt/startprobe", { status: 404 }],
  ["GET", "/api/lebenswelt/fragen"],
  ["GET", "/api/lebenswelt/app-paket"],
  ["GET", "/api/lebenswelt/einsatz/regelwerk"],
  ["GET", "/api/lebenswelt/einsatz/stand"],
  ["GET", "/api/lebenswelt/einsatz/protokoll"],
  // Fahrzeug verkaufen (ab 0.54.0): ein unbekanntes Fahrzeug wird mit Grund abgewiesen
  ["POST", "/api/lebenswelt/einsatz/verkaufen", { status: 400, koerper: { fahrzeug: "f999" }, pruefe: (j) => /kein gekauftes Fahrzeug/.test(j.fehler || "") || "Sperre fehlt" }],
  ["GET", "/api/lebenswelt/trainme"],
  // Gmail im Posteingang (ab 0.46.0): Liste, Anlegen ohne Mails (400) und XP abholen
  ["GET", "/api/lebenswelt/gmail"],
  ["POST", "/api/lebenswelt/gmail/eingang"],
  ["POST", "/api/lebenswelt/gmail/abholen"],
  ["POST", "/api/lebenswelt/routinen/lauf"],
  // App-Paket ohne Warten (ab 0.46.2): ohne Person abgewiesen (genau 401, nichts angelegt), nachsehen im Hintergrund,
  // Auftrag anlegen, Stand, Auftrag abbrechen
  ["POST", "/api/lebenswelt/app-paket/auftrag", { status: 401, ohnePerson: true }],
  ["GET", "/api/lebenswelt/app-paket", { pruefe: (j) => j.auftrag === null || "Auftrag trotz 401 angelegt" }],
  ["POST", "/api/lebenswelt/app-paket?hintergrund=1"],
  ["POST", "/api/lebenswelt/app-paket/auftrag"],
  ["GET", "/api/lebenswelt/app-paket"],
  ["DELETE", "/api/lebenswelt/app-paket/auftrag"],
  // App-Protokoll (ab 0.46.5): ohne Einträge abgewiesen (400), mit einem Eintrag abgelegt, dann gelesen
  ["POST", "/api/lebenswelt/app-protokoll", { status: 400 }],
  ["POST", "/api/lebenswelt/app-protokoll", { koerper: { geraet: "probe", tag: new Date().toISOString().slice(0, 10), eintraege: [{ i: "a1", z: Date.now(), a: "start", t: "Startprobe" }] }, pruefe: (j) => j.anzahl === 1 || "Eintrag nicht abgelegt" }],
  ["GET", "/api/lebenswelt/app-protokoll", { pruefe: (j) => (j.protokolle?.length === 1 && j.protokolle[0].eintraege.length === 1) || "Eintrag nicht gelesen" }],
  ["GET", "/api/lebenswelt/dokumente", { pruefe: (j) => !j.dokumente?.some((d) => d.typ === "applog") || "App-Protokoll in der allgemeinen Liste" }],
  // Erledigt melden (ab 0.50.0): ohne Titel abgewiesen, dann neu angelegt, dieselbe Meldung noch einmal ohne zweite Aufgabe
  ["POST", "/api/lebenswelt/erledigt", { status: 400 }],
  ["POST", "/api/lebenswelt/erledigt", { koerper: { titel: "Startprobe erledigt", schluessel: "startprobe:1" }, pruefe: (j) => (j.ok && j.aufgabe === "neu" && j.xp_erwartet > 0) || "Meldung nicht angelegt" }],
  ["POST", "/api/lebenswelt/erledigt", { koerper: { titel: "Startprobe erledigt", schluessel: "startprobe:1" }, pruefe: (j) => (j.ok && j.aufgabe === "schon erledigt") || "Meldung doppelt angelegt" }],
  ["GET", "/api/lebenswelt/dokumente?typ=aufgabe", { pruefe: (j) => j.dokumente?.filter((d) => d.daten.titel === "Startprobe erledigt" && d.daten.status === "Erledigt").length === 1 || "Gemeldete Aufgabe fehlt oder doppelt" }],
  // KI-Chat in TrainMe (ab 0.59.0), am Ende, weil die Probeperson danach die einzige Person ist gegen einen Ersatz der Anthropic-API: Stand, Nachricht mit Wunsch, Wünsche, Wunsch ändern
  // Spielstand anlegen: dann ist die Probeperson die einzige und damit die Hauptperson
  ["PUT", "/api/lebenswelt/spielstand", { koerper: { zeit: 1, basis: 0, daten: { name: "Probe" } } }],
  ["GET", "/api/lebenswelt/trainme/chat?tag=2026-12-14", { pruefe: (j) => (j.verfuegbar && j.eingerichtet && j.nachrichten.length === 0) || "Chat nicht verfügbar" }],
  ["POST", "/api/lebenswelt/trainme/chat", { status: 400, koerper: { tag: "2026-12-14", text: " " } }],
  ["POST", "/api/lebenswelt/trainme/chat", { koerper: { tag: "2026-12-14", text: "Bitte eine Stoppuhr", kontext: { uebung: "Plank" } }, pruefe: chatGeprueft }],
  ["POST", "/api/lebenswelt/trainme/chat", { koerper: { tag: "2026-12-14", text: "Danke" }, pruefe: (j) => (j.nachrichten?.length === 4 && claude.anfragen[1]?.messages?.length === 3 && claude.anfragen[1].messages[1].content[0].signature === "sig") || "Verlauf nicht unverändert angehängt" }],
  ["GET", "/api/lebenswelt/trainme/wuensche?offen=1", { pruefe: (j) => (j.wuensche?.length === 2 && j.wuensche.some((w) => w.titel === "Stoppuhr")) || "Wünsche fehlen" }],
  ["PUT", "/api/lebenswelt/trainme/wuensche/unbekannt", { status: 404, koerper: { stand: "erledigt" } }],
  // Schlüssel aus TrainMe: Form, Ablehnung durch die API, Speichern, Vorrang vor der Option, Entfernen
  ["PUT", "/api/lebenswelt/trainme/chat/schluessel", { status: 400, koerper: { schluessel: "kein-schluessel" } }],
  ["PUT", "/api/lebenswelt/trainme/chat/schluessel", { status: 400, koerper: { schluessel: "sk-ant-abgelehnt-0123456789abcdef" } }],
  ["PUT", "/api/lebenswelt/trainme/chat/schluessel", { koerper: { schluessel: APP_SCHLUESSEL }, pruefe: (j) => (j.quelle === "app" && j.geprueft === true && !JSON.stringify(j).includes("sk-ant")) || "Schlüssel nicht gespeichert" }],
  ["GET", "/api/lebenswelt/trainme/chat?tag=2026-12-14", { pruefe: (j) => (j.quelle === "app" && !JSON.stringify(j).includes("sk-ant")) || "Quelle nicht app" }],
  ["POST", "/api/lebenswelt/trainme/chat", { koerper: { tag: "2026-12-14", text: "Front Lever schaffe ich nicht", kontext: { uebungen: "1. front_lever_tuck: Tuck Front Lever" } }, pruefe: aenderungGeprueft }],
  ["DELETE", "/api/lebenswelt/trainme/chat/schluessel", { pruefe: (j) => (j.quelle === "konfiguration" && j.eingerichtet === true) || "Schlüssel nicht entfernt" }],
]
// Dritte Nachricht: mit dem Schlüssel aus der App, Änderung an der Einheit kommt geprüft zurück
function aenderungGeprueft(j) {
  const k = claude.kopf[2] || {}
  if (k["x-api-key"] !== APP_SCHLUESSEL) return "Schlüssel aus der App nicht benutzt"
  if (!/Übungen heute:\\n1\. front_lever_tuck/.test(JSON.stringify(claude.anfragen[2]?.messages))) return "Übungsliste fehlt"
  const a = j.aenderungen || []
  return (a.length === 1 && a[0].art === "vorgabe" && a[0].stelle === 1 && a[0].sekunden === 3) || "Änderung falsch"
}
// Ersatz der Anthropic-API: merkt sich die Anfragen und antwortet wie die echte (Denkblock, JSON-Text)
const claude = { anfragen: [], kopf: [] }
function chatGeprueft(j) {
  const a = claude.anfragen[0]
  const k = claude.kopf[0] || {}
  if (!a) return "Claude nicht gefragt"
  if (k["x-api-key"] !== "probe-schluessel" || k["anthropic-version"] !== "2026-10-21") return "Kopfzeilen falsch"
  if (a.model !== "claude-opus-5-5" || a.output_config?.format?.type !== "json_schema") return "Anfrage falsch"
  if (!/Aktuelle Übung: Plank/.test(JSON.stringify(a.messages))) return "Kontext fehlt"
  return (j.antwort === "Notiert." && j.wuensche?.length === 1 && j.nachrichten?.length === 2) || "Antwort falsch"
}
function claudeErsatz() {
  return new Promise((ok) => {
    const s = require("node:http").createServer((req, res) => {
      let text = ""
      req.on("data", (d) => (text += d))
      req.on("end", () => {
        // Schlüsselprüfung über die Modell-Liste: "abgelehnt" lehnt ab wie die echte API
        if (req.method === "GET" && req.url.startsWith("/v1/models")) {
          const nein = String(req.headers["x-api-key"] || "").includes("abgelehnt")
          res.writeHead(nein ? 401 : 200, { "Content-Type": "application/json" })
          return res.end(nein ? '{"type":"error","error":{"type":"authentication_error"}}' : '{"data":[],"has_more":false}')
        }
        claude.anfragen.push(JSON.parse(text || "{}"))
        claude.kopf.push(req.headers)
        const n = claude.anfragen.length
        const aenderungen = n === 3 ? [{ art: "vorgabe", stelle: 1, uebung: null, saetze: null, wdh_von: null, wdh_bis: null, sekunden: 3, rir: null }, { art: "erfunden", stelle: 1, uebung: null, saetze: null, wdh_von: null, wdh_bis: null, sekunden: null, rir: null }] : []
        const d = { antwort: "Notiert.", aenderungen: aenderungen, wuensche: n === 3 ? [] : [{ art: "app", titel: n === 1 ? "Stoppuhr" : "Danke-Knopf", beschreibung: "Probe" }] }
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ id: "msg_probe", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: JSON.stringify(d) }] }))
      })
    })
    s.listen(0, "127.0.0.1", () => ok(s))
  })
}

// Fehler der JS-Laufzeit im Protokoll (ein Hook, der beim Laden oder in einer Route scheitert)
const FEHLER = /(SyntaxError|ReferenceError|TypeError|RangeError|GoError|failed to (load|execute|apply)|panic:)/i

const freierPort = () =>
  new Promise((ok) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

async function main() {
  const pocketbase = process.env.POCKETBASE
  if (!pocketbase) throw new Error("POCKETBASE fehlt (Pfad zur PocketBase-Datei, Version wie im Dockerfile)")
  const daten = mkdtempSync(join(tmpdir(), "lebenswelt-startprobe-"))
  const port = await freierPort()
  const basis = `http://127.0.0.1:${port}`
  let protokoll = ""
  // App-Ordner und Zwischenstände des Add-ons im leeren Probeordner, nicht unter /homeassistant/www und /data
  const ersatz = await claudeErsatz()
  const env = { ...process.env, LEBENSWELT_WWW: join(daten, "www"), LEBENSWELT_DATEN: join(daten, "addon"), LEBENSWELT_CLAUDE_API: `http://127.0.0.1:${ersatz.address().port}/v1/messages`, LEBENSWELT_CLAUDE_SCHLUESSEL: "probe-schluessel" }
  const pb = spawn(pocketbase, ["serve", "--http", `127.0.0.1:${port}`, "--dir", daten, "--hooksDir", join(ADDON, "pb_hooks"), "--migrationsDir", join(ADDON, "pb_migrations")], { env })
  pb.stdout.on("data", (d) => (protokoll += d))
  pb.stderr.on("data", (d) => (protokoll += d))
  const beendet = new Promise((ok) => pb.on("exit", (code) => ok(code)))
  const fehler = []
  try {
    // Warten, bis PocketBase antwortet (Migrationen laufen vorher durch)
    const bis = Date.now() + 60_000
    for (;;) {
      if (pb.exitCode !== null) throw new Error(`PocketBase hat sich beim Start beendet (Code ${pb.exitCode})`)
      const r = await fetch(`${basis}/api/health`).catch(() => null)
      if (r?.ok) break
      if (Date.now() > bis) throw new Error("PocketBase antwortet nach 60 s nicht")
      await new Promise((f) => setTimeout(f, 250))
    }
    for (const [methode, pfad, erwartet = {}] of ROUTEN) {
      const kopf = { "Content-Type": "application/json", ...(erwartet.ohnePerson ? {} : { "X-Remote-User-Id": PERSON }) }
      const r = await fetch(basis + pfad, { method: methode, headers: kopf, body: methode === "GET" ? undefined : JSON.stringify(erwartet.koerper ?? {}) })
      const text = await r.text()
      let json = true
      let inhalt = null
      try {
        inhalt = JSON.parse(text)
      } catch {
        json = false
      }
      // 404 heißt: Die Route fehlt, meist weil ihre Datei nicht geladen hat
      const zusatz = json && erwartet.pruefe ? erwartet.pruefe(inhalt) : true
      const ok = (erwartet.status ? r.status === erwartet.status : r.status < 500 && r.status !== 404) && json && zusatz === true
      if (zusatz !== true) console.log(`       ${zusatz}`)
      console.log(`${ok ? "ok    " : "FEHLER"} ${r.status} ${methode} ${pfad}`)
      if (!ok) fehler.push(`${methode} ${pfad}: ${r.status} ${text.slice(0, 300)}`)
    }
  } catch (e) {
    fehler.push(String(e instanceof Error ? e.message : e))
  } finally {
    ersatz.close()
    pb.kill("SIGTERM")
    await Promise.race([beendet, new Promise((f) => setTimeout(f, 5000))])
    rmSync(daten, { recursive: true, force: true })
  }
  const zeilen = protokoll.split("\n").filter((z) => FEHLER.test(z))
  for (const z of zeilen) fehler.push(`Protokoll: ${z.trim()}`)
  if (fehler.length) {
    console.error(`\n${fehler.length} Fehler:\n${fehler.join("\n")}`)
    if (!zeilen.length && protokoll) console.error(`\nProtokoll von PocketBase:\n${protokoll.slice(-4000)}`)
    process.exit(1)
  }
  console.log(`\nStartprobe bestanden: Migrationen durchgelaufen, ${ROUTEN.length} Routen antworten, keine Fehler im Protokoll.`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
