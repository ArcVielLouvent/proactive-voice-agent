import { describe, it, expect } from "vitest";
import { buildApp as build } from "../src/api/app.js";
import { createServices } from "../src/services.js";

const buildApp = () => build(createServices({}));

describe("api", () => {
  it("GET /health", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
    await app.close();
  });
  it("GET /capacity mengembalikan cincin yang dihitung kode", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/capacity?capacity=100&load=95" });
    expect(res.json()).toEqual({ ring: "red" });
    const bad = await app.inject({ method: "GET", url: "/capacity?capacity=x&load=1" });
    expect(bad.statusCode).toBe(400);
    await app.close();
  });
});
