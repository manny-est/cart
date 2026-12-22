import { Transform } from "node:stream";
import { randomUUID } from "node:crypto";

const hidden = "[REDACTED]";
const sensitive =
  /authorization|cookie|password|secret|token|api[-_]?key|csrf/i;
export const shellQuote = (s) =>
  "'" + String(s).replaceAll("'", "'\"'\"'") + "'";

// A small volatile diagnostic buffer, never a disk/server log or credential archive.
export class ApiInspector {
  constructor(config) {
    this.config = config;
    this.guestSecrets = () => [];
    this.entries = [];
    this.sequence = 0;
    this.generation = 0;
  }
  reset() { this.entries = []; this.sequence = 0; this.generation++; }
  redact(value) {
    let text = String(value);
    let guestSecrets;
    const maskGuest = (value) =>
      value.replace(/[a-f0-9]{64}/g, (candidate) => {
        guestSecrets ??= new Set(this.guestSecrets());
        return guestSecrets.has(candidate) ? hidden : candidate;
      });
    // Decode JSON escapes before checking secret fields/values; ordinary bodies keep
    // their original whitespace. Only bodies needing redaction are reserialized.
    if (/^\s*[\[{]/.test(text)) {
      let changed = false;
      try {
        const parsed = JSON.parse(text, (key, item) => {
          if (sensitive.test(key)) {
            changed = true;
            return hidden;
          }
          if (typeof item !== "string") return item;
          let clean = item;
          for (const secret of [
            this.config.apiToken,
            this.config.adminPassword,
          ])
            clean = clean.replaceAll(secret, hidden);
          clean = maskGuest(clean);
          changed ||= clean !== item;
          return clean;
        });
        if (changed) text = JSON.stringify(parsed);
      } catch {
        /* Malformed/truncated JSON is handled by the masking below. */
      }
    }
    for (const secret of [this.config.apiToken, this.config.adminPassword]) {
      for (const form of new Set([
        secret,
        JSON.stringify(secret).slice(1, -1),
        encodeURIComponent(secret),
      ]))
        if (form) text = text.replaceAll(form, hidden);
    }
    return maskGuest(text).replace(
      /("(?:password|api[_-]?token|token|secret|authorization|cookie|csrfToken)"\s*:\s*)(?:"(?:\\.|[^"\\])*(?:"|$)|[^,}\]\r\n]*)/gi,
      '$1"[REDACTED]"',
    );
  }
  start(req, validToken) {
    if (
      !req.url.startsWith("/api/v1/") ||
      req.url.startsWith("/api/v1/mobile/") ||
      (req.url.startsWith("/api/v1/admin/") &&
        req.url.split("?")[0] !== "/api/v1/admin/commands")
    )
      return;
    const url = new URL(req.url, "http://backend.invalid");
    for (const key of [...url.searchParams.keys()])
      if (sensitive.test(key)) url.searchParams.set(key, hidden);
    req.apiActivity = {
      generation: this.generation,
      started: performance.now(),
      at: Date.now(),
      method: req.method,
      path: this.redact(url.pathname + url.search),
      headers: Object.fromEntries(
        Object.entries(req.headers)
          .slice(0, 32)
          .map(([key, value]) => [
            key,
            sensitive.test(key)
              ? hidden
              : this.redact(String(value)).slice(0, 1024),
          ]),
      ),
      validToken,
      chunks: [],
      size: 0,
      truncated: false,
    };
  }
  capture(req, payload) {
    if (!req.apiActivity) return payload;
    const record = req.apiActivity;
    const tap = new Transform({
      transform(chunk, encoding, done) {
        const data = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk, encoding);
        const remaining = Math.max(0, 8192 - record.size);
        if (remaining) record.chunks.push(data.subarray(0, remaining));
        record.size += data.length;
        record.truncated ||= data.length > remaining;
        this.receivedEncodedLength += data.length;
        done(null, chunk);
      },
    });
    tap.receivedEncodedLength = 0;
    payload.on("error", (error) => tap.destroy(error));
    return payload.pipe(tap);
  }
  complete(req, status) {
    const r = req.apiActivity;
    if (!r || r.generation !== this.generation) return;
    this.entries.push({
      id: ++this.sequence,
      at: r.at,
      method: r.method,
      path: r.path,
      headers: r.headers,
      validToken: r.validToken,
      body: r.truncated
        ? "[Body omitted: exceeds 8 KiB]"
        : this.redact(Buffer.concat(r.chunks).toString("utf8")),
      truncated: r.truncated,
      status,
      durationMs: Math.round(performance.now() - r.started),
    });
    if (this.entries.length > 100) this.entries.shift();
  }
  recent(reveal) {
    this.entries = this.entries.filter((r) => r.at >= Date.now() - 15 * 60000);
    return this.entries
      .slice()
      .reverse()
      .map(({ validToken, ...r }) => ({
        ...r,
        headers: {
          ...r.headers,
          ...(validToken && reveal
            ? { authorization: `Bearer ${this.config.apiToken}` }
            : {}),
        },
      }));
  }
}

export function instanceExamples(base, config, reveal, controls = null, context = null) {
  const token = reveal ? config.apiToken : hidden;
  const crane=context?.expectedMode==='crane';
  const entries=crane?[
    ...['moveLeft','moveRight','moveTowardShip','moveTowardDock'].map(c=>[c,{distance:controls.craneRules.horizontal}]),
    ...['raise','lower'].map(c=>[c,{distance:controls.craneRules.hoist}]),
    ...['rotateLeft','rotateRight'].map(c=>[c,{angleDeg:controls.craneRules.yaw}]),
    ...['grab','release','stop','honk','lights'].map(c=>[c,{}])
  ]:[
    ["forward", { distance: controls?.moveDistance.default ?? 5 }],
    ["reverse", { distance: controls?.moveDistance.default ?? 5 }],
    ["steerLeft", { angleDeg: controls?.steering.default ?? 10 }],
    ["steerRight", { angleDeg: controls?.steering.default ?? 10 }],
    ["steerCenter", {}],
    ["stop", {}],
    ["honk", { durationMs: 300 }],
    ["lights", { enabled: true }],
  ];return entries.map(([command, parameters]) => {
    const body = {
      requestId: `example-${randomUUID()}`,
      ...(context ?? {}),
      payload: {
        command,
        user: "Example player",
        ...(config.useUserGuid
          ? { userGuid: "7f41180a-72a7-46ec-bc47-804c0cc0f142" }
          : {}),
        ...parameters,
      },
    };
    return {
      command,
      body,
      curl: [
        `curl -X POST ${shellQuote(base + "/api/v1/commands")}`,
        `  -H ${shellQuote("Authorization: Bearer " + token)}`,
        "  -H 'Content-Type: application/json'",
        `  --data ${shellQuote(JSON.stringify(body))}`,
      ].join(" \\\n"),
    };
  });
}
