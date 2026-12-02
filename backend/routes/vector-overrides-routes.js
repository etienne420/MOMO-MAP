import express from "express";
import {
  getVectorOverrides,
  upsertVectorOverride,
  deleteVectorOverride,
  bulkUpsertVectorOverrides,
  bulkDeleteVectorOverrides,
} from "../controllers/vector-overrides-controller.js";
import { authenticateToken, authorizeRoles } from "../middleware/auth.js";
import {
  validateVectorOverrideBulk,
  validateVectorOverrideParams,
  validateVectorOverrideUpdate,
} from "../middleware/validators.js";

const router = express.Router();

// Lecture publique pour afficher les noms/couleurs enregistrés à tous les utilisateurs
router.get("/", getVectorOverrides);

// Mises à jour groupées et individuelles réservées aux administrateurs (mode Dev)
router.put(
  "/bulk",
  authenticateToken(),
  authorizeRoles("admin"),
  validateVectorOverrideBulk,
  bulkUpsertVectorOverrides,
);

router.delete(
  "/bulk",
  authenticateToken(),
  authorizeRoles("admin"),
  validateVectorOverrideBulk,
  bulkDeleteVectorOverrides,
);

router.put(
  "/:kind/:vectorId",
  authenticateToken(),
  authorizeRoles("admin"),
  validateVectorOverrideUpdate,
  upsertVectorOverride,
);

router.delete(
  "/:kind/:vectorId",
  authenticateToken(),
  authorizeRoles("admin"),
  validateVectorOverrideParams,
  deleteVectorOverride,
);

export default router;
