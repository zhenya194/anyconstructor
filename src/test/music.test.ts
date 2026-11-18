import { describe, expect, it } from "vitest";

import {
  GUITAR_TUNING,
  MAX_FRET,
  clefForPitch,
  durationBeats,
  keyAccidentalCount,
  keyAlter,
  keySignaturePitches,
  measureCapacity,
  midiToFrequency,
  midiToPitch,
  neededAccidental,
  parsePitch,
  pitchForStaffStep,
  pitchToMidi,
  pitchToTab,
  staffStep,
  tabToPitch,
  withAccidental,
} from "@/lib/music/theory";
import {
  MAX_MEASURES,
  MAX_NOTES_PER_EVENT,
  addMeasure,
  addPitchToEvent,
  emptyEvent,
  emptyScoreDocument,
  findEvent,
  insertEvent,
  isOverfull,
  measureDuration,
  normalizeScoreDocument,
  notesWithTab,
  removeEvent,
  removeLastMeasure,
  removePitchFromEvent,
  scoreDurationSeconds,
  scoreTimeline,
  totalBeats,
} from "@/lib/music/score";
import { countProjects, filterProjects, type Project } from "@/lib/projects";

describe("music theory", () => {
  it("parses scientific pitch notation", () => {
    expect(parsePitch("C4")).toEqual({ step: "C", alter: 0, octave: 4 });
    expect(parsePitch("F#5")).toEqual({ step: "F", alter: 1, octave: 5 });
    expect(parsePitch("Bb3")).toEqual({ step: "B", alter: -1, octave: 3 });
    expect(parsePitch("H4")).toBeNull();
    expect(parsePitch("C10")).toBeNull();
  });

  it("converts pitches to MIDI and frequencies", () => {
    expect(pitchToMidi("C4")).toBe(60);
    expect(pitchToMidi("A4")).toBe(69);
    expect(pitchToMidi("F#4")).toBe(66);
    expect(midiToFrequency(69)).toBeCloseTo(440);
    expect(midiToFrequency(81)).toBeCloseTo(880);
    expect(midiToPitch(61)).toBe("C#4");
    expect(midiToPitch(61, "flat")).toBe("Db4");
  });

  it("applies toolbar accidentals", () => {
    expect(withAccidental("C4", "sharp")).toBe("C#4");
    expect(withAccidental("C4", "flat")).toBe("Cb4");
    expect(withAccidental("F#4", "natural")).toBe("F4");
  });

  it("maps pitches to staff steps and back", () => {
    expect(staffStep("E4", "treble")).toBe(0);
    expect(staffStep("F5", "treble")).toBe(8);
    expect(staffStep("G2", "bass")).toBe(0);
    expect(pitchForStaffStep(0, "treble")).toBe("E4");
    expect(pitchForStaffStep(8, "treble")).toBe("F5");
    expect(pitchForStaffStep(0, "bass")).toBe("G2");
    expect(clefForPitch("C4")).toBe("treble");
    expect(clefForPitch("B3")).toBe("bass");
  });

  it("knows key signatures and required accidentals", () => {
    expect(keyAccidentalCount("C")).toBe(0);
    expect(keyAccidentalCount("D")).toBe(2);
    expect(keyAccidentalCount("Eb")).toBe(-3);
    expect(keyAlter("D", "F")).toBe(1);
    expect(keyAlter("D", "G")).toBe(0);
    expect(keyAlter("Eb", "B")).toBe(-1);
    expect(keySignaturePitches("C", "treble")).toEqual([]);
    expect(keySignaturePitches("D", "treble")).toEqual(["F5", "C5"]);
    expect(keySignaturePitches("F", "treble")).toEqual(["B4"]);

    expect(neededAccidental("F#4", "G")).toBeNull();
    expect(neededAccidental("F4", "G")).toBe("natural");
    expect(neededAccidental("F#4", "C")).toBe("sharp");
    expect(neededAccidental("Bb4", "C")).toBe("flat");
  });

  it("computes note lengths, dots and measure capacity", () => {
    expect(durationBeats("whole", false)).toBe(4);
    expect(durationBeats("half", true)).toBe(3);
    expect(durationBeats("quarter", false)).toBe(1);
    expect(durationBeats("eighth", true)).toBe(0.75);
    expect(durationBeats("sixteenth", false)).toBe(0.25);
    expect(measureCapacity({ beats: 4, unit: 4 })).toBe(4);
    expect(measureCapacity({ beats: 6, unit: 8 })).toBe(3);
    expect(measureCapacity({ beats: 3, unit: 4 })).toBe(3);
  });

  it("converts between pitches and guitar tablature", () => {
    expect(GUITAR_TUNING[0]?.pitch).toBe("E4");
    expect(tabToPitch(1, 0)).toBe("E4");
    expect(tabToPitch(6, 0)).toBe("E2");
    expect(tabToPitch(1, 5)).toBe("A4");
    expect(tabToPitch(0, 0)).toBeNull();
    expect(tabToPitch(1, MAX_FRET + 1)).toBeNull();
    expect(pitchToTab("E4")).toEqual({ string: 1, fret: 0 });
    expect(pitchToTab("A4")).toEqual({ string: 1, fret: 5 });
    expect(pitchToTab("C1")).toBeNull();
  });
});

describe("score documents", () => {
  it("creates an empty document with the requested measures", () => {
    const doc = emptyScoreDocument(3);
    expect(doc.measures).toHaveLength(3);
    expect(doc.tempo).toBe(100);
    expect(doc.time).toEqual({ beats: 4, unit: 4 });
    expect(doc.key).toBe("C");
    expect(new Set(doc.measures.map((m) => m.id)).size).toBe(3);
  });

  it("normalizes arbitrary input without throwing", () => {
    expect(normalizeScoreDocument(null).measures).toHaveLength(2);
    expect(normalizeScoreDocument("nope").key).toBe("C");

    const doc = normalizeScoreDocument({
      tempo: 999,
      time: { beats: 3, unit: 4 },
      key: "Hm",
      measures: [
        {
          id: "m1",
          events: [
            {
              id: "e1",
              notes: [{ pitch: "C4" }, { pitch: "E4" }, { pitch: "C4" }],
              value: "eighth",
            },
            { id: "e2", notes: [{ pitch: "bad" }], value: "nope" },
            { id: "e3", notes: [], value: "whole", dotted: true },
          ],
        },
        { id: "m2", events: "bad" },
      ],
    });

    expect(doc.tempo).toBe(300);
    expect(doc.time).toEqual({ beats: 3, unit: 4 });
    expect(doc.key).toBe("C");
    expect(doc.measures).toHaveLength(2);
    expect(doc.measures[0]?.events).toHaveLength(3);
    expect(doc.measures[0]?.events[0]?.notes.map((n) => n.pitch)).toEqual(["C4", "E4"]);
    // An event without valid pitches becomes a rest rather than disappearing.
    expect(doc.measures[0]?.events[1]?.notes).toEqual([]);
    expect(doc.measures[0]?.events[1]?.value).toBe("quarter");
    expect(doc.measures[0]?.events[2]?.dotted).toBe(true);
    expect(doc.measures[1]?.events).toEqual([]);
  });

  it("fills in tab positions for guitar notes", () => {
    const event = { ...emptyEvent("quarter"), notes: [{ pitch: "A4" }] };
    const [position] = notesWithTab(event, "guitar");
    expect(position).toEqual({ pitch: "A4", string: 1, fret: 5 });

    const tabbed = {
      ...emptyEvent("quarter"),
      notes: [{ pitch: "D3", tab: { string: 4, fret: 0 } }],
    };
    expect(notesWithTab(tabbed, "guitar")[0]).toEqual({
      pitch: "D3",
      string: 4,
      fret: 0,
    });
  });

  it("inserts events in click order and keeps ids unique", () => {
    const doc = emptyScoreDocument(1);
    const first = emptyEvent("quarter");
    const second = emptyEvent("quarter");
    const withFirst = insertEvent(doc, 0, first, 0);
    const withSecond = insertEvent(withFirst, 0, second, 0.9);

    const events = withSecond.measures[0]?.events ?? [];
    expect(events.map((event) => event.id)).toEqual([first.id, second.id]);
  });

  it("finds, patches and removes events", () => {
    const doc = emptyScoreDocument(2);
    const event = emptyEvent("half");
    const inserted = insertEvent(doc, 1, event);
    expect(findEvent(inserted, event.id)?.measureIndex).toBe(1);

    const patched = addPitchToEvent(inserted, event.id, "C4");
    expect(findEvent(patched, event.id)?.event.notes).toHaveLength(1);

    const asChord = addPitchToEvent(patched, event.id, "E4");
    expect(findEvent(asChord, event.id)?.event.notes.map((n) => n.pitch)).toEqual(["C4", "E4"]);

    const withoutC = removePitchFromEvent(asChord, event.id, "C4");
    expect(findEvent(withoutC, event.id)?.event.notes.map((n) => n.pitch)).toEqual(["E4"]);

    expect(findEvent(removeEvent(withoutC, event.id), event.id)).toBeNull();
  });

  it("caps chords and measure counts", () => {
    const doc = emptyScoreDocument(1);
    const event = emptyEvent("quarter");
    let withEvent = insertEvent(doc, 0, event);
    for (let i = 0; i < MAX_NOTES_PER_EVENT + 4; i++) {
      withEvent = addPitchToEvent(withEvent, event.id, midiToPitch(60 + i));
    }
    expect(findEvent(withEvent, event.id)?.event.notes).toHaveLength(MAX_NOTES_PER_EVENT);

    let many = emptyScoreDocument(1);
    for (let i = 0; i < MAX_MEASURES + 3; i++) many = addMeasure(many);
    expect(many.measures).toHaveLength(MAX_MEASURES);
    expect(removeLastMeasure(many).measures).toHaveLength(MAX_MEASURES - 1);
    expect(removeLastMeasure(emptyScoreDocument(1)).measures).toHaveLength(1);
  });

  it("computes the timeline, overfull measures and playback length", () => {
    const doc = emptyScoreDocument(2);
    const first = { ...emptyEvent("half"), notes: [{ pitch: "C4" }] };
    const second = { ...emptyEvent("quarter"), notes: [{ pitch: "D4" }] };
    const rest = emptyEvent("whole");
    const withEvents = insertEvent(insertEvent(doc, 0, first), 0, second);

    expect(measureDuration(withEvents, 0)).toBe(3);
    expect(totalBeats(withEvents)).toBe(3);
    expect(isOverfull(withEvents, 0)).toBe(false);

    const timeline = scoreTimeline(insertEvent(withEvents, 0, rest));
    expect(timeline.map((item) => item.startBeat)).toEqual([0, 2, 3]);
    expect(timeline.map((item) => item.beats)).toEqual([2, 1, 4]);

    const overfull = insertEvent(withEvents, 0, emptyEvent("whole"));
    expect(isOverfull(overfull, 0)).toBe(true);
    expect(scoreDurationSeconds(emptyScoreDocument(1))).toBe(0);
    expect(scoreDurationSeconds(withEvents)).toBeCloseTo((3 * 60) / 100);
  });
});

describe("project list helpers", () => {
  const projects: Project[] = [
    { id: "1", name: "Quiz bot", created_at: "2026-01-01", kind: "telegram", role: "owner" },
    { id: "2", name: "Support bot", created_at: "2026-01-02", kind: "discord", role: "owner" },
    {
      id: "3",
      name: "Moonlight",
      created_at: "2026-01-03",
      kind: "score",
      instrument: "piano",
      measureCount: 2,
      role: "owner",
    },
  ];

  it("filters by kind and name", () => {
    expect(filterProjects(projects).map((p) => p.id)).toEqual(["1", "2", "3"]);
    expect(filterProjects(projects, { filter: "telegram" }).map((p) => p.id)).toEqual(["1"]);
    expect(filterProjects(projects, { filter: "score" }).map((p) => p.id)).toEqual(["3"]);
    expect(filterProjects(projects, { search: "moon" }).map((p) => p.id)).toEqual(["3"]);
    expect(filterProjects(projects, { search: "bot", filter: "discord" }).map((p) => p.id)).toEqual(
      ["2"],
    );
    expect(filterProjects(projects, { search: "nothing" })).toEqual([]);
  });

  it("counts projects per filter", () => {
    expect(countProjects(projects)).toEqual({
      all: 3,
      telegram: 1,
      discord: 1,
      score: 1,
    });
  });
});
