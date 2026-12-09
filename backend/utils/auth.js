// utils/auth.js
// Aides partagées liées à l'authentification : vérification de la clé JWT,
// création des jetons d'accès et validation du domaine institutionnel.
// Centralisées ici pour éviter les duplications entre contrôleurs et middlewares.
import jwt from "jsonwebtoken";

export const INSTITUTIONAL_DOMAIN = "cmontmorency.qc.ca";
export const BCRYPT_ROUNDS = 12;

// Vérifie la clé secrète JWT : au moins 32 caractères (recommandation OWASP pour HS256).
export function assertJwtSecret(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    const error = new Error(
      "JWT_SECRET doit être configuré avec au moins 32 caractères.",
    );
    error.code = 500;
    throw error;
  }
}

// Crée un jeton JWT d'accès (signé HS256, expiration 1 h).
export function createAccessToken(user, secret) {
  assertJwtSecret(secret);

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role === "admin" ? "admin" : "user",
      username: user.username,
    },
    secret,
    {
      algorithm: "HS256",
      expiresIn: "1h",
    },
  );
}

// Vérifie si une adresse courriel appartient au domaine institutionnel du Cégep Montmorency.
export function isInstitutionalEmail(email) {
  if (typeof email !== "string") return false;
  const cleanEmail = email.trim().toLowerCase();
  const atIndex = cleanEmail.lastIndexOf("@");
  if (atIndex === -1) return false;

  const domain = cleanEmail.slice(atIndex + 1);
  return (
    domain === INSTITUTIONAL_DOMAIN ||
    domain.endsWith(`.${INSTITUTIONAL_DOMAIN}`)
  );
}
