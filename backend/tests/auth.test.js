import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import test from "node:test";
import { createUsersController } from "../controllers/users-controller.js";

const JWT_SECRET = "test-secret-with-more-than-thirty-two-characters";

function createUserModel() {
  const users = [];

  return {
    async findOne({ $or }) {
      return (
        users.find((user) =>
          $or.some((condition) => {
            const [key, expected] = Object.entries(condition)[0] ?? [];
            if (expected instanceof RegExp) {
              return expected.test(user[key] ?? "");
            }
            return user[key] === expected;
          }),
        ) ?? null
      );
    },
    async create(values) {
      if (
        users.some(
          (user) => user.username === values.username || user.email === values.email,
        )
      ) {
        const error = new Error("Duplicate key");
        error.code = 11000;
        throw error;
      }

      const user = {
        _id: `user-${users.length + 1}`,
        username: values.username,
        email: values.email,
        password: values.password,
        role: values.role ?? "user",
        tokens: values.tokens ?? 1,
        themeActuel: null,
        avatarActuel: null,
        ownedThemes: [],
        ownedAvatars: [],
        settings: {},
      };
      users.push(user);
      return user;
    },
    async findByIdAndUpdate(id, update) {
      const user = users.find((entry) => entry._id === id);
      if (!user) return null;
      if (update?.$inc?.tokens) user.tokens += update.$inc.tokens;
      return user;
    },
  };
}

test("auth endpoints match the frontend request and JWT contract", async (t) => {
  const userModel = createUserModel();
  const controller = createUsersController({
    UserModel: userModel,
    jwtSecret: JWT_SECRET,
  });

  const app = express();
  app.use(express.json());
  app.post("/auth/register", controller.register);
  app.post("/auth/login", controller.login);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

  const baseUrl = `http://127.0.0.1:${server.address().port}/auth`;
  const post = (path, body) =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const registration = await post("/register", {
    username: "MapUser",
    email: "MapUser@cmontmorency.qc.ca",
    password: "map-password",
    role: "admin",
  });
  assert.equal(registration.status, 201);

  const registrationResult = await registration.json();
  assert.equal(typeof registrationResult.token, "string");
  assert.equal(registrationResult.accessToken, registrationResult.token);
  assert.equal(typeof registrationResult.user, "object");
  const registrationClaims = jwt.verify(registrationResult.token, JWT_SECRET);
  assert.equal(registrationClaims.role, "user");
  assert.equal(registrationClaims.sub, "user-1");
  assert.ok(registrationClaims.exp > registrationClaims.iat);
  assert.equal(registrationResult.user.role, "user");
  assert.notEqual(registrationResult.user.password, "map-password");
  assert.equal(registrationResult.user.username, "mapuser");

  const duplicateRegistration = await post("/register", {
    username: "mapuser",
    email: "another@cmontmorency.qc.ca",
    password: "map-password",
  });
  assert.equal(duplicateRegistration.status, 409);

  const invalidRegistration = await post("/register", {
    username: "OtherUser",
    email: "other@example.com",
    password: "map-password",
  });
  assert.equal(invalidRegistration.status, 400);

  const usernameLogin = await post("/login", {
    username: "MAPUSER",
    password: "map-password",
  });
  assert.equal(usernameLogin.status, 200);
  const usernameLoginResult = await usernameLogin.json();
  assert.equal(typeof usernameLoginResult.token, "string");
  const loginClaims = jwt.verify(usernameLoginResult.token, JWT_SECRET);
  assert.equal(loginClaims.sub, "user-1");
  assert.equal(loginClaims.role, "user");
  assert.ok(loginClaims.exp > loginClaims.iat);

  const emailLogin = await post("/login", {
    username: "mapuser@cmontmorency.qc.ca",
    password: "map-password",
  });
  assert.equal(emailLogin.status, 200);
  assert.equal(typeof (await emailLogin.json()).token, "string");

  const invalidLogin = await post("/login", {
    username: "mapuser",
    password: "wrong-password",
  });
  assert.equal(invalidLogin.status, 401);
  assert.deepEqual(await invalidLogin.json(), {
    message: "Identifiants invalides.",
  });

  // Promouvoir l'utilisateur en admin et vérifier que le jeton reflète le rôle.
  const registeredUser = (await userModel.findOne({ $or: [{ username: /^mapuser$/i }] }));
  registeredUser.role = "admin";
  const adminLogin = await post("/login", {
    username: "mapuser",
    password: "map-password",
  });
  assert.equal(adminLogin.status, 200);
  const adminClaims = jwt.verify(
    (await adminLogin.json()).token,
    JWT_SECRET,
  );
  assert.equal(adminClaims.role, "admin");
});
