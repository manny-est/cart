const $ = (id) => document.getElementById(id);
let csrf = "",
  busy = false;
let manual = null,
  manualPending = false,
  manualReceipt = null,
  serverOffset = 0;
const commandLabels = {
  forward: "Forward",
  reverse: "Reverse",
  steerLeft: "Steer left",
  steerRight: "Steer right",
  steerCenter: "Center wheels",
  stop: "Stop",
  honk: "Honk",
  lights: "Headlights",
};
function renderManual() {
  if (!manual) return;
  const wait = Math.max(0, manual.nextAllowedAt - (Date.now() + serverOffset));
  const phase = manual.state.phase;
  for (const button of document.querySelectorAll("[data-command]")) {
    button.disabled =
      manualPending ||
      wait > 0 ||
      (phase !== "ACTIVE" && button.dataset.command !== "stop");
  }
  $("manual-status").textContent =
    `${wait > 0 ? `Next command in ${(wait / 1000).toFixed(1)}s` : phase === "ACTIVE" ? "Ready" : `Game is ${phase.toLowerCase()}`} · steering ${manual.state.cart.steering}° · Admin test driver`;
  $("manual-lights").textContent =
    `Headlights: ${manual.state.lights ? "on" : "off"}`;
  $("manual-lights").setAttribute("aria-pressed", String(manual.state.lights));
}
async function drive(command) {
  if (manualPending || !manual) return;
  const parameters = {};
  const field = ["forward", "reverse"].includes(command)
    ? $("move-distance")
    : ["steerLeft", "steerRight"].includes(command)
      ? $("steer-angle")
      : null;
  if (field) {
    if (!field.reportValidity()) return;
    parameters[field.id === "move-distance" ? "distance" : "angleDeg"] = Number(
      field.value,
    );
  }
  manualPending = true;
  renderManual();
  // randomUUID is unavailable on ordinary HTTP LAN origins; getRandomValues works there.
  const requestId = `admin-${Date.now()}-${Array.from(crypto.getRandomValues(new Uint32Array(2))).join("-")}`;
  try {
    const receipt = await api("commands", {
      requestId,
      expectedLevelInstanceId: manual.state.levelInstanceId,
      expectedAttemptId: manual.state.attemptId,
      payload: { ...manual.identity, command, ...parameters },
    });
    manualReceipt = { id: receipt.id, command };
    manual.nextAllowedAt = receipt.nextAllowedAt;
    $("manual-feedback").textContent = `${commandLabels[command]} accepted.`;
    await refresh();
  } catch (error) {
    $("manual-feedback").textContent = error.message;
    if (error.retryAfterMs)
      manual.nextAllowedAt = Date.now() + serverOffset + error.retryAfterMs;
  } finally {
    manualPending = false;
    renderManual();
  }
}
for (const button of document.querySelectorAll("[data-command]"))
  button.onclick = () => drive(button.dataset.command);
$("manual-emergency-stop").onclick = () => action("stop");
setInterval(renderManual, 100);
async function api(path, body) {
  const res = await fetch("/api/v1/admin/" + path, {
    method: body ? "POST" : "GET",
    headers: body
      ? { "Content-Type": "application/json", "X-CSRF-Token": csrf }
      : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      $("login").hidden = false;
      $("dashboard").hidden = true;
    }
    const error = new Error(data.message ?? "Request failed");
    error.retryAfterMs = data.retryAfterMs;
    throw error;
  }
  return data;
}
async function refresh() {
  try {
    const d = await api("state");
    csrf = d.csrfToken;
    serverOffset = d.state.serverTime - Date.now();
    if (manual && manual.state.runId !== d.state.runId) {
      manualReceipt = null;
      $("manual-feedback").textContent = "";
    }
    manual = { ...d.manualControls, state: d.state };
    renderManual();
    if (manualReceipt) {
      const result = d.state.feed.find((row) => row.id === manualReceipt.id);
      if (result) {
        $("manual-feedback").textContent =
          `${commandLabels[manualReceipt.command]}: ${result.status}${["forward", "reverse"].includes(result.command) ? ` · ${Number(result.actualDistance.toFixed(2))} units` : ""}${result.reason ? ` (${result.reason.replaceAll("_", " ")})` : ""}.`;
      }
    }
    $("login").hidden = true;
    $("dashboard").hidden = false;
    $("status").textContent =
      `Level ${d.state.level} · ${d.state.falls} falls · ${d.state.phase} · ${d.connectedViewers} viewers · ${d.state.queueDepth} queued`;
    $("players").replaceChildren();
    for (const p of d.players) {
      const tr = document.createElement("tr");
      for (const text of [
        p.name + (p.guid ? " / " + p.guid : ""),
        p.acceptedCount,
        p.lastCommand,
        new Date(p.lastSeen).toLocaleString(),
        p.retryAfterMs ? `${(p.retryAfterMs / 1000).toFixed(1)}s` : "Ready",
      ]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      $("players").append(tr);
    }
    if (!d.players.length) {
      const tr = document.createElement("tr"),
        td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = "No accepted commands yet.";
      tr.append(td);
      $("players").append(tr);
    }
    $("settings").textContent =
      `GUID tracking: ${d.settings.useUserGuid}\nPlayer cooldown: ${d.settings.userCommandCooldownSeconds} seconds\nSpeed: ${d.settings.speed} units/second\nMove: ${d.settings.moveDistance.min}–${d.settings.moveDistance.max} units (default ${d.settings.moveDistance.default})\nPending drive capacity: ${d.settings.queueCapacity}\nGenerator: ${d.state.course.generator}\nSeed: ${d.state.seed}`;
    const phase = d.state.phase;
    for (const b of document.querySelectorAll("[data-action]"))
      b.disabled =
        (b.dataset.action === "pause" && phase !== "ACTIVE") ||
        (b.dataset.action === "resume" && phase !== "PAUSED") ||
        (["restart", "skip"].includes(b.dataset.action) &&
          ["FALLING", "SUCCESS"].includes(phase));
  } catch (e) {
    if (!$("dashboard").hidden) $("admin-feedback").textContent = e.message;
  }
}
$("login-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("login", { password: $("password").value });
    $("password").value = "";
    $("login-error").textContent = "";
    await refresh();
  } catch (e) {
    $("login-error").textContent = e.message;
  }
};
async function action(name, seed) {
  if (busy) return;
  busy = true;
  try {
    await api("actions", { action: name, ...(seed ? { seed } : {}) });
    $("admin-feedback").textContent =
      `${{ stop: "Cart stopped", pause: "Game paused", resume: "Game resumed", restart: "Level restarted", skip: "Advanced to next level", newRun: "New game started" }[name]}.`;
    await refresh();
  } catch (e) {
    $("admin-feedback").textContent = e.message;
  } finally {
    busy = false;
  }
}
$("actions").onclick = (e) => {
  if (e.target.dataset.action) action(e.target.dataset.action);
};
$("new-game").onclick = () => {
  if (
    confirm(
      "Start a new game? This resets level to 1, falls, headlights, player activity and all player cooldowns.",
    )
  )
    action("newRun", $("seed").value.trim());
};
$("logout").onclick = async () => {
  try {
    await api("logout", {});
    csrf = "";
    $("login").hidden = false;
    $("dashboard").hidden = true;
  } catch (e) {
    $("admin-feedback").textContent = e.message;
  }
};
refresh();
setInterval(refresh, 1000);
