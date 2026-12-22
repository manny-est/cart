import {factoryResetObserver} from "./factory-preferences.mjs";
const observeFactoryReset=factoryResetObserver(localStorage);
import { renderJoinPanel } from "./join-qr.mjs";
const $ = (id) => document.getElementById(id);
let csrf = "",
  busy = false;
let manual = null,
  manualPending = false,
  manualReceipt = null,
  serverOffset = 0;
let activePane = "game",
  bannerDirty = false,
  inspectorData = null,
  inspectorPending = false,
  inspectorVersion = 0,
  activitySignature = "";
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
  if(manual.state.mode==='crane'){for(const b of document.querySelectorAll('[data-command]'))b.disabled=true;$('manual-status').textContent='Use the Crane test-drive controls below. Normal cooldown and motion locks apply.';return;}
  const wait = manual.cooldownDisabled
    ? 0
    : Math.max(0, manual.nextAllowedAt - (Date.now() + serverOffset));
  const phase = manual.state.phase;
  for (const button of document.querySelectorAll("[data-command]")) {
    button.disabled =
      manualPending ||
      wait > 0 ||
      ((phase !== "ACTIVE" || manual.state.goose.stage !== "idle") &&
        button.dataset.command !== "stop");
  }
  $("manual-status").textContent =
    `${wait > 0 ? `Next command in ${(wait / 1000).toFixed(1)}s` : phase === "ACTIVE" ? "Ready" : `Game is ${phase.toLowerCase()}`} · steering ${manual.state.cart.steering}°${manual.state.terrain?.kind === "sand" ? " · Sand: reverse escapes faster" : ""} · Admin test driver`;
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
      ...(manual.state.mode === "vs" ? {expectedMatchId:manual.state.expectedMatchId,expectedRoundId:manual.state.expectedRoundId,expectedCartId:manual.state.expectedCartId}:{}),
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
      wipeInspector();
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
    if (observeFactoryReset(d.state.factoryResetId)) { location.reload(); return; }
    renderCompetition(d);
    csrf = d.csrfToken;
    $("last-game-reset").hidden = !d.lastGameReset;
    $("last-game-reset").textContent = d.lastGameReset ? `Last complete reset: ${new Date(d.lastGameReset.acceptedAt).toLocaleString()} by Server admin` : "";
    renderMobile(d.mobile);
    serverOffset = d.state.serverTime - Date.now();
    if (manual && manual.state.runId !== d.state.runId) {
      manualReceipt = null;
      $("manual-feedback").textContent = "";
    }
    const testCart=d.state.mode==='vs'?d.state.carts.find(c=>c.id===$('admin-cart').value):null;
    const manualState=testCart?{...d.state,...testCart,phase:d.state.phase==='RACING'?testCart.phase:d.state.phase,levelInstanceId:d.state.roundId,expectedMatchId:d.state.matchId,expectedRoundId:d.state.roundId,expectedCartId:testCart.id,terrain:testCart.terrain}:d.state;
    manual = { ...d.manualControls, state: manualState };
    $("admin-cooldown-disabled").checked = manual.cooldownDisabled;
    if (!bannerDirty) {
      $("banner-enabled").checked = d.presentation.banner.enabled;
      $("banner-text").value = d.presentation.banner.text;
    }
    $("logo-status").textContent = d.state.presentation.logo.enabled
      ? "Roof logo enabled."
      : "Roof logo disabled.";
    renderManual();
    const goose = manual.state.goose??{stage:"disabled",bandStart:0,bandEnd:0,honks:0,requiredHonks:0,disabledReason:"Crane has no goose/battery"};
    $("goose-status").textContent =
      `${d.state.mode==='vs'?'Rounds':'Levels'} ${goose.bandStart}–${goose.bandEnd} · ${goose.stage !== "idle" ? `Helper ${goose.stage}` : goose.disabledReason ? `Disabled: ${goose.disabledReason}` : goose.used ? "Summon used" : goose.lastRefund && goose.honks===19 ? "Refunded: no pre-drive route" : "Summon available"} · ${goose.honks}/${goose.requiredHonks} actual honks this level${d.state.gooseAchievement ? " · Goose Club earned" : ""}`;
    $("reset-goose").disabled =
      d.state.mode === "vs" || goose.stage !== "idle" || !["ACTIVE", "PAUSED"].includes(d.state.phase);
    if (manualReceipt) {
      const result = d.state.feed.find((row) => row.id === manualReceipt.id);
      if (result) {
        $("manual-feedback").textContent =
          `${commandLabels[manualReceipt.command]}: ${result.status}${["forward", "reverse"].includes(result.command) ? ` · ${Number(result.actualDistance.toFixed(2))} units` : ""}${result.reason ? ` (${result.reason.replaceAll("_", " ")})` : ""}.`;
      }
    }
    $("login").hidden = true;
    $("dashboard").hidden = false;
    $("status").textContent = d.state.mode==='crane'?`Crane · ${d.state.phase} · ${d.state.loaded}/${d.state.target} loaded · ${d.state.lost} lost · ${d.connectedViewers} viewers`:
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
      `GUID tracking: ${d.settings.useUserGuid}\nPlayer cooldown: ${d.settings.userCommandCooldownSeconds} seconds\nGrass speed: ${d.settings.speed} units/second; sand forward ${d.settings.speed * d.settings.terrain.sandForwardMultiplier}, reverse ${d.settings.speed * d.settings.terrain.sandReverseMultiplier}\nMove: ${d.settings.moveDistance.min}–${d.settings.moveDistance.max} units (default ${d.settings.moveDistance.default})\nPending drive capacity: ${d.settings.queueCapacity}\nGenerator: ${d.state.course.generator}\nSeed: ${d.state.seed}`;
    const phase = d.state.phase;
    for (const b of document.querySelectorAll("[data-action]"))
      b.disabled =
        (b.dataset.action === "pause" && phase !== "ACTIVE") ||
        (b.dataset.action === "resume" && phase !== "PAUSED") ||
        (["restart", "skip"].includes(b.dataset.action) &&
          ["FALLING", "SUCCESS", "RECHARGING"].includes(phase));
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
async function action(name, seed, confirmation) {
  if (busy) return;
  busy = true;
  try {
    await api("actions", { action: name, ...(seed ? { seed } : {}), ...(confirmation ? { confirmation } : {}) });
    if (name === "resetGameState") { manualReceipt = null; $("manual-feedback").textContent = ""; wipeInspector(); }
    $("admin-feedback").textContent =
      `${{ stop: "Cart stopped", pause: "Game paused", resume: "Game resumed", restart: "Level restarted", skip: "Advanced to next level", newRun: "New game started", resetGameState: "Factory reset complete; all mobile guests disconnected", resetGoose: "Goose availability reset for this level band" }[name]}.`;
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
  const confirmation = prompt("FACTORY RESET: erase ALL progress, achievements, player/crew records and history, restore shipped game settings and disconnect every mobile guest. This cannot be undone. Type RESET GAME STATE to confirm.");
  if (confirmation === null) return;
  if (confirmation !== "RESET GAME STATE") {
    $("admin-feedback").textContent = "Reset cancelled: type RESET GAME STATE exactly.";
    return;
  }
  action("resetGameState", undefined, confirmation);
};
$("logout").onclick = async () => {
  try {
    await api("logout", {});
    csrf = "";
    wipeInspector();
    selectPane("game");
    $("login").hidden = false;
    $("dashboard").hidden = true;
  } catch (e) {
    $("admin-feedback").textContent = e.message;
  }
};
function wipeInspector() {
  inspectorVersion++;
  inspectorData = null;
  activitySignature = "";
  $("api-redact").checked = true;
  $("api-example").value = "";
  $("api-schema").textContent = "";
  $("api-instance").textContent = "";
  $("api-activity").replaceChildren();
}
function selectPane(name) {
  activePane = name;
  for (const button of document.querySelectorAll("[data-pane]")) {
    const selected = button.dataset.pane === name;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(button.dataset.pane + "-pane").hidden = !selected;
  }
  if (name === "api") refreshInspector();
  else wipeInspector();
}
for (const button of document.querySelectorAll("[data-pane]"))
  button.onclick = () => selectPane(button.dataset.pane);
$("dashboard-tabs").onkeydown = (event) => {
  const buttons = [...document.querySelectorAll("[data-pane]")];
  const index = buttons.indexOf(document.activeElement);
  const next =
    event.key === "ArrowRight"
      ? (index + 1) % buttons.length
      : event.key === "ArrowLeft"
        ? (index + buttons.length - 1) % buttons.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : -1;
  if (next < 0) return;
  event.preventDefault();
  buttons[next].focus();
  selectPane(buttons[next].dataset.pane);
};
$("banner-text").oninput = $("banner-enabled").onchange = () => {
  bannerDirty = true;
};
$("banner-form").onsubmit = async (event) => {
  event.preventDefault();
  try {
    await api("banner", {
      enabled: $("banner-enabled").checked,
      text: $("banner-text").value,
    });
    bannerDirty = false;
    $("banner-feedback").textContent = "Banner saved for all viewers.";
    await refresh();
  } catch (error) {
    $("banner-feedback").textContent = error.message;
  }
};
function renderExample() {
  const example = inspectorData?.examples.find(
    (r) => r.command === $("api-command").value,
  );
  $("api-example").value = example?.curl ?? "";
}
async function refreshInspector() {
  if (activePane !== "api" || $("dashboard").hidden || inspectorPending) return;
  inspectorPending = true;
  const version = inspectorVersion,
    revealToken = !$("api-redact").checked;
  try {
    const data = await api("api-inspector", { revealToken });
    if (version !== inspectorVersion || activePane !== "api") return;
    if (
      inspectorData?.redacted === data.redacted &&
      inspectorData.baseUrl === data.baseUrl &&
      inspectorData.mode === data.mode &&
      inspectorData.settingsRevision === data.settingsRevision
    )
      data.examples = inspectorData.examples;
    inspectorData = data;
    $("api-instance").textContent =
      `${data.baseUrl} · GUID tracking: ${data.useUserGuid} · Player cooldown: ${data.cooldownSeconds}s`;
    if (!$("api-command").options.length)
      for (const example of data.examples) {
        const option = document.createElement("option");
        option.value = option.textContent = example.command;
        $("api-command").append(option);
      }
    $("api-enrollment").textContent=data.enrollment?`VS: POST ${data.enrollment.path} with the controller token and ${JSON.stringify(data.enrollment.body)}. ${data.enrollment.instruction}`:'Co-op: no integration enrollment or match guards required.';
    renderExample();
    $("api-schema").textContent = JSON.stringify(data.openapi, null, 2);
    const signature = `${data.redacted}:${data.activity.map((r) => r.id).join(",")}`;
    if (signature !== activitySignature) {
      activitySignature = signature;
      const expanded = new Set(
        [...$("api-activity").querySelectorAll("details[open]")].map(
          (node) => node.dataset.id,
        ),
      );
      const scrollTop = $("api-activity").scrollTop;
      $("api-activity").replaceChildren();
      for (const row of data.activity) {
        const details = document.createElement("details"),
          summary = document.createElement("summary"),
          pre = document.createElement("pre");
        details.dataset.id = String(row.id);
        details.open =
          expanded.has(String(row.id)) ||
          (!expanded.size && row === data.activity[0]);
        summary.textContent = `${new Date(row.at).toLocaleTimeString()} · ${row.method} ${row.path} → ${row.status} · ${row.durationMs}ms`;
        if (row.status >= 400) summary.className = "api-error";
        pre.textContent = `${row.method} ${row.path} HTTP/1.1\n${Object.entries(
          row.headers,
        )
          .map(([k, v]) => `${k}: ${v}`)
          .join(
            "\n",
          )}\n\n${row.body}${row.truncated ? "\n[body truncated at 8 KiB]" : ""}`;
        details.append(summary, pre);
        $("api-activity").append(details);
      }
      $("api-activity").scrollTop = scrollTop;
    }
    $("api-feedback").textContent = data.activity.length
      ? `${data.activity.length} recent requests. ${data.redacted ? "Tokens redacted." : "Controller token visible."}`
      : "No API activity yet. Send a command from an integration or Test drive.";
  } catch (error) {
    wipeInspector();
    $("api-feedback").textContent = error.message;
  } finally {
    inspectorPending = false;
  }
}
$("api-command").onchange = renderExample;
$("api-redact").onchange = () => {
  // Clear visible secrets immediately, including while a previous request is pending.
  const redacted = $("api-redact").checked;
  wipeInspector();
  $("api-redact").checked = redacted;
  refreshInspector();
};
$("refresh-api").onclick = refreshInspector;
async function copyText(text, area, feedback = $("api-feedback")) {
  try {
    if (!text) return;
    if (navigator.clipboard?.writeText)
      await navigator.clipboard.writeText(text);
    else {
      const field = area ?? document.createElement("textarea");
      if (!area) {
        field.value = text;
        document.body.append(field);
      }
      field.focus();
      field.select();
      if (!document.execCommand("copy")) throw Error();
      if (!area) field.remove();
    }
    feedback.textContent =
      feedback.id === "api-feedback"
        ? "Copied. Keep revealed tokens private."
        : "Join URL copied.";
  } catch {
    feedback.textContent = "Select the text and copy it using your browser.";
  }
}
$("copy-example").onclick = () =>
  copyText($("api-example").value, $("api-example"));
$("copy-schema").onclick = () => copyText($("api-schema").textContent);
addEventListener("pagehide", wipeInspector);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) wipeInspector();
});
setInterval(() => {
  if (!document.hidden) refreshInspector();
}, 2000);

let mobileBusy = false;
function renderMobile(info) {
  if (!mobileBusy) $("mobile-enabled").checked = info.enabled;
  if (!mobileBusy) $("mobile-join-mode").value = info.joinMode;
  renderJoinPanel($("admin-join-preview"), info);
  // Show address warnings even when participation is disabled, before enabling it.
  $("admin-join-preview").hidden = false;
  $("mobile-capacity").textContent =
    `${info.count} / ${info.capacity} registered mobile players · sessions last ${info.sessionHours} hours`;
  $("mobile-players").replaceChildren();
  if (!info.players.length) {
    const tr = document.createElement("tr"),
      td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No mobile players have joined.";
    tr.append(td);
    $("mobile-players").append(tr);
  }
  for (const p of info.players) {
    const tr = document.createElement("tr");
    for (const value of [
      p.name,
      new Date(p.joinedAt).toLocaleString(),
      p.acceptedCount,
      new Date(p.lastSeen).toLocaleTimeString(),
      p.retryAfterMs > 0 ? `${(p.retryAfterMs / 1000).toFixed(1)}s` : "Ready",
    ]) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(td);
    }
    const td = document.createElement("td"),
      kick = document.createElement("button");
    kick.type = "button";
    kick.textContent = "Kick";
    kick.setAttribute("aria-label", `Kick ${p.name}`);
    kick.onclick = async () => {
      try {
        await api("mobile/kick", { id: p.id });
        $("mobile-feedback").textContent = "Guest session ended.";
        await refresh();
      } catch (e) {
        $("mobile-feedback").textContent = e.message;
      }
    };
    td.append(kick);
    tr.append(td);
    $("mobile-players").append(tr);
  }
}
$("mobile-enabled").onchange = async () => {
  if (mobileBusy) return;
  mobileBusy = true;
  $("mobile-enabled").disabled = true;
  try {
    await api("mobile", { enabled: $("mobile-enabled").checked });
    $("mobile-feedback").textContent = $("mobile-enabled").checked
      ? "Joining enabled."
      : "Joining disabled; guest sessions revoked.";
  } catch (e) {
    $("mobile-feedback").textContent = e.message;
  } finally {
    mobileBusy = false;
    $("mobile-enabled").disabled = false;
    await refresh();
  }
};


refresh();
setInterval(refresh, 1000);

$("admin-cooldown-disabled").onchange = async () => {
  const input = $("admin-cooldown-disabled");
  input.disabled = true;
  try {
    await api("cooldown", { disabled: input.checked });
    await refresh();
  } catch (e) {
    $("manual-feedback").textContent = e.message;
    await refresh();
  } finally {
    input.disabled = false;
  }
};

$("reset-goose").onclick = () => action("resetGoose");

let competitionState=null;
function renderCompetition(d){
  competitionState=d.state;
  const vs=d.state.mode==='vs',crane=d.state.mode==='crane';
  $('crane-admin').hidden=!crane;
  for(const m of ['coop','vs','crane'])$('mode-available-'+m).checked=d.settings.modePolicy.available.includes(m);$('mode-host-allowed').checked=d.settings.modePolicy.allowHostSelection;
  if(crane){$('crane-admin-status').textContent=`${d.state.phase} · ${d.state.loaded}/${d.state.target} loaded · ${d.state.lost} lost · ${Math.ceil(d.state.remainingMs/1000)} seconds · ${d.state.crane.holding?'Holding cargo':'Empty'}`;
    if(!document.activeElement?.closest('#crane-policy-form'))for(const k of ['horizontal','hoist','yaw']){ $('crane-admin-'+k).value=d.settings.cranePolicy[k];$('crane-admin-'+k+'Locked').checked=d.settings.cranePolicy[k+'Locked']}
    const select=$('crane-admin-host'),old=select.value;select.replaceChildren();for(const m of d.state.membership.roster.filter(m=>m.connected&&m.mobile)){const o=document.createElement('option');o.value=m.id;o.textContent=m.name;select.append(o)}select.value=old;
  }
  $('admin-vs-controls').hidden=!vs;
  $('competition-status').textContent=vs?`${d.state.phase} · Round ${d.state.round} · Red ${d.state.scores.red} / Blue ${d.state.scores.blue} · Host ${d.state.competition.hostName??'vacant'}`:crane?'Crane · shared ship loading':'Cooperative game selected';
  if(!document.activeElement?.closest('#competition-admin')){
    const p=d.state.serverControlPolicy;
    $('admin-mode').value=d.state.mode;
    $('policy-distance').value=p.moveDistance;$('policy-angle').value=p.steering;
    $('policy-move-lock').checked=p.moveLocked;$('policy-steer-lock').checked=p.steeringLocked;$('policy-goose-lock').checked=p.gooseLockedOff??false;
  }
  if(vs){
    const teams=$('admin-team-target'),oldTeam=teams.value;teams.replaceChildren();
    for(const m of d.state.membership.roster){const o=document.createElement('option');o.value=m.id;o.textContent=`${m.name} · ${m.teamId}`;teams.append(o)}
    if(oldTeam)teams.value=oldTeam;
    const select=$('admin-host-target'),value=select.value;select.replaceChildren();
    for(const m of d.state.membership.roster.filter(m=>m.connected&&m.mobile)){
      const o=document.createElement('option');o.value=m.id;o.textContent=m.name;select.append(o);
    }select.value=value;
  }
}
async function policyRequest(path,body){try{await api(path,body);$('policy-feedback').textContent='Updated.';await refresh()}catch(e){$('policy-feedback').textContent=e.message}}
$('save-mode').onclick=()=>policyRequest('mode',{mode:$('admin-mode').value});
$('policy-form').onsubmit=e=>{e.preventDefault();policyRequest('control-policy',{moveDistance:Number($('policy-distance').value),steering:Number($('policy-angle').value),moveLocked:$('policy-move-lock').checked,steeringLocked:$('policy-steer-lock').checked,gooseLockedOff:$('policy-goose-lock').checked})};
$('admin-transfer').onclick=()=>policyRequest('competition',{action:'transfer',targetId:$('admin-host-target').value});
$('admin-cart').onchange=()=>refresh();
for(const b of document.querySelectorAll('[data-match-action]'))b.onclick=()=>{if(b.dataset.matchAction==='endMatch'&&!confirm('Abort this match?'))return;policyRequest('competition',{action:b.dataset.matchAction})};

for(const b of document.querySelectorAll('[data-admin-team]'))b.onclick=()=>policyRequest('competition',{action:'team',targetId:$('admin-team-target').value,teamId:b.dataset.adminTeam});

$('crane-policy-form').onsubmit=e=>{e.preventDefault();const p={};for(const k of ['horizontal','hoist','yaw']){p[k]=Number($('crane-admin-'+k).value);p[k+'Locked']=$('crane-admin-'+k+'Locked').checked}policyRequest('crane-policy',p)};
$('crane-admin-setup').onsubmit=e=>{e.preventDefault();policyRequest('crane',{action:'configure',rules:{target:Number($('crane-admin-target').value),minutes:Number($('crane-admin-minutes').value)}})};
for(const b of document.querySelectorAll('[data-crane-admin]'))b.onclick=()=>policyRequest('crane',{action:b.dataset.craneAdmin});
for(const b of document.querySelectorAll('[data-crane-drive]'))b.onclick=async()=>{const s=competitionState;try{await api('commands',{requestId:`crane-admin-${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`,expectedMode:'crane',expectedModeEpoch:s.modeEpoch,expectedRoundId:s.roundId,expectedAttemptId:s.attemptId,payload:{...manual.identity,command:b.dataset.craneDrive}});await refresh()}catch(e){$('policy-feedback').textContent=e.message}};
$('crane-admin-transfer').onclick=()=>policyRequest('crane',{action:'transfer',targetId:$('crane-admin-host').value});
$('mode-policy-form').onsubmit=e=>{e.preventDefault();policyRequest('mode-policy',{available:['coop','vs','crane'].filter(m=>$('mode-available-'+m).checked),allowHostSelection:$('mode-host-allowed').checked})};

$("mobile-join-mode").onchange = async () => {
  if (mobileBusy) return;
  mobileBusy = true;
  $("mobile-join-mode").disabled = true;
  try {
    await api("mobile", { joinMode: $("mobile-join-mode").value });
    $("mobile-feedback").textContent = "Join presentation saved.";
  } catch (e) { $("mobile-feedback").textContent = e.message; }
  finally {
    mobileBusy = false;
    $("mobile-join-mode").disabled = false;
    await refresh();
  }
};
