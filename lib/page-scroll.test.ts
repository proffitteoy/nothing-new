import assert from "node:assert/strict"
import test from "node:test"
import { nextHistoryId, rememberOffset, savedPosition } from "./page-scroll"

test("returning to the same URL restores the right visit and evicts the oldest positions", (t) => {
  const key = Object.getOwnPropertyDescriptor(globalThis, "history")
  const state = { journalNote: nextHistoryId() }
  Object.defineProperty(globalThis, "history", { value: { state }, configurable: true })
  t.after(() => {
    if (key) Object.defineProperty(globalThis, "history", key)
    else Reflect.deleteProperty(globalThis, "history")
  })

  const first = state.journalNote
  rememberOffset(50).match = { term: "定理", index: 1, top: 50 }
  rememberOffset(120)
  state.journalNote = nextHistoryId()
  const second = state.journalNote
  assert.equal(savedPosition(), undefined)
  rememberOffset(25)
  state.journalNote = first
  assert.deepEqual(savedPosition(), { top: 120, match: { term: "定理", index: 1, top: 50 } })
  rememberOffset(180)
  for (let i = 0; i < 99; i++) {
    state.journalNote = nextHistoryId()
    rememberOffset(i)
  }
  state.journalNote = second
  assert.equal(savedPosition(), undefined)
  state.journalNote = first
  assert.equal(savedPosition()?.top, 180)
})
