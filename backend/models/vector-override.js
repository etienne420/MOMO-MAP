import mongoose from "mongoose";

const vectorOverrideSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    kind: {
      type: String,
      required: true,
      enum: ["room", "pin"],
    },
    vectorId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    label: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    color: {
      type: String,
      trim: true,
      match: /^#[0-9a-fA-F]{6}$/,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

const VectorOverride = mongoose.model(
  "VectorOverride",
  vectorOverrideSchema,
  "vector_overrides",
);

export default VectorOverride;
