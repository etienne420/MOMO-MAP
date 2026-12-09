#!/usr/bin/env node
// seed-shop.mjs
// Remplit la boutique : 9 thèmes (20 jetons) et 14 avatars SVG (5 jetons).
//
// Usage :
//   cd backend
//   node scripts/seed-shop.mjs
//
// Les images sont des data-URI SVG : aucun service externe (Cloudinary) n'est requis.
// Le script est idempotent : il met à jour l'élément existant (même « nom ») au lieu de le dupliquer.

import "dotenv/config";
import mongoose from "mongoose";
import Theme from "../models/theme.js";
import Avatar from "../models/avatar.js";

const THEME_PRICE = 20;
const AVATAR_PRICE = 5;

function svgDataUri(svg) {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// Aperçu de la palette d'un thème (mini plan stylisé).
function themeThumb({ ground, blocks, roads, outline, green, primary }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="288" viewBox="0 0 512 288">
<rect width="512" height="288" fill="${ground}"/>
<rect x="32" y="32" width="196" height="96" rx="12" fill="${blocks}"/>
<rect x="252" y="32" width="228" height="96" rx="12" fill="${blocks}"/>
<rect x="32" y="168" width="132" height="88" rx="12" fill="${green}"/>
<rect x="188" y="168" width="292" height="88" rx="12" fill="${blocks}"/>
<path d="M0 146 H512" stroke="${roads}" stroke-width="14"/>
<path d="M0 146 H512" stroke="${outline}" stroke-width="2" opacity="0.6"/>
<rect x="392" y="112" width="72" height="72" rx="18" fill="${primary}"/>
</svg>`;
  return svgDataUri(svg);
}

// Mascotte « Momo » en portrait stylisé (tête, buste, écouteurs/antenne et reflets).
function avatarSvg({ bg, body, accent }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
<defs>
  <radialGradient id="g" cx="50%" cy="35%" r="65%">
    <stop offset="0%" stop-color="#ffffff" stop-opacity="0.65"/>
    <stop offset="100%" stop-color="${bg}" stop-opacity="1"/>
  </radialGradient>
</defs>
<rect width="256" height="256" rx="52" fill="${bg}"/>
<rect width="256" height="256" rx="52" fill="url(#g)"/>
<circle cx="128" cy="128" r="110" fill="${accent}" opacity="0.14"/>
<path d="M52 246 c8-52 38-76 76-76 s68 24 76 76z" fill="${body}"/>
<path d="M98 172 l30 22 l30-22" fill="none" stroke="${accent}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
<rect x="48" y="92" width="18" height="44" rx="9" fill="${accent}"/>
<rect x="190" y="92" width="18" height="44" rx="9" fill="${accent}"/>
<circle cx="128" cy="24" r="9" fill="${accent}"/>
<rect x="124" y="26" width="8" height="22" rx="4" fill="${accent}"/>
<circle cx="128" cy="112" r="64" fill="${body}"/>
<ellipse cx="106" cy="74" rx="22" ry="9" fill="#ffffff" opacity="0.18" transform="rotate(-18 106 74)"/>
<circle cx="104" cy="108" r="11" fill="#0f172a"/>
<circle cx="152" cy="108" r="11" fill="#0f172a"/>
<circle cx="100.5" cy="103.5" r="3.8" fill="#ffffff"/>
<circle cx="148.5" cy="103.5" r="3.8" fill="#ffffff"/>
<path d="M102 134 q26 22 52 0" fill="none" stroke="#0f172a" stroke-width="8" stroke-linecap="round"/>
<circle cx="80" cy="134" r="10" fill="${accent}" opacity="0.55"/>
<circle cx="176" cy="134" r="10" fill="${accent}" opacity="0.55"/>
</svg>`;
  return svgDataUri(svg);
}

const THEME_SPECS = [
  {
    nom: "Blanc (défaut)",
    mode: "light",
    colors: {
      ground: "#ffffff",
      blocks: "#d9d9d9",
      roads: "#b9b9be",
      outline: "#646464",
      green: "#358838",
      primary: "#1e6b37",
    },
  },
  {
    nom: "Océan",
    mode: "light",
    colors: {
      ground: "#ffffff",
      blocks: "#dce7f3",
      roads: "#b6c9dc",
      outline: "#5b7a99",
      green: "#358838",
      primary: "#2563eb",
    },
  },
  {
    nom: "Forêt",
    mode: "light",
    colors: {
      ground: "#f4faf4",
      blocks: "#d7e6d5",
      roads: "#b9ccb7",
      outline: "#5d7a5d",
      green: "#3f9142",
      primary: "#166534",
    },
  },
  {
    nom: "Sépia",
    mode: "light",
    colors: {
      ground: "#fdfaf3",
      blocks: "#e9dfd0",
      roads: "#d3c4ab",
      outline: "#8a7a5f",
      green: "#6b8e23",
      primary: "#b45309",
    },
  },
  {
    nom: "Lavande",
    mode: "light",
    colors: {
      ground: "#faf9ff",
      blocks: "#e5e0f4",
      roads: "#c9c0e2",
      outline: "#7c74a8",
      green: "#4d7c0f",
      primary: "#7c3aed",
    },
  },
  {
    nom: "Darklight",
    mode: "dark",
    colors: {
      ground: "#1f2430",
      blocks: "#2b3242",
      roads: "#3a4356",
      outline: "#5a6478",
      green: "#3f9142",
      primary: "#6ea8fe",
    },
  },
  {
    nom: "Minuit",
    mode: "dark",
    colors: {
      ground: "#101827",
      blocks: "#1d2a3e",
      roads: "#30425c",
      outline: "#5b7392",
      green: "#3f8f5a",
      primary: "#7cb8ff",
    },
  },
  {
    nom: "Forêt nocturne",
    mode: "dark",
    colors: {
      ground: "#0f1a14",
      blocks: "#1b2c22",
      roads: "#2d4638",
      outline: "#5a7a66",
      green: "#4f9d5d",
      primary: "#7bd88f",
    },
  },
  {
    nom: "Améthyste",
    mode: "dark",
    colors: {
      ground: "#191326",
      blocks: "#29203b",
      roads: "#3f3357",
      outline: "#6f5e8f",
      green: "#4f8f5a",
      primary: "#c9a7ff",
    },
  },
];

const AVATAR_SPECS = [
  { nom: "Momo Classique", colors: { bg: "#e8f5ec", body: "#1e6b37", accent: "#16a34a" } },
  { nom: "Momo Océan", colors: { bg: "#e6f0ff", body: "#2563eb", accent: "#60a5fa" } },
  { nom: "Momo Lavande", colors: { bg: "#f0eaff", body: "#7c3aed", accent: "#a78bfa" } },
  { nom: "Momo Sépia", colors: { bg: "#fbf3e6", body: "#b45309", accent: "#f59e0b" } },
  { nom: "Momo Rose", colors: { bg: "#fee9f1", body: "#db2777", accent: "#fb7185" } },
  { nom: "Momo Menthe", colors: { bg: "#e0f7f4", body: "#0d9488", accent: "#2dd4bf" } },
  { nom: "Momo Ardoise", colors: { bg: "#eef1f5", body: "#334155", accent: "#64748b" } },
  { nom: "Momo Citron", colors: { bg: "#fdfbe3", body: "#ca8a04", accent: "#facc15" } },
  { nom: "Momo Corail", colors: { bg: "#ffece6", body: "#ea580c", accent: "#fb923c" } },
  { nom: "Momo Indigo", colors: { bg: "#e8eaff", body: "#4338ca", accent: "#818cf8" } },
  { nom: "Momo Cerise", colors: { bg: "#ffe5e8", body: "#dc2626", accent: "#f87171" } },
  { nom: "Momo Ciel", colors: { bg: "#e0f2fe", body: "#0284c7", accent: "#38bdf8" } },
  { nom: "Momo Olive", colors: { bg: "#f0f5dc", body: "#65a30d", accent: "#a3e635" } },
  { nom: "Momo Prune", colors: { bg: "#f5e6f0", body: "#9333ea", accent: "#c084fc" } },
];

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error(
      "MONGODB_URI manquant. Ajoutez-le dans backend/.env ou passez-le en variable d'environnement.",
    );
    process.exit(1);
  }

  await mongoose.connect(uri);

  for (const spec of THEME_SPECS) {
    const { colors } = spec;
    await Theme.updateOne(
      { nom: spec.nom },
      {
        $set: {
          nom: spec.nom,
          prix: THEME_PRICE,
          image: themeThumb(colors),
          backgroundColor: colors.ground,
          gridColor: colors.blocks,
          crosshairColor: colors.roads,
          subgridColor: colors.outline,
          greenColor: colors.green,
          primaryColor: colors.primary,
          mode: spec.mode,
          animate: false,
        },
      },
      { upsert: true },
    );
  }

  for (const spec of AVATAR_SPECS) {
    await Avatar.updateOne(
      { nom: spec.nom },
      {
        $set: {
          nom: spec.nom,
          prix: AVATAR_PRICE,
          image: avatarSvg(spec.colors),
        },
      },
      { upsert: true },
    );
  }

  console.log(
    `Boutique initialisée : ${THEME_SPECS.length} thèmes et ${AVATAR_SPECS.length} avatars.`,
  );

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
