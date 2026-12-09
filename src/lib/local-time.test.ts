import { describe, expect, it } from "vitest";
import { localParts } from "./local-time.js";

const ts = (iso: string): Date => new Date(`${iso}:00Z`);

describe("localParts", () => {
  it("maps a pre-morning UTC instant back to the previous local day", () => {
    const p = localParts(ts("2025-10-02T03:30"), "America/New_York");
    expect(p.date).toBe("2025-10-01");
    expect(p.hour).toBe(23);
    expect(p.minute).toBe(30);
  });

  it("fall-back: both 05:30Z and 06:30Z on 2025-11-02 are local hour 1", () => {
    const first = localParts(ts("2025-11-02T05:30"), "America/New_York");
    const second = localParts(ts("2025-11-02T06:30"), "America/New_York");
    expect(first).toEqual({
      date: "2025-11-02",
      hour: 1,
      minute: 30,
      dayOfWeek: 0,
    });
    expect(second).toEqual({
      date: "2025-11-02",
      hour: 1,
      minute: 30,
      dayOfWeek: 0,
    });
  });

  it("spring-forward: 07:30Z on 2025-03-09 is local hour 3", () => {
    const p = localParts(ts("2025-03-09T07:30"), "America/New_York");
    expect(p.hour).toBe(3);
  });

  it("Tokyo rolls to the next day at 16:00Z", () => {
    const p = localParts(ts("2025-10-01T16:00"), "Asia/Tokyo");
    expect(p).toEqual({ date: "2025-10-02", hour: 1, minute: 0, dayOfWeek: 4 });
  });

  it("UTC is the identity", () => {
    const p = localParts(ts("2025-10-01T13:31"), "UTC");
    expect(p).toEqual({
      date: "2025-10-01",
      hour: 13,
      minute: 31,
      dayOfWeek: 3,
    });
  });

  it("the NT8 first fill is 09:31 local in New York", () => {
    const p = localParts(ts("2025-10-01T13:31"), "America/New_York");
    expect(p.date).toBe("2025-10-01");
    expect(p.hour).toBe(9);
    expect(p.minute).toBe(31);
  });
});
