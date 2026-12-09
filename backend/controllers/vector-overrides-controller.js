import VectorOverride from "../models/vector-override.js";

function sanitizePatch(body = {}) {
  const patch = {};
  if (typeof body.label === "string") {
    const trimmed = body.label.trim();
    if (trimmed) patch.label = trimmed;
  }
  if (typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())) {
    patch.color = body.color.trim();
  }
  return patch;
}

export function createVectorOverridesController({
  VectorOverrideModel = VectorOverride,
} = {}) {
  // GET /api/map-overrides
  async function getVectorOverrides(req, res, next) {
    try {
      const docs = await VectorOverrideModel.find().lean();
      const roomOverrides = {};
      const pinOverrides = {};

      for (const doc of docs) {
        if (!doc?.vectorId || (doc.kind !== "room" && doc.kind !== "pin")) {
          continue;
        }
        const entry = {};
        if (typeof doc.label === "string" && doc.label.trim()) {
          entry.label = doc.label.trim();
        }
        if (typeof doc.color === "string" && /^#[0-9a-fA-F]{6}$/.test(doc.color)) {
          entry.color = doc.color;
        }
        if (Object.keys(entry).length === 0) continue;

        if (doc.kind === "pin") {
          pinOverrides[doc.vectorId] = entry;
        } else {
          roomOverrides[doc.vectorId] = entry;
        }
      }

      return res.status(200).json({ roomOverrides, pinOverrides });
    } catch (err) {
      return next(err);
    }
  }

  // PUT /api/map-overrides/:kind/:vectorId
  async function upsertVectorOverride(req, res, next) {
    try {
      const kind = req.params.kind;
      const vectorId = decodeURIComponent(req.params.vectorId).trim();
      const key = `${kind}:${vectorId}`;
      const patch = sanitizePatch(req.body);

      if (!patch.label && !patch.color) {
        await VectorOverrideModel.findOneAndDelete({ key });
        return res.status(200).json({
          kind,
          vectorId,
          override: null,
        });
      }

      const updateOps = {
        $set: {
          key,
          kind,
          vectorId,
          ...patch,
          updatedBy: req.auth?.userId || null,
        },
      };

      // Retire d'anciens champs s'ils sont explicitement effacés
      const unsetFields = {};
      if (!patch.label && req.body.label !== undefined) unsetFields.label = 1;
      if (!patch.color && req.body.color !== undefined) unsetFields.color = 1;
      if (Object.keys(unsetFields).length > 0) {
        updateOps.$unset = unsetFields;
      }

      const doc = await VectorOverrideModel.findOneAndUpdate(
        { key },
        updateOps,
        {
          upsert: true,
          returnDocument: "after",
          runValidators: true,
        },
      );

      const saved = {};
      if (doc?.label) saved.label = doc.label;
      if (doc?.color) saved.color = doc.color;

      return res.status(200).json({
        kind,
        vectorId,
        override: saved,
      });
    } catch (err) {
      return next(err);
    }
  }

  // DELETE /api/map-overrides/:kind/:vectorId
  async function deleteVectorOverride(req, res, next) {
    try {
      const kind = req.params.kind;
      const vectorId = decodeURIComponent(req.params.vectorId).trim();
      const key = `${kind}:${vectorId}`;
      await VectorOverrideModel.findOneAndDelete({ key });
      return res.status(200).json({ kind, vectorId, deleted: true });
    } catch (err) {
      return next(err);
    }
  }

  // PUT /api/map-overrides/bulk
  async function bulkUpsertVectorOverrides(req, res, next) {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      if (items.length === 0) {
        return res.status(200).json({ updatedCount: 0 });
      }

      const ops = [];
      for (const item of items) {
        const kind = item.kind;
        const vectorId = String(item.vectorId || "").trim();
        if (!vectorId || (kind !== "room" && kind !== "pin")) continue;
        const key = `${kind}:${vectorId}`;
        const patch = sanitizePatch(item);
        if (!patch.label && !patch.color) {
          ops.push({ deleteOne: { filter: { key } } });
        } else {
          const update = {
            $set: {
              key,
              kind,
              vectorId,
              ...patch,
              updatedBy: req.auth?.userId || null,
            },
          };
          ops.push({
            updateOne: {
              filter: { key },
              update,
              upsert: true,
            },
          });
        }
      }

      if (ops.length > 0 && typeof VectorOverrideModel.bulkWrite === "function") {
        await VectorOverrideModel.bulkWrite(ops);
      } else {
        for (const op of ops) {
          if (op.deleteOne) {
            await VectorOverrideModel.findOneAndDelete(op.deleteOne.filter);
          } else if (op.updateOne) {
            await VectorOverrideModel.findOneAndUpdate(
              op.updateOne.filter,
              op.updateOne.update,
              { upsert: true, returnDocument: "after", runValidators: true },
            );
          }
        }
      }

      return res.status(200).json({ updatedCount: ops.length });
    } catch (err) {
      return next(err);
    }
  }

  // DELETE /api/map-overrides/bulk
  async function bulkDeleteVectorOverrides(req, res, next) {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const keys = items
        .filter((it) => it?.vectorId && (it.kind === "room" || it.kind === "pin"))
        .map((it) => `${it.kind}:${String(it.vectorId).trim()}`);
      if (keys.length === 0) {
        return res.status(200).json({ deletedCount: 0 });
      }
      if (typeof VectorOverrideModel.deleteMany === "function") {
        await VectorOverrideModel.deleteMany({ key: { $in: keys } });
      } else {
        for (const key of keys) {
          await VectorOverrideModel.findOneAndDelete({ key });
        }
      }
      return res.status(200).json({ deletedCount: keys.length });
    } catch (err) {
      return next(err);
    }
  }

  return {
    getVectorOverrides,
    upsertVectorOverride,
    deleteVectorOverride,
    bulkUpsertVectorOverrides,
    bulkDeleteVectorOverrides,
  };
}

const defaultController = createVectorOverridesController();
export const {
  getVectorOverrides,
  upsertVectorOverride,
  deleteVectorOverride,
  bulkUpsertVectorOverrides,
  bulkDeleteVectorOverrides,
} = defaultController;
