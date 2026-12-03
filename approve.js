// スマホ承認ページの中身（試作）。webauthn.py の challenge_for と同じ計算をする。
// 表示する内容と署名する内容は、同じ # 以降のデータから作る＝見たものにだけ署名する。
"use strict";

const PREFIX = "ai-video-studio-approval/webauthn/v1\n";

function canonical(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("plan に小数は使えない");
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  // Python の sort_keys は UTF-16 ではなくコードポイント順。キーは ASCII に限る
  const keys = Object.keys(v).sort();
  for (const k of keys) if (!/^[\x20-\x7e]+$/.test(k)) throw new Error("plan のキーは ASCII のみ");
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}

function b64u(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64u(s) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(t);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function challengeFor(plan, nonce) {
  const data = new TextEncoder().encode(PREFIX + canonical(plan) + "\n" + nonce);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

function readFragment(hash) {
  const raw = new TextDecoder().decode(unb64u(hash.replace(/^#/, "")));
  return JSON.parse(raw);
}

if (typeof module !== "undefined") module.exports = { canonical, b64u, unb64u, challengeFor, readFragment, PREFIX };
