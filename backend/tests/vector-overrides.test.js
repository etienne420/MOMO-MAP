import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import test from "node:test";
import { authenticateToken, authorizeRoles } from "../middleware/auth.js";
import {
  validateVectorOverrideBulk,
  validateVectorOverrideParams,
  validateVectorOverrideUpdate,
} from "../middleware/validators.js";
import { createVectorOverridesController } from "../controllers/vector-overrides-controller.js";

const JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

function createFakeModel() {
  const store = new Map();
  return {
    store,
    find() {
      return {
        async lean() {
          return Array.from(store.values());
        },
      };
    },
    async findOneAndUpdate({ key }, updateOps) {
      const existing = store.get(key) || {};
      const next = { ...existing, ...(updateOps.$set || {}) };
      if (updateOps.$unset) {
        for (const field of Object.keys(updateOps.$unset)) {
          delete next[field];
        }
      }
      store.set(key, next);
      return next;
    },
    async findOneAndDelete({ key }) {
      const existing = store.get(key) || null;
      store.delete(key);
      return existing;
    },
  };
}

test("map vector overrides require admin on write, persist to DB model, and are readable", async (t) => {
  const fakeModel = createFakeModel();
  const controller = createVectorOverridesController({
    VectorOverrideModel: fakeModel,
  });

  const app = express();
  app.use(express.json());
  app.get("/api/map-overrides", controller.getVectorOverrides);
  app.put(
    "/api/map-overrides/bulk",
    authenticateToken({ jwtSecret: JWT_SECRET }),
    authorizeRoles("admin"),
    validateVectorOverrideBulk,
    controller.bulkUpsertVectorOverrides,
  );
  app.delete(
    "/api/map-overrides/bulk",
    authenticateToken({ jwtSecret: JWT_SECRET }),
    authorizeRoles("admin"),
    validateVectorOverrideBulk,
    controller.bulkDeleteVectorOverrides,
  );
  app.put(
    "/api/map-overrides/:kind/:vectorId",
    authenticateToken({ jwtSecret: JWT_SECRET }),
    authorizeRoles("admin"),
    validateVectorOverrideUpdate,
    controller.upsertVectorOverride,
  );
  app.delete(
    "/api/map-overrides/:kind/:vectorId",
    authenticateToken({ jwtSecret: JWT_SECRET }),
    authorizeRoles("admin"),
    validateVectorOverrideParams,
    controller.deleteVectorOverride,
  );

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

  const baseUrl = `http://127.0.0.1:${server.address().port}/api/map-overrides`;
  const signToken = (role) =>
    jwt.sign({ sub: "user-1", role }, JWT_SECRET, {
      algorithm: "HS256",
      expiresIn: "1h",
    });

  const userToken = signToken("user");
  const adminToken = signToken("admin");

  // Unauthenticated & non-admin writes are rejected
  const unauthPut = await fetch(`${baseUrl}/room/A-3133`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label: "Info Lab", color: "#1e6b37" }),
  });
  assert.equal(unauthPut.status, 401);

  const userPut = await fetch(`${baseUrl}/room/A-3133`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({ label: "Info Lab", color: "#1e6b37" }),
  });
  assert.equal(userPut.status, 403);

  // Admin updates room name & color
  const adminPut = await fetch(`${baseUrl}/room/A-3133`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ label: "Labo Info", color: "#1e6b37" }),
  });
  assert.equal(adminPut.status, 200);
  const putBody = await adminPut.json();
  assert.deepEqual(putBody.override, {
    label: "Labo Info",
    color: "#1e6b37",
  });

  // Invalid color rejected by validator
  const badColor = await fetch(`${baseUrl}/room/A-3133`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ label: "Labo Info", color: "not-hex" }),
  });
  assert.equal(badColor.status, 400);

  // Public GET returns persisted overrides
  const getRes = await fetch(baseUrl);
  assert.equal(getRes.status, 200);
  const overrides = await getRes.json();
  assert.deepEqual(overrides, {
    roomOverrides: {
      "A-3133": { label: "Labo Info", color: "#1e6b37" },
    },
    pinOverrides: {},
  });

  // Non-admin cannot delete; admin can reset
  const userDel = await fetch(`${baseUrl}/room/A-3133`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(userDel.status, 403);

  const adminDel = await fetch(`${baseUrl}/room/A-3133`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminDel.status, 200);

  const afterDel = await (await fetch(baseUrl)).json();
  assert.deepEqual(afterDel, { roomOverrides: {}, pinOverrides: {} });

  // Admin bulk color update across multiple rooms preserves individual labels
  const bulkPut = await fetch(`${baseUrl}/bulk`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      items: [
        { kind: "room", vectorId: "A-3133", color: "#2563eb" },
        { kind: "room", vectorId: "B-3300", label: "Atelier", color: "#2563eb" },
      ],
    }),
  });
  assert.equal(bulkPut.status, 200);
  const afterBulk = await (await fetch(baseUrl)).json();
  assert.deepEqual(afterBulk.roomOverrides, {
    "A-3133": { color: "#2563eb" },
    "B-3300": { label: "Atelier", color: "#2563eb" },
  });

  const bulkDel = await fetch(`${baseUrl}/bulk`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      items: [
        { kind: "room", vectorId: "A-3133" },
        { kind: "room", vectorId: "B-3300" },
      ],
    }),
  });
  assert.equal(bulkDel.status, 200);
  assert.deepEqual((await (await fetch(baseUrl)).json()).roomOverrides, {});
});
