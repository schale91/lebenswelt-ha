// Spielstand speichern mit optimistischer Sperre (0.57.0): node --test test/*.test.js
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { pruefe } = require("../lebenswelt/pb_hooks/spielstand.js")

const D = { state: { muenzen: 10 }, version: 5 }

test("ohne basis gilt die alte Regel: angenommen, wenn zeit nicht älter ist", () => {
  assert.deepEqual(pruefe({ zeit: 100, daten: D }, null), { status: 200, zeit: 100 })
  assert.deepEqual(pruefe({ zeit: 100, daten: D }, 100), { status: 200, zeit: 100 })
  assert.deepEqual(pruefe({ zeit: 99, daten: D }, 100), { status: 409, konflikt: "zeit" })
})

test("mit basis: angenommen nur, wenn sie zum gespeicherten Stand passt, auch mit älterer Uhr", () => {
  assert.deepEqual(pruefe({ zeit: 200, daten: D, basis: 100 }, 100), { status: 200, zeit: 200 })
  // Uhr des Geräts geht nach: die gespeicherte Zeit steigt trotzdem
  assert.deepEqual(pruefe({ zeit: 50, daten: D, basis: 100 }, 100), { status: 200, zeit: 101 })
  // Noch kein Stand auf dem Server: basis 0
  assert.deepEqual(pruefe({ zeit: 50, daten: D, basis: 0 }, null), { status: 200, zeit: 50 })
})

test("mit basis: ein anderes Gerät hat inzwischen gespeichert, 409 auch bei neuerer zeit", () => {
  assert.deepEqual(pruefe({ zeit: 999, daten: D, basis: 100 }, 150), { status: 409, konflikt: "basis" })
  assert.deepEqual(pruefe({ zeit: 999, daten: D, basis: 100 }, null), { status: 409, konflikt: "basis" })
})

test("ungültige Eingaben: 400", () => {
  assert.equal(pruefe({ zeit: 0, daten: D }, null).status, 400)
  assert.equal(pruefe({ zeit: 5, daten: null }, null).status, 400)
  assert.equal(pruefe({ zeit: 5, daten: D, basis: "x" }, null).status, 400)
  assert.equal(pruefe({ zeit: 5, daten: D, basis: -1 }, null).status, 400)
})

// ---------- Die Route selbst (lebenswelt.pb.js) mit nachgebildetem PocketBase ----------

const HOOKS = path.join(__dirname, "..", "lebenswelt", "pb_hooks")

/** Lädt lebenswelt.pb.js mit einer kleinen Nachbildung von PocketBase und gibt den PUT- und GET-Handler zurück. */
function lebensweltHooks({ ausgaben = [] } = {}) {
  const routen = {}
  const db = { spielstand: null, gespeichert: 0 }
  class Record {
    constructor() {
      this.f = {}
    }
    set(k, v) {
      this.f[k] = v
    }
    get(k) {
      return this.f[k]
    }
    getInt(k) {
      return Number(this.f[k] || 0)
    }
    getString(k) {
      return String(this.f[k] || "")
    }
  }
  const hilfen = {
    benutzer: () => ({ id: "p1", name: "test" }),
    spielstandVon: () => db.spielstand,
    profilVon: () => "voll",
  }
  const app = {
    findFirstRecordByFilter: (sammlung, filter) => {
      if (sammlung === "dokumente" && filter.indexOf("einsatzwelt") >= 0 && ausgaben.length) return { get: () => JSON.stringify({ ausgaben }) }
      throw new Error("nicht gefunden")
    },
    findCollectionByNameOrId: (n) => n,
    findRecordsByFilter: () => [],
    save: (r) => {
      db.spielstand = r
      db.gespeichert++
    },
  }
  const laden = (p) => {
    if (p.endsWith("/hilfen.js")) return hilfen
    if (p.endsWith("/push.js")) return { sende: () => {} }
    return require(p)
  }
  const kontext = {
    __hooks: HOOKS,
    require: laden,
    Record,
    toString: (x) => (typeof x === "string" ? x : JSON.stringify(x)),
    routerUse: () => {},
    routerAdd: (methode, pfad, fn) => {
      routen[methode + " " + pfad] = fn
    },
  }
  vm.runInNewContext(fs.readFileSync(path.join(HOOKS, "lebenswelt.pb.js"), "utf8"), kontext)
  const rufe = (methode, body) => {
    let antwort = null
    routen[methode + " /api/lebenswelt/spielstand"]({
      app,
      requestInfo: () => ({ body }),
      json: (status, daten) => (antwort = { status, daten: JSON.parse(JSON.stringify(daten)) }),
    })
    return antwort
  }
  return { db, put: (body) => rufe("PUT", body), get: () => rufe("GET") }
}

test("Route: zwei Geräte, das mit dem älteren Stand bekommt 409 mit dem aktuellen Stand", () => {
  const { db, put, get } = lebensweltHooks()
  // Beide Geräte haben den leeren Server gesehen (basis 0); Handy speichert zuerst
  const handy = put({ zeit: 1000, daten: { state: { muenzen: 50 } }, basis: 0 })
  assert.deepEqual(handy, { status: 200, daten: { zeit: 1000 } })
  // Browser speichert später mit älterem Stand, aber neuerer Uhrzeit: abgelehnt, Antwort mit dem Stand vom Handy
  const browser = put({ zeit: 2000, daten: { state: { muenzen: 10 } }, basis: 0 })
  assert.equal(browser.status, 409)
  assert.equal(browser.daten.zeit, 1000)
  assert.deepEqual(browser.daten.daten, { state: { muenzen: 50 } })
  assert.equal(db.gespeichert, 1)
  // Der Browser übernimmt und baut darauf auf
  assert.deepEqual(put({ zeit: 2100, daten: { state: { muenzen: 55 } }, basis: 1000 }), { status: 200, daten: { zeit: 2100 } })
  assert.deepEqual(get().daten, { zeit: 2100, daten: { state: { muenzen: 55 } } })
})

test("Route: ältere App ohne basis wie bisher", () => {
  const { put } = lebensweltHooks()
  assert.equal(put({ zeit: 1000, daten: { state: {} } }).status, 200)
  assert.equal(put({ zeit: 900, daten: { state: {} } }).status, 409)
  assert.equal(put({ zeit: 1100, daten: { state: {} } }).status, 200)
})

test("Route: Kaufbuch zieht nach, auch mit passender basis; Antwort 409 mit Serverzeit als nächster basis", () => {
  const jetzt = Date.now()
  const { put } = lebensweltHooks({ ausgaben: [{ zeit: 5, betrag: 30, text: "kauf" }] })
  const a = put({ zeit: 1000, daten: { state: { muenzen: 100, einsatzAusgabenBekannt: 0 } }, basis: 0 })
  assert.equal(a.status, 409)
  assert.equal(a.daten.nachgezogen, 30)
  assert.equal(a.daten.daten.state.muenzen, 70)
  assert.ok(a.daten.zeit >= jetzt)
  // Mit dieser Zeit als basis geht es weiter
  assert.equal(put({ zeit: 1001, daten: a.daten.daten, basis: a.daten.zeit }).status, 200)
})

test("Route: 409 ohne gespeicherten Stand, wenn basis auf einen Stand zeigt, den es nicht mehr gibt", () => {
  const { put } = lebensweltHooks()
  assert.deepEqual(put({ zeit: 1000, daten: { state: {} }, basis: 500 }), { status: 409, daten: { zeit: 0, daten: null, konflikt: "basis" } })
})
