// Wettlaufprobe des Einsatzspiels: Eine Änderung am Einsatzstand darf nicht verloren gehen, wenn gleichzeitig der Stand
// abgefragt wird. Jede Route liest den Stand, rechnet ihn bis jetzt fort und speichert ihn wieder; ohne Sperre überschreibt
// eine Abfrage, die vor der Änderung gelesen hat, die Änderung mit dem alten Stand (so gingen Käufe verloren, die Münzen
// waren trotzdem abgebucht). Die Probe startet PocketBase mit den Hooks aus lebenswelt/ in einem leeren Datenordner,
// löst viele Male einen Einsatz aus und fragt dabei gleichzeitig den Stand ab; danach muss jeder Einsatz im Stand stehen.
// Aufruf: POCKETBASE=/pfad/zu/pocketbase node werkzeuge/pruefe-wettlauf.js
const { spawn } = require("node:child_process")
const { mkdtempSync, rmSync } = require("node:fs")
const { tmpdir } = require("node:os")
const { join } = require("node:path")
const net = require("node:net")

const ADDON = join(__dirname, "..", "lebenswelt")
const PERSON = "wettlaufprobe"
const RUNDEN = Number(process.env.RUNDEN || 60)
const ABFRAGEN = 6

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
  const daten = mkdtempSync(join(tmpdir(), "lebenswelt-wettlaufprobe-"))
  const port = await freierPort()
  const basis = `http://127.0.0.1:${port}`
  let protokoll = ""
  const env = { ...process.env, LEBENSWELT_WWW: join(daten, "www"), LEBENSWELT_DATEN: join(daten, "addon") }
  const pb = spawn(pocketbase, ["serve", "--http", `127.0.0.1:${port}`, "--dir", daten, "--hooksDir", join(ADDON, "pb_hooks"), "--migrationsDir", join(ADDON, "pb_migrations")], { env })
  pb.stdout.on("data", (d) => (protokoll += d))
  pb.stderr.on("data", (d) => (protokoll += d))
  const beendet = new Promise((ok) => pb.on("exit", (code) => ok(code)))
  const kopf = { "Content-Type": "application/json", "X-Remote-User-Id": PERSON }
  const hole = async (methode, pfad, koerper) => {
    const r = await fetch(basis + pfad, { method: methode, headers: kopf, body: koerper ? JSON.stringify(koerper) : undefined })
    return { status: r.status, daten: await r.json().catch(() => null) }
  }
  let verloren = 0
  let fehler = null
  try {
    const bis = Date.now() + 60_000
    for (;;) {
      if (pb.exitCode !== null) throw new Error(`PocketBase hat sich beim Start beendet (Code ${pb.exitCode})`)
      const r = await fetch(`${basis}/api/health`).catch(() => null)
      if (r?.ok) break
      if (Date.now() > bis) throw new Error("PocketBase antwortet nach 60 s nicht")
      await new Promise((f) => setTimeout(f, 250))
    }
    const start = await hole("GET", "/api/lebenswelt/einsatz/stand")
    if (!start.daten?.stand) throw new Error(`Kein Stand (${start.status})`)
    for (let i = 0; i < RUNDEN; i++) {
      // Abfragen vor, mit und nach der Änderung losschicken, damit sie sich überlappen
      const abfragen = []
      for (let k = 0; k < ABFRAGEN / 2; k++) abfragen.push(hole("GET", "/api/lebenswelt/einsatz/stand"))
      const aendern = hole("POST", "/api/lebenswelt/einsatz/sofort", { art: "tier_katze" })
      for (let k = 0; k < ABFRAGEN / 2; k++) abfragen.push(hole("GET", "/api/lebenswelt/einsatz/stand"))
      const [a, ...rest] = await Promise.all([aendern, ...abfragen])
      if (a.status !== 200) throw new Error(`Ändern in Runde ${i}: ${a.status} ${JSON.stringify(a.daten).slice(0, 200)}`)
      const schlecht = rest.find((r) => r.status !== 200)
      if (schlecht) throw new Error(`Abfrage in Runde ${i}: ${schlecht.status} ${JSON.stringify(schlecht.daten).slice(0, 200)}`)
      const danach = await hole("GET", "/api/lebenswelt/einsatz/stand")
      const id = a.daten?.einsatz?.id
      if (!id) throw new Error(`Runde ${i}: Antwort ohne Einsatz`)
      if (!danach.daten?.stand?.laufend?.some((e) => e.id === id)) verloren++
    }
  } catch (e) {
    fehler = String(e instanceof Error ? e.message : e)
  } finally {
    pb.kill("SIGTERM")
    await Promise.race([beendet, new Promise((f) => setTimeout(f, 5000))])
    rmSync(daten, { recursive: true, force: true })
  }
  if (fehler || verloren) {
    console.error(fehler ?? `${verloren} von ${RUNDEN} Änderungen sind von einer gleichzeitigen Abfrage überschrieben worden.`)
    if (fehler && protokoll) console.error(`\nProtokoll von PocketBase:\n${protokoll.slice(-3000)}`)
    process.exit(1)
  }
  console.log(`Wettlaufprobe bestanden: ${RUNDEN} Änderungen bei je ${ABFRAGEN} gleichzeitigen Abfragen, keine verloren.`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
