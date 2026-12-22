import {factoryResetObserver} from "./factory-preferences.mjs";
const observeFactoryReset=factoryResetObserver(localStorage);
import { CRANE_LABELS, craneFeedback, craneOutcome } from "./crane-feedback.mjs";
const $ = (id) => document.getElementById(id);
const text = (element, value) => { if (element.textContent !== value) element.textContent = value; };
let csrf = "",
  state = null,
  connected = false,
  pending = false,
  sendingCommand = null,
  acceptedStateTime = 0,
  lastPoll = 0,
  polling = false,
  offset = 0,
  lastUpdate = 0,
  uncertain = null,
  optionsSignature = "",
  localFailure = "",
  failedBaseline = null,
  joinNotice = "",
  joinModeDirty = false,
  joinModeBusy = false;
async function api(path, body) {
  const r = await fetch("/api/v1/mobile/" + path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(6500),
    headers: body
      ? { "Content-Type": "application/json", "X-CSRF-Token": csrf }
      : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(data.message ?? "Request failed."), {
      status: r.status,
      code: data.error,
      retryAfterMs: data.retryAfterMs,
    });
  return data;
}
function setState(next) {
  // A poll begun before an accepted press must not restore the old cooldown/receipt.
  if (next.mode === 'crane' && state?.modeEpoch === next.modeEpoch && state?.attemptId === next.attemptId && next.serverTime < acceptedStateTime) return;
  acceptedStateTime = 0;
  if (
    (state && state.runId !== next.runId) ||
    (localFailure && next.lastRequestId !== failedBaseline)
  )
    localFailure = "";
  if (state && state.runId !== next.runId) { uncertain = null; failedBaseline = null; acceptedStateTime = 0; reactionUntil = 0; }
  const changedMode = state?.mode !== next.mode;
  state = next;
  offset = next.serverTime - Date.now();
  connected = true;
  lastUpdate = performance.now();
  if (uncertain?.requestId === next.lastRequestId) uncertain = null;
  const crane=next.mode==='crane';
  document.body.classList.toggle('crane-controller', crane);
  if (changedMode) $('phone-step-settings').open = !crane;
  $('guest-level-label').textContent = crane ? 'Ship' : 'Level';
  $('guest-distance-label').firstChild.textContent=crane?'Travel step':'Move distance';$('guest-angle-label').firstChild.textContent=crane?'Turn step':'Steering increment';
  $('guest-battery').parentElement.firstChild.textContent=crane?'Time ':'Battery ';
  document.querySelector('.phone-footnote').textContent=crane?'One press, one command. Stop holds the load; swing, gravity and time continue. Pause freezes the scene.':'One press, one command. Steering stays where you leave it. Everyone shares this cart.';
  $('cart-phone-pad').hidden=crane;$('crane-phone-pad').hidden=!crane;$('crane-hoist-option').hidden=!crane;
  if(crane){next.settings.moveDistance={min:1,max:10,default:next.rules.horizontal,locked:next.rules.horizontalLocked,lockSource:next.settings.cranePolicy.horizontalLocked?'server':'host'};next.settings.steering={min:1,max:90,default:next.rules.yaw,locked:next.rules.yawLocked,lockSource:next.settings.cranePolicy.yawLocked?'server':'host'};const hoist=$('guest-hoist');if(!hoist.options.length||hoist.dataset.rule!==JSON.stringify(next.rules)){hoist.replaceChildren();for(const v of [...new Set([next.rules.hoist,1,2,3,4,5])]){const o=document.createElement('option');o.value=v;o.textContent=`${v} units`;hoist.append(o)}hoist.value=next.rules.hoist;hoist.disabled=next.rules.hoistLocked;hoist.dataset.rule=JSON.stringify(next.rules)}}
  const signature = JSON.stringify(next.settings);
  if (signature !== optionsSignature) {
    for (const [id, values, rule, unit] of [
      ["guest-distance", [1,5,10,20], next.settings.moveDistance, "units"],
      ["guest-angle", [5,10,15,30,45,90], next.settings.steering, "degrees"],
    ]) {
      $(id).replaceChildren();
      for (const value of [...new Set([rule.default,...values])].filter(
        (v) => v >= rule.min && v <= rule.max,
      )) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = `${value} ${unit}`;
        $(id).append(option);
      }
      $(id).value = rule.default;
      $(id).disabled = !!rule.locked;
      $(id).title = rule.locked ? `Locked by ${rule.lockSource}` : "Choose command value";
    }
    optionsSignature = signature;
  }
  const lockMessages=[];
  for(const [label,rule,unit] of [[state.mode==='crane'?'Horizontal':'Movement',state.settings.moveDistance,'units'],[state.mode==='crane'?'Rotation':'Steering',state.settings.steering,'degrees']])
    if(rule.locked)lockMessages.push(`${label} fixed at ${rule.default} ${unit} by ${rule.lockSource==='host'?(state.mode==='crane'?'Host round rules':'Host match rules'):'server admin'}.`);
  if(state.competition?.serverGooseLockedOff)lockMessages.push('Server admin locks VS saves off.');
  else if(state.mode==='vs'&&!state.competition?.rules.gooseEnabled)lockMessages.push('VS goose saves are off.');
  if(state.goose?.lastRefund&&!state.goose.used&&state.goose.honks===19)lockMessages.push('Goose rescue refunded: no route before driving.');
  if(state.competition?.pauseAuthority==='admin')lockMessages.push('Only server admin can clear this pause.');
  $('guest-locks').textContent=lockMessages.join(' ');$('guest-locks').hidden=!lockMessages.length;
  $("guest-player").textContent = state.name;
  renderHost();
  $("guest-level").textContent = String(state.level).padStart(2, "0");
  const seconds = state.battery.remainingSeconds;
  $("guest-battery").textContent =
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  $("guest-lights").textContent = `Headlights ${state.lights ? "on" : "off"}`;
  $("guest-steering").textContent =
    `Steering ${state.steering}°${state.terrain?.kind === "sand" ? " · Sand" : ""}`;
  if(state.mode==='crane'){$('guest-lights').textContent=`Work lights ${state.lights?'on':'off'}`;$('guest-steering').textContent=`Yaw ${Math.round(state.crane.yaw*180/Math.PI)%360}°`;const text=$('guest-locks').textContent; if(state.rules.hoistLocked)$('guest-locks').textContent=text+` Hoist fixed at ${state.rules.hoist} units.`;if(state.pauseAuthority==='admin')$('guest-locks').textContent+=' Only server admin can resume this pause.';$('guest-locks').hidden=!$('guest-locks').textContent;}
  $("controller").hidden = false;
  $("join-screen").hidden = true;
  render();
}
function renderOutcome() {
  let message;
  const result = state?.lastCommand;
  const crane = state?.mode === "crane";
  if (pending && sendingCommand)
    message = state.mode === 'crane' ? `${CRANE_LABELS[sendingCommand]} · sending…` : `${sendingCommand}: sending…`;
  else if (uncertain)
    message =
      "Response not received. Check status before retrying this press.";
  else if (localFailure) message = localFailure;
  else if (result)
    message = state.mode === "crane" ? craneOutcome(result) :
      `${result.command}: ${result.status}${result.reason ? " · " + result.reason.replaceAll("_", " ") : ""}${["forward", "reverse"].includes(result.command) ? ` · ${Number(result.actualDistance.toFixed(1))} units` : ""}`;
  else if (!pending && !uncertain)
    message = crane ? "Your actions and results appear here." : "No commands yet.";
  if (message != null) text($("guest-outcome"), message);
}
function render() {
  renderOutcome();
  const live = connected && performance.now() - lastUpdate < 5000;
  if (state)
    $("mobile-connection").textContent = live
      ? (state?.mode==='crane'?"Connected to the shared crane":"Connected to the shared cart")
      : "Disconnected · commands are not queued";
  const wait = Math.max(0, (state?.nextAllowedAt ?? 0) - (Date.now() + offset));
  $("guest-ready").textContent = pending
    ? "Sending…"
    : !live
      ? "Connection lost"
      : wait > 0
        ? `Next move in ${(wait / 1000).toFixed(1)}s`
        : state?.gooseDriving
          ? "The goose has the wheel"
          : state?.phase !== "ACTIVE"
            ? state?.mode === "vs" && ["MATCH_RESULT","ROUND_RESULT"].includes(state.phase)
              ? `${state.phase === "MATCH_RESULT" ? "Match" : "Round"} ${((state.phase === "MATCH_RESULT" ? state.competition.winner : state.competition.result?.winner) ?? "draw").replace(/^(red|blue)$/, "$1 wins")}`
              : `Game ${state?.phase?.toLowerCase() ?? "unavailable"}`
            : state?.mode==='crane'?"Ready to load":"Ready to drive";
  $("guest-cooldown").max = Math.max(1, state?.cooldownMs ?? 1, wait);
  $("guest-cooldown").value = wait;
  for (const b of document.querySelectorAll("[data-guest-command]"))
    b.disabled =
      !state ||
      !live ||
      pending ||
      wait > 0 ||
      ((state.phase !== "ACTIVE" || state.gooseDriving) &&
        b.dataset.guestCommand !== "stop");
  if (state?.mode === 'crane') {
    const feedback = live ? craneFeedback(state) : { kind: 'offline', label: 'Connection lost', hint: 'Reconnect before acting. No offline presses are queued.' };
    const panel = $('crane-phone-pad');
    panel.dataset.state = feedback.kind;
    text($('crane-operation'), feedback.label);
    text($('crane-guidance'), feedback.hint);
    panel.setAttribute('aria-busy', String(pending));
    for (const b of panel.querySelectorAll('[data-guest-command]')) {
      const command = b.dataset.guestCommand;
      b.classList.toggle('is-sending', pending && command === sendingCommand);
      b.setAttribute('aria-busy', String(pending && command === sendingCommand));
      if (command === 'grab' && state.crane.holding || command === 'release' && !state.crane.holding) b.disabled = true;
      const value = b.querySelector('[data-crane-value]');
      if (value) value.textContent = command.startsWith('rotate') ? `${$('guest-angle').value}°` : `${command === 'raise' || command === 'lower' ? $('guest-hoist').value : $('guest-distance').value} units`;
    }
  }
  $("guest-retry").hidden = !uncertain;
  $("guest-retry").disabled = !live || pending;
}
async function bootstrap() {
  try {
    const data = await api("session");
    if (observeFactoryReset(data.factoryResetId ?? data.state?.factoryResetId)) { location.reload(); return; }
    connected = true;
    lastUpdate = performance.now();
    csrf = data.csrfToken ?? "";
    if (data.joined) setState(data.state);
    else {
      state = null;
      uncertain = null;
      $("controller").hidden = true;
      $("join-screen").hidden = false;
      $("guest-join").disabled = !data.enabled;
      $("join-feedback").textContent = data.enabled
        ? joinNotice
        : "Mobile participation is disabled. Ask the operator to enable it.";
      $("mobile-connection").textContent = data.enabled
        ? "Connected · choose your name"
        : "Joining is currently closed";
    }
  } catch {
    connected = false;
    $("guest-join").disabled = true;
    $("mobile-connection").textContent = "Disconnected · waiting for the game";
  }
}
async function poll() {
  if (polling || document.hidden || (pending && !state)) return;
  polling = true;
  lastPoll = performance.now();
  try {
    if (!state) await bootstrap();
    else setState(await api("state"));
  } catch (e) {
    connected = false;
    if (e.status === 401 || e.code === "MOBILE_DISABLED") {
      joinNotice = e.message;
      await bootstrap();
    }
    render();
  } finally {
    polling = false;
  }
}
$("guest-form").onsubmit = async (event) => {
  event.preventDefault();
  if (pending) return;
  pending = true;
  $("guest-join").disabled = true;
  try {
    const data = await api("join", { name: $("guest-name").value });
    csrf = data.csrfToken;
    uncertain = null;
    joinNotice = "";
    joinModeDirty = false;
    joinModeBusy = false;
    localFailure = "";
    setState(data.state);
    $("guest-name").blur();
    window.scrollTo(0, 0);
  } catch (e) {
    joinNotice = e.message;
    $("join-feedback").textContent = joinNotice;
  } finally {
    pending = false;
    $("guest-join").disabled = !connected || !csrf;
    render();
  }
};
function newId() {
  return `phone-${Date.now()}-${Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")}`;
}
async function send(body) {
  if (pending || !connected || !state || document.hidden) return;
  const submittedRunId = state.runId;
  pending = true;
  sendingCommand = body.payload.command;
  localFailure = "";
  $("guest-outcome").textContent = state.mode === "crane" ? `${CRANE_LABELS[sendingCommand]} · sending…` : `${sendingCommand}: sending…`;
  render();
  try {
    const receipt = await api("commands", body);
    if (state?.runId !== submittedRunId) return;
    state.nextAllowedAt = receipt.nextAllowedAt;
    acceptedStateTime = receipt.acceptedAt;
    if (state.mode === "crane") state.lastCommand = {...receipt, command: body.payload.command};
    uncertain = null;
    $("guest-outcome").textContent = state.mode === "crane" ? craneOutcome({...receipt, command: body.payload.command}) : `${body.payload.command}: accepted`;
    await poll();
  } catch (e) {
    if (state?.runId !== submittedRunId) return;
    if (!e.status) {
      uncertain = body;
      connected = false;
      $("guest-outcome").textContent =
        "Response not received. Check status before retrying this press.";
    } else {
      uncertain = null;
      if (e.retryAfterMs && state)
        state.nextAllowedAt = Date.now() + offset + e.retryAfterMs;
      failedBaseline = state?.lastRequestId ?? null;
      localFailure = `${state?.mode === "crane" ? CRANE_LABELS[body.payload.command] : body.payload.command}: failed · ${e.message}`;
      $("guest-outcome").textContent = localFailure;
      if (e.status === 401 || e.code === "MOBILE_DISABLED") await bootstrap();
    }
  } finally {
    pending = false;
    sendingCommand = null;
    render();
  }
}
for (const b of document.querySelectorAll("[data-guest-command]")) {
  b.onkeydown = (e) => {
    if (e.repeat) e.preventDefault();
  };
  b.onclick = () => {
    if (b.disabled) return;
    const command = b.dataset.guestCommand;
    const payload = { command };
    if (["forward", "reverse"].includes(command))
      payload.distance = Number($("guest-distance").value);
    if (["steerLeft", "steerRight"].includes(command))
      payload.angleDeg = Number($("guest-angle").value);
    if(command.startsWith('move'))payload.distance=Number($('guest-distance').value);
    if(['raise','lower'].includes(command))payload.distance=Number($('guest-hoist').value);
    if(command.startsWith('rotate'))payload.angleDeg=Number($('guest-angle').value);
    send({
      expectedMode:state.mode??'coop',expectedModeEpoch:state.mode==='crane'?state.modeEpoch:state.modeEpoch,
      ...(state.mode==='crane'?{expectedRoundId:state.roundId}:{}),
      requestId: newId(),
      expectedLevelInstanceId: state.levelInstanceId,
      expectedAttemptId: state.attemptId,
      ...(state.mode === "vs" ? {expectedMatchId:state.expectedMatchId,expectedRoundId:state.expectedRoundId,expectedCartId:state.expectedCartId,expectedMembershipRevision:state.expectedMembershipRevision}:{}),
      payload,
    });
  };
}
$("guest-retry").onclick = () => {
  if (uncertain) send(uncertain);
};
$("guest-leave").onclick = async () => {
  if (pending) return;
  pending = true;
  try {
    await api("leave", {});
    state = null;
    uncertain = null;
    csrf = "";
    joinNotice = "You left the game. Rejoin when you are ready.";
    await bootstrap();
  } catch (e) {
    $("guest-outcome").textContent = e.message;
  } finally {
    pending = false;
    render();
  }
};
addEventListener("offline", () => {
  connected = false;
  render();
});
addEventListener("online", poll);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) poll();
});
setInterval(() => {
  if (state) render();
}, 100);
setInterval(() => {
  const interval = state?.mode === 'crane' ? (state.crane.moving || state.lastCommand?.status === 'accepted' ? 250 : 500) : 1000;
  if (performance.now() - lastPoll >= interval) poll();
}, 250);
await poll();

let reactionUntil = 0,
  reactionPending = false;
for (const b of document.querySelectorAll("[data-reaction]")) {
  b.onkeydown = (e) => {
    if (e.repeat) e.preventDefault();
  };
  b.onclick = async () => {
    if (!connected || !state || reactionPending || Date.now() < reactionUntil)
      return;
    reactionPending = true;
    try {
      await api("reactions", { reaction: b.dataset.reaction });
      reactionUntil = Date.now() + 2000;
      $("reaction-feedback").textContent = "Reaction sent!";
    } catch (e) {
      $("reaction-feedback").textContent = e.message;
      if (e.retryAfterMs) reactionUntil = Date.now() + e.retryAfterMs;
    } finally {
      reactionPending = false;
    }
  };
}
setInterval(() => {
  for (const b of document.querySelectorAll("[data-reaction]"))
    b.disabled =
      !connected || !state || reactionPending || Date.now() < reactionUntil;
}, 100);

function renderHost() {
  $('host-join-presentation').hidden = !state.isHost;
  if (!state.isHost) joinModeDirty = false;
  if (!joinModeDirty && !joinModeBusy) $('host-join-mode').value = state.joinMode ?? 'qr';
  const vs=state.mode==='vs',crane=state.mode==='crane';document.body.dataset.team=vs?state.teamId:'';
  $('crane-host').hidden=!(crane&&state.isHost);
  $('host-mode-choice').hidden=!(state.isHost&&state.modePolicy?.allowHostSelection);
  if(crane){$('guest-team').textContent=`Crane · shared machine${state.isHost?' · Host':''} · ${state.loaded}/${state.target} loaded · ${state.lost} lost`;$('host-panel').hidden=true;
    if(state.isHost){const frozen=!['LOBBY','SUCCESS','TIMEOUT','ABORTED'].includes(state.phase),r=state.setupRules;
      $('crane-host-status').textContent=`${state.phase} · ${state.membership.roster.length} participants · ${Math.ceil(state.remainingMs/1000)} seconds remaining${state.pauseAuthority==='admin'?' · Server admin pause':''}`;
      for(const k of ['target','minutes','horizontal','hoist','yaw','automatic','horizontalLocked','hoistLocked','yawLocked']){const el=$('crane-host-'+k);if(!document.activeElement?.closest('#crane-host-rules')){if(el.type==='checkbox')el.checked=r[k];else el.value=r[k]}el.disabled=frozen||!!state.settings.cranePolicy[k+'Locked']||k.endsWith('Locked')&&!!state.settings.cranePolicy[k]}
      const result=['SUCCESS','TIMEOUT','ABORTED'].includes(state.phase);
      $('crane-host').classList.toggle('crane-result-ready',result);
      for(const b of document.querySelectorAll('[data-crane-action]')){
        const a=b.dataset.craneAction;
        b.disabled=['start','retry','next','practice'].includes(a)?frozen:a==='resume'?state.phase!=='PAUSED'||state.pauseAuthority==='admin':['pause','endRound'].includes(a)?!['ACTIVE','COUNTDOWN','PAUSED'].includes(state.phase):false;
      }
      const select=$('crane-host-guest'),old=select.value;select.replaceChildren();for(const m of state.membership.roster.filter(m=>m.connected&&m.mobile)){const o=document.createElement('option');o.value=m.id;o.textContent=m.name;select.append(o)}select.value=old;
    }return;
  }
  if(!vs){$('guest-team').textContent='Cart Cooperative · shared cart';$('host-panel').hidden=true;return;}
  document.body.dataset.team=vs?state.teamId:'';
  $('guest-team').textContent=vs?`${state.teamId==='red'?'Red':'Blue'} team${state.isHost?' · Host':''} · ${state.competition.phase}`:'Cooperative · shared cart';
  $('host-panel').hidden=!state.isHost;
  if(!state.isHost)return;
  const m=state.membership, c=state.competition;
  $('host-summary').textContent=`Roster Red ${m.counts?.red??0} / Blue ${m.counts?.blue??0} · Score Red ${c.scores.red} / Blue ${c.scores.blue} · Round ${c.round} · ${c.phase}${!m.counts?.red||!m.counts?.blue?' · Both teams need a participant':''}`;
  const select=$('host-participant'), value=select.value;
  select.replaceChildren();
  for(const member of m.roster){const o=document.createElement('option');o.value=member.id;o.textContent=`${member.name} · ${member.teamId}${member.connected?'':' · away'}`;select.append(o)}
  select.value=value;
  const frozen=!['LOBBY','MATCH_RESULT'].includes(c.phase);
  const teamPhase=c.phase==='PAUSED'?c.pausedPhase:c.phase;
  const setup=c.setupRules??c.rules, serverLocked=state.competition.serverGooseLockedOff;
  if(!document.activeElement?.closest('#host-rules')){
    for(const [id,key] of [['host-rounds','rounds'],['host-minutes','roundMinutes'],['host-distance','moveDistance'],['host-angle','steering']])$(id).value=setup[key];
    for(const [id,key] of [['host-move-lock','moveLocked'],['host-steer-lock','steeringLocked'],['host-goose','gooseEnabled']])$(id).checked=!!setup[key];
  }
  for(const e of $('host-rules').elements)e.disabled=frozen;
  for(const [id,lock,rule] of [['host-distance','host-move-lock',state.settings.moveDistance],['host-angle','host-steer-lock',state.settings.steering]]){
    if(rule.lockSource==='server'){
      $(id).value=rule.default;$(id).disabled=true;$(lock).checked=true;$(lock).disabled=true;
      $(id).title='Locked by server admin';
    }
  }
  if(serverLocked){$('host-goose').checked=false;$('host-goose').disabled=true;$('host-goose').title='Locked off by server admin'}
  for(const b of document.querySelectorAll('[data-host-action]')){
    const a=b.dataset.hostAction;
    b.disabled=(a==='start'&&frozen)||(a==='resume'&&c.phase!=='PAUSED')||(['pause','endRound'].includes(a)&&!['COUNTDOWN','RACING','ROUND_RESULT','PAUSED'].includes(c.phase))||(['shuffle','remove'].includes(a)&&!['LOBBY','ROUND_RESULT','INTERMISSION','MATCH_RESULT'].includes(teamPhase));
  }
  for(const b of document.querySelectorAll('[data-host-team]'))b.disabled=!['LOBBY','ROUND_RESULT','INTERMISSION','MATCH_RESULT'].includes(teamPhase);
}
async function hostAction(action,extra={}) {
  if(!state?.isHost)return;
  if(action==='endMatch'&&!confirm('End this match without awarding a match winner?'))return;
  try{
    await api('host',{action,context:state.membership.context,...extra});
    $('host-feedback').textContent='Updated.';await poll();
  }catch(e){$('host-feedback').textContent=e.message}
}
for(const b of document.querySelectorAll('[data-host-action]'))b.onclick=()=>hostAction(b.dataset.hostAction,{targetId:$('host-participant').value});
for(const b of document.querySelectorAll('[data-host-team]'))b.onclick=()=>hostAction('team',{targetId:$('host-participant').value,teamId:b.dataset.hostTeam});
$('host-rules').onsubmit=e=>{e.preventDefault();hostAction('configure',{rules:{rounds:Number($('host-rounds').value),roundMinutes:Number($('host-minutes').value),moveDistance:Number($('host-distance').value),steering:Number($('host-angle').value),moveLocked:$('host-move-lock').checked,steeringLocked:$('host-steer-lock').checked,gooseEnabled:$('host-goose').checked}})};

async function craneHost(action,extra={}){try{await api('host',{action,context:state.membership.context,...extra});await poll();$('crane-host-feedback').textContent='Updated.'}catch(e){$('crane-host-feedback').textContent=e.message}}
for(const b of document.querySelectorAll('[data-crane-action]'))b.onclick=()=>craneHost(b.dataset.craneAction);
$('crane-host-rules').onsubmit=e=>{e.preventDefault();const rules={};for(const k of ['target','minutes','horizontal','hoist','yaw'])rules[k]=Number($('crane-host-'+k).value);for(const k of ['automatic','horizontalLocked','hoistLocked','yawLocked'])rules[k]=$('crane-host-'+k).checked;craneHost('configure',{rules})};
$('crane-host-transfer').onclick=()=>craneHost('transfer',{targetId:$('crane-host-guest').value});
$('crane-host-remove').onclick=()=>craneHost('remove',{targetId:$('crane-host-guest').value});
$('host-change-mode').onclick=()=>craneHost('mode',{mode:$('host-mode').value});

$('host-join-mode').onchange = () => { joinModeDirty = true; };
$('host-save-join-mode').onclick = async () => {
  const button = $('host-save-join-mode');
  const requestedMode = $('host-join-mode').value;
  joinModeBusy = true;
  button.disabled = true;
  try {
    await api('host', { action: 'joinPresentation', context: state.membership.context, joinMode: requestedMode });
    // A selection made while this save was in flight remains an unsaved draft.
    joinModeDirty = $('host-join-mode').value !== requestedMode;
    $('host-join-feedback').textContent = 'Join presentation saved.';
    await poll();
  } catch (e) { $('host-join-feedback').textContent = e.message; }
  finally { joinModeBusy = false; button.disabled = false; }
};
