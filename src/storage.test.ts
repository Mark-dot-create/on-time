import { describe, expect, it } from "vitest";
import { manualEventFromInput } from "./schedule";
import {
  loadEvents,
  loadHiddenCategories,
  loadHiddenCourses,
  loadHome,
  loadPlaces,
  loadHomeworkCollapsed,
  loadReminderTime,
  loadSidebarCollapsed,
  loadTheme,
  saveEvents,
  saveHiddenCategories,
  saveHiddenCourses,
  saveHome,
  savePlaces,
  saveHomeworkCollapsed,
  saveReminderTime,
  saveSidebarCollapsed,
  saveTheme,
} from "./storage";

/** Stands in for the browser's localStorage. */
function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const shift = manualEventFromInput({
  title: "Retail work",
  category: "work",
  date: "2026-10-17",
  startTime: "18:00",
  endTime: "20:30",
  location: "",
  repeatsWeekly: true,
});

describe("saving the schedule", () => {
  it("gives back exactly what was saved, as after a page refresh", () => {
    const store = memoryStore();
    expect(saveEvents([shift], store)).toBe(true);
    expect(loadEvents(store)).toEqual([shift]);
  });

  it("starts empty when nothing has been saved", () => {
    expect(loadEvents(memoryStore())).toEqual([]);
  });

  it("skips damaged entries instead of failing", () => {
    const store = memoryStore();
    store.setItem(
      "on-time:events:v1",
      JSON.stringify([shift, { title: "broken" }, null]),
    );
    expect(loadEvents(store)).toEqual([shift]);
  });

  it("starts empty when the saved data is not valid JSON", () => {
    const store = memoryStore();
    store.setItem("on-time:events:v1", "{not json");
    expect(loadEvents(store)).toEqual([]);
  });
});

describe("saving the apartment", () => {
  it("keeps the address, its map point, and its time zone across a refresh", () => {
    const store = memoryStore();
    const home = {
      address: "512 E Green St, Champaign",
      location: { latitude: 40.1105641, longitude: -88.2314575 },
      timeZone: "America/Chicago",
    };
    expect(saveHome(home, store)).toBe(true);
    expect(loadHome(store)).toEqual(home);
  });

  it("starts with no address", () => {
    expect(loadHome(memoryStore())).toEqual({ address: "" });
  });

  it("drops a damaged map point but keeps the address", () => {
    const store = memoryStore();
    store.setItem("on-time:home-address:v1", "512 E Green St");
    store.setItem("on-time:home-location:v1", '{"latitude":"north"}');
    expect(loadHome(store)).toEqual({ address: "512 E Green St" });
  });

  it("drops a time zone that doesn't exist", () => {
    const store = memoryStore();
    store.setItem("on-time:home-address:v1", "512 E Green St");
    store.setItem("on-time:home-time-zone:v1", "Champaign/Campus");
    expect(loadHome(store)).toEqual({ address: "512 E Green St" });
  });
});

describe("remembering what's hidden under Show", () => {
  it("keeps hidden kinds across a page refresh", () => {
    const store = memoryStore();
    expect(saveHiddenCategories(new Set(["work", "personal"]), store)).toBe(
      true,
    );
    expect(loadHiddenCategories(store)).toEqual(new Set(["work", "personal"]));
  });

  it("shows everything on a device that never hid anything", () => {
    expect(loadHiddenCategories(memoryStore())).toEqual(new Set());
  });

  it("ignores saved values that aren't kinds of events", () => {
    const store = memoryStore();
    store.setItem(
      "on-time:hidden-categories:v1",
      JSON.stringify(["work", "toString", 7, "lecture"]),
    );
    expect(loadHiddenCategories(store)).toEqual(new Set(["work"]));
  });
});

describe("remembering what's hidden under Courses", () => {
  it("keeps hidden courses across a page refresh", () => {
    const store = memoryStore();
    expect(saveHiddenCourses(new Set(["MATH 225", "REL 110"]), store)).toBe(
      true,
    );
    expect(loadHiddenCourses(store)).toEqual(new Set(["MATH 225", "REL 110"]));
  });

  it("shows every course on a device that never hid one", () => {
    expect(loadHiddenCourses(memoryStore())).toEqual(new Set());
  });

  it("ignores saved values that aren't course names", () => {
    const store = memoryStore();
    store.setItem(
      "on-time:hidden-courses:v1",
      JSON.stringify(["CS 124", 7, null]),
    );
    expect(loadHiddenCourses(store)).toEqual(new Set(["CS 124"]));
    store.setItem("on-time:hidden-courses:v1", "not json");
    expect(loadHiddenCourses(store)).toEqual(new Set());
  });
});

describe("remembering buildings looked up on the map", () => {
  it("keeps them across a page refresh", () => {
    const store = memoryStore();
    const places = {
      near: "40.4,-86.9",
      found: {
        lawson: {
          location: { latitude: 40.4277, longitude: -86.9168 },
          address: "305 North University Street, West Lafayette, Indiana",
        },
        "ghost hall": null,
      },
    };
    expect(savePlaces(places, store)).toBe(true);
    expect(loadPlaces(store)).toEqual(places);
  });

  it("starts empty on a new device or after damage", () => {
    expect(loadPlaces(memoryStore())).toEqual({ near: "", found: {} });
    const store = memoryStore();
    store.setItem("on-time:places:v1", "not json");
    expect(loadPlaces(store)).toEqual({ near: "", found: {} });
  });
});

describe("remembering a hidden sidebar", () => {
  it("shows the sidebar until it is hidden, and remembers either way", () => {
    const store = memoryStore();
    expect(loadSidebarCollapsed(store)).toBe(false);
    saveSidebarCollapsed(true, store);
    expect(loadSidebarCollapsed(store)).toBe(true);
    saveSidebarCollapsed(false, store);
    expect(loadSidebarCollapsed(store)).toBe(false);
  });

  it("remembers the homework column apart from the left sidebar", () => {
    const store = memoryStore();
    expect(loadHomeworkCollapsed(store)).toBe(false);
    saveHomeworkCollapsed(true, store);
    expect(loadHomeworkCollapsed(store)).toBe(true);
    expect(loadSidebarCollapsed(store)).toBe(false);
  });
});

describe("the daily reminder's time on this device", () => {
  it("is off until set, remembered once set, and off again when removed", () => {
    const store = memoryStore();
    expect(loadReminderTime(store)).toBeNull();
    saveReminderTime("20:00", store);
    expect(loadReminderTime(store)).toBe("20:00");
    saveReminderTime(null, store);
    expect(loadReminderTime(store)).toBeNull();
  });

  it("treats a damaged saved time as off", () => {
    const store = memoryStore();
    store.setItem("on-time:reminder-time:v1", "8 o'clock");
    expect(loadReminderTime(store)).toBeNull();
  });
});

describe("the color theme on this device", () => {
  it("is Original until one is picked, and the pick survives a reload", () => {
    const store = memoryStore();
    expect(loadTheme(store)).toBe("original");
    saveTheme("sage", store);
    expect(loadTheme(store)).toBe("sage");
    saveTheme("original", store);
    expect(loadTheme(store)).toBe("original");
  });

  it("shows Original when the saved theme isn't one the app has", () => {
    const store = memoryStore();
    store.setItem("on-time:theme:v1", "neon");
    expect(loadTheme(store)).toBe("original");
  });
});
