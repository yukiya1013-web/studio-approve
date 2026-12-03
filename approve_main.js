// 承認ページの画面処理（試作）。ネットワーク通信はしない（CSP connect-src 'none'）。
// 結果（署名）は「Drive に保存」でファイルにして、iPhone の共有シートから Google Drive の受け取りフォルダへ置く。
// 結果のファイルは改ざん・盗み見されても問題ない: 署名は 1 回限りの nonce とこの内容にだけ有効。
"use strict";

const $ = (id) => document.getElementById(id);
let result = null;

function status(text, cls) {
  $("status").textContent = text;
  $("status").className = cls || "";
}

function row(label, value) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  $("items").append(dt, dd);
}

function render(d) {
  const p = d.plan;
  $("raw").textContent = canonical(p) + "\nnonce: " + d.nonce + "\n期限: " + d.exp;
  if (d.kind === "register") {
    $("kind").className = "reg";
    $("kind").textContent = "登録用のページです（最初の 1 回だけ）。承認ではありません。登録済みなら閉じてください。";
    $("title").textContent = "このiPhoneを承認用に登録";
    $("sub").textContent = "登録名: " + p.label;
    $("go").textContent = "Face ID で登録";
    return;
  }
  $("kind").className = "app";
  $("kind").textContent = "承認用のページです";
  if (p.kind === "work_grant") {
    $("title").textContent = "作品の予算承認";
    $("sub").textContent = p.work;
    $("amount").textContent = "上限 " + p.max_jpy + " 円";
    row("この範囲なら承認なしで制作", Object.entries(p.scope).map(([k, v]) => k + ": " + v.join(", ")).join(" / "));
    row("使用済み（承認時点）", p.spent_jpy + " 円");
    row("用途", p.purpose);
    row("予算の有効期限", p.expires_at);
    row("超えるとき", "制作は止まり、もう一度この画面で承認が必要です");
    row("このページの期限", d.exp);
    $("go").textContent = "Face ID で " + p.max_jpy + " 円まで承認";
    return;
  }
  $("title").textContent = "有料処理の承認";
  $("sub").textContent = p.production || "";
  $("amount").textContent = "上限 " + p.max_jpy + " 円";
  if (p.providers) row("使うサービス", p.providers.join(", "));
  if (p.models) row("モデル", p.models.join(", "));
  for (const it of p.items || []) {
    row("内容", Object.entries(it).map(([k, v]) => k + ": " + v).join(" / "));
  }
  row("期限", d.exp);
}

async function run(d) {
  const challenge = await challengeFor(d.plan, d.nonce);
  let cred;
  if (d.kind === "register") {
    cred = await navigator.credentials.create({ publicKey: {
      rp: { id: d.rp, name: "AI Video Studio 承認" },
      user: { id: new TextEncoder().encode("approver"), name: "approver", displayName: d.plan.label },
      challenge, pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none", timeout: 120000 } });
    result = { nonce: d.nonce, response: {
      clientDataJSON: b64u(cred.response.clientDataJSON), attestationObject: b64u(cred.response.attestationObject) } };
  } else {
    const pk = { rpId: d.rp, challenge, userVerification: "required", timeout: 120000 };
    // 登録済みの鍵だけを候補にする（上書きされた古いパスキーを選ばせない）
    if (Array.isArray(d.cred) && d.cred.length) pk.allowCredentials = d.cred.map((id) => ({ type: "public-key", id: unb64u(id) }));
    cred = await navigator.credentials.get({ publicKey: pk });
    result = { nonce: d.nonce, response: {
      credentialId: b64u(cred.rawId), clientDataJSON: b64u(cred.response.clientDataJSON),
      authenticatorData: b64u(cred.response.authenticatorData), signature: b64u(cred.response.signature) } };
  }
  status((d.kind === "register" ? "登録の署名ができました。" : "承認の署名ができました。") +
    "下のボタン →「ドライブ」を選んで「アップロード」。保存場所はどこでも制作PCが見つけます（inbox 推奨）。", "ok");
  $("go").hidden = true;
  $("save").hidden = false;
  $("copy").hidden = false;
}

function main() {
  let d;
  try {
    d = readFragment(location.hash);
    if (!d || !d.plan || !d.nonce || !d.rp) throw new Error("形式が違う");
    if (d.rp !== location.hostname) throw new Error("このページのドメインと承認先が違う");
    if (new Date(d.exp) < new Date()) throw new Error("期限切れ（制作PC側で新しく申請してください）");
    render(d);
  } catch (e) {
    $("title").textContent = "承認内容を読めません";
    status(String(e.message || e), "bad");
    return;
  }
  $("go").hidden = false;
  $("go").onclick = () => run(d).catch((e) => status("承認されていません: " + (e.message || e), "bad"));
  $("save").onclick = async () => {
    if (!result) {  // 署名していない（ページの再表示などで結果が空）なら保存しない
      status("まだ Face ID で署名していません。上のボタンから承認してください。", "bad");
      $("go").hidden = false;
      $("save").hidden = true;
      $("copy").hidden = true;
      return;
    }
    const blob = new Blob([JSON.stringify(result)], { type: "application/json" });
    const file = new File([blob], "approval-" + d.nonce + ".json", { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      // 題名を付けると Google Drive がファイルではなく題名の文字だけを保存する（2026-12-05 実機）。ファイルだけ渡す
      try {
        await navigator.share({ files: [file] });   // 共有シート → Google Drive
        status("共有しました。Drive の画面で「アップロード」まで押したか確認してください。", "ok");
      } catch (e) {
        status("保存されていません（" + (e.message || e) + "）。もう一度「結果を Google Drive に保存」を押してください。", "bad");
      }
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
    }
  };
  $("copy").onclick = async () => {
    await navigator.clipboard.writeText(JSON.stringify(result));
    status("コピーしました。", "ok");
  };
}

main();
