import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import test, { mock } from "node:test";
import Avatar from "../models/avatar.js";
import Theme from "../models/theme.js";
import avatarsRoutes from "../routes/avatars-routes.js";
import themesRoutes from "../routes/themes-routes.js";
import errorHandler from "../handler/error-handler.js";

test("themes and avatars routes expose catalogs and validate empty creation payloads", async (t) => {
  const themeFind = mock.method(Theme, "find", () => ({
    sort: async () => [{ _id: "theme-1", nom: "Sombre", prix: 5 }],
  }));
  const avatarFind = mock.method(Avatar, "find", () => ({
    sort: async () => [{ _id: "avatar-1", nom: "Renard", prix: 3 }],
  }));

  t.after(() => {
    themeFind.mock.restore();
    avatarFind.mock.restore();
  });

  const app = express();
  app.use(express.json());
  app.use("/api/themes", themesRoutes);
  app.use("/api/avatars", avatarsRoutes);
  app.use(errorHandler);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const themes = await fetch(`${baseUrl}/api/themes`);
  assert.equal(themes.status, 200);
  assert.deepEqual(await themes.json(), [
    { _id: "theme-1", nom: "Sombre", prix: 5 },
  ]);

  const avatars = await fetch(`${baseUrl}/api/avatars`);
  assert.equal(avatars.status, 200);
  assert.deepEqual(await avatars.json(), [
    { _id: "avatar-1", nom: "Renard", prix: 3 },
  ]);

  const emptyTheme = await fetch(`${baseUrl}/api/themes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(emptyTheme.status, 400);
  assert.equal((await emptyTheme.json()).message, "Le nom du thème est requis");

  const emptyAvatar = await fetch(`${baseUrl}/api/avatars`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  assert.equal(emptyAvatar.status, 400);
  assert.equal((await emptyAvatar.json()).message, "Le nom de l'avatar est requis");
});
