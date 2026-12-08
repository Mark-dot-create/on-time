import { describe, expect, it } from "vitest";
import { calendarTitle, cleanName, MAX_NAME_LENGTH } from "./calendarTitle";

describe("the calendar's title", () => {
  it("is the person's calendar when they gave a name", () => {
    expect(calendarTitle("Mark")).toBe("Mark's Calendar");
  });

  it("is just Calendar without a name", () => {
    expect(calendarTitle("")).toBe("Calendar");
    expect(calendarTitle("   ")).toBe("Calendar");
  });

  it("tidies the spaces in a typed name", () => {
    expect(cleanName("  Mark   W ")).toBe("Mark W");
    expect(calendarTitle(" Mark ")).toBe("Mark's Calendar");
  });

  it("cuts a name that's too long for the header", () => {
    const name = cleanName("A".repeat(MAX_NAME_LENGTH + 10));
    expect(name).toHaveLength(MAX_NAME_LENGTH);
  });
});
