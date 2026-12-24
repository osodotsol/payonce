import { describe, expect, it } from "vitest";
import {
  ADDED_TRANSITIONS,
  ANY_OPEN,
  EVENTS,
  PLAN_TRANSITIONS,
  TRANSITIONS,
  canTransition,
  next,
  type From,
  type TransitionEvent,
} from "../src/transitions.js";
import { OPEN_STATES, State } from "../src/model.js";

const ALL_STATES = Object.values(State);
const ALL_FROM: From[] = [null, ...ALL_STATES];

function fromMatches(spec: From | typeof ANY_OPEN, from: From): boolean {
  return spec === ANY_OPEN ? from !== null && OPEN_STATES.includes(from) : spec === from;
}

describe("transition table", () => {
  it("covers every row of the PLAN table", () => {
    expect(PLAN_TRANSITIONS).toHaveLength(12);
  });

  it("adds only the four rows logged in DECISIONS F-17, overriding none of PLAN's", () => {
    expect(ADDED_TRANSITIONS).toHaveLength(4);
    for (const added of ADDED_TRANSITIONS) {
      expect(PLAN_TRANSITIONS.some((t) => t.event === added.event && fromMatches(t.from, added.from as From))).toBe(false);
    }
  });

  it.each(TRANSITIONS.map((t) => [t.from, t.event, t.to, t.ref] as const))(
    "%s --%s--> %s",
    (from, event, to) => {
      const sources: From[] = from === ANY_OPEN ? [...OPEN_STATES] : [from];
      for (const src of sources) {
        expect(canTransition(src, event)).toBe(true);
        expect(next(src, event)).toBe(to);
      }
    },
  );

  it("HISTORY_WINDOW_EXCEEDED applies to every open state and no final state", () => {
    for (const s of OPEN_STATES) expect(next(s, "HISTORY_WINDOW_EXCEEDED")).toBe(State.NEEDS_ATTENTION);
    for (const s of [State.CONFIRMED, State.NEEDS_ATTENTION]) {
      expect(next(s, "HISTORY_WINDOW_EXCEEDED")).toBeNull();
    }
    expect(next(null, "HISTORY_WINDOW_EXCEEDED")).toBeNull();
  });

  it("rejects every (from, event) pair not in the table", () => {
    for (const from of ALL_FROM) {
      for (const event of EVENTS) {
        const expected = TRANSITIONS.find((t) => t.event === event && fromMatches(t.from, from));
        if (expected) {
          expect(canTransition(from, event)).toBe(true);
          expect(next(from, event)).toBe(expected.to);
        } else {
          expect(canTransition(from, event)).toBe(false);
          expect(next(from, event)).toBeNull();
        }
      }
    }
  });

  it.each([
    [State.CONFIRMED, "TX_SIGNED"],
    [State.CONFIRMED, "TX_SUBMITTED"],
    [State.CONFIRMED, "LOOKUP_SUCCESS"],
    [State.CONFIRMED, "NEW_ATTEMPT"],
    [State.NEEDS_ATTENTION, "NEW_ATTEMPT"],
    [State.NEEDS_ATTENTION, "LOOKUP_SUCCESS"],
    [State.INTENT_SAVED, "TX_SUBMITTED"],
    [State.INTENT_SAVED, "LOOKUP_SUCCESS"],
    [State.SIGNED, "LOOKUP_SUCCESS"],
    [State.SIGNED, "NEW_ATTEMPT"],
    [State.PROVEN_DEAD, "LOOKUP_SUCCESS"],
    [State.PROVEN_DEAD, "TX_SUBMITTED"],
    [State.SENT, "NEW_ATTEMPT"],
    [State.SENT, "TX_SIGNED"],
    [null, "TX_SIGNED"],
    [null, "LOOKUP_SUCCESS"],
  ] as [From, TransitionEvent][])("rejects %s + %s", (from, event) => {
    expect(canTransition(from, event)).toBe(false);
    expect(next(from, event)).toBeNull();
  });

  it("SENT + LOOKUP_NOT_FOUND_ALIVE stays SENT (resend same bytes)", () => {
    expect(next(State.SENT, "LOOKUP_NOT_FOUND_ALIVE")).toBe(State.SENT);
  });

  it("never leaves a final state", () => {
    for (const final of [State.CONFIRMED, State.NEEDS_ATTENTION]) {
      for (const event of EVENTS) expect(next(final, event)).toBeNull();
    }
  });

  it("only PAY_CALLED can start from no state", () => {
    for (const event of EVENTS) {
      expect(canTransition(null, event)).toBe(event === "PAY_CALLED");
    }
  });

  it("every target is a known state", () => {
    for (const t of TRANSITIONS) expect(ALL_STATES).toContain(t.to);
  });
});
