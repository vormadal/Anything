import { backHrefFor } from "./navigation";

describe("backHrefFor", () => {
  it.each([
    "/",
    "/lists",
    "/notifications",
    "/admin/invite",
    "/lists/12",
    "/recipes/3",
    "/notes/7",
    "/bills/4",
    "/renovation/2",
    "/households/1",
    "/inventory/boxes/5",
    "/lists/12/",
  ])("shows the burger on %s", (path) => {
    expect(backHrefFor(path)).toBeNull();
  });

  it.each([
    ["/recipes/new", "/recipes"],
    ["/notes/new", "/notes"],
    ["/notes/import", "/notes"],
    ["/food-plans/settings", "/food-plans"],
    ["/notifications/sent", "/notifications"],
    ["/bills/4/edit", "/bills/4"],
    ["/renovation/materials", "/renovation"],
    ["/renovation/2/shopping", "/renovation/2"],
    ["/renovation/2/rooms/9", "/renovation/2"],
    ["/renovation/2/rooms/new", "/renovation/2"],
    ["/households/1/units", "/households/1"],
    ["/households/1/recipes/tags", "/households/1"],
    ["/households/1/lists/templates", "/households/1"],
    ["/households/1/lists/templates/6", "/households/1/lists/templates"],
    ["/admin/recipes/tags", "/admin"],
  ])("shows back on %s, falling back to %s", (path, parent) => {
    expect(backHrefFor(path)).toBe(parent);
  });
});
