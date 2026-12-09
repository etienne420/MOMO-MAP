import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import test from "node:test";
import { createUsersController } from "../controllers/users-controller.js";
import errorHandler from "../handler/error-handler.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.js";
import {
  validateAvatarUpdate,
  validateEquipItem,
  validatePurchaseItem,
  validateSettingsUpdate,
  validateThemeUpdate,
  validateUidParam,
} from "../middleware/validators.js";

const JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

function createFakeUserModel() {
  const users = new Map();

  function createUser(values) {
    const user = {
      _id: values._id,
      username: values.username ?? "user",
      email: values.email ?? "user@cmontmorency.qc.ca",
      password: values.password ?? "hashed-password",
      role: values.role ?? "user",
      tokens: values.tokens ?? 10,
      themeActuel: values.themeActuel ?? null,
      avatarActuel: values.avatarActuel ?? null,
      ownedThemes: [...(values.ownedThemes ?? [])],
      ownedAvatars: [...(values.ownedAvatars ?? [])],
      settings: {
        turnByTurnGuidance: true,
        showSchoolInsights: true,
        reducedMotion: false,
        devMode: false,
        devViewPath: false,
        devViewDoors: false,
        devViewNames: true,
        ...(values.settings ?? {}),
      },
      async save() {
        return this;
      },
    };
    users.set(user._id, user);
    return user;
  }

  // Reproduit la chaîne select().populate().populate() des requêtes Mongoose.
  function makeQuery(value) {
    const query = {
      select(fields) {
        if (fields === "-password") {
          if (Array.isArray(value)) {
            value = value.map((entry) => {
              const copy = { ...entry };
              delete copy.password;
              return copy;
            });
          } else if (value) {
            const copy = { ...value };
            delete copy.password;
            value = copy;
          }
        }
        return query;
      },
      populate() {
        return query;
      },
      then(resolve, reject) {
        return Promise.resolve(value).then(resolve, reject);
      },
      catch(reject) {
        return Promise.resolve(value).catch(reject);
      },
    };
    return query;
  }

  function getOwnedList(user, field) {
    return field === "theme" ? user.ownedThemes : user.ownedAvatars;
  }

  function matchesOwnershipFilter(user, field, filterValue) {
    const list = getOwnedList(user, field);
    if (typeof filterValue === "string") return list.includes(filterValue);
    if (filterValue && typeof filterValue === "object" && "$ne" in filterValue) {
      return !list.includes(filterValue.$ne);
    }
    return true;
  }

  const model = {
    users,
    find() {
      return makeQuery([...users.values()]);
    },
    findById(id) {
      return makeQuery(users.get(String(id)) ?? null);
    },
    async findByIdAndUpdate(id, update) {
      const user = users.get(String(id));
      if (!user) return null;
      if (update?.$inc?.tokens) user.tokens += update.$inc.tokens;
      return user;
    },
    async findOneAndUpdate(filter, update) {
      const user = users.get(String(filter._id));
      if (!user) return null;

      if (!matchesOwnershipFilter(user, "theme", filter.ownedThemes)) return null;
      if (!matchesOwnershipFilter(user, "avatar", filter.ownedAvatars)) return null;
      if (filter.tokens && Number.isFinite(filter.tokens.$gte) && user.tokens < filter.tokens.$gte) {
        return null;
      }

      if (update.$set) Object.assign(user, update.$set);
      if (update.$inc) {
        for (const [key, amount] of Object.entries(update.$inc)) {
          user[key] = (user[key] ?? 0) + amount;
        }
      }
      if (update.$addToSet) {
        for (const [key, value] of Object.entries(update.$addToSet)) {
          if (!user[key].includes(value)) user[key].push(value);
        }
      }
      return user;
    },
  };

  return { model, createUser };
}

function createFakeShopModels() {
  const themeId = new mongoose.Types.ObjectId().toString();
  const avatarId = new mongoose.Types.ObjectId().toString();
  const themes = [{ _id: themeId, nom: "Thème test", prix: 5 }];
  const avatars = [{ _id: avatarId, nom: "Avatar test", prix: 8 }];

  return {
    themeId,
    avatarId,
    themes,
    avatars,
    ThemeModel: {
      find() {
        return { lean: async () => themes };
      },
      async findById(id) {
        return themes.find((item) => item._id === String(id)) ?? null;
      },
    },
    AvatarModel: {
      find() {
        return { lean: async () => avatars };
      },
      async findById(id) {
        return avatars.find((item) => item._id === String(id)) ?? null;
      },
    },
  };
}

function buildApp(controller) {
  const app = express();
  app.use(express.json());

  const auth = authenticateToken({ jwtSecret: JWT_SECRET });

  // Même ordre que routes/users-routes.js : /shop/catalog avant /:uid.
  app.get("/api/users/shop/catalog", auth, controller.getShopCatalog);
  app.get("/api/users", auth, authorizeRoles("admin"), controller.getUsers);
  app.get("/api/users/:uid", auth, validateUidParam, controller.getUserById);
  app.patch("/api/users/:uid/theme", auth, validateThemeUpdate, controller.updateTheme);
  app.patch("/api/users/:uid/avatar", auth, validateAvatarUpdate, controller.updateAvatar);
  app.post("/api/users/:uid/shop/purchase", auth, validatePurchaseItem, controller.purchaseItem);
  app.patch("/api/users/:uid/shop/equip", auth, validateEquipItem, controller.equipItem);
  app.patch("/api/users/:uid/settings", auth, validateSettingsUpdate, controller.updateSettings);
  app.use(errorHandler);

  return app;
}

async function startServer(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

function signToken(user) {
  return jwt.sign(
    { sub: user._id, role: user.role, username: user.username },
    JWT_SECRET,
    { algorithm: "HS256", expiresIn: "1h" },
  );
}

function authHeaders(user) {
  return { Authorization: `Bearer ${signToken(user)}` };
}

function jsonHeaders(user) {
  return { ...authHeaders(user), "Content-Type": "application/json" };
}

test("users routes enforce authentication, ownership and admin list access", async (t) => {
  const { model, createUser } = createFakeUserModel();
  const shop = createFakeShopModels();
  const controller = createUsersController({
    UserModel: model,
    ThemeModel: shop.ThemeModel,
    AvatarModel: shop.AvatarModel,
    jwtSecret: JWT_SECRET,
  });
  const baseUrl = await startServer(t, buildApp(controller));

  const owner = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "alice",
    email: "alice@cmontmorency.qc.ca",
  });
  const otherUser = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "bob",
    email: "bob@cmontmorency.qc.ca",
  });
  createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "admin",
    email: "admin@cmontmorency.qc.ca",
    role: "admin",
  });
  const admin = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "admin2",
    email: "admin2@cmontmorency.qc.ca",
    role: "admin",
  });

  assert.equal((await fetch(`${baseUrl}/api/users/${owner._id}`)).status, 401);

  const forbiddenProfile = await fetch(`${baseUrl}/api/users/${owner._id}`, {
    headers: authHeaders(otherUser),
  });
  assert.equal(forbiddenProfile.status, 403);

  const profile = await fetch(`${baseUrl}/api/users/${owner._id}`, {
    headers: authHeaders(owner),
  });
  assert.equal(profile.status, 200);
  const profileBody = await profile.json();
  assert.equal(profileBody.username, "alice");
  assert.equal(profileBody.email, "alice@cmontmorency.qc.ca");
  assert.equal(profileBody.password, undefined);

  const userList = await fetch(`${baseUrl}/api/users`, {
    headers: authHeaders(owner),
  });
  assert.equal(userList.status, 403);

  const adminList = await fetch(`${baseUrl}/api/users`, {
    headers: authHeaders(admin),
  });
  assert.equal(adminList.status, 200);
  const adminListBody = await adminList.json();
  assert.equal(adminListBody.length, 4);
  assert.ok(adminListBody.every((user) => user.password === undefined));
});

test("settings route updates user preferences and reserves dev flags for admins", async (t) => {
  const { model, createUser } = createFakeUserModel();
  const shop = createFakeShopModels();
  const controller = createUsersController({
    UserModel: model,
    ThemeModel: shop.ThemeModel,
    AvatarModel: shop.AvatarModel,
    jwtSecret: JWT_SECRET,
  });
  const baseUrl = await startServer(t, buildApp(controller));

  const user = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "settings-user",
  });
  const otherUser = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "settings-other",
  });
  const admin = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "settings-admin",
    role: "admin",
  });

  const patchSettings = (target, actor, settings) =>
    fetch(`${baseUrl}/api/users/${target._id}/settings`, {
      method: "PATCH",
      headers: jsonHeaders(actor),
      body: JSON.stringify({ settings }),
    });

  const forbidden = await patchSettings(user, otherUser, {
    turnByTurnGuidance: false,
  });
  assert.equal(forbidden.status, 403);

  const invalid = await fetch(`${baseUrl}/api/users/${user._id}/settings`, {
    method: "PATCH",
    headers: jsonHeaders(user),
    body: JSON.stringify({ settings: { turnByTurnGuidance: "yes" } }),
  });
  assert.equal(invalid.status, 400);

  const updated = await patchSettings(user, user, {
    turnByTurnGuidance: false,
    showSchoolInsights: false,
    reducedMotion: true,
    devMode: true,
  });
  assert.equal(updated.status, 200);
  const updatedBody = await updated.json();
  assert.equal(updatedBody.user.settings.turnByTurnGuidance, false);
  assert.equal(updatedBody.user.settings.showSchoolInsights, false);
  assert.equal(updatedBody.user.settings.reducedMotion, true);
  assert.equal(updatedBody.user.settings.devMode, false);

  const adminUpdated = await patchSettings(admin, admin, {
    devMode: true,
    devViewDoors: true,
  });
  assert.equal(adminUpdated.status, 200);
  const adminBody = await adminUpdated.json();
  assert.equal(adminBody.user.settings.devMode, true);
  assert.equal(adminBody.user.settings.devViewDoors, true);
});

test("theme and avatar routes validate identifiers, ownership and equipment", async (t) => {
  const { model, createUser } = createFakeUserModel();
  const shop = createFakeShopModels();
  const controller = createUsersController({
    UserModel: model,
    ThemeModel: shop.ThemeModel,
    AvatarModel: shop.AvatarModel,
    jwtSecret: JWT_SECRET,
  });
  const baseUrl = await startServer(t, buildApp(controller));

  const ownedThemeId = new mongoose.Types.ObjectId().toString();
  const otherThemeId = new mongoose.Types.ObjectId().toString();
  const ownedAvatarId = new mongoose.Types.ObjectId().toString();

  const user = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "cosmetics-user",
    ownedThemes: [ownedThemeId],
    ownedAvatars: [ownedAvatarId],
  });
  const otherUser = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "cosmetics-other",
    ownedThemes: [otherThemeId],
  });

  const patchTheme = (target, actor, themeActuel) =>
    fetch(`${baseUrl}/api/users/${target._id}/theme`, {
      method: "PATCH",
      headers: jsonHeaders(actor),
      body: JSON.stringify({ themeActuel }),
    });

  const forbiddenTheme = await patchTheme(user, otherUser, ownedThemeId);
  assert.equal(forbiddenTheme.status, 403);

  const invalidTheme = await patchTheme(user, user, "not-an-object-id");
  assert.equal(invalidTheme.status, 400);

  const notOwnedTheme = await patchTheme(user, user, otherThemeId);
  assert.equal(notOwnedTheme.status, 403);

  const equippedTheme = await patchTheme(user, user, ownedThemeId);
  assert.equal(equippedTheme.status, 200);
  assert.equal((await equippedTheme.json()).user.themeActuel, ownedThemeId);

  const patchAvatar = (target, actor, avatarActuel) =>
    fetch(`${baseUrl}/api/users/${target._id}/avatar`, {
      method: "PATCH",
      headers: jsonHeaders(actor),
      body: JSON.stringify({ avatarActuel }),
    });

  const invalidAvatar = await patchAvatar(user, user, "not-an-object-id");
  assert.equal(invalidAvatar.status, 400);

  const equippedAvatar = await patchAvatar(user, user, ownedAvatarId);
  assert.equal(equippedAvatar.status, 200);
  assert.equal((await equippedAvatar.json()).user.avatarActuel, ownedAvatarId);

  const notFound = await patchTheme(
    { _id: new mongoose.Types.ObjectId().toString() },
    user,
    ownedThemeId,
  );
  assert.equal(notFound.status, 403);
});

test("shop routes expose the catalog and enforce purchases and equipment", async (t) => {
  const { model, createUser } = createFakeUserModel();
  const shop = createFakeShopModels();
  const controller = createUsersController({
    UserModel: model,
    ThemeModel: shop.ThemeModel,
    AvatarModel: shop.AvatarModel,
    jwtSecret: JWT_SECRET,
  });
  const baseUrl = await startServer(t, buildApp(controller));

  const buyer = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "buyer",
    tokens: 10,
  });
  const poorUser = createUser({
    _id: new mongoose.Types.ObjectId().toString(),
    username: "poor",
    tokens: 1,
  });

  const catalog = await fetch(`${baseUrl}/api/users/shop/catalog`, {
    headers: authHeaders(buyer),
  });
  assert.equal(catalog.status, 200);
  const catalogBody = await catalog.json();
  assert.deepEqual(catalogBody.themes, shop.themes);
  assert.deepEqual(catalogBody.avatars, shop.avatars);

  const purchase = (actor, body) =>
    fetch(`${baseUrl}/api/users/${actor._id}/shop/purchase`, {
      method: "POST",
      headers: jsonHeaders(actor),
      body: JSON.stringify(body),
    });

  const invalidPurchase = await purchase(buyer, {
    kind: "theme",
    itemId: "invalid",
  });
  assert.equal(invalidPurchase.status, 400);

  const boughtTheme = await purchase(buyer, {
    kind: "theme",
    itemId: shop.themeId,
  });
  assert.equal(boughtTheme.status, 200);
  const boughtThemeBody = await boughtTheme.json();
  assert.equal(boughtThemeBody.user.tokens, 5);
  assert.ok(boughtThemeBody.user.ownedThemes.includes(shop.themeId));

  const duplicatePurchase = await purchase(buyer, {
    kind: "theme",
    itemId: shop.themeId,
  });
  assert.equal(duplicatePurchase.status, 409);

  const insufficientTokens = await purchase(poorUser, {
    kind: "avatar",
    itemId: shop.avatarId,
  });
  assert.equal(insufficientTokens.status, 400);

  const equip = (actor, body) =>
    fetch(`${baseUrl}/api/users/${actor._id}/shop/equip`, {
      method: "PATCH",
      headers: jsonHeaders(actor),
      body: JSON.stringify(body),
    });

  const unequipTheme = await equip(buyer, { kind: "theme", itemId: null });
  assert.equal(unequipTheme.status, 200);
  assert.equal((await unequipTheme.json()).user.themeActuel, null);

  const notOwnedAvatar = await equip(buyer, {
    kind: "avatar",
    itemId: shop.avatarId,
  });
  assert.equal(notOwnedAvatar.status, 403);

  model.users.get(buyer._id).ownedAvatars.push(shop.avatarId);
  const equippedAvatar = await equip(buyer, {
    kind: "avatar",
    itemId: shop.avatarId,
  });
  assert.equal(equippedAvatar.status, 200);
  assert.equal((await equippedAvatar.json()).user.avatarActuel, shop.avatarId);
});
