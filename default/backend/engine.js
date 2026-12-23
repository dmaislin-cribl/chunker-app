var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target2, all) => {
  for (var name in all)
    __defProp(target2, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// backend/engine.ts
var engine_exports = {};
__export(engine_exports, {
  onRequest: () => onRequest,
  resetCallLimit: () => resetCallLimit
});
module.exports = __toCommonJS(engine_exports);

// shared/app/bestEffort.ts
var QUIET_MAX_LABELS = 100;
var MESSAGE_CHARS = 300;
var failures = /* @__PURE__ */ new Map();
function expected(e) {
  if (!e || typeof e !== "object")
    return false;
  const x = e;
  return x.status === 404 || x.name === "AbortError";
}
function text(e) {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : (() => {
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  })();
  return (m ?? String(e)).slice(0, MESSAGE_CHARS);
}
function noteQuiet(label3, e, now = Date.now()) {
  if (expected(e))
    return;
  const f = failures.get(label3);
  if (f) {
    f.count += 1;
    f.lastAt = now;
    f.last = text(e);
    failures.delete(label3);
    failures.set(label3, f);
    return;
  }
  failures.set(label3, { label: label3, count: 1, firstAt: now, lastAt: now, last: text(e) });
  while (failures.size > QUIET_MAX_LABELS)
    failures.delete(failures.keys().next().value);
}
function quiet(label3, fallback) {
  return (e) => {
    noteQuiet(label3, e);
    return fallback;
  };
}
function quietFailures() {
  return [...failures.values()].reverse().map((f) => ({ ...f }));
}

// shared/alerts/flood.ts
var ALERT_FLOOD_DEFAULT = 60;
var ALERT_FLOOD_RANGE = [5, 1e3];
var ALERT_FLOOD_WINDOW_MS = 36e5;
function alertFloodLimit(s) {
  const v = s?.alertFloodLimit;
  const [lo, hi] = ALERT_FLOOD_RANGE;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : ALERT_FLOOD_DEFAULT;
}
function alertGroup(cfg) {
  return cfg.copyId ? `copy_${cfg.copyId}` : cfg.scheduleId ? `schedule_${cfg.scheduleId}` : void 0;
}
function floodText(max2) {
  return `the workspace's alert limit (${max2 ? `${max2} ` : ""}alerts and System Messages from Chunker in any hour, all runs together; Settings > Alert flood guard) was reached`;
}
function floodNotice(max2, at2) {
  return {
    id: `chunker_alertflood_${Math.floor(at2 / ALERT_FLOOD_WINDOW_MS)}`,
    severity: "warn",
    time: at2,
    title: "Chunker is holding back alerts",
    text: `Chunker sent ${max2} alerts and System Messages in the last hour, its limit for the whole workspace, so it holds back the rest until the hour has passed. Each run's log says what it held back; runs carry on. Change the limit in Chunker's Settings > Alert flood guard.`
  };
}
async function passFloodGate(store, post, at2) {
  let max2 = ALERT_FLOOD_DEFAULT;
  try {
    max2 = alertFloodLimit(await store.settings());
  } catch (quietErr) {
    noteQuiet("flood", quietErr);
  }
  let r;
  try {
    r = await store.claimFlood(at2, max2, ALERT_FLOOD_WINDOW_MS);
  } catch (quietErr) {
    noteQuiet("flood", quietErr);
    return false;
  }
  if (!r.ok && r.notice && post)
    await post(floodNotice(max2, at2)).catch(quiet("flood"));
  return r.ok;
}

// shared/text.ts
function errMsg(e) {
  return e instanceof Error ? e.message : String(e);
}
function numText(n4) {
  return n4 === void 0 ? "\u2014" : n4.toLocaleString("en-US");
}
function plural(n4, one, many = `${one}s`) {
  return `${n4.toLocaleString("en-US")} ${n4 === 1 ? one : many}`;
}

// shared/app/billy.ts
function agentRequest(messages, sessionId, turnId) {
  return { messages, sessionId, turnId, stream: false, context: { resources: { availableDatasets: [] }, files: {} }, tools: [] };
}
function xContext(appId) {
  const json2 = JSON.stringify({ uiMode: "search", app: { id: appId } });
  return btoa(json2);
}
function kqlRequest(prompt, datasets, currentKqlQuery, fields = []) {
  return {
    messages: [{ role: "user", content: prompt }],
    datasets: datasets.map((id) => ({ id })),
    fieldDescriptions: Object.fromEntries(fields.slice(0, 200).map((f) => [f, {}])),
    currentKqlQuery
  };
}
function replyText(body) {
  const t = body.trim();
  if (!t)
    return "";
  const pick = (o) => {
    if (!o || typeof o !== "object")
      return typeof o === "string" ? o : void 0;
    const r = o;
    const delta = r.delta;
    const choice = r.choices?.[0];
    const v = r.content ?? r.text ?? r.kql ?? r.query ?? r.translatedQuery ?? delta?.content ?? choice?.message?.content ?? choice?.delta?.content;
    return typeof v === "string" ? v : void 0;
  };
  try {
    const one = pick(JSON.parse(t));
    if (one !== void 0)
      return one;
  } catch {
  }
  let last = "";
  let deltas = "";
  let parsed = false;
  for (const raw of t.split("\n")) {
    const line2 = raw.replace(/^data:\s*/, "").trim();
    if (!line2 || line2 === "[DONE]")
      continue;
    let o;
    try {
      o = JSON.parse(line2);
    } catch {
      continue;
    }
    parsed = true;
    const role = o?.role;
    if (role === "tool" || o?.tool_calls)
      continue;
    const v = pick(o);
    if (!v)
      continue;
    if (role === "assistant")
      last = v;
    else if (role === void 0)
      deltas += v;
  }
  return last || deltas || (parsed ? "" : t);
}
function cleanKql(text2) {
  let k = text2.trim();
  const fence = /```(?:kql|kusto)?\s*\n?([\s\S]*?)```/i.exec(k);
  if (fence)
    k = fence[1].trim();
  return k.replace(/^cribl\s*\|\s*/i, "").trim();
}

// shared/api/core.ts
var SAMPLE_EVENTS = 200;
var SAMPLE_SECONDS = 20;
function jobLine(i) {
  const t = i.tasks;
  const parts = [`state ${i.state}`];
  if (t)
    parts.push(`tasks ${t.finished ?? 0} finished, ${t.inFlight ?? 0} running, ${t.failed ?? 0} failed of ${t.count ?? 0}`);
  if (i.discovered !== void 0)
    parts.push(`${numText(i.discovered)} files found`);
  if (i.bytes !== void 0)
    parts.push(`${numText(i.bytes)} bytes read`);
  if (i.events !== void 0)
    parts.push(`${numText(i.events)} events`);
  if (i.filtered)
    parts.push(`${numText(i.filtered)} of ${numText(i.read ?? i.filtered)} read dropped by the time range`);
  if (i.reason)
    parts.push(`reason: ${i.reason}`);
  return parts.join(", ");
}
function maskSecrets(v) {
  if (Array.isArray(v))
    return v.map(maskSecrets);
  if (!v || typeof v !== "object")
    return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /secret|password|token|apikey|accesskey|externalid|credential/i.test(k) && x !== void 0 && x !== "" ? "(hidden)" : maskSecrets(x)]));
}
var ApiError = class extends Error {
  constructor(status, message, retryAfterMs2) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    if (retryAfterMs2 !== void 0)
      this.retryAfterMs = retryAfterMs2;
  }
};
var SEARCH_GROUP = "default_search";
function isTerminalJobStatus(s) {
  return s === "completed" || s === "failed" || s === "canceled";
}
function toEngine(e) {
  return {
    id: String(e.id),
    tierSize: typeof e.tierSize === "string" ? e.tierSize : void 0,
    status: typeof e.status === "string" ? e.status.toLowerCase() : void 0,
    description: typeof e.description === "string" ? e.description : void 0,
    deleting: typeof e.deletionStartedAt === "number" && e.deletionStartedAt > 0
  };
}
var DATASET_VIEW_TYPE = "dataset_view";
var LAKEHOUSE_TYPES = /^(cribl_search|cribl_local)$/i;
var MIGRATABLE_TYPES = /^(cribl_lake|s3|aws_s3|s3_.*|cribl_lake_.*)$/i;
var CallBudget = class {
  constructor(limit, opts2 = {}) {
    this.used = 0;
    this.limit = limit;
    this.hard = !!opts2.hard;
  }
  get remaining() {
    return this.limit - this.used;
  }
  take() {
    if (this.hard && this.used >= this.limit) {
      throw new ApiError(429, `This request used its ${this.limit} Cribl API calls. Try again in a minute; the app shares its call limit with the run engine.`);
    }
    this.used++;
  }
};
async function toError(res) {
  const text2 = await res.text().catch(quiet("api/core", ""));
  let message = text2;
  try {
    const body = JSON.parse(text2);
    if (body?.message)
      message = body.message;
    else if (typeof body?.error === "string")
      message = body.error;
    const details = body?.details ?? body?.errors;
    if (details)
      message = `${message ? `${message} ` : ""}${JSON.stringify(details).slice(0, 400)}`;
  } catch {
  }
  throw new ApiError(res.status, `${message.trim() || "No details returned"} (HTTP ${res.status})`, retryAfterMs(res.headers?.get?.("retry-after") ?? null));
}
function retryAfterMs(v, now = Date.now()) {
  if (!v)
    return void 0;
  const secs = Number(v);
  if (Number.isFinite(secs))
    return Math.max(0, secs * 1e3);
  const at2 = Date.parse(v);
  return Number.isFinite(at2) ? Math.max(0, at2 - now) : void 0;
}
function parseResults(text2) {
  const rows = [];
  let total;
  for (const line2 of text2.split("\n")) {
    const t = line2.trim();
    if (!t)
      continue;
    const obj = JSON.parse(t);
    if (obj && typeof obj === "object" && "isFinished" in obj && "job" in obj) {
      const n4 = obj.totalEventCount ?? obj.persistedEventCount;
      if (typeof n4 === "number")
        total = n4;
    } else {
      rows.push(obj);
    }
  }
  return { rows, total };
}
function resultsHeader(text2) {
  const head = text2.split("\n").find((l) => l.includes('"isFinished"'));
  if (!head)
    return {};
  try {
    const h = JSON.parse(head);
    return {
      finished: Boolean(h.isFinished),
      stored: typeof h.persistedEventCount === "number" ? h.persistedEventCount : void 0,
      matched: typeof h.totalEventCount === "number" ? h.totalEventCount : void 0,
      limited: Array.isArray(h.warnings) && h.warnings.some((w) => w?.type === "MAX_RESULTS_PER_SEARCH")
    };
  } catch {
    return {};
  }
}
var ms = (v) => typeof v === "number" && v > 0 ? v : void 0;
var PROVISIONING_GRACE_MS = 5 * 6e4;
function provisioningOf(body) {
  const b = body;
  const p = b?.pendingComputeNodeStatuses ?? b?.items?.[0]?.pendingComputeNodeStatuses;
  if (!p)
    return void 0;
  if ((p.countCold ?? 0) > 0)
    return "cold";
  if ((p.countWarm ?? 0) > 0)
    return "warm";
  return void 0;
}
function isProvisioningFailure(item) {
  const errs = item?.errorStateConfig?.errors;
  return Array.isArray(errs) && errs.some((e) => typeof e?.category === "string" && (e.category === "compute_provisioning_error" || e.category.startsWith("cpe_")));
}
var PROVISIONING_FAILED = "Cribl Search couldn't provision compute for this search. This is usually brief: try again in a minute.";
var ProvisioningError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ProvisioningError";
  }
};
function isCanceledInfo(info) {
  return /\bcancel+(ed|ation)\b|queue limit reached/i.test(info);
}
function jobError(item) {
  const info = item?.completionInfo;
  if (info !== void 0 && info !== null && info !== "")
    return typeof info === "string" ? info : JSON.stringify(info);
  const errs = item?.errorStateConfig?.errors;
  const msgs = Array.isArray(errs) ? errs.map((e) => typeof e?.message === "string" ? e.message.replace(/^Error running search:\s*/, "") : "").filter(Boolean) : [];
  if (!msgs.length)
    return void 0;
  return [...new Set(msgs)].map((m) => {
    const unset = m.match(/must be set to exact values by Provider\s+(\S+):\s*(.+)$/);
    if (!unset)
      return m;
    const names = unset[2].split(/\s*,\s*/).filter(Boolean);
    return `${m}. The query must set ${names.join(" and ")} for provider ${unset[1]}, for example ${names.map((n4) => `${n4}='\u2026'`).join(" ")}.`;
  }).join(" ");
}
function toJobInfo(item) {
  const owner = item.appOwner;
  const appId = typeof item.appId === "string" && item.appId ? item.appId : typeof owner?.appId === "string" && owner.appId ? owner.appId : void 0;
  return {
    id: String(item.id ?? ""),
    query: String(item.query ?? ""),
    earliest: item.earliest,
    latest: item.latest,
    status: String(item.status ?? "unknown"),
    user: typeof item.user === "string" ? item.user : typeof item.userName === "string" ? item.userName : void 0,
    displayUser: typeof item.displayUsername === "string" && item.displayUsername !== "unknown" ? item.displayUsername : void 0,
    appId,
    appOwned: !!appId && item.user === appId,
    created: ms(item.timeCreated),
    started: ms(item.timeStarted),
    completed: ms(item.timeCompleted),
    completionInfo: jobError(item),
    raw: item
  };
}
function taskErrorText(body) {
  const items = [];
  const take = (v) => {
    if (!v || typeof v !== "object")
      return;
    const o = v;
    if (Array.isArray(o.items))
      items.push(...o.items);
    else
      items.push(v);
  };
  try {
    take(JSON.parse(body));
  } catch {
    for (const line2 of body.split("\n")) {
      try {
        if (line2.trim())
          take(JSON.parse(line2));
      } catch {
      }
    }
  }
  const msgs = [...new Set(items.map((e) => (typeof e.error?.reason === "string" ? e.error.reason : e.error?.reason?.message) ?? e.error?.message).filter((m) => !!m).map(trimAwsLink))];
  return msgs.length ? msgs.slice(0, 3).join("; ") : void 0;
}
function trimAwsLink(m) {
  return m.replace(/\.?\s*Go to https:\/\/\S+ for complete details, or call the GetRequestAuthorizationDetails API with the following authorization id: (\S+)/, " (AWS authorization id $1)").trim();
}

// shared/api/util.ts
function parseExportStats(rows) {
  const num4 = (r, re) => {
    for (const [k, v] of Object.entries(r)) {
      if (re.test(k) && typeof v === "number" && Number.isFinite(v))
        return v;
      if (re.test(k) && typeof v === "string" && /^\d+$/.test(v))
        return Number(v);
    }
    return void 0;
  };
  let sum = 0;
  let dropped;
  let seen = false;
  let deltas = false;
  let totals = 0;
  for (const r of rows) {
    const delta = num4(r, /^eventsOut$/);
    const total = num4(r, /^totalEventsOut$/);
    if (delta === void 0 && total === void 0)
      continue;
    seen = true;
    if (delta !== void 0) {
      sum += delta;
      deltas = true;
    } else if (/complete|stopped/i.test(String(r.status ?? "")))
      totals += total;
    const d = num4(r, /^(events_?dropped|dropped(_?events)?|totalEventsDropped)$/i);
    if (d !== void 0)
      dropped = Math.max(dropped ?? 0, d);
  }
  if (seen)
    return { sent: deltas ? sum : totals, dropped };
  for (const r of rows) {
    const sent = num4(r, /^(events_?sent|events_?out|sent|events_?written|written)$/i);
    if (sent === void 0)
      continue;
    return { sent, dropped: num4(r, /^(events_?dropped|dropped(_?events)?)$/i) };
  }
  return void 0;
}
function newUuid() {
  const c = globalThis.crypto;
  if (c?.randomUUID)
    return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = Math.random() * 16 | 0;
    return (ch === "x" ? r : r & 3 | 8).toString(16);
  });
}
var CHANGED_LOG_WINDOW = 100;
var MAX_CHANGED_COMMITS = 25;
function diffLines(diffJson) {
  if (typeof diffJson === "string")
    return diffJson.split("\n");
  if (!Array.isArray(diffJson))
    return void 0;
  const out = [];
  for (const f of diffJson) {
    for (const b of f?.blocks ?? []) {
      if (b.header)
        out.push(b.header);
      for (const l of b.lines ?? []) {
        const c = String(l.content ?? "");
        out.push(/^[+\- ]/.test(c) ? c : `${l.type === "insert" ? "+" : l.type === "delete" ? "-" : " "}${c}`);
      }
    }
  }
  return out;
}
function sameCommit(a, b) {
  return !!a && !!b && (a.startsWith(b) || b.startsWith(a));
}
function gitDate(d) {
  if (!d)
    return void 0;
  const iso2 = d.trim().replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T").replace(/ ?([+-]\d{2})(\d{2})$/, "$1:$2");
  const t = Date.parse(iso2);
  return Number.isFinite(t) ? t : void 0;
}
function filePaths(nodes, prefix = "") {
  if (!Array.isArray(nodes))
    return [];
  return nodes.flatMap((n4) => {
    if (typeof n4 === "string")
      return [prefix ? `${prefix}/${n4}` : n4];
    const name = n4?.name;
    if (typeof name !== "string" || !name)
      return [];
    const path = prefix ? `${prefix}/${name}` : name;
    const kids = n4.children;
    return Array.isArray(kids) && kids.length ? filePaths(kids, path) : [path];
  });
}

// shared/sources/datasetKinds.ts
function isEdgeDataset(d) {
  const is = (v) => typeof v === "string" && v.trim().toLowerCase() === "cribl_edge";
  return is(d.type) || is(d.provider);
}

// shared/sources/usageGroups.ts
var SYSTEM_GROUP = "system";
var DEFAULT_GROUP = "default";
var DEFAULT_API_GROUP = "default_api_credentials";
function groupFor(groups, ids, apiCredential = false) {
  const keys = ids.filter(Boolean).map((k) => k.toLowerCase());
  const byMember = groups.find((g) => g.id !== SYSTEM_GROUP && g.users && Object.keys(g.users).some((u) => keys.includes(u.toLowerCase())));
  if (byMember)
    return byMember;
  const others = groups.filter((g) => g.id !== SYSTEM_GROUP);
  if (others.length === 1 && !others[0].users)
    return others[0];
  return groups.find((g) => g.id === (apiCredential ? DEFAULT_API_GROUP : DEFAULT_GROUP)) ?? groups.find((g) => g.id === DEFAULT_GROUP);
}

// shared/plan/searchCapacity.ts
var CONCURRENCY_LIMIT = 1e3;
var pctOf = (v) => {
  if (typeof v !== "string" || !v.trim().endsWith("%"))
    return void 0;
  const n4 = Number(v.trim().slice(0, -1));
  return Number.isFinite(n4) && n4 > 0 ? n4 : void 0;
};
var countOf = (v) => {
  if (pctOf(v) !== void 0)
    return void 0;
  const n4 = typeof v === "string" ? Number(v) : v;
  return typeof n4 === "number" && Number.isFinite(n4) && n4 > 0 ? Math.floor(n4) : void 0;
};
function resolveLimit(v, base) {
  const c = countOf(v);
  if (c !== void 0)
    return c;
  const p = pctOf(v);
  return p !== void 0 && base !== void 0 && base > 0 ? Math.max(1, Math.ceil(base * p / 100)) : void 0;
}
var limitOf = (g, key) => g?.rules?.[key]?.limit;
function cpusOf(info) {
  const item = info?.items?.[0];
  const cpus = item?.cpus;
  const n4 = Array.isArray(cpus) ? cpus.length : typeof cpus === "number" ? cpus : void 0;
  return n4 && n4 > 0 ? n4 : void 0;
}
function resolveCapacity(p) {
  const { groups = [], limits, cpus } = p;
  const dyn = limits?.dynamicMaxConcurrentSearches;
  const dynamic = dyn?.enabled === true;
  const system = groups.find((g) => g.id === SYSTEM_GROUP);
  let sysNow;
  let sysMax;
  let setBy = "";
  if (dynamic) {
    sysMax = resolveLimit(dyn?.max, cpus);
    const live = typeof dyn?.dynamicCap === "number" && dyn.dynamicCap > 0 ? dyn.dynamicCap : void 0;
    sysNow = live ?? resolveLimit(dyn?.initial, cpus) ?? sysMax;
    if (sysNow !== void 0 && sysMax !== void 0)
      sysNow = Math.min(sysNow, sysMax);
    sysMax ??= sysNow;
    setBy = `dynamic concurrency${cpus ? ` on a ${cpus}-CPU Leader` : ""}${live === void 0 ? ", starting value" : ""}`;
  } else {
    const v = limitOf(system, "maxConcurrentSearches") ?? limits?.maxConcurrentSearches;
    sysNow = sysMax = resolveLimit(v, cpus);
    if (sysNow !== void 0)
      setBy = `the system's Overall limit (${typeof v === "string" && pctOf(v) ? `${v} of ${cpus} CPUs = ` : ""}${sysNow})`;
  }
  const caps = (g, sys) => {
    if (!g)
      return [];
    const overallV = limitOf(g, "maxConcurrentSearches");
    const base = dynamic ? sys : cpus;
    const overall = resolveLimit(overallV, base);
    const perUserV = limitOf(g, "maxConcurrentAdhocSearchesPerUser");
    const perUser = resolveLimit(perUserV, countOf(overallV) ?? (dynamic ? sys : cpus));
    const show2 = (v, n4) => pctOf(v) ? `${v} = ${n4}` : `${n4}`;
    return [
      ...overall !== void 0 ? [{ n: overall, why: `Usage Group ${g.id}: Overall limit ${show2(overallV, overall)}` }] : [],
      ...perUser !== void 0 ? [{ n: perUser, why: `Usage Group ${g.id}: ad hoc searches per user ${show2(perUserV, perUser)}` }] : []
    ];
  };
  const mine = groupFor(groups, p.memberIds);
  const group = mine && mine.id !== SYSTEM_GROUP ? mine : void 0;
  const sysPerUser = (s) => caps(system ? { ...system, rules: { maxConcurrentAdhocSearchesPerUser: system.rules?.maxConcurrentAdhocSearchesPerUser } } : void 0, s);
  const at2 = (s) => [
    ...s !== void 0 ? [{ n: s, why: setBy }] : [],
    ...caps(group, s),
    ...sysPerUser(s)
  ];
  const nowCaps = at2(sysNow);
  if (!nowCaps.length)
    return void 0;
  const tight = nowCaps.reduce((a, b) => b.n < a.n ? b : a);
  const maxCaps = at2(sysMax);
  const ceiling = Math.max(tight.n, maxCaps.length ? Math.min(...maxCaps.map((c) => c.n)) : tight.n);
  const running = p.running;
  return {
    now: tight.n,
    ceiling: dynamic ? ceiling : tight.n,
    dynamic,
    ...cpus ? { cpus } : {},
    setBy: tight.why,
    ...running !== void 0 ? { running, available: Math.max(0, tight.n - running) } : {}
  };
}
async function readCapacity(api, memberIds, o = {}) {
  const soft = (p) => p.catch(quiet("searchCapacity"));
  const [groups, limits, cpus, jobs] = await Promise.all([
    soft(api.listUsageGroups()),
    soft(api.searchLimits()),
    soft(api.leaderCpus()),
    o.running === false ? Promise.resolve(void 0) : soft(api.listJobs({ limit: RUNNING_CHECK_JOBS }))
  ]);
  const running = jobs ? jobs.items.filter((j) => j.status.toLowerCase() === "running").length : void 0;
  return resolveCapacity({ groups, memberIds, limits, cpus, running });
}
var RUNNING_CHECK_JOBS = 100;

// shared/ids.ts
var APP_PREFIX = "chunker_";
var LEGACY_APP_PREFIXES = ["search_splitter_"];
var APP_PREFIXES = [APP_PREFIX, ...LEGACY_APP_PREFIXES];
var ROUTE_PREFIX = APP_PREFIX;
var LAKE_OUTPUT_PREFIX = `${APP_PREFIX}lake_`;
var ALERTS_DATASET = `${APP_PREFIX}alerts`;
var ALERT_SEARCH_PREFIX = `${APP_PREFIX}alert_`;
var CACHE_DATASET_PREFIX = "SearchChunker2_Cache_";
var CRIBL_HTTP_ID = "in_cribl_http";
function lakeOutputId(datasetId) {
  return `${LAKE_OUTPUT_PREFIX}${datasetId.replace(/[^A-Za-z0-9_]/g, "_")}`.slice(0, 120);
}
function appPrefixOf(id) {
  return APP_PREFIXES.find((p) => id.startsWith(p) && id.length > p.length);
}
var stripAppPrefix = (id) => {
  const p = appPrefixOf(id);
  return p === void 0 ? void 0 : id.slice(p.length);
};
function isAppId(id) {
  return typeof id === "string" && appPrefixOf(id) !== void 0;
}
var isAppLakeOutput = (id) => stripAppPrefix(id)?.startsWith("lake_") === true;
var isSharedRouteId = (id) => stripAppPrefix(id)?.startsWith("shared_") === true;
var isAlertSearchId = (id) => stripAppPrefix(id)?.startsWith("alert_") === true;
function assertAppId(id, what, action = "change") {
  if (!isAppId(id))
    throw new Error(`Refusing to ${action} ${what} ${String(id)}: the app only ${action}s its own (${APP_PREFIX}*).`);
}

// shared/sources/vendors.ts
var templateValue = (v) => v.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
var kqlArg = (name, v) => `${name}='${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
var ARGS = ["query", "startTime", "endTime"];
function timeStage(expr, unit) {
  const v = unit === "iso" ? `todouble(todatetime(tostring(${expr})))` : `todouble(${expr})`;
  const scaled = unit === "auto" ? `iff(${v} > 100000000000000000, ${v} / 1000000000.0, iff(${v} > 100000000000000, ${v} / 1000000.0, iff(${v} > 100000000000, ${v} / 1000.0, ${v})))` : unit === "ms" ? `${v} / 1000.0` : unit === "us" ? `${v} / 1000000.0` : unit === "ns" ? `${v} / 1000000000.0` : v;
  return `extend _vt=${scaled} | where isnull(_vt) or _vt < todouble(latestTime()) | extend _time=iff(_vt > 0, _vt, _time)`;
}
var away = (fields) => `project-away ${[.../* @__PURE__ */ new Set(["_vt", ...ARGS, ...fields])].join(", ")}`;
function normalizeUrl(input, opts2) {
  let t = input.trim();
  if (!t)
    return { error: `Enter the address, for example ${opts2.example}.` };
  if (/^http:\/\//i.test(t))
    return { error: "Use https: Cribl Cloud calls the API over the internet." };
  if (!/^https:\/\//i.test(t))
    t = `https://${t}`;
  let u;
  try {
    u = new URL(t);
  } catch {
    return { error: `That isn't an address. Enter it like ${opts2.example}.` };
  }
  if (!u.hostname.includes("."))
    return { error: `Enter the full host name, for example ${opts2.example}.` };
  const port = u.port || opts2.defaultPort;
  const path = opts2.keepPath ? u.pathname.replace(/\/+$/, "") : "";
  return { host: `https://${u.hostname}${port ? `:${port}` : ""}${path}` };
}
var required = (what) => (v) => v.trim() ? void 0 : `Enter ${what}.`;
var ident = (what) => (v) => /^[A-Za-z_][\w.`]*$/.test(v.trim()) ? void 0 : `${what} must be a column name (letters, digits, _ and dots).`;
var bearer = (label3, help) => ({
  id: "bearer",
  label: label3,
  fields: [{ key: "token", label: label3, secret: true, help, check: required("the token") }],
  headers: (v) => [{ name: "Authorization", value: `Bearer ${v.token.trim()}` }]
});
function base64(s) {
  let bin = "";
  for (const b of new TextEncoder().encode(s))
    bin += String.fromCharCode(b);
  return btoa(bin);
}
var basic = (userLabel = "User", passLabel = "Password", help) => ({
  id: "basic",
  label: `${userLabel} and ${passLabel.toLowerCase()}`,
  fields: [{ key: "user", label: userLabel, check: required(userLabel.toLowerCase()) }, { key: "password", label: passLabel, secret: true, help, check: required(passLabel.toLowerCase()) }],
  headers: (v) => [{ name: "Authorization", value: `Basic ${base64(`${v.user.trim()}:${v.password}`)}` }]
});
var NONE = { id: "none", label: "No sign-in", fields: [] };
var EXABEAM_REGIONS = ["us-west", "us-east", "ca", "eu", "ch", "uk", "sg", "jp", "au"].map((r) => ({ id: r, label: `api.${r}.exabeam.cloud` }));
var exabeamSearch = (id, signal, label3, path, timeField, note2, example) => ({
  id,
  signal,
  label: label3,
  method: "POST_BODY",
  path,
  body: 'JSON.stringify({filter: `${query}`, fields: ["*"], startTime: `${startTime}`, endTime: `${endTime}`, limit: 3000})',
  dataField: "rows",
  time: "iso",
  limit: 3e3,
  query: { label: "Exabeam filter", placeholder: example, help: "An Exabeam search filter, as in Search. Leave the time out: each chunk passes its own.", encode: "template" },
  transform: ` | ${timeStage(timeField, "auto")} | ${away([])}`,
  note: note2
});
var EXABEAM = {
  id: "exabeam",
  name: "Exabeam",
  docs: "https://developers.exabeam.com/exabeam/reference/search",
  description: "Copy events, alerts and cases out of Exabeam New-Scale (Search and Threat Center APIs), chunk by chunk. Each call returns at most 3,000, so busy chunks are split.",
  backends: [{
    id: "api",
    label: "Exabeam New-Scale",
    host: { key: "host", label: "Region", options: EXABEAM_REGIONS, default: "us-west", normalize: (v) => v ? { host: `https://api.${v}.exabeam.cloud` } : { error: "Choose your region." } },
    auth: [{
      id: "oauth",
      label: "API key (client ID and secret)",
      fields: [
        { key: "clientId", label: "API key ID", help: "Settings \u203A API Keys \u203A Add API Key in Exabeam.", check: required("the API key ID") },
        { key: "clientSecret", label: "API secret", secret: true, check: required("the API secret") }
      ],
      login: (v, host) => ({
        loginUrl: `${host}/auth/v1/token`,
        postBody: '`{"grant_type": "client_credentials", "client_id": "${username}", "client_secret": "${password}"}`',
        username: v.clientId.trim(),
        password: v.clientSecret,
        tokenAttribute: "access_token",
        contentType: "json"
      })
    }],
    streams: [
      exabeamSearch("events", "logs", "Events (Search API)", "/search/v2/events", "approxLogTime", "POST /search/v2/events: at most 3,000 events per call.", 'm_collector_type:"Webhook" AND activity_type:"authentication"'),
      exabeamSearch("alerts", "alerts", "Alerts (Threat Center)", "/threat-center/v1/search/alerts", "alertCreationTimestamp", "POST /threat-center/v1/search/alerts: at most 3,000 per call.", 'priority:"HIGH"'),
      exabeamSearch("cases", "incidents", "Cases (Threat Center)", "/threat-center/v1/search/cases", "caseCreationTimestamp", "POST /threat-center/v1/search/cases: at most 3,000 per call.", 'stage:"OPEN"')
    ]
  }]
};
var DD_SITES = ["datadoghq.com", "us3.datadoghq.com", "us5.datadoghq.com", "datadoghq.eu", "ap1.datadoghq.com", "ap2.datadoghq.com", "ddog-gov.com"].map((s) => ({ id: s, label: s }));
var ddSearch = (id, signal, label3, path, limit, wrapData, timeField, example) => {
  const inner = `filter: {query: \`\${query}\`, from: \`\${startTime}\`, to: \`\${endTime}\`}, page: {limit: ${limit}}, sort: "timestamp"`;
  return {
    id,
    signal,
    label: label3,
    method: "POST_BODY",
    path,
    body: wrapData ? `JSON.stringify({data: {type: "search_request", attributes: {${inner}}}})` : `JSON.stringify({${inner}})`,
    dataField: "data",
    time: "ms",
    limit,
    query: { label: "Datadog search query", placeholder: example, help: "Datadog search syntax, as in the Explorer. * for everything.", default: "*", encode: "template" },
    transform: ` | ${timeStage(timeField, "iso")} | ${away([])}`,
    note: `POST ${path}: at most ${numText(limit)} per call.`
  };
};
var DATADOG = {
  id: "datadog",
  name: "Datadog",
  docs: "https://docs.datadoghq.com/api/latest/",
  description: "Copy logs, spans, metrics, events and audit logs out of Datadog through its API, chunk by chunk, sized under each API's limit per call.",
  backends: [{
    id: "api",
    label: "Datadog",
    host: { key: "host", label: "Site", options: DD_SITES, default: "datadoghq.com", help: "The site in your Datadog URL (app.datadoghq.eu is datadoghq.eu).", normalize: (v) => v ? { host: `https://api.${v}` } : { error: "Choose your Datadog site." } },
    auth: [{
      id: "keys",
      label: "API key and application key",
      fields: [
        { key: "apiKey", label: "API key", secret: true, help: "Organization Settings \u203A API Keys.", check: required("the API key") },
        { key: "appKey", label: "Application key", secret: true, help: "Organization Settings \u203A Application Keys. Its scopes must read what you copy (logs_read_data, apm_read\u2026).", check: required("the application key") }
      ],
      headers: (v) => [{ name: "DD-API-KEY", value: v.apiKey.trim() }, { name: "DD-APPLICATION-KEY", value: v.appKey.trim() }]
    }],
    streams: [
      ddSearch("logs", "logs", "Logs", "/api/v2/logs/events/search", 5e3, false, "attributes.timestamp", "service:web status:error"),
      ddSearch("spans", "spans", "Spans (APM)", "/api/v2/spans/events/search", 1e3, true, "attributes.start_timestamp", "service:checkout env:prod"),
      {
        id: "metrics",
        signal: "metrics",
        label: "Metrics (timeseries points)",
        method: "GET",
        path: "/api/v1/query?from=${startTime}&to=${endTime}&query=${query}",
        dataField: "series",
        time: "epoch",
        query: { label: "Metrics query", placeholder: "avg:system.cpu.user{*} by {host}", help: "A Datadog metrics query. Each point becomes an event with its value and the series' tags.", encode: "url" },
        transform: ` | mv-expand p=pointlist | extend _vt=todouble(p[0]) / 1000.0, value=todouble(p[1]) | where isnull(_vt) or _vt < todouble(latestTime()) | extend _time=iff(_vt > 0, _vt, _time) | ${away(["pointlist", "p"])}`,
        note: "GET /api/v1/query: the points at the rollup Datadog picks for the window (smaller chunks give finer points)."
      },
      ddSearch("events", "events", "Events", "/api/v2/events/search", 1e3, false, "attributes.timestamp", "source:alert"),
      ddSearch("audit", "audit", "Audit Trail", "/api/v2/audit/events/search", 1e3, false, "attributes.timestamp", "@evt.name:Request")
    ]
  }]
};
var esStream = (indexDefault) => ({
  id: "search",
  signal: "logs",
  label: "Documents in an index (logs, traces, metrics)",
  method: "POST_BODY",
  path: "/${esIndex}/_search",
  body: 'JSON.stringify({size: 10000, track_total_hits: false, query: {bool: {filter: [{query_string: {query: `${query}`}}, {range: {[`${esTimeField}`]: {gte: `${startTime}`, lt: `${endTime}`, format: "epoch_millis"}}}]}}, sort: [{[`${esTimeField}`]: "asc"}]})',
  dataField: "hits.hits",
  time: "epoch_ms",
  limit: 1e4,
  query: { label: "Query string", placeholder: "service.name:checkout AND log.level:error", help: "Lucene query string syntax. * for everything in the index.", default: "*", encode: "template" },
  params: [
    { key: "esIndex", label: "Index or pattern", default: indexDefault, help: "logs-* for logs, traces-apm* for APM traces and spans, metrics-* for metrics, or any index or alias.", check: (v) => /^[^\s/\\?#"<>|,]+$/.test(v.trim()) ? void 0 : "An index name or pattern, without spaces.", encode: "url" },
    { key: "esTimeField", label: "Time field", default: "@timestamp", help: "The date field each document is filed under.", check: required("the time field"), encode: "template" }
  ],
  transform: ` | ${timeStage("['sort'][0]", "ms")} | ${away(["esIndex", "esTimeField", "sort", "_score"])}`,
  note: "POST /<index>/_search: at most 10,000 hits per call (index.max_result_window). Each document is kept under _source."
});
var ELASTIC = {
  id: "elastic",
  name: "Elastic",
  docs: "https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-search",
  description: "Copy Elasticsearch or Elastic Cloud indexes (logs, APM traces and spans, metrics) chunk by chunk through the _search API, at most 10,000 documents per call.",
  backends: [{
    id: "es",
    label: "Elasticsearch",
    host: { key: "host", label: "Elasticsearch endpoint", placeholder: "my-deployment.es.us-east-1.aws.elastic.cloud", help: "Elastic Cloud: Manage deployment \u203A Copy endpoint. Self-managed: https://host:9200.", normalize: (v) => normalizeUrl(v, { example: "es.example.com:9200" }) },
    auth: [
      { id: "apikey", label: "API key", fields: [{ key: "apiKey", label: "API key (encoded)", secret: true, help: "Kibana \u203A Stack Management \u203A API keys \u203A Create (the Encoded value). It needs read on the indexes.", check: required("the API key") }], headers: (v) => [{ name: "Authorization", value: `ApiKey ${v.apiKey.trim()}` }] },
      basic(),
      bearer("Bearer token", "An OAuth or service token.")
    ],
    streams: [esStream("logs-*")]
  }]
};
var OPENSEARCH = {
  id: "opensearch",
  name: "OpenSearch",
  generic: true,
  docs: "https://docs.opensearch.org/latest/api-reference/search-apis/search/",
  description: "OpenSearch or Amazon OpenSearch Service indexes through _search.",
  backends: [{ ...ELASTIC.backends[0], id: "os", label: "OpenSearch", host: { ...ELASTIC.backends[0].host, label: "OpenSearch endpoint", placeholder: "search-logs.us-east-1.es.amazonaws.com", help: "The domain endpoint. Fine-grained access control with a user and password (SigV4-only domains can't be reached this way)." }, auth: [basic(), bearer("Bearer token", "A token your domain accepts.")], streams: [esStream("logs-*")] }]
};
var grafanaAuth = (what) => [
  basic("User (instance ID)", "Access policy token", `Grafana Cloud: the ${what} instance ID and a token with ${what === "Loki" ? "logs" : what === "Tempo" ? "traces" : "metrics"}:read.`),
  bearer("Bearer token", "Self-hosted behind an auth proxy, or a service account token."),
  NONE
];
var tenantNote = "Multi-tenant Loki, Mimir or Tempo: put the tenant in the address as ?tenant=\u2026 is not supported; use a proxy or a single-tenant endpoint.";
var GRAFANA = {
  id: "grafana",
  name: "Grafana",
  docs: "https://grafana.com/docs/loki/latest/reference/loki-http-api/",
  description: "Copy Loki logs, Prometheus or Mimir metrics and Tempo traces (Grafana Cloud or self-hosted) chunk by chunk through their HTTP APIs.",
  backends: [
    {
      id: "loki",
      label: "Loki (logs)",
      host: { key: "host", label: "Loki URL", placeholder: "logs-prod-006.grafana.net", help: `Grafana Cloud: My Account \u203A Loki \u203A Details (URL). ${tenantNote}`, normalize: (v) => normalizeUrl(v, { example: "logs-prod-006.grafana.net", keepPath: true }) },
      auth: grafanaAuth("Loki"),
      streams: [{
        id: "logs",
        signal: "logs",
        label: "Log lines",
        method: "POST_BODY",
        path: "/loki/api/v1/query_range",
        form: true,
        body: "`query=${query}&start=${startTime}&end=${endTime}&limit=5000&direction=forward`",
        dataField: "data.result",
        time: "ms",
        limit: 5e3,
        query: { label: "LogQL", placeholder: '{service_name="checkout"} |= "error"', help: "A LogQL log query (a stream selector, then filters). Each line becomes an event with _raw and its labels.", encode: "form" },
        transform: ` | mv-expand v=values | extend _raw=tostring(v[1]), labels=stream | extend _vt=todouble(tostring(v[0])) / 1000000000.0 | where isnull(_vt) or _vt < todouble(latestTime()) | extend _time=iff(_vt > 0, _vt, _time) | ${away(["values", "v", "stream"])}`,
        note: "POST /loki/api/v1/query_range: at most 5,000 lines per call (max_entries_limit_per_query)."
      }]
    },
    {
      id: "prometheus",
      label: "Prometheus or Mimir (metrics)",
      host: { key: "host", label: "Prometheus URL", placeholder: "prometheus-prod-13-prod-us-east-0.grafana.net/api/prom", help: "Grafana Cloud: My Account \u203A Prometheus \u203A Details (URL, with /api/prom). Self-hosted: https://prometheus.example.com.", normalize: (v) => normalizeUrl(v, { example: "prometheus.example.com", keepPath: true }) },
      auth: grafanaAuth("Prometheus"),
      streams: [{
        id: "metrics",
        signal: "metrics",
        label: "Metric samples",
        method: "POST_BODY",
        path: "/api/v1/query_range",
        form: true,
        body: "`query=${query}&start=${startTime}&end=${endTime}&step=${promStep}`",
        dataField: "data.result",
        time: "epoch",
        query: { label: "PromQL", placeholder: 'rate(http_requests_total{job="api"}[5m])', help: "Each sample becomes an event with value and the series' labels under metric.", encode: "form" },
        params: [{ key: "promStep", label: "Step", default: "60s", help: "Seconds between samples (60s, 5m). At most 11,000 samples per series per call, so keep chunks under step \xD7 11,000.", check: (v) => /^\d+(\.\d+)?[smhd]?$/.test(v.trim()) ? void 0 : "A duration like 60s or 5m.", encode: "form" }],
        transform: ` | mv-expand v=values | extend _vt=todouble(v[0]), value=todouble(tostring(v[1])) | where isnull(_vt) or _vt < todouble(latestTime()) | extend _time=iff(_vt > 0, _vt, _time) | ${away(["values", "v", "promStep"])}`,
        note: "POST /api/v1/query_range. The end sample of each chunk is left to the next chunk, so none is copied twice."
      }]
    },
    {
      id: "tempo",
      label: "Tempo (traces)",
      host: { key: "host", label: "Tempo URL", placeholder: "tempo-prod-04-prod-us-east-0.grafana.net/tempo", help: "Grafana Cloud: My Account \u203A Tempo \u203A Details (URL). Self-hosted: https://tempo.example.com:3200.", normalize: (v) => normalizeUrl(v, { example: "tempo.example.com:3200", keepPath: true }) },
      auth: grafanaAuth("Tempo"),
      streams: [{
        id: "traces",
        signal: "traces",
        label: "Traces found by TraceQL (with their matching spans)",
        method: "GET",
        path: "/api/search?q=${query}&start=${startTime}&end=${endTime}&limit=1000&spss=1000",
        dataField: "traces",
        time: "epoch",
        limit: 1e3,
        query: { label: "TraceQL", placeholder: '{ resource.service.name = "checkout" }', help: "Each trace becomes an event with its matching spans (spanSets). { } for every trace.", default: "{ }", encode: "url" },
        transform: ` | ${timeStage("startTimeUnixNano", "ns")} | ${away([])}`,
        note: "GET /api/search: at most 1,000 traces per call; spans are those TraceQL matched (up to 1,000 per trace)."
      }]
    }
  ]
};
var dbWrap = (q2) => {
  const t = q2.trim().replace(/;+\s*$/, "");
  return /^\s*(select|with)\b/i.test(t) ? t : `SELECT * FROM ${t}`;
};
var DATABRICKS = {
  id: "databricks",
  name: "Databricks",
  docs: "https://docs.databricks.com/api/workspace/statementexecution/executestatement",
  description: "Copy a Databricks table or query (Delta, Unity Catalog) chunk by chunk through a SQL warehouse, each row as one JSON event.",
  backends: [{
    id: "sql",
    label: "Databricks SQL",
    host: { key: "host", label: "Workspace URL", placeholder: "dbc-a1b2c3d4-e5f6.cloud.databricks.com", help: "The address you open Databricks at.", normalize: (v) => normalizeUrl(v, { example: "dbc-a1b2c3d4-e5f6.cloud.databricks.com" }) },
    auth: [bearer("Personal access token", "Settings \u203A Developer \u203A Access tokens. It must be able to use the warehouse and read the table.")],
    streams: [{
      id: "rows",
      signal: "rows",
      label: "Rows of a table or query",
      method: "POST_BODY",
      path: "/api/2.0/sql/statements/",
      body: 'JSON.stringify({warehouse_id: `${dbWarehouse}`, statement: `SELECT to_json(struct(*)) AS _raw, CAST(unix_millis(CAST(${dbTimeColumn} AS TIMESTAMP)) AS STRING) AS _t FROM (${query}) WHERE ${dbTimeColumn} >= timestamp_millis(${startTime}) AND ${dbTimeColumn} < timestamp_millis(${endTime})`, wait_timeout: "50s", on_wait_timeout: "CANCEL", format: "JSON_ARRAY", disposition: "INLINE", row_limit: 20000})',
      dataField: "",
      time: "epoch_ms",
      limit: 2e4,
      query: { label: "Table or SELECT", placeholder: "main.security.firewall_logs", help: "A table (catalog.schema.table) or a SELECT. The app adds the time filter on the time column.", encode: "template", wrap: dbWrap },
      params: [
        { key: "dbWarehouse", label: "SQL warehouse ID", placeholder: "1234567890abcdef", help: "SQL Warehouses \u203A your warehouse \u203A Connection details (the last part of the HTTP path).", check: (v) => /^[A-Za-z0-9]+$/.test(v.trim()) ? void 0 : "The warehouse ID: letters and digits.", encode: "template" },
        { key: "dbTimeColumn", label: "Time column", placeholder: "event_time", help: "The timestamp column each chunk filters on.", check: ident("The time column"), encode: "template" }
      ],
      transform: ` | mv-expand r=result.data_array | where isnotnull(r) | extend _raw=tostring(r[0]), _vt=todouble(tostring(r[1])) / 1000.0 | where isnull(_vt) or _vt < todouble(latestTime()) | extend _time=iff(_vt > 0, _vt, _time) | ${away(["r", "result", "manifest", "status", "statement_id", "dbWarehouse", "dbTimeColumn"])}`,
      note: "POST /api/2.0/sql/statements: one statement per chunk, at most 20,000 rows (row_limit), and it must finish within 50 seconds or it is cancelled and returns nothing: keep chunks small and use Test query."
    }]
  }]
};
var xsiamFilter = (field) => `filters: [{field: "${field}", operator: "gte", value: Number(\`\${startTime}\`)}, {field: "${field}", operator: "lte", value: Number(\`\${endTime}\`)}]`;
var xsiamList = (id, signal, label3, path, field, dataField, timeField) => ({
  id,
  signal,
  label: label3,
  method: "POST_BODY",
  path,
  body: `JSON.stringify({request_data: {${xsiamFilter(field)}, search_from: 0, search_to: 100, sort: {field: "${field}", keyword: "asc"}}})`,
  dataField,
  time: "epoch_ms",
  limit: 100,
  transform: ` | ${timeStage(timeField, "ms")} | ${away([])}`,
  note: `POST ${path}: at most 100 per call, so busy chunks are split.`
});
var XSIAM_LIMIT = 1e3;
var XSIAM = {
  id: "xsiam",
  name: "Cortex XSIAM",
  docs: "https://cortex-panw.stoplight.io/docs/cortex-xsiam-1/",
  description: "Copy Cortex XSIAM (or XDR) datasets with XQL, plus alerts, incidents and audit logs, chunk by chunk through the public API.",
  backends: [{
    id: "api",
    label: "Cortex XSIAM",
    host: { key: "host", label: "API URL", placeholder: "api-mytenant.xdr.us.paloaltonetworks.com", help: "Settings \u203A Configurations \u203A API Keys \u203A Copy API URL.", normalize: (v) => normalizeUrl(v, { example: "api-mytenant.xdr.us.paloaltonetworks.com" }) },
    auth: [{
      id: "standard",
      label: "Standard API key",
      fields: [
        { key: "key", label: "API key", secret: true, help: "A Standard key (Advanced keys sign each call, which a Generic HTTP provider can't do).", check: required("the API key") },
        { key: "keyId", label: "API key ID", help: "The ID column next to the key.", check: (v) => /^\d+$/.test(v.trim()) ? void 0 : "The key ID is a number." }
      ],
      headers: (v) => [{ name: "Authorization", value: v.key.trim() }, { name: "x-xdr-auth-id", value: v.keyId.trim() }]
    }],
    streams: [
      {
        id: "xql",
        signal: "logs",
        label: "XQL query (any dataset: xdr_data, firewall logs\u2026)",
        method: "POST_BODY",
        path: "/public_api/v1/xql/start_xql_query/",
        async: "xsiam",
        body: "JSON.stringify({request_data: {query: `${query}`, tenants: [], timeframe: {from: Number(`${startTime}`), to: Number(`${endTime}`)}}})",
        dataField: "",
        time: "epoch_ms",
        limit: XSIAM_LIMIT,
        query: { label: "XQL", placeholder: "dataset = xdr_data | filter event_type = ENUM.PROCESS", help: "An XQL query without a time filter. XSIAM returns at most 1,000 results per query this way, so chunks that find more are split.", encode: "template" },
        transform: "",
        note: "Starts an XQL query per chunk, waits for it (get_query_results), then reads its results: at most 1,000 per chunk."
      },
      xsiamList("alerts", "alerts", "Alerts", "/public_api/v1/alerts/get_alerts_multi_events/", "creation_time", "reply.alerts", "creation_time"),
      xsiamList("incidents", "incidents", "Incidents", "/public_api/v1/incidents/get_incidents/", "creation_time", "reply.incidents", "creation_time"),
      xsiamList("audit", "audit", "Management audit logs", "/public_api/v1/audits/management_logs/", "timestamp", "reply.data", "AUDIT_INSERT_TIME")
    ],
    extraEndpoints: (host) => [
      { name: "xql_status", method: "POST_BODY", url: `${host}/public_api/v1/xql/get_query_results/`, body: 'JSON.stringify({request_data: {query_id: `${sid}`, pending_flag: true, limit: 1, format: "json"}})', dataField: "reply" },
      { name: "xql_results", method: "POST_BODY", url: `${host}/public_api/v1/xql/get_query_results/`, body: `JSON.stringify({request_data: {query_id: \`\${sid}\`, pending_flag: false, limit: ${XSIAM_LIMIT}, format: "json"}})`, dataField: "reply.results.data" }
    ]
  }]
};
var NEWRELIC = {
  id: "newrelic",
  name: "New Relic",
  generic: true,
  docs: "https://docs.newrelic.com/docs/apis/nerdgraph/examples/nerdgraph-nrql-tutorial/",
  description: "Logs, spans, metrics and events with NRQL through NerdGraph.",
  backends: [{
    id: "nerdgraph",
    label: "New Relic NerdGraph",
    host: { key: "host", label: "Region", options: [{ id: "https://api.newrelic.com", label: "US (api.newrelic.com)" }, { id: "https://api.eu.newrelic.com", label: "EU (api.eu.newrelic.com)" }], default: "https://api.newrelic.com", normalize: (v) => v ? { host: v } : { error: "Choose the region." } },
    auth: [{ id: "key", label: "User key", fields: [{ key: "key", label: "User API key (NRAK-\u2026)", secret: true, help: "API keys \u203A Create a key \u203A User.", check: required("the user key") }], headers: (v) => [{ name: "API-Key", value: v.key.trim() }] }],
    streams: [{
      id: "nrql",
      signal: "events",
      label: "NRQL (Log, Span, Metric, Transaction\u2026)",
      method: "POST_BODY",
      path: "/graphql",
      body: 'JSON.stringify({query: `{ actor { account(id: ${nrAccount}) { nrql(query: "${query} SINCE ${startTime} UNTIL ${endTime} LIMIT MAX", timeout: 120) { results } } } }`})',
      dataField: "data.actor.account.nrql.results",
      time: "epoch_ms",
      limit: 5e3,
      query: { label: "NRQL", placeholder: "SELECT * FROM Log WHERE service.name = 'checkout'", help: "Without SINCE, UNTIL or LIMIT: the app adds them per chunk. FROM Log, Span, Metric (raw), Transaction or any event type.", encode: "graphql" },
      params: [{ key: "nrAccount", label: "Account ID", placeholder: "1234567", check: (v) => /^\d+$/.test(v.trim()) ? void 0 : "The account ID is a number.", encode: "template" }],
      transform: ` | ${timeStage("timestamp", "ms")} | ${away(["nrAccount"])}`,
      note: "POST /graphql (nrql): at most 5,000 results per call (LIMIT MAX)."
    }]
  }]
};
var SENTINEL = {
  id: "sentinel",
  name: "Microsoft Sentinel (Log Analytics)",
  generic: true,
  docs: "https://learn.microsoft.com/en-us/azure/azure-monitor/logs/api/overview",
  description: "Any Log Analytics table (SecurityEvent, SigninLogs, CommonSecurityLog\u2026) with KQL through the query API.",
  backends: [{
    id: "la",
    label: "Log Analytics",
    host: { key: "host", label: "Cloud", options: [{ id: "https://api.loganalytics.io", label: "Azure public (api.loganalytics.io)" }, { id: "https://api.loganalytics.us", label: "Azure Government (api.loganalytics.us)" }], default: "https://api.loganalytics.io", normalize: (v) => v ? { host: v } : { error: "Choose the cloud." } },
    auth: [{
      id: "app",
      label: "App registration (client credentials)",
      fields: [
        { key: "tenant", label: "Tenant ID", check: required("the tenant ID") },
        { key: "clientId", label: "Client ID", check: required("the client ID") },
        { key: "clientSecret", label: "Client secret", secret: true, help: "The app needs the Log Analytics Reader role on the workspace.", check: required("the client secret") }
      ],
      login: (v, host) => ({
        loginUrl: `https://login.microsoftonline.${host.endsWith(".us") ? "us" : "com"}/${v.tenant.trim()}/oauth2/v2.0/token`,
        postBody: `\`grant_type=client_credentials&client_id=\${username}&client_secret=\${password}&scope=${encodeURIComponent(`${host}/.default`)}\``,
        username: v.clientId.trim(),
        password: v.clientSecret,
        tokenAttribute: "access_token",
        contentType: "form"
      })
    }],
    streams: [{
      id: "query",
      signal: "logs",
      label: "A table or KQL query",
      method: "POST_BODY",
      path: "/v1/workspaces/${laWorkspace}/query",
      body: "JSON.stringify({query: `${query} | extend _ss_t=TimeGenerated | project _raw=tostring(pack_all()), _ss_t`, timespan: `${startTime}/${endTime}`})",
      dataField: "tables",
      time: "iso",
      limit: 5e5,
      query: { label: "Table or KQL", placeholder: "SecurityEvent | where EventID == 4625", help: "A Log Analytics query without a time filter (the chunk's window is the timespan). Each row becomes one JSON event in _raw.", encode: "template" },
      params: [{ key: "laWorkspace", label: "Workspace ID", placeholder: "00000000-0000-0000-0000-000000000000", check: (v) => /^[0-9a-f-]{36}$/i.test(v.trim()) ? void 0 : "The workspace ID is a GUID.", encode: "url" }],
      transform: ` | mv-expand r=rows | where isnotnull(r) | extend _raw=tostring(r[0]) | ${timeStage("r[1]", "iso")} | ${away(["rows", "columns", "name", "r", "laWorkspace"])}`,
      note: "POST /v1/workspaces/<id>/query: at most 500,000 rows and 64 MB per call; keep chunks small for busy tables."
    }]
  }]
};
var LOGSCALE = {
  id: "logscale",
  name: "CrowdStrike Falcon LogScale",
  generic: true,
  docs: "https://library.humio.com/logscale-api/api-search-query.html",
  description: "A LogScale (Humio) repository with a query, synchronously.",
  backends: [{
    id: "api",
    label: "Falcon LogScale",
    host: { key: "host", label: "LogScale URL", placeholder: "cloud.us.humio.com", normalize: (v) => normalizeUrl(v, { example: "cloud.us.humio.com", keepPath: true }) },
    auth: [bearer("API token", "A personal or repository API token that can search the repository.")],
    streams: [{
      id: "query",
      signal: "logs",
      label: "Events in a repository",
      method: "POST_BODY",
      path: "/api/v1/repositories/${lsRepo}/query",
      accept: "application/json",
      body: "JSON.stringify({queryString: `${query}`, start: Number(`${startTime}`), end: Number(`${endTime}`), isLive: false})",
      dataField: "",
      time: "epoch_ms",
      query: { label: "LogScale query", placeholder: "#type=accesslog statuscode>=500", help: "A LogScale query without a time range. * for every event.", default: "*", encode: "template" },
      params: [{ key: "lsRepo", label: "Repository", placeholder: "sandbox", check: required("the repository"), encode: "url" }],
      transform: ` | ${timeStage("['@timestamp']", "ms")} | ${away(["lsRepo"])}`,
      note: "POST /api/v1/repositories/<repo>/query: the whole window in one call."
    }]
  }]
};
var GRAYLOG = {
  id: "graylog",
  name: "Graylog",
  generic: true,
  docs: "https://go2docs.graylog.org/current/setting_up_graylog/rest_api.html",
  description: "Messages with a Graylog search query (universal absolute search).",
  backends: [{
    id: "api",
    label: "Graylog",
    host: { key: "host", label: "Graylog URL", placeholder: "graylog.example.com", normalize: (v) => normalizeUrl(v, { example: "graylog.example.com", keepPath: true }) },
    auth: [{ id: "token", label: "Access token", fields: [{ key: "token", label: "Access token", secret: true, help: "Your user \u203A Edit tokens.", check: required("the token") }], headers: (v) => [{ name: "Authorization", value: `Basic ${base64(`${v.token.trim()}:token`)}` }] }, basic()],
    streams: [{
      id: "messages",
      signal: "logs",
      label: "Messages",
      method: "GET",
      accept: "application/json",
      path: "/api/search/universal/absolute?query=${query}&from=${startTime}&to=${endTime}&limit=10000&sort=timestamp%3Aasc",
      dataField: "messages",
      time: "ms",
      limit: 1e4,
      query: { label: "Search query", placeholder: "source:fw01 AND action:deny", help: "Graylog search syntax. * for everything.", default: "*", encode: "url" },
      transform: ` | ${timeStage("message.timestamp", "iso")} | ${away(["index", "decoration_stats", "highlight_ranges"])}`,
      note: "GET /api/search/universal/absolute: at most 10,000 messages per call."
    }]
  }]
};
var JAEGER = {
  id: "jaeger",
  name: "Jaeger",
  generic: true,
  docs: "https://www.jaegertracing.io/docs/latest/apis/",
  description: "Traces of one service, each span as an event (query service HTTP API).",
  backends: [{
    id: "query",
    label: "Jaeger query",
    host: { key: "host", label: "Jaeger query URL", placeholder: "jaeger.example.com:16686", normalize: (v) => normalizeUrl(v, { example: "jaeger.example.com:16686", keepPath: true }) },
    auth: [NONE, bearer("Bearer token", "When the query service sits behind a proxy that asks for one.")],
    streams: [{
      id: "spans",
      signal: "spans",
      label: "Spans of a service",
      method: "GET",
      path: "/api/traces?service=${query}&start=${startTime}&end=${endTime}&limit=1000",
      dataField: "data",
      time: "epoch_us",
      query: { label: "Service", placeholder: "checkout", help: "The service whose traces to copy (one per run).", encode: "url" },
      transform: ` | mv-expand span=spans | where isnotnull(span) | ${timeStage("span.startTime", "us")} | ${away(["spans"])}`,
      note: "GET /api/traces: at most 1,000 traces per call (an internal API, stable in practice)."
    }]
  }]
};
var CUSTOM_ID = "custom";
function customStream(c) {
  const enc = /\$\{query\}/.test(c.url) || c.method === "GET" ? "url" : c.method === "POST_FORM" ? "form" : "json";
  const usesQuery = /\$\{query\}/.test(`${c.url} ${c.body ?? ""}`);
  const field = c.timeField?.trim();
  const fieldRef2 = field ? field.split(".").map((p, i) => /^[A-Za-z_]\w*$/.test(p) ? i ? `.${p}` : p : `['${p.replace(/'/g, "")}']`).join("") : "";
  return {
    id: "events",
    signal: "events",
    label: "Custom endpoint",
    method: c.method === "GET" ? "GET" : "POST_BODY",
    path: "",
    form: c.method === "POST_FORM",
    ...c.method !== "GET" ? { body: c.method === "POST_FORM" ? `\`${(c.body ?? "").replace(/`/g, "\\`")}\`` : c.body ?? "" } : {},
    dataField: c.dataField.trim(),
    time: c.time,
    ...c.limit ? { limit: c.limit } : {},
    ...usesQuery ? { query: { label: "Query", placeholder: "level:error", help: "Fills ${query} in the endpoint or body.", encode: enc } } : {},
    transform: field ? ` | ${timeStage(fieldRef2, c.timeUnit ?? "auto")} | ${away([])}` : ` | ${away([])}`,
    note: "Your endpoint."
  };
}
var CUSTOM = {
  id: CUSTOM_ID,
  name: "Another API (custom)",
  generic: true,
  docs: "https://docs.cribl.io/search/set-up-http-dataset/",
  description: "Any HTTPS API that returns JSON for a time range: give its address, body and where the events are.",
  backends: [{
    id: "custom",
    label: "Custom API",
    host: { key: "host", label: "Base URL", placeholder: "api.example.com", help: "Scheme and host; the path is in the endpoint below.", normalize: (v) => normalizeUrl(v, { example: "api.example.com", keepPath: true }) },
    auth: [
      NONE,
      bearer("Bearer token", "Sent as Authorization: Bearer <token>."),
      basic(),
      { id: "header", label: "An API key header", fields: [{ key: "headerName", label: "Header name", placeholder: "X-API-Key", check: (v) => /^[A-Za-z0-9-]+$/.test(v.trim()) ? void 0 : "A header name: letters, digits and dashes." }, { key: "headerValue", label: "Header value", secret: true, check: required("the header value") }], headers: (v) => [{ name: v.headerName.trim(), value: v.headerValue }] },
      {
        id: "oauth",
        label: "OAuth client credentials",
        fields: [{ key: "tokenUrl", label: "Token URL", placeholder: "https://auth.example.com/oauth/token", check: (v) => /^https:\/\/\S+\.\S+/.test(v.trim()) ? void 0 : "An https token URL." }, { key: "clientId", label: "Client ID", check: required("the client ID") }, { key: "clientSecret", label: "Client secret", secret: true, check: required("the client secret") }, { key: "scope", label: "Scope (optional)", optional: true }],
        login: (v) => ({
          loginUrl: v.tokenUrl.trim(),
          postBody: `\`grant_type=client_credentials&client_id=\${username}&client_secret=\${password}${v.scope?.trim() ? `&scope=${encodeURIComponent(v.scope.trim())}` : ""}\``,
          username: v.clientId.trim(),
          password: v.clientSecret,
          tokenAttribute: "access_token",
          contentType: "form"
        })
      }
    ],
    streams: []
  }]
};
var VENDORS = [EXABEAM, GRAFANA, ELASTIC, DATADOG, DATABRICKS, XSIAM, NEWRELIC, SENTINEL, LOGSCALE, OPENSEARCH, GRAYLOG, JAEGER, CUSTOM];
var DEDICATED = VENDORS.filter((v) => !v.generic);
var GENERIC = VENDORS.filter((v) => v.generic);
var vendorById = (id) => VENDORS.find((v) => v.id === id);
function resolve(cfg) {
  const vendor = vendorById(cfg.vendor);
  const backend = vendor?.backends.find((b) => b.id === cfg.backend) ?? vendor?.backends[0];
  const stream = cfg.custom ? customStream(cfg.custom) : backend?.streams.find((s) => s.id === cfg.stream) ?? backend?.streams[0];
  return { vendor, backend, stream };
}
var xsiamCleanup = () => ` | extend _time=iff(todouble(_time) > 100000000000, todouble(_time) / 1000.0, todouble(_time)) | project-away sid`;
function vendorProblems(cfg) {
  const { vendor, stream } = resolve(cfg);
  if (!vendor || !stream)
    return [`Migrate from another tool: unknown tool "${cfg.vendor}".`];
  const who = `Migrate from ${vendor.name}`;
  const out = [];
  if (!cfg.provider)
    out.push(`${who}: connect to ${vendor.name} first (step 1 of the panel).`);
  if (stream.query && !stream.query.default && !cfg.query.trim())
    out.push(`${who}: enter the ${stream.query.label}.`);
  for (const p of stream.params ?? []) {
    const v = (cfg.params?.[p.key] ?? p.default ?? "").trim();
    const err2 = !v && !p.optional ? `enter the ${p.label.toLowerCase()}` : v && p.check ? p.check(v) : void 0;
    if (err2)
      out.push(`${who}: ${err2.replace(/\.$/, "")}.`);
  }
  if (cfg.custom) {
    const c = cfg.custom;
    if (!c.url.trim())
      out.push(`${who}: enter the endpoint path.`);
    if (!/\$\{startTime\}/.test(`${c.url} ${c.body ?? ""}`) || !/\$\{endTime\}/.test(`${c.url} ${c.body ?? ""}`))
      out.push(`${who}: put \${startTime} and \${endTime} in the endpoint or body, so each chunk asks for its own window.`);
  }
  return out;
}

// shared/sources/ddaa.ts
var RESTORE_KEEP_DAYS = 30;
var RESTORE_WARN_DAYS = 25;
var RESTORE_STABLE_CHECKS = 2;
var DDAA_ARGS = { index: "index", start: "startTime", end: "endTime", email: "email", id: "restoreId" };
var splIndex = (v) => /^[\w.:*-]+$/.test(v) ? v : JSON.stringify(v);
var kqlArg2 = (name, value) => `${name}='${value.replace(/'/g, "%27")}'`;
var ds = (id) => `dataset=${JSON.stringify(id)}`;
function restoreCountSpl(indexes) {
  const idx = indexes.map((i) => `index=${splIndex(i)}`);
  return `| tstats count where ${idx.length > 1 ? `(${idx.join(" OR ")})` : idx[0] ?? "index=*"}`;
}
function restoreCountQuery(dataset, indexes) {
  return `${ds(dataset)} query='${encodeSpl(restoreCountSpl(indexes)).replace(/'/g, "%27")}' startTime='{{earliest:epoch}}' endTime='{{latest:epoch}}' | summarize n=sum(tolong(count))`;
}
function ddaaQuery(dataset, index, extra = {}) {
  const role = dataset.replace(/^.*_(ddaa_\w+)$/, "$1");
  const parts = [ds(dataset), kqlArg2(DDAA_ARGS.index, index)];
  if (role !== "ddaa_status" && role !== "ddaa_clear")
    parts.push(`${DDAA_ARGS.start}='{{earliest:epoch}}'`, `${DDAA_ARGS.end}='{{latest:epoch}}'`);
  if (role === "ddaa_restore")
    parts.push(kqlArg2(DDAA_ARGS.email, extra.email ?? ""));
  if (role === "ddaa_clear")
    parts.push(kqlArg2(DDAA_ARGS.id, extra.restoreId ?? ""));
  return parts.join(" ");
}
function flat(row) {
  const out = {};
  const walk = (o, depth) => {
    if (!o || typeof o !== "object" || depth > 4)
      return;
    if (Array.isArray(o)) {
      if (o.length)
        walk(o[0], depth + 1);
      return;
    }
    for (const [k, v] of Object.entries(o)) {
      const key = k.split(".").pop().toLowerCase();
      if (v && typeof v === "object")
        walk(v, depth + 1);
      else if (!(key in out))
        out[key] = v;
    }
  };
  walk(row, 0);
  return out;
}
var num = (v) => v === void 0 || v === null || v === "" ? void 0 : Number.isFinite(Number(v)) ? Number(v) : void 0;
function normalizeRestoreStatus(v) {
  const s = String(v ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (!s)
    return void 0;
  if (/^(pending|queued|requested|scheduled)$/.test(s))
    return "Pending";
  if (/^(inprogress|running|restoring|started)$/.test(s))
    return "In progress";
  if (/^(success|succeeded|successful|complete|completed|done|restored)$/.test(s))
    return "Success";
  if (/^(cleared|clearing|deleted|removed)$/.test(s))
    return "Cleared";
  if (/^expired$/.test(s))
    return "Expired";
  if (/^(failed|failure|error|canceled|cancelled)$/.test(s))
    return "Failed";
  return void 0;
}
function readRestores(rows) {
  const out = [];
  for (const r of rows) {
    const f = flat(r);
    const status = normalizeRestoreStatus(f.status ?? f.state ?? f.restore_status ?? f.restorestatus);
    const idv = f.restore_id ?? f.restoreid ?? f.id ?? f.name ?? f.sid;
    const id = typeof idv === "string" || typeof idv === "number" ? String(idv) : void 0;
    const time = (v) => {
      const n4 = num(v);
      if (n4 !== void 0)
        return n4 > 1e12 ? Math.floor(n4 / 1e3) : n4;
      const ms2 = typeof v === "string" ? Date.parse(v) : NaN;
      return Number.isFinite(ms2) ? Math.floor(ms2 / 1e3) : void 0;
    };
    const earliest = time(f.earliest_time ?? f.earliest ?? f.start_time ?? f.start);
    const latest = time(f.latest_time ?? f.latest ?? f.end_time ?? f.end);
    if (status || id)
      out.push({ ...status ? { status } : {}, ...id ? { id } : {}, ...earliest !== void 0 ? { earliest } : {}, ...latest !== void 0 ? { latest } : {} });
  }
  return out;
}
function statusForRange(entries, earliest, latest) {
  const covering = entries.filter((e) => e.earliest !== void 0 && e.latest !== void 0 && e.earliest < latest && e.latest > earliest);
  return covering[covering.length - 1] ?? entries[entries.length - 1];
}
function countSaysReady(baseline, prev, count, stable2) {
  if (count <= baseline)
    return { ready: false, stable: 0 };
  const next = prev === count ? stable2 + 1 : 1;
  return { ready: next >= RESTORE_STABLE_CHECKS, stable: next };
}
function restoreExpiresAt(readyAtMs) {
  return readyAtMs + RESTORE_KEEP_DAYS * 864e5;
}
function restoreProblems(s, range, nowMs) {
  const rc = s.restore;
  if (!rc)
    return [];
  const out = [];
  if (!rc.indexes.length)
    out.push("Restore from DDAA: pick the archived indexes to restore (What to copy).");
  if (!rc.requestedAt)
    out.push('Restore from DDAA: press Restore in the walkthrough, or restore in Splunk Web and tick "I requested the restore".');
  if (!rc.countDataset)
    out.push("Restore from DDAA: connect to Splunk first, so the run can check when the restore is done.");
  if (range.latest * 1e3 > nowMs)
    out.push("Restore from DDAA: archived data is in the past, so end the time range before now.");
  if (!(rc.pollMinutes >= 1))
    out.push("Restore from DDAA: check Splunk at least every 1 minute or more.");
  if (!(rc.maxWaitHours >= 1))
    out.push("Restore from DDAA: wait at least 1 hour for the restore.");
  return out;
}

// shared/sources/splunk.ts
var SPLUNK_PARAMS = { spl: "query", start: "startTime", end: "endTime", sid: "sid", offset: "offset", count: "count" };
var SPLUNK_PAGE_DEFAULT = 1e4;
var SPLUNK_PAGE_MAX = 5e4;
var SPLUNK_INTERNAL_FIELDS = ["_bkt", "_cd", "_si", "_serial", "_indextime", "_sourcetype", "_subsecond", "_eventtype_color", "splunk_server", "splunk_server_group", "punct", "linecount", "timestartpos", "timeendpos", "date_hour", "date_mday", "date_minute", "date_month", "date_second", "date_wday", "date_year", "date_zone"];
var SPLUNK_TIME_FIELD = "_splunk_time";
var params = (s) => ({ ...SPLUNK_PARAMS, ...s.params });
var jobTool = (s) => s?.api === "xsiam" ? "XSIAM" : "Splunk";
var isXsiam = (s) => s?.api === "xsiam";
function pageSize(s, rowCap) {
  if (isXsiam(s))
    return XSIAM_LIMIT;
  const p = Math.min(SPLUNK_PAGE_MAX, Math.max(1, Math.floor(s.pageSize ?? SPLUNK_PAGE_DEFAULT)));
  return rowCap && rowCap > 0 ? Math.min(p, rowCap) : p;
}
function splForSearch(spl) {
  let s = spl.trim().replace(/^\|\s*/, "| ");
  if (!/^(search\b|\|)/i.test(s))
    s = `search ${s}`;
  if (new RegExp(`\\b${SPLUNK_TIME_FIELD}\\b`).test(s))
    return s;
  return `${s} | eval ${SPLUNK_TIME_FIELD}=_time`;
}
function splForCount(spl) {
  let s = spl.trim();
  if (!/^(search\b|\|)/i.test(s))
    s = `search ${s}`;
  return `${s} | stats count`;
}
function encodeSpl(spl) {
  return spl.replace(/%/g, "%25").replace(/&/g, "%26").replace(/\+/g, "%2B").replace(/'/g, "%27");
}
var arg = (name, value) => `${name}='${value.replace(/'/g, "%27")}'`;
var ds2 = (id) => `dataset=${JSON.stringify(id)}`;
function cleanupStage() {
  return ` | extend _time=coalesce(todouble(${SPLUNK_TIME_FIELD}), _time) | project-away ${[SPLUNK_TIME_FIELD, ...SPLUNK_INTERNAL_FIELDS].join(", ")}`;
}
function oneshotQuery(s) {
  const p = params(s);
  return `${ds2(s.dataset)} ${arg(p.spl, encodeSpl(splForSearch(s.spl)))} ${p.start}='{{earliest:epoch}}' ${p.end}='{{latest:epoch}}'${cleanupStage()}`;
}
function pagedQuery(s) {
  if (isXsiam(s))
    return `${ds2(s.resultsDataset ?? "")}${xsiamCleanup()}`;
  return `${ds2(s.resultsDataset ?? "")}${cleanupStage()}`;
}
function splunkRunQuery(s) {
  return s.mode === "paged" ? pagedQuery(s) : oneshotQuery(s);
}
function jobQuery(s) {
  if (isXsiam(s))
    return `${ds2(s.dataset)} ${kqlArg("query", templateValue(s.spl.trim()))} startTime='{{earliest:epoch_ms}}' endTime='{{latest:epoch_ms}}'`;
  const p = params(s);
  return `${ds2(s.dataset)} ${arg(p.spl, encodeSpl(splForSearch(s.spl)))} ${p.start}='{{earliest:epoch}}' ${p.end}='{{latest:epoch}}'`;
}
function statusQuery(s, sid) {
  return `${ds2(s.statusDataset ?? "")} ${arg(params(s).sid, sid)}`;
}
function pageQuery(s, sid, offset, size2) {
  if (isXsiam(s))
    return `${ds2(s.resultsDataset ?? "")} ${arg("sid", sid)}${xsiamCleanup()}`;
  const p = params(s);
  return `${ds2(s.resultsDataset ?? "")} ${arg(p.sid, sid)} ${p.offset}='${offset}' ${p.count}='${size2}'${cleanupStage()}`;
}
function pageRowCap(config) {
  const d = config.delivery;
  const applies = d === "search" || d === "direct" || d === "export" && config.export?.kind === "search" && !!config.export.tee;
  return applies && config.rowLimit > 0 ? config.rowLimit : void 0;
}
function runPageSize(config) {
  return pageSize(config.splunk ?? {}, pageRowCap(config));
}
function pagedSourceQuery(config, c) {
  const s = config.splunk;
  const st = c.splunk;
  if (st?.phase === "job" || !st)
    return jobQuery(s);
  if (!st.sid)
    throw new Error("A Splunk page needs the search job id (sid) first.");
  if (st.phase === "wait")
    return statusQuery(s, st.sid);
  return pageQuery(s, st.sid, st.offset ?? 0, runPageSize(config));
}
function isSplunkControl(config, c) {
  return config.splunk?.mode === "paged" && (!c.splunk || c.splunk.phase !== "page");
}
function splunkCountQuery(s) {
  const p = params(s);
  return `${ds2(s.dataset)} ${arg(p.spl, encodeSpl(splForCount(s.spl)))} ${p.start}='{{earliest:epoch}}' ${p.end}='{{latest:epoch}}' | summarize n=sum(tolong(count))`;
}
function readSid(rows) {
  for (const r of rows) {
    const v = r.sid ?? r.entry?.[0]?.name ?? r.name ?? r.reply;
    if (typeof v === "string" && v.trim())
      return v.trim();
  }
  return void 0;
}
function readStatus(rows) {
  for (const r0 of rows) {
    const entry = Array.isArray(r0.entry) ? r0.entry[0] : r0;
    const c = entry?.content ?? entry ?? {};
    const get = (k) => c[k] ?? r0[`content.${k}`] ?? r0[k];
    const xs = String(get("status") ?? "").toUpperCase();
    if (/^(PENDING|SUCCESS|PARTIAL_SUCCESS|FAIL|FAILED|CANCELED|CANCELLED)$/.test(xs)) {
      const n4 = Number(get("number_of_results"));
      const bad = /^(FAIL|FAILED|CANCELED|CANCELLED)$/.test(xs);
      const err2 = get("error");
      return { done: xs !== "PENDING", ...bad ? { failed: (typeof err2 === "string" ? err2 : err2?.message) || `XSIAM reports the query ${xs.toLowerCase()}.` } : {}, ...Number.isFinite(n4) ? { resultCount: n4 } : {} };
    }
    const state = String(get("dispatchState") ?? "").toUpperCase();
    const isDone = get("isDone");
    if (isDone === void 0 && !state)
      continue;
    const num4 = (v) => v === void 0 || v === null || v === "" ? void 0 : Number.isFinite(Number(v)) ? Number(v) : void 0;
    const failed = state === "FAILED" || isTrue(get("isFailed")) ? String(get("messages")?.map((m) => m.text ?? "").filter(Boolean).join(" ") || "Splunk reports the search job failed.") : void 0;
    return { done: isTrue(isDone) || state === "DONE" || !!failed, ...failed ? { failed } : {}, resultCount: num4(get("resultCount")), eventCount: num4(get("eventCount")) };
  }
  return void 0;
}
var isTrue = (v) => v === true || v === 1 || v === "1" || String(v).toLowerCase() === "true";
function splunkProblems(s, opts2 = {}) {
  const out = [];
  if (isXsiam(s)) {
    if (!s.spl.trim())
      out.push("Migrate from Cortex XSIAM: enter the XQL query.");
    if (/\b(timeframe|_time\s*(>|<|>=|<=)|config\s+timeframe)/i.test(s.spl))
      out.push("Migrate from Cortex XSIAM: take the time filter out of the XQL. Each chunk passes its own window.");
    if (!s.dataset || !s.resultsDataset)
      out.push("Migrate from Cortex XSIAM: connect to XSIAM first (step 1 of the panel).");
    return out;
  }
  if (!s.spl.trim())
    out.push("Migrate from Splunk: choose what to copy (one or more indexes, or your own Splunk search).");
  if (/\b(earliest|latest)\s*=/i.test(s.spl))
    out.push("Migrate from Splunk: take earliest= and latest= out of the SPL. Each chunk passes its own window.");
  if (!s.dataset)
    out.push("Migrate from Splunk: connect to Splunk (or, under Advanced, choose your own Splunk datasets).");
  if (s.mode === "paged" && s.dataset) {
    if (!s.resultsDataset)
      out.push("Migrate from Splunk: choose the dataset that reads the job's results.");
    if (opts2.verifyCounts && !s.statusDataset)
      out.push("Migrate from Splunk: Verify counts needs the status dataset (it reads Splunk's resultCount).");
    if (s.pageSize !== void 0 && (s.pageSize < 1 || s.pageSize > SPLUNK_PAGE_MAX))
      out.push(`Migrate from Splunk: page size must be 1 to ${numText(SPLUNK_PAGE_MAX)}.`);
  }
  return out;
}

// shared/sources/historySource.ts
var HISTORY_MAX_JOBS = 5e3;
var cleanId = (id) => id.replace(/["\\\s]/g, "");
function isJobId(id) {
  return /^\d{10,}\.[A-Za-z0-9]+$/.test(id.trim());
}
function isHistoryRun(config) {
  return config.source?.kind === "history";
}
function historyQuery(jobId) {
  return `dataset="$vt_results" jobId="${cleanId(jobId)}"`;
}
function chunkSourceQuery(config, chunk) {
  if (config.splunk?.mode === "paged" && chunk?.splunk?.phase === "page")
    return pagedSourceQuery(config, chunk);
  if (!isHistoryRun(config))
    return config.query;
  if (!chunk?.sourceJobId)
    throw new Error("A history run chunk needs the search job it reads.");
  return historyQuery(chunk.sourceJobId);
}
function historyChunks(source) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const j of source.jobs) {
    const id = cleanId(j.jobId);
    if (!id || seen.has(id))
      continue;
    seen.add(id);
    out.push({ id: `h${out.length + 1}`, earliest: j.earliest, latest: Math.max(j.latest, j.earliest + 1), status: "pending", attempts: 0, sourceJobId: id });
  }
  return out;
}
function validateHistory(config) {
  if (!isHistoryRun(config))
    return [];
  const out = [];
  const jobs = config.source.jobs;
  if (!jobs.length)
    out.push("Pick at least one search from Search history.");
  if (jobs.length > HISTORY_MAX_JOBS)
    out.push(`A history run takes at most ${numText(HISTORY_MAX_JOBS)} searches; pick fewer or start more than one run.`);
  const bad = jobs.filter((j) => !isJobId(j.jobId));
  if (bad.length)
    out.push(`These don't look like Cribl Search job ids: ${bad.slice(0, 5).map((j) => j.jobId).join(", ")}${bad.length > 5 ? ", \u2026" : ""}.`);
  if (config.delivery === "search")
    out.push("Sending history results needs a destination: Direct to Stream, Lake cache, Export to Lake or Export to Lakehouse. The results are already in Search history.");
  return out;
}

// shared/types/lake.ts
var ENGINE_SIZES = ["3xsmall", "2xsmall", "xsmall", "small", "medium", "large", "xlarge", "2xlarge"];

// shared/types/settings.ts
var DEFAULT_SETTINGS = {
  engine: "auto",
  // 1.3.74: gentle defaults (at most 3, 3 retries); 1.3.123: 2 at a time (was 1). Runs are also always held to what
  // Cribl Search allows (shared/plan/searchCapacity.ts, shared/engine/searchCap.ts).
  defaultConcurrency: 2,
  maxConcurrency: 3,
  retries: 3,
  pollIntervalSeconds: 3,
  backendPollSeconds: 10,
  jobTimeoutMinutes: 60,
  defaultRowLimit: 5e4,
  defaultTimeZone: "local",
  lakeId: "default",
  cacheRetentionDays: 7,
  exportClause: "export to lake {dataset}",
  sendGroup: "default",
  maxChunks: 1e3,
  maxChunksMode: "history",
  historyMarginPct: 10,
  keepRuns: 100,
  approvalBytes: 1e12,
  approvalSearchHours: 24,
  exportWaitForEach: true,
  exportPauseSeconds: 10,
  // 60 until 1.3.80
  exportMaxEvents: 5e5,
  runControl: "auto",
  // Search sharing: the same as DEFAULT_SHARING in shared/plan/sharing.ts (tests/sharing.test.ts checks).
  sharingMode: "ask",
  sharingBusyAt: 1,
  sharingQuietMinutes: 5,
  sharingAskSeconds: 30,
  sharingFairShare: true,
  // Stream cleanup: the same as DEFAULT_CLEANUP in shared/stream/streamObjects.ts (tests/streamObjects.test.ts checks).
  objectCleanupMode: "quiet",
  cleanupCollectors: "unused",
  cleanupRulesets: "keep",
  cleanupRoutes: "keep",
  cleanupUnusedDays: 7,
  cleanupQuietStart: 22,
  cleanupQuietEnd: 6,
  // Run archive: the same as archiveSettings({}) in shared/run/archive.ts (tests/archive.test.ts checks).
  archiveRuns: true,
  archiveKeep: 500,
  archiveDays: 90,
  alertFloodLimit: 60
};

// shared/plan/tags.ts
var DEFAULT_TAG_FIELD = "ss_tags";
var MAX_TAGS = 20;
var TAG_TOKENS = ["{YYmmddHH}", "{YYYYmmddHH}", "{YYYYmmdd}", "{run}"];
var TAG_VALUE = /^[A-Za-z0-9_.:\-{}]{1,128}$/;
function resolveTag(template, atMs, runId) {
  const iso2 = new Date(atMs).toISOString();
  const ymdh = iso2.slice(0, 13).replace(/[-T]/g, "");
  return template.replace(/\{YYYYmmddHH\}/g, ymdh).replace(/\{YYmmddHH\}/g, ymdh.slice(2)).replace(/\{YYYYmmdd\}/g, ymdh.slice(0, 8)).replace(/\{run\}/g, runId);
}
function resolveTags(tags, atMs, runId) {
  return { ...tags, values: [...new Set(tags.templates.map((t) => resolveTag(t.trim(), atMs, runId)).filter(Boolean))] };
}
function validateTags(tags) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tags.field))
    return `"${tags.field}" is not a valid field name for tags. Use letters, digits and underscores.`;
  if (["_time", "_raw", "sc_run", "sc_try"].includes(tags.field))
    return `"${tags.field}" can't hold tags; choose another field name.`;
  if (tags.templates.length > MAX_TAGS)
    return `Use at most ${MAX_TAGS} tags.`;
  const bad = tags.templates.find((t) => !TAG_VALUE.test(t.trim()));
  if (bad !== void 0)
    return `Tag "${bad}" can contain only letters, digits, _ . : - and tokens such as {YYmmddHH}, up to 128 characters.`;
  const token = tags.templates.flatMap((t) => t.match(/\{[^}]*\}/g) ?? []).find((t) => !TAG_TOKENS.includes(t));
  if (token)
    return `Unknown token ${token}. Use ${TAG_TOKENS.join(", ")}.`;
  return void 0;
}
function tagsStage(tags) {
  const values = tags?.values ?? [];
  if (!tags || !values.length)
    return void 0;
  return `extend ${tags.field}=pack_array(${values.map((v) => JSON.stringify(v)).join(", ")})`;
}

// shared/run/resume.ts
var RESUME_RIGHT_MAX = 4e4;
var MAX_PARTS = 64;
var RIGHT_SLACK_SECONDS = 86400;
var RESUME_SETTLE_MS = 3e4;
var RESUME_COUNT_TRIES = 5;
var KEY_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
var KEY_CANDIDATES = ["eventID", "eventId", "event_id", "EventID", "uuid", "guid", "id", "_id", "record_id", "RecordId", "requestID", "request_id"];
function validateKeyField(name) {
  if (!KEY_NAME.test(name))
    return `"${name}" can't be used as the event ID field. Use a top-level field of letters, digits and _ (such as eventID).`;
  return void 0;
}
function suggestKeyField(fields) {
  const have = new Set(fields);
  return KEY_CANDIDATES.find((f) => have.has(f));
}
function resumable(config) {
  return config.delivery === "export" && !!config.export?.tag && (!config.export.keyField || !validateKeyField(config.export.keyField));
}
function resumeSampleQuery(config, runId, c) {
  return `${writtenScope(config.export, runId, c)} | limit 1`;
}
function chunkTags(c) {
  return [...c.keptTags ?? [], ...c.cacheTag ? [c.cacheTag] : []];
}
function partFilter(key, part) {
  return part ? ` | where hash(tostring(${fieldRef(key)}), ${part.mod}) == ${part.rem}` : "";
}
function writtenScope(t, runId, c) {
  const e = c.earliest - RIGHT_SLACK_SECONDS;
  const l = c.latest + RIGHT_SLACK_SECONDS;
  return `dataset=${kqlString(t.datasetId)} earliest=${e} latest=${l} | where sc_run == ${kqlString(runId)} and sc_try in (${(c.skipTags ?? []).map(kqlString).join(", ")})${t.keyField ? partFilter(t.keyField, c.part) : ""}`;
}
function resumeStages(config, runId, c) {
  const t = config.export;
  if (!t?.keyField || !c.part && !c.skipTags?.length)
    return "";
  const key = t.keyField;
  const part = partFilter(key, c.part);
  if (!c.skipTags?.length)
    return part;
  return `${part} | join kind=leftanti (${writtenScope(t, runId, c)} | project ${key}) on ${key}`;
}
function resumeCountQuery(config, runId, c) {
  return `${writtenScope(config.export, runId, c)} | summarize n=count()`;
}
function partsFor(written) {
  return Math.min(MAX_PARTS, Math.max(1, Math.ceil(written / RESUME_RIGHT_MAX)));
}
function partitionChunk(c, k) {
  const mod = (c.part?.mod ?? 1) * k;
  const rem = c.part?.rem ?? 0;
  const step = c.part?.mod ?? 1;
  const ids = Array.from({ length: k }, (_, j) => `${c.id}p${j + 1}`);
  return ids.map((id, j) => ({
    id,
    earliest: c.earliest,
    latest: c.latest,
    status: "pending",
    attempts: 0,
    splitFrom: c.id,
    part: { mod, rem: rem + step * j },
    partOf: c.partOf ?? c.id,
    ...c.skipTags?.length ? { skipTags: [...c.skipTags] } : {},
    ...j === 0 && c.keptTags?.length ? { keptTags: [...c.keptTags] } : {}
  }));
}

// shared/plan/query.ts
var ENGINE_ID = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
var CUSTOM_URL_GROUP = "__url__";
var IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
var GROUP_ID = /^[A-Za-z0-9_.-]+$/;
var DATASET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,511}$/;
var RESERVED_FIELDS = ["_time", "sc_run", "sc_try", "sc_route"];
var MARKER_FIELD = "sc_route";
function markerFor(runId, key) {
  return `${runId}_${key}`;
}
function shortHash(text2) {
  let h = 2166136261;
  for (let i = 0; i < text2.length; i++) {
    h ^= text2.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
function sharedRouteKey(group, outputs, pipeline) {
  const via = pipeline && pipeline !== "passthru" ? `|${pipeline}` : "";
  return `shared_${shortHash(`${group || "default"}|${[...outputs].sort().join(",")}${via}`)}`;
}
function targetMarker(target2, runId, key) {
  const r = target2.routing;
  return r?.mode === "route" && r.reuse ? sharedRouteKey(target2.group, r.outputs, r.pipeline) : markerFor(runId, key);
}
function markerStage(target2, runId, key) {
  return target2.routing ? ` | extend ${MARKER_FIELD}=${kqlString(targetMarker(target2, runId, key))}` : "";
}
var kqlString = (value) => JSON.stringify(value);
function trimTrailingPipe(query) {
  return query.trim().replace(/\|\s*$/, "").trim();
}
function trimLeadingPipe(clause) {
  return clause.trim().replace(/^\|\s*/, "").trim();
}
function endsWithSend(query) {
  return /\|\s*send\b[^|]*$/i.test(query);
}
var TIME_TOKEN = /\{\{\s*(earliest|latest)\s*(?::\s*(iso|ms|epoch|epoch_ms|date)\s*)?\}\}/gi;
var ANY_TOKEN = /\{\{\s*(earliest|latest)\b[^}]*\}\}/i;
function hasTimeTokens(query) {
  return ANY_TOKEN.test(query);
}
function searchTimeSeconds(t, nowMs = Date.now()) {
  if (typeof t === "number")
    return t;
  const s = t.trim();
  if (/^now$/i.test(s))
    return Math.floor(nowMs / 1e3);
  if (/^-?\d+(\.\d+)?$/.test(s))
    return Number(s);
  const rel = s.match(/^-(\d+)\s*(s|m|h|d|w)$/i);
  if (rel)
    return Math.floor(nowMs / 1e3) - Number(rel[1]) * { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[rel[2].toLowerCase()];
  const ms2 = Date.parse(s);
  if (Number.isFinite(ms2))
    return Math.floor(ms2 / 1e3);
  throw new Error(`Can't fill {{earliest}} or {{latest}}: the time "${s}" isn't one the app reads. Use Unix seconds, ISO, now, or -24h.`);
}
function formatTime(sec, fmt2) {
  switch ((fmt2 ?? "iso").toLowerCase()) {
    case "epoch":
      return String(Math.floor(sec));
    case "epoch_ms":
      return String(Math.round(sec * 1e3));
    case "ms":
      return new Date(sec * 1e3).toISOString();
    case "date":
      return new Date(sec * 1e3).toISOString().slice(0, 10);
    default:
      return new Date(Math.floor(sec) * 1e3).toISOString().replace(/\.\d{3}Z$/, "Z");
  }
}
function fillTimeTokens(query, earliest, latest, nowMs = Date.now()) {
  if (!hasTimeTokens(query))
    return query;
  const e = searchTimeSeconds(earliest, nowMs);
  const l = searchTimeSeconds(latest, nowMs);
  const out = query.replace(TIME_TOKEN, (_m, which, fmt2) => formatTime(which.toLowerCase() === "earliest" ? e : l, fmt2));
  const left = out.match(ANY_TOKEN);
  if (left)
    throw new Error(`Unknown time token ${left[0]}. Use {{earliest}}, {{latest}}, or add :ms, :epoch, :epoch_ms or :date.`);
  return out;
}
function checkQuery(query, delivery) {
  const q2 = query.trim();
  const issues = [];
  if (!q2) {
    issues.push({ level: "error", message: "Enter a KQL query." });
    return issues;
  }
  if (/\b(earliest|latest)\s*=/i.test(q2)) {
    issues.push({
      level: "warning",
      message: "The query sets earliest or latest. Each chunk supplies its own time range, so remove these."
    });
  }
  try {
    fillTimeTokens(q2, 0, 1);
  } catch (e) {
    issues.push({ level: "error", message: e.message });
  }
  if (endsWithSend(q2) && delivery !== "search") {
    issues.push({
      level: "error",
      message: "Remove the send operator from the query. The app adds it from the Delivery settings."
    });
  }
  if (endsWithSend(q2) && delivery === "search") {
    issues.push({
      level: "warning",
      message: "This query sends data itself. Retried chunks can deliver events twice. Choose Direct to Stream or Lake cache instead."
    });
  }
  if (/\|\s*export\b/i.test(q2) && delivery === "export") {
    issues.push({ level: "error", message: "Remove the export operator from the query. The app adds it from the Delivery settings." });
  }
  if (/\|\s*(export|limit|take)\b/i.test(q2) && delivery === "lake") {
    issues.push({ level: "warning", message: "The Lake cache adds its own export stage. Avoid export, limit or take in the query." });
  }
  return issues;
}
function validateExtraField(field) {
  if (!IDENTIFIER.test(field.name))
    return `"${field.name}" is not a valid field name. Use letters, digits and underscores.`;
  if (RESERVED_FIELDS.includes(field.name))
    return `"${field.name}" is reserved by the app.`;
  return void 0;
}
var MAX_ROUTED_OUTPUTS = 10;
function validateSendTarget(target2) {
  if (target2.group === CUSTOM_URL_GROUP) {
    const url = (target2.url ?? "").trim();
    if (!url)
      return "Enter the ingest URL of your Cribl HTTP Source.";
    if (!/^https?:\/\/[^\s"]+$/i.test(url))
      return "Enter a full URL such as https://in.example.com:10200 (no spaces or quotes).";
    if (target2.routing?.mode === "route")
      return `Routing to Destinations needs a Worker Group. With a custom URL, choose "I'll set up Stream myself".`;
    return void 0;
  }
  if (target2.group && target2.group !== "default" && !GROUP_ID.test(target2.group))
    return "The Worker Group id contains invalid characters.";
  const r = target2.routing;
  if (r?.mode === "route") {
    if (!r.outputs.length)
      return `Choose at least one Stream Destination or add a Cribl Lake dataset, or choose "I'll set up Stream myself".`;
    if (r.outputs.length > MAX_ROUTED_OUTPUTS)
      return `Choose at most ${MAX_ROUTED_OUTPUTS} Stream Destinations.`;
    if (new Set(r.outputs).size !== r.outputs.length)
      return "A Stream Destination is listed twice.";
    if (r.outputs.some((o) => !/^[A-Za-z0-9_.:-]+$/.test(o)))
      return "A Stream Destination id contains invalid characters.";
    for (const l of r.lakeOutputs ?? []) {
      if (!DATASET_ID.test(l.datasetId))
        return `"${l.datasetId}" is not a valid Lake dataset name (letters, digits, _ and -).`;
      if (!r.outputs.includes(lakeOutputId(l.datasetId)))
        return `The Lake Destination for ${l.datasetId} is missing from the Destinations.`;
      if (l.create && !(l.create.retentionDays >= 1 && l.create.retentionDays <= 3650))
        return `Retention for the new Lake dataset ${l.datasetId} must be 1 to 3650 days.`;
      const layoutErr = validateLakeLayout(l.create);
      if (layoutErr)
        return `${l.datasetId}: ${layoutErr}`;
    }
    if (new Set((r.lakeOutputs ?? []).map((l) => l.datasetId)).size !== (r.lakeOutputs ?? []).length)
      return "The same Lake dataset is listed twice.";
    if (!["remove", "disable", "keep"].includes(r.cleanup))
      return "Choose what happens to the Route when the run ends.";
    if (r.pipeline !== void 0 && !/^[A-Za-z0-9_.:-]{1,512}$/.test(r.pipeline))
      return "The Pipeline id contains invalid characters.";
  }
  return void 0;
}
function validateLakeLayout(l) {
  if (!l)
    return void 0;
  if (l.format !== void 0 && l.format !== "json" && l.format !== "parquet")
    return "Choose Parquet or JSON for the new Lake dataset.";
  const p = l.partitions ?? [];
  if (p.length > 3)
    return "A Lake dataset takes at most 3 Lake Partitions.";
  if (new Set(p).size !== p.length)
    return "A Lake Partition is listed twice.";
  for (const f of p) {
    if (!IDENTIFIER.test(f))
      return `"${f}" is not a valid Lake Partition field. Use letters, digits and underscores.`;
    if (f === "_time")
      return "Lake datasets are already partitioned by _time; choose other fields as Lake Partitions.";
  }
  return void 0;
}
function validateExportTarget(t) {
  if (!t.datasetId.trim())
    return `Choose the ${t.kind === "lake" ? "Lake" : "Search"} dataset to export to.`;
  if (!DATASET_ID.test(t.datasetId))
    return "Dataset IDs can contain only letters, digits, underscores and hyphens.";
  if (t.create?.suffix && t.datasetId.length > 501)
    return "The dataset ID is too long to add the date and hour; shorten it to 501 characters or turn the suffix off.";
  if (t.kind === "lake" && t.lakeId && !DATASET_ID.test(t.lakeId))
    return "The Lake ID contains invalid characters.";
  if (t.create && !(t.create.retentionDays >= 1))
    return "Retention must be at least one day.";
  if (t.create && t.kind === "lake") {
    const err2 = validateLakeLayout(t.create);
    if (err2)
      return err2;
  }
  if (t.create && t.kind === "search") {
    if (!t.create.engineId?.trim())
      return "Choose the lakehouse engine for the new dataset, or create one.";
    if (!ENGINE_ID.test(t.create.engineId))
      return "Engine IDs start with a letter and contain only letters, digits and underscores.";
    if (t.create.engineId === "main")
      return "The engine ID main is reserved.";
    if (t.create.newEngine && !ENGINE_SIZES.includes(t.create.newEngine.tierSize))
      return "Choose a size for the new engine.";
    if (t.create.retentionDays > 3650)
      return "Search datasets keep data for at most 10 years (3650 days).";
  }
  if (t.create?.newEngine && t.kind !== "search")
    return "Only Search dataset exports can create an engine.";
  return void 0;
}
function exportClause(t) {
  const err2 = validateExportTarget(t);
  if (err2)
    throw new Error(err2);
  return `export to ${t.kind} ${datasetName(t.datasetId)}${t.tee ? " tee=true" : ""}`;
}
var datasetName = (id) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(id) ? id : kqlString(id);
function sendClause(target2) {
  const tee = target2.tee ? " tee=true" : "";
  if (target2.group === CUSTOM_URL_GROUP)
    return `send${tee} ${kqlString((target2.url ?? "").trim())}`;
  if (!target2.group || target2.group === "default")
    return `send${tee}`;
  if (!GROUP_ID.test(target2.group))
    throw new Error(`Invalid Worker Group id: ${target2.group}`);
  return `send${tee} group=${target2.group}`;
}
var EVENT_TIME_DIVISOR = { s: "1", ms: "1000", us: "1000000", ns: "1000000000" };
function fieldRef(name) {
  return `['${name}']`;
}
var EVENT_FIELD_NAME = /^[A-Za-z_@][\w@.-]*$/;
function validateEventTime(et2) {
  if (!EVENT_FIELD_NAME.test(et2.field))
    return `"${et2.field}" is not a valid field name. Use letters, digits, _, @, . and -.`;
  if (et2.field === "_time")
    return "Choose the field that holds the event\u2019s own time, not _time.";
  if (!["auto", "text", "s", "ms", "us", "ns"].includes(et2.unit))
    return "Choose how the event time field is written.";
  if (et2.zoneMinutes !== void 0 && (!Number.isInteger(et2.zoneMinutes) || et2.zoneMinutes < -720 || et2.zoneMinutes > 840))
    return "The time zone offset must be between -12:00 and +14:00.";
  return void 0;
}
var ZONE_SUFFIX_REGEX = "(z|Z|[+-][0-9][0-9]:?[0-9][0-9]|GMT|UTC)$";
function eventTimeValue(et2) {
  const err2 = validateEventTime(et2);
  if (err2)
    throw new Error(err2);
  const f = fieldRef(et2.field);
  const n4 = `todouble(${f})`;
  const num4 = et2.unit === "text" ? void 0 : et2.unit === "auto" ? `${n4} / iff(${n4} > 100000000000000000, 1000000000, iff(${n4} > 100000000000000, 1000000, iff(${n4} > 100000000000, 1000, 1)))` : EVENT_TIME_DIVISOR[et2.unit] === "1" ? n4 : `${n4} / ${EVENT_TIME_DIVISOR[et2.unit]}`;
  const t = `todouble(todatetime(${f}))`;
  const zone = et2.zoneMinutes ? `iff(tostring(${f}) matches regex "${ZONE_SUFFIX_REGEX}", ${t}, ${t} - ${et2.zoneMinutes * 60})` : t;
  const text2 = et2.unit === "auto" || et2.unit === "text" ? zone : void 0;
  const parts = [num4, text2].filter(Boolean);
  return parts.length === 1 ? parts[0] : `coalesce(${parts.join(", ")})`;
}
function eventTimeStage(et2) {
  const set = `extend _time=coalesce(${eventTimeValue(et2)}, _time)`;
  return et2.keepSource ? `extend _time_source=_time | ${set}` : set;
}
function withExtraFields(query, fields, tags, eventTime) {
  let q2 = query;
  if (eventTime)
    q2 = `${trimTrailingPipe(q2)} | ${eventTimeStage(eventTime)}`;
  if (fields.length) {
    for (const f of fields) {
      const err2 = validateExtraField(f);
      if (err2)
        throw new Error(err2);
    }
    q2 = `${trimTrailingPipe(q2)} | extend ${fields.map((f) => `${f.name}=${kqlString(f.value)}`).join(", ")}`;
  }
  const t = tagsStage(tags);
  if (t) {
    const err2 = validateTags(tags);
    if (err2)
      throw new Error(err2);
    q2 = `${trimTrailingPipe(q2)} | ${t}`;
  }
  return q2;
}
function resultsLimitPrefix(maxResults) {
  if (maxResults === void 0)
    return "";
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 1e7)
    throw new Error("The results limit must be a whole number from 1 to 10,000,000.");
  return `set max_results_per_search=${maxResults}; `;
}
function chunkQuery(config, runId, cacheTag, chunk) {
  if (config.delivery === "collect")
    return "";
  if (chunk && isSplunkControl(config, chunk))
    return pagedSourceQuery(config, chunk);
  return resultsLimitPrefix(config.maxResults) + chunkStages(config, runId, cacheTag, chunk);
}
function chunkStages(config, runId, cacheTag, chunk) {
  const base = withExtraFields(chunkSourceQuery(config, chunk), config.extraFields, config.tags, config.eventTime);
  switch (config.delivery) {
    case "search":
    case "collect":
      return base;
    case "direct":
      if (!config.send)
        throw new Error("Direct to Stream needs a send target.");
      return `${trimTrailingPipe(base)}${markerStage(config.send, runId, "send")} | ${sendClause(config.send)}`;
    case "lake": {
      if (!config.lake || !cacheTag)
        throw new Error("Lake cache runs need a dataset and a cache tag.");
      let exportStage = trimLeadingPipe(config.lake.exportClause).replaceAll("{dataset}", datasetName(config.lake.datasetId));
      if (config.lake.tee && !/\btee\s*=/i.test(exportStage))
        exportStage = `${trimTrailingPipe(exportStage)} tee=true`;
      return `${trimTrailingPipe(base)} | extend sc_run=${kqlString(runId)}, sc_try=${kqlString(cacheTag)} | ${exportStage}`;
    }
    case "export": {
      if (!config.export)
        throw new Error("Export runs need a dataset.");
      if (config.export.tag && !cacheTag)
        throw new Error("Tagged exports need an attempt tag.");
      const tags = config.export.tag ? ` | extend sc_run=${kqlString(runId)}, sc_try=${kqlString(cacheTag)}` : "";
      const resume = chunk && chunk.earliest !== void 0 && chunk.latest !== void 0 && config.export.tag ? resumeStages(config, runId, { earliest: chunk.earliest, latest: chunk.latest, skipTags: chunk.skipTags, part: chunk.part }) : "";
      return `${trimTrailingPipe(base)}${resume}${tags} | ${exportClause(config.export)}`;
    }
  }
}
function alertQuery(run, target2) {
  const leaves = run.chunks.filter((c) => c.status !== "split");
  const done = leaves.filter((c) => c.status === "completed").length;
  const failed = leaves.filter((c) => c.status === "failed").length;
  const fields = [
    `sourcetype=${kqlString("chunker:alert")}`,
    `run_id=${kqlString(run.id)}`,
    `run_name=${kqlString(run.config.name)}`,
    `status=${kqlString(run.status)}`,
    `delivery=${kqlString(run.config.delivery)}`,
    `chunks=${leaves.length}`,
    `chunks_completed=${done}`,
    `chunks_failed=${failed}`,
    `message=${kqlString(`Chunker run "${run.config.name}" finished ${run.status.replaceAll("_", " ")}: ${done} of ${leaves.length} chunks completed${failed ? `, ${failed} failed` : ""}.`)}`
  ];
  return `print ${fields.join(", ")} | ${sendClause({ group: target2.group, url: target2.url, tee: false })}`;
}
function writesAsItRuns(delivery) {
  return delivery === "direct" || delivery === "export" || delivery === "collect";
}
function exportCountQuery(datasetId, runId) {
  return `cribl dataset=${kqlString(datasetId)} | where sc_run == ${kqlString(runId)} | summarize n=count() by sc_try`;
}
function exportCleanQuery(datasetId, runId, supersededTags, finalTags) {
  const base = `dataset=${kqlString(datasetId)} | where sc_run == ${kqlString(runId)}`;
  if (supersededTags.length && supersededTags.length <= finalTags.length) {
    return `${base} | where sc_try !in (${supersededTags.map(kqlString).join(", ")})`;
  }
  return `${base}${cacheTagFilter(finalTags)}`;
}
function cacheTagFilter(tags) {
  if (!tags.length)
    return " | where false";
  return ` | where sc_try in (${tags.map(kqlString).join(", ")})`;
}
function verifyQuery(datasetId, tags) {
  return `cribl dataset=${kqlString(datasetId)}${cacheTagFilter(tags)} | summarize n=count() by sc_try`;
}
function finalSendQuery(datasetId, tags, target2, maxResults, runId) {
  const marker = runId ? markerStage(target2, runId, "send") : "";
  return `${resultsLimitPrefix(maxResults)}cribl dataset=${kqlString(datasetId)}${cacheTagFilter(tags)} | project-away sc_run, sc_try${marker} | ${sendClause(target2)}`;
}
function newCacheTag(runId, chunkId, attempt) {
  return `${runId}-${chunkId}-${attempt}`;
}
var DS_VALUE = String.raw`("(?:[^"\\]|\\.)*"|[A-Za-z0-9_*-]+)`;
var DS_GROUP = new RegExp(String.raw`\(\s*dataset\s*=\s*${DS_VALUE}(?:\s+or\s+dataset\s*=\s*${DS_VALUE})+\s*\)`, "i");

// shared/sources/httpProvider.ts
function readProvider(raw) {
  const o = raw;
  if (!o || typeof o.id !== "string")
    return void 0;
  const eps = Array.isArray(o.availableEndpoints) ? o.availableEndpoints : [];
  return {
    id: o.id,
    endpoints: eps.filter((e) => !!e && typeof e === "object").map((e) => ({
      name: String(e.name ?? ""),
      url: typeof e.url === "string" ? e.url : void 0,
      method: typeof e.method === "string" ? e.method : void 0,
      body: typeof e.body === "string" ? e.body : void 0,
      dataField: typeof e.dataField === "string" ? e.dataField : void 0,
      headers: Array.isArray(e.headers) ? e.headers : void 0
    }))
  };
}

// shared/stream/breakers.ts
var DEFAULT_MAX_EVENT_BYTES = 51200;
var RECORD_MAX_EVENT_BYTES = 134217728;
var str = (v) => typeof v === "string" && v ? v : void 0;
function parseRulesets(items) {
  if (!Array.isArray(items))
    return [];
  const out = [];
  for (const it of items) {
    const id = str(it?.id);
    if (!id)
      continue;
    const rules = (Array.isArray(it.rules) ? it.rules : []).map((r) => ({
      name: str(r?.name) ?? "(unnamed rule)",
      ...str(r?.type) ? { type: str(r.type) } : {},
      ...str(r?.condition) ? { condition: str(r.condition) } : {},
      ...str(r?.jsonArrayField) ? { jsonArrayField: str(r.jsonArrayField) } : {},
      ...typeof r?.maxEventBytes === "number" && r.maxEventBytes > 0 ? { maxEventBytes: r.maxEventBytes } : {},
      ...r?.disabled === true ? { disabled: true } : {}
    }));
    out.push({ id, ...str(it.description) ? { description: str(it.description) } : {}, rules, ...Array.isArray(it.rules) ? { raw: it.rules } : {}, ...str(it.lib) ? { lib: str(it.lib) } : {} });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
var named = (re) => (r) => re.test(r.name);
var KINDS = {
  cloudtrail: {
    label: "AWS CloudTrail",
    match: /cloudtrail/,
    rule: (r) => r.type === "json_array" && /^records$/i.test(r.jsonArrayField ?? "") || /cloudtrail/i.test(r.name),
    shipped: ["AWS Ruleset"],
    build: "a rule of type JSON Array with Array field Records (timestamp field eventTime)"
  },
  vpcflow: { label: "AWS VPC Flow Logs", match: /vpc[-_ ]?flow|flowlogs|vpcflowlogs/, rule: named(/vpc/i), shipped: ["AWS Ruleset"], build: "a rule for VPC Flow Logs (one record per line, with the header line skipped)", defaultOk: true },
  alb: { label: "AWS ALB access logs", match: /elasticloadbalancing.*app\.|(^|[^a-z])alb([^a-z]|$)/, rule: named(/alb/i), shipped: ["AWS Ruleset"], build: "a rule for ALB access logs", defaultOk: true },
  elb: { label: "AWS ELB access logs", match: /elasticloadbalancing|(^|[^a-z])elb([^a-z]|$)/, rule: named(/elb/i), shipped: ["AWS Ruleset"], build: "a rule for ELB access logs", defaultOk: true },
  cloudfront: { label: "AWS CloudFront logs", match: /cloudfront/, rule: named(/cloudfront/i), shipped: ["AWS Ruleset"], build: "a rule for CloudFront logs (header lines start with #)", defaultOk: true },
  csv: { label: "CSV files", match: /\.csv(\.gz)?$|\.csv\//, rule: (r) => r.type === "csv" || /csv/i.test(r.name), shipped: ["CSV Ruleset"], build: "a rule of type CSV", defaultOk: false },
  ndjson: { label: "NDJSON", match: /\.ndjson|\.jsonl/, rule: (r) => r.type === "json" || /ndjson/i.test(r.name), shipped: ["Cribl"], build: "", defaultOk: true }
};
var WINDOW_SECONDS = { "24h": 86400, "7d": 7 * 86400, "30d": 30 * 86400 };
var slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "x";
function appRulesetId(spec) {
  if (spec.copyOf)
    return `chunker_${slug(spec.copyOf.from)}_large${spec.copyOf.opened?.length ? `_${rulesHash([...spec.copyOf.opened].sort())}` : ""}`;
  if (spec.lines)
    return "chunker_lines_large";
  return `chunker_json_array_${slug(spec.arrayField)}${spec.timeField ? `_${slug(spec.timeField)}` : ""}`;
}
var madeFor = (f = "stream") => f === "search" ? "Made by the Chunker app for Search datasets" : "Made by the Chunker app for Stream Replay";
function buildAppRuleset(spec, opts2 = {}) {
  const made = madeFor(opts2.for);
  if (spec.copyOf) {
    const c = spec.copyOf;
    return {
      id: appRulesetId(spec),
      lib: "custom",
      description: `${made}: a copy of ${c.from} with every rule's Max event bytes at ${numText(RECORD_MAX_EVENT_BYTES)}${c.opened?.length ? ` and ${c.opened.join(", ")} applying to every file` : ""}.`,
      tags: "chunker",
      // Cribl's own rules may leave `type` out (regex is the default), but Stream requires it on a custom ruleset (live, 2026-12-21).
      rules: c.rules.map((r) => ({ ...r, type: typeof r.type === "string" && r.type ? r.type : "regex", maxEventBytes: RECORD_MAX_EVENT_BYTES, ...c.opened?.includes(String(r.name)) ? { condition: "true" } : {} }))
    };
  }
  if (spec.lines) {
    return {
      id: appRulesetId(spec),
      lib: "custom",
      description: `${made}: one event per line, up to ${numText(RECORD_MAX_EVENT_BYTES)} bytes each.`,
      tags: "chunker",
      rules: [{
        name: "Large lines",
        condition: "true",
        type: "regex",
        timestampAnchorRegex: "/^/",
        timestamp: { type: "auto", length: 150 },
        timestampTimezone: "utc",
        maxEventBytes: RECORD_MAX_EVENT_BYTES,
        eventBreakerRegex: "/[\\n\\r]+(?!\\s)/",
        disabled: false
      }]
    };
  }
  return {
    id: appRulesetId(spec),
    lib: "custom",
    description: `${made}: one event per item of ${spec.arrayField}.`,
    tags: "chunker",
    rules: [{
      name: `JSON Array ${spec.arrayField}`,
      condition: "true",
      type: "json_array",
      timestampAnchorRegex: "/^/",
      timestamp: { type: "auto", length: 150 },
      timestampTimezone: "utc",
      maxEventBytes: RECORD_MAX_EVENT_BYTES,
      jsonExtractAll: false,
      eventBreakerRegex: "/[\\n\\r]+(?!\\s)/",
      jsonArrayField: spec.arrayField,
      ...spec.timeField ? { jsonTimeField: spec.timeField } : {},
      disabled: false
    }]
  };
}
function sameRuleset(have, want) {
  if (!have)
    return false;
  const key = (r) => JSON.stringify((Array.isArray(r.rules) ? r.rules : []).map((x) => [x.type, x.condition, x.jsonArrayField, x.jsonTimeField ?? null, x.maxEventBytes, x.disabled === true]));
  return key(have) === key(want);
}
var isBreakersFile = (path) => /(^|\/)local\/cribl\/breakers\.yml$/.test(path);
function ownRuleset(source) {
  return source.kind === "lake" ? void 0 : source.newRuleset;
}
function collectorRulesets(source) {
  if (source.kind === "lake")
    return [];
  const own = source.newRuleset ? [appRulesetId(source.newRuleset)] : [];
  return [...own, ...(source.breakerRulesets ?? []).filter((r) => !own.includes(r))];
}
function rulesHash(ids) {
  let h = 2166136261;
  const t = ids.join("|");
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36).slice(0, 6);
}
function rulesetWhat(spec) {
  const max2 = numText(RECORD_MAX_EVENT_BYTES);
  if (spec.copyOf)
    return `a copy of ${spec.copyOf.from} (${spec.copyOf.rules.length} rule${spec.copyOf.rules.length === 1 ? "" : "s"}) with every rule's Max event bytes at ${max2}${spec.copyOf.opened?.length ? `, and ${spec.copyOf.opened.join(", ")} applying to every file` : ""}`;
  return spec.lines ? `one event per line, up to ${max2} bytes each` : `one event per item of ${spec.arrayField}${spec.timeField ? `, with each event's time from ${spec.timeField}` : ""}, up to ${max2} bytes each`;
}
function conditionMisses(cond, where) {
  const m = (cond ?? "").match(/^\/(.+)\/[a-z]*\.test\(\s*source\s*\)$/);
  if (!m || where === void 0)
    return false;
  try {
    return !new RegExp(m[1]).test(where);
  } catch {
    return false;
  }
}
function copyRuleset(r, opts2 = {}) {
  const raw = r.raw ?? r.rules.map((x) => ({ ...x }));
  const opened = r.rules.filter((x) => !x.disabled && (opts2.rule ? opts2.rule(x) : true) && conditionMisses(x.condition, opts2.where)).map((x) => x.name);
  const small = r.rules.filter((x) => !x.disabled && (x.maxEventBytes ?? DEFAULT_MAX_EVENT_BYTES) < RECORD_MAX_EVENT_BYTES);
  const changes = [
    ...small.length ? [`raised Max event bytes from ${[...new Set(small.map((x) => numText(x.maxEventBytes ?? DEFAULT_MAX_EVENT_BYTES)))].join(" / ")} to ${numText(RECORD_MAX_EVENT_BYTES)} on ${small.length === r.rules.length ? "every rule" : small.map((x) => x.name).join(", ")}`] : [],
    ...opened.length ? [`made ${opened.join(", ")} apply to every file (${opened.length === 1 ? "its condition doesn't" : "their conditions don't"} match ${opts2.where})`] : []
  ];
  return { spec: { arrayField: "", copyOf: { from: r.id, rules: raw, ...opened.length ? { opened } : {} } }, changes };
}

// shared/stream/collectSetup.ts
var TOKEN = /\$\{/;
function splitBucketTemplate(template, path, region) {
  const t = template.trim().replace(/^s3:\/\//, "");
  const slash = t.indexOf("/");
  const bucket = slash < 0 ? t : t.slice(0, slash);
  if (!bucket || TOKEN.test(bucket))
    return void 0;
  const rest = path?.trim() ? path.trim() : slash < 0 ? "" : t.slice(slash + 1);
  const clean = rest.replace(/^\/+/, "");
  return { bucket, path: clean ? `/${clean}` : "", ...region ? { region } : {} };
}
function providerAuth(provider) {
  if (!provider)
    return { kind: "unknown" };
  const method = String(provider.awsAuthenticationMethod ?? "auto");
  const arn = typeof provider.assumeRoleArn === "string" ? provider.assumeRoleArn.trim() : "";
  const ext = typeof provider.assumeRoleExternalId === "string" ? provider.assumeRoleExternalId.trim() : "";
  const base = method === "manual" || method === "secret" ? "keys" : "auto";
  if (provider.enableAssumeRole !== false && arn)
    return { kind: "role", roleArn: arn, ...ext ? { externalId: ext } : {}, base };
  return base === "keys" ? { kind: "keys" } : { kind: "auto" };
}
function s3Providers(providers, datasets) {
  return providers.filter((p) => p.type === "s3" && typeof p.id === "string").map((p) => ({
    id: p.id,
    ...typeof p.description === "string" && p.description ? { description: p.description } : {},
    ...typeof p.region === "string" && p.region ? { region: p.region } : {},
    auth: providerAuth({ awsAuthenticationMethod: p.awsAuthenticationMethod, enableAssumeRole: p.enableAssumeRole, assumeRoleArn: p.assumeRoleArn, assumeRoleExternalId: p.assumeRoleExternalId }),
    datasets: datasets.filter((d) => d.type === "s3" && d.provider === p.id && typeof d.id === "string").map((d) => d.id).sort()
  })).sort((a, b) => a.id.localeCompare(b.id));
}
function searchS3Source(dataset, provider) {
  const notes = [];
  const locations2 = [];
  const add = (bucket, path, region, scheme, filters) => {
    if (typeof bucket !== "string" || !bucket)
      return;
    const loc = splitBucketTemplate(bucket, typeof path === "string" ? path : void 0, typeof region === "string" ? region : typeof provider?.region === "string" ? provider.region : void 0);
    if (!loc) {
      notes.push(`The bucket name in "${bucket}" is itself a template; a Stream S3 Collector reads one bucket, so choose it under An S3 bucket instead.`);
      return;
    }
    const fs = Array.isArray(filters) ? filters : [];
    const splunk = scheme === "ddss" || fs.some((f) => /splunk_journal/i.test(f.dataTypeId ?? "") || /journal\.zst/i.test(f.filter ?? ""));
    const narrow = fs.map((f) => f.filter).filter((f) => !!f && f !== "**" && f !== "*");
    if (narrow.length && !splunk)
      notes.push(`Cribl Search reads only the files matching ${narrow.join(", ")} under s3://${loc.bucket}${loc.path}; the Collector reads every file under its path, so narrow the path if other files sit there.`);
    if (splunk)
      notes.push(`${loc.bucket} is partitioned as Splunk DDSS (Splunk journal files). Cribl Search reads them with its Splunk journal datatype; check that the Stream Collector's Event Breakers can read them with Check access and a short run first.`);
    if (!locations2.some((l) => l.bucket === loc.bucket && l.path === loc.path))
      locations2.push(loc);
  };
  const paths = Array.isArray(dataset.paths) ? dataset.paths : [];
  for (const p of paths)
    add(p.bucket, p.path, p.region, p.partitioningScheme, p.filters);
  if (!paths.length)
    add(dataset.bucket, dataset.path, dataset.region, dataset.partitioningScheme);
  for (const p of Array.isArray(dataset.extraPaths) ? dataset.extraPaths : [])
    add(p.bucket, p.path, p.region ?? dataset.region);
  const auth = providerAuth(provider);
  if (auth.kind === "keys")
    notes.push("Its provider signs in with access keys, which the app never copies (Cribl hides them anyway). Save an S3 Collector with the keys, or a secret, in Stream, then choose A saved Collector.");
  if (auth.kind === "role" && auth.base === "keys")
    notes.push("Its provider assumes the role with access keys as the base sign-in. Cribl-managed Workers use their own AWS role as the base instead, so the role must trust the Worker Group (see the trust policy step).");
  const types = [...new Set(paths.flatMap((p) => (Array.isArray(p.filters) ? p.filters : []).map((f) => f.dataTypeId).filter((d) => !!d)))];
  const rulesets = Array.isArray(dataset.breakerRulesets) ? dataset.breakerRulesets.filter((r) => typeof r === "string") : [];
  if (types.length)
    notes.push(`Search's Datatypes (${types.join(", ")}) don't carry over: the Collector breaks events with Stream's Event Breakers (Cribl's defaults handle JSON, CSV and most logs). Check a short run's events before a long one.`);
  return { datasetId: String(dataset.id ?? ""), provider: typeof dataset.provider === "string" ? dataset.provider : void 0, locations: locations2, auth, rulesets: types.length ? [] : rulesets, types, notes };
}
function identityFromEnv(env) {
  if (!env)
    return {};
  const cfg = String(env.CRIBL_CLOUD_TENANT_CONFIG ?? "");
  const m = cfg.match(/^s3:\/\/[^/]+\/(\d{12})\/[^/]+\/([^/]+)/);
  const account = typeof env.ACCOUNTID === "string" && /^\d{12}$/.test(env.ACCOUNTID) ? env.ACCOUNTID : m?.[1];
  const workspace = typeof env.CRIBL_WORKSPACE_NAME === "string" && env.CRIBL_WORKSPACE_NAME ? env.CRIBL_WORKSPACE_NAME : m?.[2];
  return { ...account ? { account } : {}, ...workspace ? { workspace } : {} };
}
var ROLE_ARN = /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/;
var EXTERNAL_ID = /^[\w+=,.@:/-]{2,1224}$/;
function savedS3(job) {
  const c = job?.collector;
  if (c?.type !== "s3" || !c.conf)
    return void 0;
  const s = (k) => typeof c.conf[k] === "string" && c.conf[k] ? String(c.conf[k]) : void 0;
  const bucket = s("bucket")?.replace(/^(['"`])(.*)\1$/, "$2");
  return { bucket, path: s("path"), region: s("region"), method: s("awsAuthenticationMethod") ?? "auto", roleArn: c.conf.enableAssumeRole ? s("assumeRoleArn") : void 0, externalId: c.conf.enableAssumeRole ? s("assumeRoleExternalId") : void 0 };
}
function principalFromError(message) {
  const m = message?.match(/arn:(aws[a-z-]*):sts::(\d{12}):assumed-role\/([\w+=,.@-]+)\//);
  return m ? `arn:${m[1]}:iam::${m[2]}:role/${m[3]}` : void 0;
}
function collectErrorAdvice(message, ctx = {}) {
  if (!message)
    return void 0;
  const m = message;
  if (/not authorized to perform:?\s*sts:AssumeRole|AssumeRole.*(denied|not authorized)|sts:AssumeRole/i.test(m)) {
    const who = principalFromError(m);
    return `AWS refused to let ${ctx.group ? `${ctx.group}'s Workers` : "the Workers"}${who ? ` (${who})` : ""} assume ${ctx.roleArn ?? "the role"}: add ${who ?? "the Worker Group's ARN (Cribl.Cloud, Access > Trust)"} to the role's trust policy, with the same External ID. New run's Collector setup shows the statement.`;
  }
  if (/kms|KMS\.|decrypt/i.test(m))
    return "The objects are KMS-encrypted: allow kms:Decrypt on that key for the role, and in the key's policy.";
  if (/NoSuchBucket|bucket does not exist/i.test(m))
    return `There is no bucket ${ctx.bucket ?? "by that name"}: check the name.`;
  if (/PermanentRedirect|AuthorizationHeaderMalformed|wrong region|region .* is wrong|\b301\b/i.test(m))
    return "The bucket is in another region: set the Collector's region to the bucket's.";
  if (/InvalidAccessKeyId|SignatureDoesNotMatch|ExpiredToken|Could not load credentials|Missing credentials|CredentialsError/i.test(m))
    return "The Workers have no usable AWS sign-in: on Azure-based or hybrid groups without an AWS identity, save the Collector with access keys (or a secret) in Stream; for keys, check they are current.";
  if (/AccessDenied|Access Denied|\b403\b|Forbidden/i.test(m))
    return `AWS denied reading ${ctx.bucket ? `s3://${ctx.bucket}` : "the bucket"}: the role${ctx.roleArn ? ` ${ctx.roleArn}` : ""} (or a bucket policy) must allow s3:ListBucket on the bucket and s3:GetObject on the objects. New run's Collector setup shows the policy.`;
  return void 0;
}

// shared/stream/landing.ts
var jsString = (t) => `'${t.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
function landFields(land) {
  if (!land || land.kind !== "lakehouse" || !land.dataset)
    return [];
  return [{ name: "dataset", value: jsString(land.dataset) }, ...land.datatype ? [{ name: "datatype", value: jsString(land.datatype) }] : []];
}
function withLandFields(input, land) {
  const add = landFields(land);
  if (!add.length)
    return input;
  const names = new Set(add.map((f) => f.name));
  const have = Array.isArray(input.metadata) ? input.metadata.filter((m) => !names.has(String(m?.name))) : [];
  return { ...input, metadata: [...have, ...add] };
}
function widenEarliest(earliestSec, nowSec) {
  return `-${Math.max(1, Math.ceil((nowSec - earliestSec) / 86400)) + 7}d`;
}
function newDatasetRange(runEarliestSec, nowSec) {
  return { earliest: widenEarliest(runEarliestSec, nowSec), latest: "7d" };
}
var LAND_ID = /^[A-Za-z0-9][A-Za-z0-9_]{0,99}$/;
function validateLand(land, output) {
  if (!land)
    return [];
  const out = [];
  const what = land.kind === "lake" ? "Cribl Lake dataset" : "Lakehouse dataset";
  if (!land.dataset.trim())
    out.push(`Stream Replay: choose the ${what}, or name a new one.`);
  else if (land.create && !LAND_ID.test(land.dataset))
    out.push(`Stream Replay: "${land.dataset}" can't be a ${what} name (letters, digits and _, starting with a letter or digit).`);
  if (land.kind === "lakehouse") {
    if (land.create && !land.engine)
      out.push("Stream Replay: choose the Lakehouse engine for the new dataset.");
    if (!output)
      out.push("Stream Replay: the Worker Group has no Lakehouse Destination (type Cribl Search) to send through. Add one in Stream first.");
  }
  if (land.create && !(land.create.retentionDays >= 1))
    out.push(`Stream Replay: the new ${what} needs a retention of at least a day.`);
  return out;
}
function landText(land) {
  const name = land.create?.suffix && !land.create.baseId ? `${land.dataset}_YYYYmmddHH` : land.dataset;
  return land.kind === "lake" ? `Cribl Lake dataset ${name}${land.create ? " (new)" : ""}${land.datatype ? `, read as ${land.datatype}` : ""}` : `Lakehouse dataset ${name}${land.engine ? ` on engine ${land.engine}` : ""}${land.create ? " (new)" : ""}${land.datatype ? `, datatype ${land.datatype}` : ""}`;
}

// shared/stream/collect.ts
var COLLECTOR_PREFIX = "chunker_";
function collectorId(source) {
  if (source.kind === "saved")
    return source.id;
  const slug2 = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  if (source.kind === "lake")
    return `${COLLECTOR_PREFIX}lake_${slug2(source.dataset)}`;
  const rules = collectorRulesets(source);
  return `${COLLECTOR_PREFIX}s3_${slug2(`${source.bucket}_${source.path ?? ""}`)}${rules.length ? `_b${rulesHash(rules)}` : ""}`;
}
var jsString2 = (t) => `'${t.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
function buildCollector(source, description) {
  const collector = source.kind === "lake" ? { type: "cribl_lake", conf: { storageLocationId: "cribl_lake", dataset: source.dataset }, destructive: false } : {
    type: "s3",
    conf: {
      bucket: jsString2(source.bucket),
      path: source.path ?? "",
      ...source.region ? { region: source.region } : {},
      // The Workers' own IAM role (auto); with an ARN, Stream assumes that role on top of it.
      awsAuthenticationMethod: "auto",
      ...source.assumeRoleArn ? { enableAssumeRole: true, assumeRoleArn: source.assumeRoleArn, ...source.externalId ? { assumeRoleExternalId: source.externalId } : {}, durationSeconds: 3600 } : {},
      recurse: true
    },
    destructive: false
  };
  return {
    id: collectorId(source),
    type: "collection",
    description,
    ttl: "4h",
    ignoreGroupJobsLimit: false,
    removeFields: [],
    resumeOnBoot: false,
    schedule: {},
    streamtags: ["chunker"],
    workerAffinity: false,
    collector,
    input: { type: "collection", staleChannelFlushMs: 1e4, sendToRoutes: true, preprocess: { disabled: true }, throttleRatePerSec: "0", ...collectorRulesets(source).length ? { breakerRulesets: collectorRulesets(source) } : {} }
  };
}
var LAKE_RULESET = "Cribl";
function needsLakeRuleset(job) {
  if (job.collector?.type !== "cribl_lake")
    return false;
  const r = job.input?.breakerRulesets;
  return !Array.isArray(r) || r.length === 0;
}
function sameCollector(have, want) {
  const a = have?.collector;
  const b = want.collector;
  if (!a || a.type !== b.type)
    return false;
  const rules = (j) => JSON.stringify(j?.input?.breakerRulesets ?? []);
  return Object.entries(b.conf).every(([k, v]) => JSON.stringify(a.conf?.[k]) === JSON.stringify(v)) && rules(have) === rules(want);
}
function runBody(job, cfg, earliest, latest, mode = "run") {
  const { history: _h, savedState: _s, ...rest } = job;
  const input = withLandFields({ ...job.input }, cfg.land);
  if (needsLakeRuleset(job))
    input.breakerRulesets = [LAKE_RULESET];
  const forRun = cfg.source?.kind === "saved" ? collectorRulesets(cfg.source) : [];
  if (forRun.length)
    input.breakerRulesets = forRun;
  if (cfg.output) {
    input.sendToRoutes = false;
    input.output = cfg.output;
    input.pipeline = cfg.pipeline ?? "passthru";
  }
  return { ...rest, input, run: { ...job.run, mode, timeRangeType: "absolute", earliest, latest } };
}
function readCollectStats(stats) {
  const out = {};
  const n4 = (k) => typeof stats?.[k] === "number" ? stats[k] : void 0;
  out.read = n4("discoveredEvents");
  out.filtered = n4("filteredEvents");
  out.events = n4("collectedEvents");
  out.bytes = n4("collectedBytes");
  out.discovered = n4("totalResults");
  const walk = (o, path) => {
    if (!o || typeof o !== "object")
      return;
    for (const [k, v] of Object.entries(o)) {
      const name = `${path}${k}`.toLowerCase();
      if (typeof v === "number") {
        if (out.events === void 0 && /event/.test(name) && !/discover|fail|drop/.test(name))
          out.events = v;
        if (out.bytes === void 0 && /bytes/.test(name) && !/discover|fail|drop/.test(name))
          out.bytes = v;
        if (out.discovered === void 0 && /discover|result/.test(name) && !/complete|bytes|fail|event/.test(name))
          out.discovered = v;
      } else if (k !== "state" && k !== "tasks")
        walk(v, `${name}.`);
    }
  };
  walk(stats, "");
  for (const k of ["events", "bytes", "discovered", "read", "filtered"])
    if (out[k] === void 0)
      delete out[k];
  return out;
}
function collectStatus(info) {
  switch (info.state) {
    case "finished":
      return (info.tasks?.failed ?? 0) > 0 || (info.tasks?.orphaned ?? 0) > 0 ? "failed" : "completed";
    case "cancelled":
      return "canceled";
    case "failed":
    case "orphaned":
      return "failed";
    default:
      return "running";
  }
}
var WORKERS_SETTLE_MIN_MS = 3e4;
var WORKERS_STEADY_MS = 2e4;
function workersSettled(workers, commit) {
  if (!workers.length)
    return { ok: false, why: "no Worker is connected" };
  const same = (v) => !!v && (v.startsWith(commit) || commit.startsWith(v));
  const old = workers.filter((w) => w.version !== void 0 && !same(w.version));
  const sick = workers.filter((w) => w.status !== "healthy");
  if (!old.length && !sick.length)
    return { ok: true };
  const parts = [
    old.length ? `${old.length} of ${workers.length} Workers still run an older version` : "",
    sick.length ? `${sick.length} of ${workers.length} Workers are not healthy (${[...new Set(sick.map((w) => w.status))].join(", ")})` : ""
  ].filter(Boolean);
  return { ok: false, why: parts.join("; ") };
}
var isJobsFile = (path) => /(^|\/)local\/cribl\/jobs\.yml$/.test(path);
var BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
function validateCollect(cfg) {
  if (!cfg)
    return ["Stream Replay: choose the Worker Group and the Collector."];
  const out = [];
  if (!cfg.group || cfg.group === "__url__")
    out.push("Stream Replay: choose the Worker Group that runs the Collector.");
  const s = cfg.source;
  if (s.kind === "saved" && !s.id.trim())
    out.push("Stream Replay: choose a saved Collector.");
  if (s.kind === "lake" && !s.dataset.trim())
    out.push("Stream Replay: choose the Cribl Lake dataset to replay.");
  if (s.kind === "s3") {
    if (s.fromDataset === "")
      out.push("Stream Replay: choose the Cribl Search dataset to copy the bucket from.");
    else if (!BUCKET.test(s.bucket.trim()))
      out.push("Stream Replay: enter the S3 bucket name (3 to 63 lowercase letters, numbers, dots or hyphens).");
    if (s.assumeRoleArn?.trim() && !ROLE_ARN.test(s.assumeRoleArn.trim()))
      out.push("Stream Replay: the role to assume must be an IAM role ARN, like arn:aws:iam::123456789012:role/replay.");
    if (s.externalId?.trim() && !EXTERNAL_ID.test(s.externalId.trim()))
      out.push("Stream Replay: the External ID can only use letters, numbers and + = , . @ : / - _ (2 to 1,224 characters).");
    if (s.externalId?.trim() && !s.assumeRoleArn?.trim())
      out.push("Stream Replay: an External ID goes with a role to assume; give the role too.");
  }
  return out;
}
function validateCollectTarget(cfg) {
  if (!cfg)
    return [];
  const out = [];
  if (cfg.land)
    return validateLand(cfg.land, cfg.output);
  if (cfg.output === "")
    out.push("Stream Replay: choose the Destination, or send through the group's Routes.");
  if (cfg.pipeline && !cfg.output)
    out.push("Stream Replay: a Pipeline needs a Destination to send to.");
  return out;
}

// shared/stream/groupScale.ts
var JOB_LIMIT_DEFAULTS = { taskLimit: 2, maxTaskPerc: 0.5, jobLimit: 10 };
function jobLimitsOf(raw) {
  const num4 = (v, min, max2 = Infinity) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max2 ? v : void 0;
  return {
    taskLimit: num4(raw?.concurrentTaskLimit, 1) ?? JOB_LIMIT_DEFAULTS.taskLimit,
    maxTaskPerc: num4(raw?.maxTaskPerc, 0.01, 1) ?? JOB_LIMIT_DEFAULTS.maxTaskPerc,
    jobLimit: num4(raw?.concurrentJobLimit, 1) ?? JOB_LIMIT_DEFAULTS.jobLimit
  };
}
var SIZE_PROCESSES = [
  { rate: 512, processes: 3, mbps: 6 },
  { rate: 1024, processes: 6, mbps: 12 },
  { rate: 2048, processes: 9, mbps: 24 },
  { rate: 3072, processes: 14, mbps: 36 },
  { rate: 4096, processes: 21, mbps: 48 },
  { rate: 5120, processes: 30, mbps: 60 },
  { rate: 7168, processes: 45, mbps: 84 },
  { rate: 10240, processes: 62, mbps: 120 },
  { rate: 13312, processes: 93, mbps: 156 },
  { rate: 15360, processes: 186, mbps: 180 }
];
var processesFor = (rate) => SIZE_PROCESSES.find((s) => s.rate === rate)?.processes;
var mbpsOf = (rate) => SIZE_PROCESSES.find((s) => s.rate === rate)?.mbps ?? Math.round(rate * 1e9 / 86400 / 1e6);
function slotsOf(processes, limits = JOB_LIMIT_DEFAULTS) {
  const slots = Math.max(0, Math.floor(processes)) * limits.taskLimit;
  const perJob = Math.max(1, Math.floor(slots * limits.maxTaskPerc));
  const jobsToFill = slots ? Math.max(1, Math.min(limits.jobLimit, Math.ceil(slots / perJob))) : 1;
  return { slots, perJob, jobsToFill };
}
var SCALE_READY_MS = 20 * 6e4;
var SCALE_STEADY_MS = 6e4;
var SCALE_POLL_MS = 15e3;
var SCALE_MAX_HOURS = 12;
var SCALE_RESTORE_TRIES = 10;
var restoreOwed = (s) => !!s && s.applied === true && (s.state === "pending" || s.state === "ready" || s.state === "waiting" || s.state === "restoring");
function workersReady(ws, target2, before, version) {
  const healthy = ws.filter((w) => w.status === "healthy");
  const processes = healthy.reduce((n4, w) => n4 + w.processes, 0);
  const all = ws.length > 0 && healthy.length === ws.length && (!version || ws.every((w) => !w.version || w.version === version));
  const enough = target2 > 0 ? processes >= target2 : processes > before;
  return { ready: all && enough, healthy: healthy.length, processes };
}
function restorePlan(s, currentRate) {
  if (currentRate === s.from)
    return "done";
  if (currentRate !== s.to)
    return "changed";
  return "restore";
}
var FINISH_CHOICES = [
  { id: "1h", label: "1 hour", seconds: 3600 },
  { id: "4h", label: "4 hours", seconds: 4 * 3600 },
  { id: "12h", label: "12 hours", seconds: 12 * 3600 },
  { id: "1d", label: "1 day", seconds: 86400 },
  { id: "3d", label: "3 days", seconds: 3 * 86400 }
];

// shared/stream/streamLoad.ts
var GB_PER_DAY_PER_PROCESS = { arm: 480, x86: 200 };
var GB = 1e9;
var DAY = 86400;
var ingestOf = (rate) => rate * GB / DAY;
function capacityOf(workers) {
  return workers.reduce((n4, w) => n4 + w.processes * (w.arm ? GB_PER_DAY_PER_PROCESS.arm : GB_PER_DAY_PER_PROCESS.x86), 0) * GB / DAY;
}
function streamGroupsOf(config) {
  const out = [];
  const add = (group, outputs = [], http = true) => {
    if (!group || group === "__url__")
      return;
    const have = out.find((g) => g.group === group);
    if (have) {
      have.outputs = [.../* @__PURE__ */ new Set([...have.outputs, ...outputs])];
      have.http ||= http;
    } else
      out.push({ group, outputs: [...outputs], http });
  };
  if (config.delivery === "collect")
    add(config.collect?.group, config.collect?.output ? [config.collect.output] : [], false);
  if (config.delivery === "direct")
    add(config.send?.group, config.send?.routing?.mode === "route" ? config.send.routing.outputs : []);
  if (config.delivery === "lake") {
    for (const d of config.lake?.destinations ?? [])
      if (d.kind === "stream")
        add(d.send?.group, d.send?.routing?.mode === "route" ? d.send.routing.outputs : []);
  }
  return out;
}
var STREAM_CHECK_MS = 2 * 6e4;
var STREAM_WINDOW_S = 300;
var STREAM_RECOVER_MS = 6 * 6e4;
function pressured(load, outputs, baseline = []) {
  const watch = (o) => outputs.length ? outputs.includes(o.id) : !baseline.includes(o.id);
  const names = load.outputs.filter((o) => watch(o) && (o.blocked > 0 || o.backpressure > 0 || o.health >= 2)).map((o) => o.id);
  return { names, source: (load.source ?? 0) >= 1 };
}
async function trackStreamPressure(run, now, api, inFlight, canSpend) {
  const groups = streamGroupsOf(run.config);
  if (!groups.length || run.config.streamPressure === false) {
    delete run.stream;
    return [];
  }
  const w = run.stream ??= {};
  if (w.unreadable || w.checkedAt !== void 0 && now - w.checkedAt < STREAM_CHECK_MS)
    return [];
  if (canSpend && !canSpend(groups.length * 2))
    return [];
  w.checkedAt = now;
  const notes = [];
  const hit = [];
  const first = !w.baseline;
  const baseline = [];
  for (const g of groups) {
    let load;
    try {
      load = await api.streamGroupLoad(g.group, STREAM_WINDOW_S);
    } catch (e) {
      w.unreadable = errMsg(e);
      return [{ level: "info", message: `The app can't read Worker Group ${g.group}'s metrics (${w.unreadable}), so the run won't slow down when Stream backs up. Watch the group in Stream's Monitoring.` }];
    }
    if (first)
      baseline.push(...load.outputs.filter((o) => o.blocked > 0 || o.health >= 2).map((o) => `${g.group}/${o.id}`));
    const p = pressured(load, g.outputs, (w.baseline ?? baseline).filter((b) => b.startsWith(`${g.group}/`)).map((b) => b.slice(g.group.length + 1)));
    if (p.names.length)
      hit.push(`Destination ${p.names.join(", ")} in ${g.group}`);
    if (p.source && g.http)
      hit.push(`the Cribl HTTP Source in ${g.group}`);
  }
  if (first)
    w.baseline = baseline;
  const max2 = run.config.concurrency;
  if (hit.length) {
    w.pressureAt = now;
    w.reason = hit.join(" and ");
    const from = w.limit ?? Math.max(1, Math.min(max2, inFlight || max2));
    const next = Math.max(1, from - (w.limit === void 0 && from < max2 ? 0 : 1));
    if (w.limit === void 0 || next < w.limit) {
      w.limit = next;
      const what = run.config.delivery === "collect" ? next === 1 ? "Collector run" : "Collector runs" : next === 1 ? "search" : "searches";
      notes.push({ level: "warn", message: `Stream is backing up (${w.reason}), so the run is running at most ${next} ${what} at a time to keep live data flowing. It raises it again when Stream catches up.` });
    }
    return notes;
  }
  if (w.limit !== void 0 && (w.pressureAt === void 0 || now - w.pressureAt >= STREAM_RECOVER_MS)) {
    w.pressureAt = now;
    w.limit += 1;
    if (w.limit >= max2) {
      delete w.limit;
      delete w.reason;
      notes.push({ level: "info", message: `Stream caught up; back to ${max2} at a time.` });
    } else
      notes.push({ level: "info", message: `Stream is keeping up; raised to ${w.limit} at a time.` });
  }
  return notes;
}

// shared/api/base.ts
var CriblBase = class {
  constructor(fetchFn, base, budget) {
    this.fetchFn = fetchFn;
    this.base = base.replace(/\/$/, "");
    this.budget = budget;
  }
  call(path, init) {
    this.budget?.take();
    return this.fetchFn(`${this.base}${path}`, init);
  }
  jobs(suffix = "") {
    return `/m/${SEARCH_GROUP}/search/jobs${suffix}`;
  }
  job(id, suffix = "") {
    return this.jobs(`/${encodeURIComponent(id)}${suffix}`);
  }
  // ---- Search jobs -------------------------------------------------------------------------------
  async createJob(query, earliest, latest) {
    const res = await this.call(this.jobs(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      // {{earliest}} and {{latest}} in the query become this search's own range (query.ts fillTimeTokens).
      body: JSON.stringify({ query: fillTimeTokens(query, earliest, latest), earliest, latest })
    });
    if (!res.ok)
      return toError(res);
    const id = (await res.json())?.items?.[0]?.id;
    if (!id)
      throw new Error("Cribl Search did not return a job id.");
    return id;
  }
  async jobStatus(id) {
    return (await this.jobState(id)).status;
  }
  /** A job's status, plus whether Cribl is still provisioning compute for it. */
  /**
   * The state of many jobs in one call (1.3.58): the full job list filtered by id carries each job's
   * status, completionInfo (so a cancel shows, live 2026-12-15) and pending compute. A job the list
   * doesn't return is left out; the caller checks it on its own (jobState), which also sees a 404.
   */
  async jobStates(ids) {
    const out = /* @__PURE__ */ new Map();
    if (!ids.length)
      return out;
    const q2 = new URLSearchParams({ limit: String(ids.length), offset: "0" });
    for (const id of ids)
      q2.append("id", id);
    const res = await this.call(this.jobs(`?${q2}`));
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const items = Array.isArray(body) ? body : body?.items ?? [];
    const wanted2 = new Set(ids);
    for (const item of items) {
      const id = typeof item?.id === "string" ? item.id : void 0;
      if (!id || !wanted2.has(id))
        continue;
      let status = typeof item.status === "string" ? item.status : "unknown";
      if (status === "completed") {
        const info = jobError(item);
        if (info && isCanceledInfo(info))
          status = "canceled";
      }
      const provisioning = isTerminalJobStatus(status) ? void 0 : provisioningOf(item);
      const t0 = Number(item.timeStarted);
      const t1 = Number(item.timeCompleted);
      const ranMs = isTerminalJobStatus(status) && t0 > 0 && t1 >= t0 ? t1 - t0 : void 0;
      out.set(id, { status, ...provisioning ? { provisioning } : {}, ...ranMs !== void 0 ? { ranMs } : {} });
    }
    return out;
  }
  async jobState(id) {
    const res = await this.call(this.job(id, "/status"));
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const status = body?.status ?? body?.items?.[0]?.status ?? "unknown";
    if (status === "completed") {
      const info = await this.call(this.job(id)).then(async (r) => r.ok ? jobError((await r.json())?.items?.[0]) : void 0).catch(quiet("api/base"));
      if (info && isCanceledInfo(info))
        return { status: "canceled" };
    }
    const provisioning = isTerminalJobStatus(status) ? void 0 : provisioningOf(body);
    return provisioning ? { status, provisioning } : { status };
  }
  /** Human-readable failure reason for a finished job, if Cribl reports one. */
  async jobFailureReason(id) {
    return (await this.jobFailure(id)).reason;
  }
  /** Why a finished job failed, and whether it was Cribl failing to provision compute. */
  async jobFailure(id) {
    try {
      const res = await this.call(this.job(id));
      if (!res.ok)
        return { provisioning: false };
      const item = (await res.json())?.items?.[0];
      const info = jobError(item)?.slice(0, 400);
      if (isProvisioningFailure(item))
        return { reason: info ? `${PROVISIONING_FAILED} Cribl said: ${info}` : PROVISIONING_FAILED, provisioning: true };
      return { reason: info, provisioning: false };
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return { provisioning: false };
    }
  }
  /** Total events the job returned, from the results header. */
  async resultCount(id) {
    try {
      const res = await this.call(this.job(id, "/results?limit=1"));
      if (!res.ok)
        return void 0;
      return parseResults(await res.text()).total;
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return void 0;
    }
  }
  async results(id, limit) {
    const res = await this.call(this.job(id, `/results?limit=${limit}`));
    if (!res.ok)
      return toError(res);
    return parseResults(await res.text());
  }
  /** Events delivered / dropped by a job's send operator (Cribl.Cloud reports this in job metrics). */
  async sendMetrics(id) {
    try {
      const res = await this.call(this.job(id, "/metrics"));
      if (!res.ok)
        return void 0;
      const body = await res.json();
      const m = body?.metrics ?? body?.items?.[0]?.metrics ?? body;
      const sent = m?.sendMetrics?.eventsOut;
      if (sent === void 0)
        return void 0;
      const t = m?.totalMetrics ?? {};
      const num4 = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : void 0;
      return { sent, dropped: m?.sendMetrics?.droppedEvents, ...num4(t.bytesIn) !== void 0 ? { bytesIn: num4(t.bytesIn) } : {}, ...num4(t.eventsIn) !== void 0 ? { eventsIn: num4(t.eventsIn) } : {} };
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return void 0;
    }
  }
  /** What a finished job read, from its metrics (totalMetrics bytesIn / eventsIn). Undefined fields when Cribl reports none. */
  async readStats(id) {
    try {
      const res = await this.call(this.job(id, "/metrics"));
      if (!res.ok)
        return {};
      const body = await res.json();
      const t = (body?.metrics ?? body?.items?.[0]?.metrics ?? body)?.totalMetrics ?? {};
      const num4 = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : void 0;
      return { bytes: num4(t.bytesIn), events: num4(t.eventsIn) };
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return {};
    }
  }
  /** Events a job has passed on so far (totalMetrics.eventsOut), for a running export without tee
   * (shared/run/liveCounts.ts). Undefined when Cribl reports none. */
  async jobEventsOut(id) {
    const res = await this.call(this.job(id, "/metrics"));
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const v = (body?.metrics ?? body?.items?.[0]?.metrics ?? body)?.totalMetrics?.eventsOut;
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : void 0;
  }
  /**
   * Progress counters of a running job, from its metrics: bytes and events read, and events sent.
   * Undefined when Cribl reports none, so stall detection then stays out of the way.
   */
  async jobProgress(id) {
    try {
      const res = await this.call(this.job(id, "/metrics"));
      if (!res.ok)
        return void 0;
      const body = await res.json();
      const m = body?.metrics ?? body?.items?.[0]?.metrics ?? body;
      const t = m?.totalMetrics ?? {};
      const nums = [t.bytesIn, t.eventsIn, t.objectsSearched, m?.sendMetrics?.eventsOut].filter((v) => typeof v === "number" && Number.isFinite(v));
      if (!nums.length)
        return void 0;
      return { value: nums.reduce((a, b) => a + b, 0), out: typeof m?.sendMetrics?.eventsOut === "number" ? m.sendMetrics.eventsOut : 0 };
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return void 0;
    }
  }
  /**
   * Events written / dropped by a job's export operator, from the statistics events it returns
   * instead of results (tee=false). Job send metrics are used only if there are none.
   */
  async exportStats(id) {
    try {
      const res = await this.call(this.job(id, "/results?limit=10000"));
      if (res.ok) {
        const stats = parseExportStats(parseResults(await res.text()).rows);
        if (stats)
          return stats;
      }
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
    }
    const m = await this.sendMetrics(id);
    return m && (m.sent ?? 0) > 0 ? m : void 0;
  }
  /**
   * Waits for a job to finish (UI helpers only; the engine never blocks like this). Resolves true
   * when it completed, false when `isCurrent` turned false first (the caller moved on). Throws with
   * Cribl's reason when the job failed or was canceled, and `timeoutMessage` after `timeoutMs`.
   * The job is left running on timeout; callers decide whether to cancel it.
   */
  async waitForJob(id, opts2 = {}) {
    const { timeoutMs = 9e4, pollMs = 1e3, isCurrent = () => true } = opts2;
    const t0 = Date.now();
    let provisioned = 0;
    let last = t0;
    let shown;
    const show2 = (p) => {
      if (p === shown)
        return;
      shown = p;
      opts2.onProvisioning?.(p);
      this.onProvisioning?.(id, p);
    };
    try {
      for (let first = true; ; first = false) {
        if (!first || opts2.firstPollDelay) {
          await new Promise((r) => {
            const t = setTimeout(done, pollMs);
            function done() {
              clearTimeout(t);
              opts2.signal?.removeEventListener("abort", done);
              r();
            }
            opts2.signal?.addEventListener("abort", done, { once: true });
          });
        }
        if (!isCurrent())
          return false;
        const { status: st, provisioning } = await this.jobState(id);
        const now = Date.now();
        if (provisioning)
          provisioned += now - last;
        last = now;
        show2(provisioning);
        if (isTerminalJobStatus(st)) {
          if (st !== "completed") {
            const f = await this.jobFailure(id);
            const reason = f.reason ?? `The search ${st}.`;
            throw f.provisioning ? new ProvisioningError(reason) : new Error(reason);
          }
          return true;
        }
        if (now - t0 - Math.min(provisioned, PROVISIONING_GRACE_MS) > timeoutMs)
          throw new Error(opts2.timeoutMessage ?? `The search took longer than ${Math.round(timeoutMs / 1e3)} seconds.`);
      }
    } finally {
      show2(void 0);
    }
  }
  /**
   * Runs a short search and waits for it (UI helpers only). Cancels it on failure or timeout, and when
   * `signal` aborts (1.3.96: Stop, or the user picking another range), throwing an AbortError.
   */
  async runAndWait(query, earliest, latest, limit, timeoutMs = 9e4, pollMs = 1e3, signal) {
    const aborted = () => Object.assign(new Error("Stopped."), { name: "AbortError" });
    for (let attempt = 1; ; attempt++) {
      if (signal?.aborted)
        throw aborted();
      const id = await this.createJob(query, earliest, latest);
      try {
        await this.waitForJob(id, { timeoutMs, pollMs, isCurrent: () => !signal?.aborted, signal });
        if (signal?.aborted)
          throw aborted();
        return await this.results(id, limit);
      } catch (e) {
        await this.cancelJob(id);
        if (e instanceof ProvisioningError && attempt < 2 && !signal?.aborted)
          continue;
        throw e;
      }
    }
  }
  /** A job's metadata: query, time range, status, timestamps. Fields vary by Cribl version. */
  async getJob(id) {
    const res = await this.call(this.job(id));
    if (res.status === 500) {
      const st = await this.call(this.job(id, "/status")).catch(quiet("api/base"));
      if (st?.status === 404)
        throw new ApiError(404, `Search job ${id} was not found. Cribl Search keeps jobs for a limited time; it may have expired or been deleted.`);
    }
    if (!res.ok)
      return toError(res);
    const item = (await res.json())?.items?.[0];
    if (!item)
      throw new ApiError(404, `Search job ${id} was not found.`);
    return toJobInfo(item);
  }
  /** One page of a job's results, with the total and whether the job is still producing them. */
  async resultsPage(id, offset, limit) {
    const res = await this.call(this.job(id, `/results?offset=${offset}&limit=${limit}`));
    if (!res.ok)
      return toError(res);
    const text2 = await res.text();
    return { ...parseResults(text2), ...resultsHeader(text2) };
  }
  /** A finished job's counts from its results header (one row read): stored, matched, cut off. */
  async resultCounts(id) {
    const r = await this.resultsPage(id, 0, 1);
    return { stored: r.stored ?? r.total, matched: r.matched, limited: r.limited };
  }
  /** Search job history visible to the caller, newest first. */
  async listJobs(opts2 = {}) {
    const q2 = new URLSearchParams({ output: "short", sortExp: "timeCreated", sortDir: "desc", limit: String(opts2.limit ?? 50), offset: String(opts2.offset ?? 0) });
    for (const id of opts2.ids ?? [])
      q2.append("id", id);
    const res = await this.call(this.jobs(`?${q2}`));
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const items = Array.isArray(body) ? body : body?.items ?? [];
    const total = typeof body?.count === "number" ? body.count : typeof body?.totalCount === "number" ? body.totalCount : void 0;
    return { items: items.map(toJobInfo), total };
  }
  /** Removes a job and its stored results from Cribl Search history. 404 counts as done. */
  async deleteJob(id) {
    const res = await this.call(this.job(id), { method: "DELETE" });
    if (!res.ok && res.status !== 404)
      await toError(res);
  }
  /**
   * Cancels a job and waits briefly until Cribl reports it ended. Returns its last status ('gone' when
   * Cribl no longer has it), so callers can say truthfully whether it stopped.
   */
  async cancelAndWait(id, waitMs = 8e3, pollMs = 1e3) {
    const read = () => this.jobStatus(id).catch((e) => e instanceof ApiError && e.status === 404 ? "gone" : "unknown");
    let status = await read();
    if (status === "gone" || isTerminalJobStatus(status))
      return status;
    await this.cancelJob(id);
    for (const t0 = Date.now(); ; ) {
      status = await read();
      if (status === "gone" || isTerminalJobStatus(status) || Date.now() - t0 >= waitMs)
        return status;
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
  /** Asks Cribl to cancel a job. True when it accepted, or the job is already gone or finished. */
  async cancelJob(id) {
    try {
      const res = await this.call(this.job(id, "/cancel"), { method: "POST" });
      if (res.ok || res.status === 404)
        return true;
      try {
        return isTerminalJobStatus(await this.jobStatus(id));
      } catch (e) {
        return e instanceof ApiError && e.status === 404;
      }
    } catch (quietErr) {
      noteQuiet("api/base", quietErr);
      return false;
    }
  }
  // ---- Discovery ---------------------------------------------------------------------------------
  async workerGroups() {
    const res = await this.call("/products/stream/groups");
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.filter((g) => g.id && !g.isFleet && !g.isSearch && !g.onPrem).map((g) => ({ id: String(g.id), name: String(g.name || g.id) }));
  }
};

// shared/api/streamGroups.ts
var CriblGroups = class extends CriblBase {
  /** A path in a Worker Group's context: /m/<group><rest>. */
  gp(group, rest) {
    return `/m/${encodeURIComponent(group)}${rest}`;
  }
  // ---- Stream Replay: a Worker Group's size and load (shared/stream/streamLoad.ts) ----------------------
  /** A Worker Group's size: Cribl-managed or not, its connected Workers and their processes. */
  async groupSize(group) {
    const [gr, wr] = await Promise.all([this.call("/products/stream/groups"), this.call("/master/workers")]);
    if (!gr.ok)
      return toError(gr);
    if (!wr.ok)
      return toError(wr);
    const g = ((await gr.json())?.items ?? []).find((x) => x.id === group);
    if (!g)
      return void 0;
    const workers = ((await wr.json())?.items ?? []).filter((w) => w.group === group && !w.disconnected && w.status !== "shutting down").map((w) => ({
      processes: Math.max(1, Number(w.workerProcesses ?? w.info?.cpus ?? 1)),
      arm: /arm|aarch/i.test(String(w.info?.architecture ?? ""))
    }));
    const managed = g.provisioned === true && !g.onPrem;
    const rate = typeof g.estimatedIngestRate === "number" ? g.estimatedIngestRate : void 0;
    return {
      id: group,
      managed,
      estimatedIngestRate: rate,
      ingestLimit: managed && rate ? ingestOf(rate) : void 0,
      workers: workers.length,
      processes: workers.reduce((n4, w) => n4 + w.processes, 0),
      arm: workers.length > 0 && workers.every((w) => w.arm),
      capacity: capacityOf(workers)
    };
  }
  /**
   * 1.3.110: each connected Worker of a group, for the settle check after the app's own deploy
   * (shared/stream/collect.ts workersSettled). Live (demo, 2026-12-20): `status` "healthy", the config version
   * at `info.cribl.config.version` (7 characters, as configVersion), `connectionStatus` "connected".
   */
  async groupWorkers(group) {
    const res = await this.call("/master/workers");
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).filter((w) => w.group === group && !w.disconnected && w.status !== "shutting down").map((w) => ({
      id: String(w.id ?? ""),
      status: String(w.status ?? "unknown"),
      ...typeof w.info?.cribl?.config?.version === "string" ? { version: w.info.cribl.config.version } : {},
      processes: Math.max(1, Number(w.workerProcesses ?? 1))
    }));
  }
  // ---- 1.3.127 Worker Group slots and Scale up for this run (shared/stream/groupScale.ts) ---------------
  /** The group's job limits (job-limits.yml), Cribl's defaults for what is unset. Read-only. */
  async jobLimits(group) {
    const res = await this.call(this.gp(group, "/system/job-limits"));
    if (res.status === 404)
      return jobLimitsOf(void 0);
    if (!res.ok)
      return toError(res);
    return jobLimitsOf((await res.json())?.items?.[0]);
  }
  /** Collector tasks running now across the group's running jobs (stats.tasks.inFlight), with each job's id. Read-only. */
  async groupTasksInFlight(group) {
    const res = await this.call(this.gp(group, "/jobs"));
    if (!res.ok)
      return toError(res);
    const jobs = {};
    let total = 0;
    for (const j of (await res.json())?.items ?? []) {
      if (j?.status?.state !== "running")
        continue;
      const n4 = Number(j?.stats?.tasks?.inFlight ?? 0);
      if (!Number.isFinite(n4) || n4 <= 0)
        continue;
      jobs[String(j.id ?? "")] = n4;
      total += n4;
    }
    return { total, jobs };
  }
  /**
   * Resizes a Cribl-managed group: sends the whole group back with a new estimatedIngestRate (a partial
   * body is rejected, live 1.3.53). Refuses a group that isn't Cribl-managed. Returns the rate it had.
   */
  async resizeGroup(group, rate) {
    const gr = await this.call("/products/stream/groups");
    if (!gr.ok)
      return toError(gr);
    const g = ((await gr.json())?.items ?? []).find((x) => x.id === group);
    if (!g)
      throw new Error(`Worker Group ${group} was not found.`);
    if (g.provisioned !== true || g.onPrem)
      throw new Error(`Worker Group ${group} is not Cribl-managed, so its size can't be changed from here.`);
    const was = typeof g.estimatedIngestRate === "number" ? g.estimatedIngestRate : void 0;
    if (was === rate)
      return was;
    const res = await this.call(`/products/stream/groups/${encodeURIComponent(group)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...g, estimatedIngestRate: rate }) });
    if (!res.ok)
      return toError(res);
    return was;
  }
  /** A Worker Group's throughput and its Destinations' and Cribl HTTP Source's health over the last `seconds`. */
  async streamGroupLoad(group, seconds) {
    const latest = Math.floor(Date.now() / 1e3);
    const q2 = (aggregations, splitBys) => this.call("/system/metrics/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // earliest/latest must be epoch seconds: relative strings ("-5m") match nothing.
      body: JSON.stringify({ where: `__worker_group==${JSON.stringify(group)}`, aggs: { aggregations, splitBys, timeWindowSeconds: seconds }, earliest: latest - seconds, latest })
    });
    const [tr, hr] = await Promise.all([
      q2(['sum("total.in_bytes").as("inBytes")', 'sum("total.out_bytes").as("outBytes")'], ["__worker_group"]),
      q2(['max("health.outputs").as("h")', 'sum("backpressure.outputs").as("bp")', 'sum("blocked.outputs").as("bl")', 'max("health.inputs").as("hi")'], ["__worker_group", "output", "input"])
    ]);
    if (!tr.ok)
      return toError(tr);
    if (!hr.ok)
      return toError(hr);
    const totals = (await tr.json())?.results ?? [];
    const rows = (await hr.json())?.results ?? [];
    const num4 = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
    const covered = (rs) => {
      const s = Math.max(latest - seconds, Math.min(...rs.map((r) => num4(r.starttime))));
      const e = Math.min(latest, Math.max(...rs.map((r) => num4(r.endtime))));
      return Number.isFinite(s) && Number.isFinite(e) && e > s ? e - s : seconds;
    };
    const span = totals.length ? covered(totals) : seconds;
    const inBytes = totals.reduce((n4, r) => n4 + num4(r.inBytes), 0);
    const outBytes = totals.reduce((n4, r) => n4 + num4(r.outBytes), 0);
    let source;
    const outputs = /* @__PURE__ */ new Map();
    for (const r of rows) {
      if (typeof r.output === "string") {
        const [type, ...rest] = r.output.split(":");
        const id = rest.join(":") || type;
        const o = outputs.get(id) ?? { id, type, health: 0, backpressure: 0, blocked: 0 };
        o.health = Math.max(o.health, num4(r.h));
        o.backpressure += num4(r.bp);
        o.blocked += num4(r.bl);
        outputs.set(id, o);
      }
      if (r.input === `cribl_http:${CRIBL_HTTP_ID}`)
        source = Math.max(source ?? 0, num4(r.hi));
    }
    return { inRate: inBytes / span, outRate: outBytes / span, outputs: [...outputs.values()], source };
  }
};

// shared/api/streamCollect.ts
var CriblCollect = class extends CriblGroups {
  // ---- Stream Replay: Collectors (shared/stream/collect.ts) ----
  /** The group's saved Collectors (saved jobs of type collection). */
  async savedCollectors(group) {
    const res = await this.call(this.gp(group, "/lib/jobs"));
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).filter((j) => j.type === "collection").map((j) => ({
      id: j.id,
      type: j.collector?.type,
      description: j.description,
      output: j.input?.sendToRoutes === false ? j.input.output : void 0
    }));
  }
  /** One saved Collector as Stream keeps it, or undefined when there is none by that id. Never stored by the app: it may carry the Collector's own auth. */
  async savedCollector(group, id) {
    const res = await this.call(this.gp(group, `/lib/jobs/${encodeURIComponent(id)}`));
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items?.[0];
  }
  /** Saves a Collector: creates it, or updates the one with the same id. */
  async saveCollector(group, job, exists) {
    assertAppId(job.id, "Collector");
    const init = { headers: { "content-type": "application/json" }, body: JSON.stringify(job) };
    const res = exists ? await this.call(this.gp(group, `/lib/jobs/${encodeURIComponent(String(job.id))}`), { method: "PATCH", ...init }) : await this.call(this.gp(group, "/lib/jobs"), { method: "POST", ...init });
    if (!res.ok)
      return toError(res);
  }
  /** Runs a Collector job body (shared/stream/collect.ts runBody); returns the job id. 429: the group's job limit is reached. */
  async runCollectJob(group, body) {
    const res = await this.call(this.gp(group, "/jobs"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok)
      return toError(res);
    const id = (await res.json())?.items?.[0];
    if (typeof id !== "string" || !id)
      throw new Error("Cribl Stream did not return a job id for the Collector run.");
    return id;
  }
  async collectJob(group, id) {
    const res = await this.call(this.gp(group, `/jobs/${encodeURIComponent(id)}`));
    if (!res.ok)
      return toError(res);
    const j = (await res.json())?.items?.[0] ?? {};
    const stats = j.stats;
    const reason = j.status?.reason;
    return { state: String(j.status?.state ?? "unknown"), tasks: stats?.tasks, ...readCollectStats(stats), reason: reason ? String(reason.message ?? reason) : void 0 };
  }
  /** The first task errors of a Collector job, as text. */
  async collectJobErrors(group, id) {
    const res = await this.call(this.gp(group, `/jobs/${encodeURIComponent(id)}/errors`)).catch(quiet("api/stream"));
    if (!res?.ok)
      return void 0;
    return taskErrorText(await res.text());
  }
  /** A Worker Group's cloud and Workers, for the Collector setup guide (shared/stream/collectSetup.ts). */
  async groupCloud(group) {
    const [gr, wr] = await Promise.all([this.call("/products/stream/groups"), this.call("/master/workers")]);
    if (!gr.ok)
      return toError(gr);
    const g = ((await gr.json())?.items ?? []).find((x) => x.id === group);
    if (!g)
      return void 0;
    const workers = wr.ok ? ((await wr.json())?.items ?? []).filter((w) => w.group === group && !w.disconnected && w.status !== "shutting down").length : 0;
    return { provider: typeof g.cloud?.provider === "string" ? g.cloud.provider : void 0, region: typeof g.cloud?.region === "string" ? g.cloud.region : void 0, onPrem: g.onPrem === true, provisioned: typeof g.provisioned === "boolean" ? g.provisioned : void 0, workers };
  }
  /** Cribl's AWS account and the workspace name, read from a Cribl-managed Worker's env (shared/stream/collectSetup.ts). */
  async cloudIdentity() {
    const res = await this.call("/master/workers");
    if (!res.ok)
      return toError(res);
    for (const w of (await res.json())?.items ?? []) {
      const id = identityFromEnv(w.info?.env);
      if (id.account && id.workspace)
        return id;
    }
    return {};
  }
  /** A Worker Group's Event Breaker ruleset ids. */
  async streamBreakerRulesets(group) {
    return (await this.streamBreakers(group)).map((r) => r.id);
  }
  /** A Worker Group's Event Breaker rulesets with their rules (shared/stream/breakers.ts). Read-only. */
  async streamBreakers(group) {
    const res = await this.call(this.gp(group, "/lib/breakers"));
    if (!res.ok)
      return toError(res);
    return parseRulesets((await res.json())?.items);
  }
  /** One Event Breaker ruleset as saved (undefined when the group has none of that id). */
  async streamBreaker(group, id) {
    const res = await this.call(this.gp(group, `/lib/breakers/${encodeURIComponent(id)}`));
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items?.[0];
  }
  // ---- Stream map and cleanup (1.3.93, shared/stream/streamObjects.ts) ----
  /** Every saved job in a group, as Stream keeps it (Collectors and others). Read-only. */
  async streamJobs(group) {
    const res = await this.call(this.gp(group, "/lib/jobs"));
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items ?? [];
  }
  /** Every Event Breaker ruleset in a group, as Stream keeps it. Read-only. */
  async streamBreakerConfs(group) {
    const res = await this.call(this.gp(group, "/lib/breakers"));
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items ?? [];
  }
  /** Every Source in a group (without its status). Read-only. */
  async streamInputs(group) {
    const res = await this.call(this.gp(group, "/system/inputs"));
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).map(({ status: _s, ...i }) => i);
  }
  /** Deletes one of the app's own saved Collectors (chunker_* only). Missing counts as deleted. */
  async deleteCollector(group, id) {
    assertAppId(id, "Collector", "delete");
    const res = await this.call(this.gp(group, `/lib/jobs/${encodeURIComponent(id)}`), { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
  /** Deletes one of the app's own Event Breaker rulesets (chunker_* only). Missing counts as deleted. */
  async deleteBreaker(group, id) {
    assertAppId(id, "Event Breaker ruleset", "delete");
    const res = await this.call(this.gp(group, `/lib/breakers/${encodeURIComponent(id)}`), { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
  /** Saves the app's own Event Breaker ruleset (1.3.92): creates it, or updates the one with the same id. Only `chunker_*` ids. */
  async saveBreaker(group, ruleset, exists) {
    assertAppId(ruleset.id, "Event Breaker ruleset");
    const init = { headers: { "content-type": "application/json" }, body: JSON.stringify(ruleset) };
    const res = exists ? await this.call(this.gp(group, `/lib/breakers/${encodeURIComponent(String(ruleset.id))}`), { method: "PATCH", ...init }) : await this.call(this.gp(group, "/lib/breakers"), { method: "POST", ...init });
    if (!res.ok)
      return toError(res);
  }
  /**
   * A live capture (POST /m/<group>/system/capture): a copy of the events passing one stage, for at
   * most `duration` seconds or `maxEvents` events. NDJSON back, read as it streams, so `signal` can end
   * it early and keep what came so far. Cribl reports a refused capture as an error line, which throws
   * here rather than reading as "no events". Read-only toward Stream.
   */
  async captureEvents(group, opts2) {
    const out = [];
    const take = (line2) => {
      if (!line2.trim())
        return;
      let v;
      try {
        v = JSON.parse(line2);
      } catch {
        return;
      }
      if (!v || typeof v !== "object" || Array.isArray(v))
        return;
      const o = v;
      if (o.status === "error" && typeof o.message === "string" && !("_raw" in o))
        throw new Error(`Stream refused the capture: ${o.message}`);
      out.push(o);
    };
    let res;
    try {
      res = await this.call(this.gp(group, "/system/capture"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ filter: opts2.filter, level: opts2.level ?? 0, duration: opts2.duration, maxEvents: opts2.maxEvents, workerThreshold: 0 }), ...opts2.signal ? { signal: opts2.signal } : {} });
    } catch (e) {
      if (opts2.signal?.aborted)
        return out;
      throw e;
    }
    if (!res.ok)
      return toError(res);
    const reader = res.body?.getReader?.();
    if (!reader) {
      for (const line2 of (await res.text()).split("\n"))
        take(line2);
      return out;
    }
    const dec = new TextDecoder();
    let rest = "";
    try {
      for (; ; ) {
        const { done, value } = await reader.read();
        if (done)
          break;
        rest += dec.decode(value, { stream: true });
        const lines = rest.split("\n");
        rest = lines.pop() ?? "";
        lines.forEach(take);
      }
      take(rest + dec.decode());
    } catch (e) {
      if (!opts2.signal?.aborted)
        throw e;
    }
    return out;
  }
  /**
   * Resumes a paused Collector job. Stream starts a Preview job paused (Jobs.ts sets `initialState:
   * paused` for run.mode 'preview'), so nothing is read until it is resumed; Stream's own Preview
   * starts the capture first and resumes the job then. POST is current, PATCH the older form.
   */
  async resumeCollectJob(group, id) {
    const path = this.gp(group, `/jobs/${encodeURIComponent(id)}/resume`);
    let res = await this.call(path, { method: "POST" });
    if (res.status === 404 || res.status === 405)
      res = await this.call(path, { method: "PATCH" });
    if (!res.ok)
      return toError(res);
    return res.status;
  }
  /**
   * The sample check (1.3.91, fixed 1.3.94): a Preview run of the Collector over [earliest, latest),
   * the way Stream's Run > Preview does it. Stream starts the job paused and sends nothing anywhere;
   * the app starts a capture of the job's events before any pipeline (`__inputId ==
   * 'collection:<job>'`, up to `duration` seconds, under the app's 30-second request limit), resumes
   * the job, watches it, and ends the capture early once the job has ended. Then it reads the job's
   * stats and errors and cancels it. `saved`: run the saved Collector by id; otherwise the inline body
   * without an id (an ad-hoc job, as Check access does). Nothing is saved, committed or deployed.
   * `onLog` gets each step as it happens (the panel's Debug log); the same lines are returned.
   */
  async sampleCollect(group, job, earliest, latest, opts2 = {}) {
    const maxEvents = opts2.maxEvents ?? SAMPLE_EVENTS;
    const duration = opts2.duration ?? SAMPLE_SECONDS;
    const now = opts2.now ?? Date.now;
    const sleep2 = opts2.sleep ?? ((ms2) => new Promise((r) => setTimeout(r, ms2)));
    const t0 = now();
    const log3 = [];
    const note2 = (step, text2, level = "info") => {
      const l = { ms: now() - t0, step, text: text2, level };
      log3.push(l);
      opts2.onLog?.(l);
    };
    const body = runBody(job, {}, earliest, latest, "preview");
    body.run.capture = { duration, maxEvents, level: 0 };
    if (!opts2.saved)
      delete body.id;
    if (needsLakeRuleset(job))
      note2("job", `The Lake Collector names no ruleset, so this run uses ${LAKE_RULESET} (Cribl's own NDJSON), which reads each event's _raw and _time.`);
    note2("job", `POST /m/${group}/jobs ${JSON.stringify(maskSecrets(body))}`);
    let jobId;
    try {
      jobId = await this.runCollectJob(group, body);
    } catch (e) {
      note2("job", `Stream refused the Preview run: ${errMsg(e)}`, "error");
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { sampleLog: log3 });
    }
    note2("job", `Job ${jobId} created (Stream starts a Preview job paused).`);
    let info;
    let capturing = true;
    const ctl = typeof AbortController === "function" ? new AbortController() : void 0;
    try {
      const filter = `__inputId=='collection:${jobId.replace(/['\\]/g, "")}'`;
      note2("capture", `POST /m/${group}/system/capture ${JSON.stringify({ filter, level: 0, duration, maxEvents, workerThreshold: 0 })}`);
      const cap = this.captureEvents(group, { filter, level: 0, duration, maxEvents, signal: ctl?.signal }).finally(() => {
        capturing = false;
      });
      cap.catch(quiet("api/stream"));
      await sleep2(opts2.resumeAfterMs ?? 1e3);
      try {
        note2("resume", `POST /m/${group}/jobs/${jobId}/resume: HTTP ${await this.resumeCollectJob(group, jobId)}`);
      } catch (e) {
        note2("resume", `Couldn't resume the job: ${errMsg(e)}`, "error");
      }
      const watch = (async () => {
        let last = "";
        while (capturing) {
          await sleep2(opts2.pollMs ?? 2e3);
          if (!capturing)
            break;
          try {
            info = await this.collectJob(group, jobId);
          } catch (quietErr) {
            noteQuiet("api/stream", quietErr);
            continue;
          }
          const line2 = jobLine(info);
          if (line2 !== last)
            note2("status", line2);
          last = line2;
          if (["finished", "failed", "cancelled", "orphaned"].includes(info.state)) {
            await sleep2(1e3);
            ctl?.abort();
            break;
          }
        }
      })();
      const events = await cap;
      await watch;
      note2("capture", `${numText(events.length)} event${events.length === 1 ? "" : "s"} captured${ctl?.signal.aborted ? " (stopped when the job ended)" : ""}.`, events.length ? "info" : "warn");
      info = await this.collectJob(group, jobId).catch(() => info);
      if (info)
        note2("status", jobLine(info));
      let errors;
      if (info && (info.state === "failed" || (info.tasks?.failed ?? 0) > 0 || !events.length)) {
        errors = await this.collectJobErrors(group, jobId);
        if (errors)
          note2("errors", errors, "error");
        else if (!events.length)
          note2("errors", "The job reported no task errors.");
      }
      return { jobId, events, ...info ? { job: info } : {}, ...errors ? { errors } : {}, log: log3 };
    } finally {
      if (!info || !["finished", "failed", "cancelled", "orphaned"].includes(info.state)) {
        const ok = await this.cancelCollectJob(group, jobId).catch(quiet("api/stream", false));
        note2("cancel", ok ? `Job ${jobId} cancelled.` : `Couldn't cancel job ${jobId}; Stream ends Preview jobs by themselves after 60 seconds.`, ok ? "info" : "warn");
      }
    }
  }
  /** Cribl Search's S3 datasets as Cribl returns them (bucket templates, paths, regions). */
  async searchS3Datasets() {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets`);
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).filter((d) => d.type === "s3" && typeof d.id === "string").sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }
  /**
   * Cribl Search's S3 dataset providers with the datasets that use them (1.3.113, Create Collector).
   * Only the type, id, description, region and role fields are kept: Cribl returns other providers'
   * stored secrets on this read, and the app never keeps or shows them.
   */
  async searchS3Providers() {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/dataset-providers`);
    if (!res.ok)
      return toError(res);
    const raw = ((await res.json())?.items ?? []).filter((p) => p.type === "s3");
    const safe2 = raw.map((p) => ({ type: p.type, id: p.id, description: p.description, region: p.region, awsAuthenticationMethod: p.awsAuthenticationMethod, enableAssumeRole: p.enableAssumeRole, assumeRoleArn: p.assumeRoleArn, assumeRoleExternalId: p.assumeRoleExternalId }));
    return s3Providers(safe2, await this.searchS3Datasets().catch(quiet("api/stream", [])));
  }
  /** A Search S3 dataset read into Collector settings. Only the provider's role ARN and External ID are kept: never keys. */
  async searchS3Source(dataset) {
    let provider;
    if (typeof dataset.provider === "string" && dataset.provider) {
      const res = await this.call(`/m/${SEARCH_GROUP}/search/dataset-providers/${encodeURIComponent(dataset.provider)}`);
      if (res.ok) {
        const b = await res.json();
        const raw = b?.items?.[0] ?? b;
        provider = { awsAuthenticationMethod: raw.awsAuthenticationMethod, enableAssumeRole: raw.enableAssumeRole, assumeRoleArn: raw.assumeRoleArn, assumeRoleExternalId: raw.assumeRoleExternalId, region: raw.region };
      }
    }
    return searchS3Source(dataset, provider);
  }
  /**
   * Check access: a list-only run of a Collector over [earliest, latest), which discovers files and
   * collects nothing. `job` is the saved Collector (`saved: true`, run by its id), or the one the app
   * would save, sent inline without its id: live, Stream runs an id-less body as an ad-hoc job
   * (`<ts>.<n>.adhoc.<ts>_<rand>`) and refuses an unsaved id with 404 "Failed to find saved job".
   * Polls up to `waitMs`. Read-only toward Stream's config.
   */
  async checkCollectorAccess(group, job, earliest, latest, opts2 = {}) {
    const now = opts2.now ?? Date.now;
    const sleep2 = opts2.sleep ?? ((ms2) => new Promise((r) => setTimeout(r, ms2)));
    const ctx = { group, bucket: savedS3(job)?.bucket, roleArn: savedS3(job)?.roleArn };
    let id;
    try {
      const body = runBody(job, {}, earliest, latest, "list");
      if (!opts2.saved)
        delete body.id;
      id = await this.runCollectJob(group, body);
    } catch (e) {
      const msg = errMsg(e);
      if (e instanceof ApiError && (e.status === 404 || e.status === 400) && /find saved job|not found/i.test(msg))
        return { state: "unknown", at: now(), message: `Stream wouldn't run a Collector that isn't saved yet (${msg}). Start the run: the app saves it, and the first chunk shows whether the Workers can read the bucket.` };
      return { state: "failed", at: now(), message: `Stream refused the list run: ${msg}`, advice: collectErrorAdvice(msg, ctx) };
    }
    const until = now() + (opts2.waitMs ?? 9e4);
    for (; ; ) {
      const info = await this.collectJob(group, id);
      if (["finished", "failed", "cancelled", "orphaned"].includes(info.state)) {
        const failed = info.state !== "finished" || (info.tasks?.failed ?? 0) > 0;
        if (!failed)
          return { state: "ok", at: now(), ...info.discovered !== void 0 ? { found: info.discovered } : {} };
        const errors = await this.collectJobErrors(group, id);
        const msg = errors ?? info.reason ?? `The list run ${info.state}.`;
        return { state: "failed", at: now(), message: msg, advice: collectErrorAdvice(msg, ctx) };
      }
      if (now() > until) {
        await this.cancelCollectJob(group, id);
        return { state: "unknown", at: now(), message: "The list run was still going after 90 seconds, so the app stopped it. Large prefixes take longer to list: a path with time tokens lists only the chunk's own folders." };
      }
      await sleep2(opts2.pollMs ?? 2e3);
    }
  }
  async cancelCollectJob(group, id) {
    try {
      const res = await this.call(this.gp(group, `/jobs/${encodeURIComponent(id)}/cancel`), { method: "POST" });
      return res.ok || res.status === 404 || res.status === 409;
    } catch (quietErr) {
      noteQuiet("api/stream", quietErr);
      return false;
    }
  }
};

// shared/api/stream.ts
var CriblStream = class extends CriblCollect {
  // ---- Stream: Cribl HTTP Source, Destinations, Routes, commit and deploy (shared/stream/streamRouting.ts)
  /** A group's Source by id, or undefined when it doesn't exist. */
  async streamInput(group, id) {
    const res = await this.call(this.gp(group, `/system/inputs/${encodeURIComponent(id)}`));
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const item = (await res.json())?.items?.[0];
    if (!item)
      return void 0;
    const { status: _status, ...conf } = item;
    return conf;
  }
  /** Replaces a Source (Cribl removes omitted fields, so pass the whole object). */
  async saveStreamInput(group, input) {
    if (input.id !== CRIBL_HTTP_ID)
      throw new Error(`Refusing to change Source ${String(input.id)}: the app only turns on ${CRIBL_HTTP_ID}.`);
    const res = await this.call(this.gp(group, `/system/inputs/${encodeURIComponent(String(input.id))}`), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input)
    });
    if (!res.ok)
      return toError(res);
  }
  async streamOutputs(group) {
    const res = await this.call(this.gp(group, "/system/outputs"));
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).map(({ status: _s, ...o }) => o);
  }
  /** Creates a Destination, or replaces it when it already exists (idempotent setup). */
  async putStreamOutput(group, output) {
    const id = output.id;
    assertAppId(id, "Destination");
    const init = { headers: { "content-type": "application/json" }, body: JSON.stringify(output) };
    const res = await this.call(this.gp(group, "/system/outputs"), { method: "POST", ...init });
    if (res.ok)
      return;
    if (res.status !== 409 && res.status !== 400)
      return toError(res);
    const upd = await this.call(this.gp(group, `/system/outputs/${encodeURIComponent(id)}`), { method: "PATCH", ...init });
    if (!upd.ok)
      return toError(upd);
  }
  /** Deletes one of the app's own Destinations (chunker_*, or chunker_* from before the rename). Missing counts as deleted. */
  async deleteStreamOutput(group, id) {
    assertAppId(id, "Destination", "delete");
    const res = await this.call(this.gp(group, `/system/outputs/${encodeURIComponent(id)}`), { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
  /** Pipeline ids in a Worker Group, sorted, for the Route's Pipeline picker. */
  async streamPipelines(group) {
    const res = await this.call(this.gp(group, "/pipelines"));
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.map((p) => typeof p.id === "string" ? p.id : "").filter(Boolean).sort();
  }
  async streamPipelineExists(group, id) {
    const res = await this.call(this.gp(group, `/pipelines/${encodeURIComponent(id)}`));
    if (res.status === 404)
      return false;
    if (!res.ok)
      return toError(res);
    return ((await res.json())?.items ?? []).length > 0;
  }
  async routesTable(group) {
    const res = await this.call(this.gp(group, "/routes/default"));
    if (!res.ok)
      return toError(res);
    const t = (await res.json())?.items?.[0];
    if (!t || !Array.isArray(t.routes))
      throw new ApiError(502, `Worker Group ${group} returned no Routing table.`);
    return t;
  }
  /** Replaces the whole Routing table (Cribl removes routes left out, so pass every route). */
  async saveRoutesTable(group, table) {
    const res = await this.call(this.gp(group, "/routes/default"), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(table)
    });
    if (!res.ok)
      return toError(res);
  }
  /** Uncommitted changes in a group's config. Undefined when versioning isn't available. */
  async versionStatus(group) {
    const res = await this.call(this.gp(group, "/version/status"));
    if (res.status === 404 || res.status === 501)
      return void 0;
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items?.[0];
  }
  /**
  * Config files in the group's commits that are newer than `commit` (the version the group runs):
  * other people's committed but undeployed changes, which a deploy would make live too.
  * Cribl's /version/files?commit=X lists the files of commit X itself (a tree of path segments),
  * so this walks the group's log (GET /m/<group>/version, newest first, only commits that touch
  * the group) down to the deployed commit. When the deployed commit doesn't touch the group, the
  * Leader log (GET /version) gives its date and every newer group commit counts. Undefined when
  * the log can't be read (older Leaders), so callers say they couldn't check.
  */
  async filesChangedSince(group, commit) {
    const log3 = await this.versionLog(this.gp(group, `/version?count=${CHANGED_LOG_WINDOW}`));
    if (!log3)
      return void 0;
    let at2 = log3.findIndex((c) => sameCommit(c.hash, commit));
    if (at2 < 0) {
      const leader = await this.versionLog(`/version?count=${CHANGED_LOG_WINDOW * 2}`).catch(quiet("api/stream"));
      const dep = leader?.find((c) => sameCommit(c.hash, commit));
      const depAt = dep && gitDate(dep.date);
      if (depAt === void 0)
        return void 0;
      at2 = log3.findIndex((c) => (gitDate(c.date) ?? Infinity) <= depAt);
      if (at2 < 0)
        at2 = log3.length;
    }
    const newer = log3.slice(0, at2).slice(0, MAX_CHANGED_COMMITS);
    const files = await Promise.all(newer.map((c) => this.commitFilesOf(group, c.hash)));
    return [...new Set(files.flat())].sort();
  }
  /**
   * Commits only the given files in the group (effective config), when the user presses Commit and
   * deploy on the run page after reviewing them. Leader-level commit with the group named in the
   * body, as Cribl's own Terraform provider does (Cribl refuses `effective` without `group`).
   * Returns the commit id, or undefined when there was nothing to commit.
   */
  async commitFiles(group, files, message) {
    if (!files.length)
      throw new Error("No files to commit.");
    const body = JSON.stringify({ message, group, effective: true, files });
    let res = await this.call("/version/commit", { method: "POST", headers: { "content-type": "application/json" }, body });
    if (res.status === 404 || res.status === 405)
      res = await this.call(this.gp(group, "/version/commit"), { method: "POST", headers: { "content-type": "application/json" }, body });
    if (!res.ok)
      return toError(res);
    const c = (await res.json())?.items?.[0]?.commit;
    return typeof c === "string" && c ? c : void 0;
  }
  /** Deploys a commit to a Stream Worker Group (POST; the older PATCH forms as a fallback). */
  async deployGroup(group, version) {
    const path = `/products/stream/groups/${encodeURIComponent(group)}/deploy`;
    const init = { headers: { "content-type": "application/json" }, body: JSON.stringify({ version }) };
    const res = await this.call(path, { method: "POST", ...init });
    if (res.ok)
      return;
    if (res.status !== 404 && res.status !== 405)
      return toError(res);
    const old = await this.call(path, { method: "PATCH", ...init });
    if (old.ok)
      return;
    if (old.status !== 404 && old.status !== 405)
      return toError(old);
    const legacy = await this.call(`/master/groups/${encodeURIComponent(group)}/deploy`, { method: "PATCH", ...init });
    if (!legacy.ok)
      return toError(legacy);
  }
  /**
   * The uncommitted changes to one config file, against the last commit (GET /m/<group>/version/diff
   * ?filename=, Cribl's `git diff HEAD -- file`), as lines starting with +, - or a space. Undefined
   * when Cribl doesn't offer it.
   */
  async versionDiff(group, file) {
    const res = await this.call(this.gp(group, `/version/diff?commit=HEAD&diffLineLimit=400&filename=${encodeURIComponent(file)}`));
    if (res.status === 404 || res.status === 501)
      return void 0;
    if (!res.ok)
      return toError(res);
    return diffLines((await res.json())?.items?.[0]?.diffJson);
  }
  /** The files one commit changed in a group (GET /m/<group>/version/files?commit=<hash>). */
  async commitFilesOf(group, commit) {
    const res = await this.call(this.gp(group, `/version/files?commit=${encodeURIComponent(commit)}`));
    if (!res.ok)
      return toError(res);
    return filePaths((await res.json())?.items?.[0]?.items);
  }
  /** A git log from GET /version (Leader) or /m/<group>/version: [{hash, date}], newest first. */
  async versionLog(path) {
    const res = await this.call(path);
    if (res.status === 404 || res.status === 501)
      return void 0;
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items;
    if (!Array.isArray(items))
      return void 0;
    return items.map((c) => ({ hash: String(c?.hash ?? ""), date: c?.date })).filter((c) => c.hash);
  }
  /** The config version a group runs. */
  async groupConfigVersion(group) {
    const res = await this.call(`/products/stream/groups/${encodeURIComponent(group)}/configVersion`);
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const v = (await res.json())?.items?.[0];
    return typeof v === "string" ? v : void 0;
  }
};

// shared/sources/searchRulesets.ts
var SEARCH_AWS_SHIPPED = "AWS Datatypes";
var SEARCH_AWS_LARGE = "chunker_search_aws_large";
var SEARCH_RECORDS_LARGE = "chunker_search_records_large";
var SEARCH_APP_RULESETS = [SEARCH_AWS_LARGE, SEARCH_RECORDS_LARGE];
var RECORDS_CONDITION = '/^\\s*\\{\\s*"records"\\s*:\\s*\\[/.test(_raw)';
var CLOUDTRAIL_RECORDS_CONDITION = '/^\\s*\\{\\s*"Records"\\s*:\\s*\\[/.test(_raw)';
var RULE_TIME = { timestampAnchorRegex: "/^/", timestamp: { type: "auto", length: 150 }, timestampTimezone: "utc", eventBreakerRegex: "/[\\n\\r]+(?!\\s)/" };
function recordsLargeBody() {
  const rule = (name, condition, field, time) => ({
    name,
    condition,
    type: "json_array",
    ...RULE_TIME,
    maxEventBytes: RECORD_MAX_EVENT_BYTES,
    jsonExtractAll: true,
    jsonArrayField: field,
    jsonTimeField: time,
    disabled: false
  });
  return {
    id: SEARCH_RECORDS_LARGE,
    lib: "custom",
    description: `Made by the Chunker app for Search datasets: one event per item of a records array (Event Hubs, Azure diagnostic logs) or a Records array (CloudTrail), up to ${numText(RECORD_MAX_EVENT_BYTES)} bytes each.`,
    tags: "chunker",
    rules: [
      rule("Event Hubs records", RECORDS_CONDITION, "records", "time"),
      rule("CloudTrail Records", CLOUDTRAIL_RECORDS_CONDITION, "Records", "eventTime")
    ]
  };
}
function awsLargeBody(shipped) {
  const { spec } = copyRuleset(shipped);
  return { ...buildAppRuleset(spec, { for: "search" }), id: SEARCH_AWS_LARGE };
}
function rulesetWrites(ids, items) {
  const list2 = parseRulesets(items);
  const raw = new Map((Array.isArray(items) ? items : []).filter((r) => typeof r?.id === "string").map((r) => [String(r.id), r]));
  const out = [];
  for (const id of ids) {
    let body;
    let what = "";
    if (id === SEARCH_RECORDS_LARGE) {
      body = recordsLargeBody();
      what = `json_array rules on records and Records with Max event bytes ${numText(RECORD_MAX_EVENT_BYTES)}`;
    } else if (id === SEARCH_AWS_LARGE) {
      const aws = list2.find((r) => r.id === SEARCH_AWS_SHIPPED);
      if (!aws)
        continue;
      body = awsLargeBody(aws);
      what = `a copy of ${SEARCH_AWS_SHIPPED} with Max event bytes ${numText(RECORD_MAX_EVENT_BYTES)} on every rule`;
    }
    if (!body)
      continue;
    const have = raw.get(id);
    if (have && sameRuleset(have, body))
      continue;
    out.push({ id, body, method: have ? "PATCH" : "POST", line: `${have ? "Raises" : "Creates"} Event Breaker ruleset ${id} in Cribl Search: ${what}.` });
  }
  return out;
}

// shared/sources/datasetConfig.ts
var READ_ONLY_FIELDS = [
  "lastUsed",
  "favorites",
  "isFavorited",
  "favoriteCount",
  "searchCount30d",
  "totalEventCount",
  "totalByteCount",
  "minEventTime",
  "maxEventTime",
  "intelligenceEnabled",
  "criblLakeCacheServerId",
  "engineDeleted",
  "lakeStorageFormat"
];
var FIXED_FIELDS = ["id", "provider", "type"];
var LAKEHOUSE_DATASET_TYPES = /* @__PURE__ */ new Set(["cribl_search", "cribl_local"]);
var FORM_TYPES = /* @__PURE__ */ new Set(["s3", "azure_blob", "gcs", "amazon_security_lake", "cribl_lake", "cribl_search", "cribl_local"]);
var VERSIONED_TYPES = /* @__PURE__ */ new Set(["s3", "azure_blob", "cribl_lake"]);
var PARTITION_SCHEMES = [
  { value: "none", label: "Defined in Path" },
  { value: "ddss", label: "Splunk DDSS" },
  { value: "smart_store", label: "Splunk SmartStore" }
];
var STALE_FLUSH = { min: 10, max: 432e5, default: 1e4 };
var RETENTION_DAYS = { min: 1, max: 3650, default: 3650 };
var MAX_EXPECTED_LATEST_SECONDS = 7 * 86400;
var POOL_ROUTING_KEY = /^\S(?:[\s\S]*\S)?$/;
var opts = (pairs) => pairs.map(([value, label3]) => ({ value, label: label3 }));
var STORAGE_CLASSES = {
  s3: opts([["STANDARD", "S3 Standard"], ["INTELLIGEN", "S3 Intelligent-Tiering"], ["STANDARD_I", "S3 Standard-IA"], ["ONEZONE_IA", "S3 One Zone-IA"], ["GLACIER_IR", "S3 Glacier Instant Retrieval"], ["REDUCED_RE", "Reduced Redundancy"], ["_RESTORED", "Restored from Glacier"]]),
  azure_blob: opts([["Hot", "Hot"], ["Cool", "Cool"], ["Cold", "Cold"]]),
  gcs: opts([["STANDARD", "Standard"], ["NEARLINE", "Nearline"], ["COLDLINE", "Coldline"], ["ARCHIVE", "Archive"], ["MULTI_REGI", "Multi-Regional"], ["REGIONAL", "Regional"], ["DURABLE_RE", "Durable Reduced Availability"]])
};
var isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var str2 = (v) => typeof v === "string" ? v : void 0;
var arr = (v) => Array.isArray(v) ? v.filter(isObj) : [];
var clone = (v) => v === void 0 ? v : JSON.parse(JSON.stringify(v));
var typeOf = (raw) => str2(raw.type) ?? "";
var isLakehouseRecord = (raw) => LAKEHOUSE_DATASET_TYPES.has(typeOf(raw)) || raw.provider === "lakehouse";
var bucketKey = (type) => type === "azure_blob" ? "containerName" : "bucket";
var hasRegion = (type) => type === "s3";
function versionOf(raw) {
  if (!VERSIONED_TYPES.has(typeOf(raw)))
    return void 0;
  const v = str2(raw.searchVersion) ?? str2(isObj(raw.searchConfig) ? raw.searchConfig.searchVersion : void 0);
  return v === "v2" ? "v2" : "v1";
}
function editable(raw) {
  const out = clone(raw);
  for (const k of READ_ONLY_FIELDS)
    delete out[k];
  if (!isLakehouseRecord(raw))
    delete out.engine;
  return out;
}
function tidy(v) {
  if (Array.isArray(v))
    return v.map(tidy);
  if (!isObj(v))
    return v;
  const out = {};
  for (const [k, x] of Object.entries(v))
    if (x !== void 0)
      out[k] = tidy(x);
  return out;
}
function forSave(fresh, edited) {
  const out = editable(tidy(edited));
  for (const k of FIXED_FIELDS)
    if (fresh[k] !== void 0)
      out[k] = fresh[k];
  if (isLakehouseRecord(fresh)) {
    if (fresh.engine !== void 0)
      out.engine = fresh.engine;
    if (fresh.breakerRulesets !== void 0)
      out.breakerRulesets = clone(fresh.breakerRulesets);
    else
      delete out.breakerRulesets;
  }
  return out;
}
function stableJson(v) {
  if (Array.isArray(v))
    return `[${v.map(stableJson).join(",")}]`;
  if (isObj(v))
    return `{${Object.keys(v).filter((k) => v[k] !== void 0).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}
function configHash(raw) {
  const t = stableJson(editable(raw));
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `${h.toString(36)}.${t.length}`;
}
var VERSION = {
  key: "searchVersion",
  title: "Search version",
  kind: "enum",
  options: opts([["v1", "Search v1"], ["v2", "Search v2"]]),
  default: "v1",
  expertEdit: true,
  help: "Core Search fixes this when the dataset is made. To test the other version, Duplicate as\u2026 makes a copy over the same data. In Expert mode the app can switch this dataset itself; its settings are kept for Put back."
};
var UNIT_RANK = { year: 6, month: 5, day: 4, hour: 3, minute: 2, second: 1 };
var STRF_UNIT = { Y: "year", y: "year", G: "year", m: "month", b: "month", B: "month", h: "month", d: "day", e: "day", j: "day", H: "hour", I: "hour", k: "hour", l: "hour", M: "minute", S: "second", s: "second" };
function pathTimeUnits(path) {
  const out = [];
  for (const m of path.matchAll(/\$\{_time:([^}]*)\}/g)) {
    for (const c of m[1].matchAll(/%([A-Za-z])/g)) {
      const u = STRF_UNIT[c[1]];
      if (u)
        out.push(u);
    }
  }
  return out;
}
function pathTokenProblem(path) {
  const units = pathTimeUnits(path);
  const seen = /* @__PURE__ */ new Set();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (seen.has(u))
      return `The ${u} appears twice in the path's time tokens.`;
    seen.add(u);
    if (i && UNIT_RANK[u] > UNIT_RANK[units[i - 1]])
      return `The path's time tokens must go from larger to smaller (year, month, day, hour, minute, second): the ${u} comes after the ${units[i - 1]}.`;
  }
  return void 0;
}
var timeInPath = (p) => /\$\{_time[:}]/.test(p) || /\$\{__(earliest|latest)\}/.test(p);
var splunkScheme = (s) => s === "ddss" || s === "smart_store";
var blank = (v) => v === void 0 || v === null || typeof v === "string" && !v.trim();
function relativeSeconds(t) {
  if (t.trim() === "now")
    return 0;
  const m = t.trim().match(/^([+-]?)(\d+)\s*(s|m|h|d|w)$/);
  if (!m)
    return void 0;
  const n4 = Number(m[2]) * { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[m[3]];
  return m[1] === "-" ? -n4 : n4;
}
function locations(type, cfg, v) {
  if (type === "amazon_security_lake")
    return [{ key: "", pathKey: "path", path: str2(cfg.path) ?? "", scheme: "none", autoRegion: true, region: void 0 }];
  if (type === "cribl_lake" || !(type === "s3" || type === "azure_blob" || type === "gcs"))
    return [];
  if (v === "v2")
    return arr(cfg.paths).map((p, i) => ({ key: `paths.${i}`, pathKey: `paths.${i}.bucket`, path: str2(p.bucket) ?? "", scheme: p.partitioningScheme, autoRegion: p.autoDetectRegion, region: p.region }));
  const key = bucketKey(type);
  return [
    { key: "", pathKey: key, path: str2(cfg[key]) ?? "", scheme: cfg.partitioningScheme, autoRegion: cfg.autoDetectRegion, region: cfg.region },
    ...arr(cfg.extraPaths).map((p, i) => ({ key: `extraPaths.${i}`, pathKey: `extraPaths.${i}.${key}`, path: str2(p[key]) ?? "", scheme: p.partitioningScheme, autoRegion: p.autoDetectRegion, region: p.region }))
  ];
}
var at = (base, k) => base ? `${base}.${k}` : k;
function configProblems(cfg, before) {
  if (!isObj(cfg))
    return [{ key: "", text: "The settings must be a JSON object." }];
  const out = [];
  const add = (key, text2) => out.push({ key, text: text2 });
  const type = typeOf(cfg) || (before ? typeOf(before) : "");
  if (before) {
    for (const k of FIXED_FIELDS)
      if (before[k] !== void 0 && cfg[k] !== before[k])
        add(k, `Cribl doesn't change a dataset's ${k === "id" ? "ID" : k}. Use Duplicate as\u2026 for a new one.`);
    if (isLakehouseRecord(before)) {
      if (cfg.engine !== before.engine)
        add("engine", "A Lakehouse dataset stays on its engine.");
      if (stableJson(cfg.breakerRulesets) !== stableJson(before.breakerRulesets))
        add("breakerRulesets", "Cribl refuses a change to a Lakehouse dataset's datatypes.");
    }
    if (versionOf(before) === "v2" && versionOf(cfg) === "v1" && isObj(before.metadata) && before.metadata.enableAcceleration === true) {
      add("searchVersion", `Cribl won't switch a v2 dataset with acceleration on to v1 ("searchVersion mismatch"). Turn acceleration off first, or Duplicate as v1.`);
    }
  }
  if (cfg.description !== void 0 && typeof cfg.description !== "string")
    add("description", "The description must be text.");
  if (cfg.tags !== void 0 && typeof cfg.tags !== "string")
    add("tags", "Tags must be text (comma-separated).");
  if (cfg.staleChannelFlushMs !== void 0) {
    const n4 = cfg.staleChannelFlushMs;
    if (typeof n4 !== "number" || !Number.isFinite(n4) || n4 < STALE_FLUSH.min || n4 > STALE_FLUSH.max)
      add("staleChannelFlushMs", `The Event Breaker buffer timeout must be ${STALE_FLUSH.min} to ${STALE_FLUSH.max.toLocaleString("en-US")} ms.`);
  }
  if (cfg.breakerRulesets !== void 0 && !isLakehouseRecord(cfg) && (!Array.isArray(cfg.breakerRulesets) || cfg.breakerRulesets.some((r) => typeof r !== "string" || !r)))
    add("breakerRulesets", "Datatypes must be a list of ruleset names.");
  if (isLakehouseRecord(cfg)) {
    const r = cfg.retentionPeriod;
    if (typeof r !== "number" || !Number.isInteger(r) || r < RETENTION_DAYS.min || r > RETENTION_DAYS.max)
      add("retentionPeriod", `Retention must be a whole number of days, ${RETENTION_DAYS.min} to ${RETENTION_DAYS.max}.`);
    const range = cfg.expectedRelativeTimeRange;
    if (range !== void 0) {
      if (!isObj(range))
        add("expectedRelativeTimeRange", "The expected time range must be an object with latest (and earliest).");
      else {
        const latest = str2(range.latest);
        if (latest === void 0)
          add("expectedRelativeTimeRange.latest", "Expected latest is required, e.g. 1d.");
        else {
          const s = relativeSeconds(latest);
          if (s === void 0)
            add("expectedRelativeTimeRange.latest", `${latest} isn't a relative time like 1d.`);
          else if (s > MAX_EXPECTED_LATEST_SECONDS)
            add("expectedRelativeTimeRange.latest", "Expected latest can be at most 7 days ahead.");
        }
        if (range.earliest !== void 0 && range.earliest !== "" && (typeof range.earliest !== "string" || relativeSeconds(range.earliest) === void 0))
          add("expectedRelativeTimeRange.earliest", `${String(range.earliest)} isn't a relative time like -30d.`);
      }
    }
    return out;
  }
  const v = versionOf(cfg);
  if (v === "v2") {
    const paths = cfg.paths;
    if (!Array.isArray(paths) || !paths.length)
      add("paths", "A v2 dataset needs a path.");
    arr(paths).forEach((p, i) => {
      if (type !== "cribl_lake" && blank(p.bucket))
        add(`paths.${i}.bucket`, "The bucket path is required.");
      const filters = p.filters;
      if (!Array.isArray(filters) || !filters.length)
        add(`paths.${i}.filters`, "A path needs at least one filter.");
      arr(filters).forEach((f, j) => {
        if (blank(f.filter))
          add(`paths.${i}.filters.${j}.filter`, "Each filter needs a path glob (** for everything).");
        if (blank(f.dataTypeId))
          add(`paths.${i}.filters.${j}.dataTypeId`, "Each filter needs a datatype.");
      });
    });
    const ex = cfg.searchExecution;
    if (ex !== void 0) {
      if (!isObj(ex))
        add("searchExecution", "The executor must be an object with backendId.");
      else if (ex.backendId === "dynamic") {
        if (ex.poolRoutingKey !== void 0)
          add("searchExecution", "A dynamic executor takes no pool routing key.");
      } else if (ex.backendId === "byo" && type !== "cribl_lake") {
        if (typeof ex.poolRoutingKey !== "string" || !POOL_ROUTING_KEY.test(ex.poolRoutingKey))
          add("searchExecution", "Your own pool needs a pool routing key (no spaces at either end).");
      } else
        add("searchExecution", type === "cribl_lake" ? "The executor's backendId must be dynamic." : "The executor's backendId must be dynamic or byo.");
    }
  } else if (type === "amazon_security_lake") {
    const b = cfg.selectedBuckets;
    if (!Array.isArray(b) || !b.length)
      add("selectedBuckets", "Pick at least one Security Lake bucket.");
    const names = /* @__PURE__ */ new Set();
    arr(b).forEach((x, i) => {
      if (blank(x.name))
        add(`selectedBuckets.${i}.name`, "Each bucket needs a name.");
      else if (names.has(String(x.name)))
        add(`selectedBuckets.${i}.name`, `${String(x.name)} is listed twice.`);
      else
        names.add(String(x.name));
      if (blank(x.region))
        add(`selectedBuckets.${i}.region`, "Each bucket needs its region.");
    });
  } else if (type === "s3" || type === "azure_blob" || type === "gcs") {
    const key = bucketKey(type);
    if (blank(cfg[key]))
      add(key, type === "azure_blob" ? "The container path is required." : "The bucket path is required.");
    arr(cfg.extraPaths).forEach((p, i) => {
      if (blank(p[key]))
        add(`extraPaths.${i}.${key}`, "Each extra path needs its bucket path.");
    });
  }
  const locs = locations(type, cfg, v);
  for (const l of locs) {
    if (hasRegion(type) && l.autoRegion === false && blank(l.region))
      add(at(l.key, "region"), "Pick a region, or turn Auto-detect region back on.");
    const tp = l.path ? pathTokenProblem(l.path) : void 0;
    if (tp)
      add(l.pathKey, tp);
    if (l.scheme !== void 0 && !PARTITION_SCHEMES.some((s) => s.value === l.scheme))
      add(at(l.key, "partitioningScheme"), `${String(l.scheme)} isn't a partitioning scheme.`);
  }
  const schemes = locs.map((l) => l.scheme ?? "none");
  if (schemes.includes("smart_store") && schemes.some((s) => s !== "smart_store"))
    add("partitioningScheme", "Splunk SmartStore can't be mixed with other partitioning schemes in one dataset.");
  if (cfg.skipEventTimeFilter === true) {
    const bad = locs.filter((l) => !timeInPath(l.path) && !splunkScheme(l.scheme));
    if (bad.length || !locs.length)
      add("skipEventTimeFilter", "Skip event time filter needs a ${_time\u2026} (or ${__earliest} / ${__latest}) token in every path, or Splunk DDSS/SmartStore.");
  }
  const classes = STORAGE_CLASSES[type];
  if (cfg.storageClasses !== void 0 && classes) {
    const sc = cfg.storageClasses;
    if (!Array.isArray(sc) || !sc.length)
      add("storageClasses", "Pick at least one storage class.");
    else {
      const bad = sc.filter((x) => !classes.some((c) => c.value === x));
      if (bad.length)
        add("storageClasses", `${bad.join(", ")} ${bad.length === 1 ? "isn't a storage class" : "aren't storage classes"} for this type.`);
    }
  }
  const meta = cfg.metadata;
  if (meta !== void 0 && !isObj(meta))
    add("metadata", "metadata must be an object.");
  else if (isObj(meta) && meta.scanMode !== void 0 && meta.scanMode !== "quick" && meta.scanMode !== "detailed")
    add("metadata.scanMode", "Scan mode must be quick or detailed.");
  return out;
}
var SECRET_KEY = /secret|password|passwd|passphrase|token|api[-_]?key|access[-_]?key|private[-_]?key|credential|sas|connection[-_]?string/i;
var SECRET_VALUE = /AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AccountKey=|SharedAccessSignature|sig=[A-Za-z0-9%]{20,}/;
var LABELS = {
  description: "Description",
  tags: "Tags",
  searchVersion: "Search version",
  bucket: "Bucket path",
  containerName: "Container path",
  filter: "Path filter",
  autoDetectRegion: "Auto-detect region",
  region: "Region",
  partitioningScheme: "Partitioning scheme",
  extraPaths: "More path",
  paths: "Path",
  filters: "Filter",
  dataTypeId: "Datatype",
  breakerRulesets: "Datatypes",
  staleChannelFlushMs: "Event Breaker buffer timeout",
  storageClasses: "Storage classes",
  skipEventTimeFilter: "Skip event time filter",
  metadata: "Metadata",
  earliest: "earliest",
  latest: "latest",
  enableAcceleration: "Acceleration",
  scanMode: "Scan mode",
  searchExecution: "Executor",
  backendId: "backend",
  poolRoutingKey: "pool routing key",
  retentionPeriod: "Retention (days)",
  expectedRelativeTimeRange: "Expected time range",
  selectedBuckets: "Bucket",
  name: "name",
  path: "Path template"
};
var label = (parts) => parts.map((p) => /^\d+$/.test(p) ? String(Number(p) + 1) : LABELS[p] ?? p).join(" ").replace(/ (\d+) /g, " $1 \xB7 ").replace(/ (\d+)$/, " $1");
function show(v, key) {
  if (v === void 0)
    return "\u2014";
  if (SECRET_KEY.test(key) || typeof v === "string" && SECRET_VALUE.test(v))
    return "(hidden)";
  if (Array.isArray(v) && v.every((x) => typeof x !== "object"))
    return v.length ? v.join(", ") : "(none)";
  const t = typeof v === "string" ? v : JSON.stringify(v);
  return t.length > 140 ? `${t.slice(0, 137)}\u2026` : t || "(empty)";
}
var isPrimList = (v) => Array.isArray(v) && v.every((x) => typeof x !== "object" || x === null);
function changeLines(before, after) {
  const out = [];
  const walk = (a, b, parts) => {
    if (stableJson(a) === stableJson(b))
      return;
    const key = parts[parts.length - 1] ?? "";
    if (isObj(a) && isObj(b)) {
      for (const k of /* @__PURE__ */ new Set([...Object.keys(b), ...Object.keys(a)]))
        walk(a[k], b[k], [...parts, k]);
      return;
    }
    const rows = (v) => Array.isArray(v) && v.length > 0 && !isPrimList(v);
    if ((Array.isArray(a) || a === void 0) && (Array.isArray(b) || b === void 0) && (rows(a) || rows(b))) {
      a = a ?? [];
      b = b ?? [];
      if (!Array.isArray(a) || !Array.isArray(b))
        return;
      const n4 = Math.max(a.length, b.length);
      for (let i = 0; i < n4; i++) {
        if (i >= a.length)
          out.push(`${label([...parts, String(i)])}: added (${show(b[i], key)})`);
        else if (i >= b.length)
          out.push(`${label([...parts, String(i)])}: removed`);
        else
          walk(a[i], b[i], [...parts, String(i)]);
      }
      return;
    }
    if (isObj(b) && a === void 0) {
      for (const k of Object.keys(b).sort())
        walk(void 0, b[k], [...parts, k]);
      return;
    }
    if (isObj(a) && b === void 0) {
      out.push(`${label(parts)}: removed`);
      return;
    }
    out.push(`${label(parts)}: ${show(a, key)} \u2192 ${show(b, key)}`);
  };
  walk(editable(before), editable(after), []);
  return out;
}
function keepable(raw) {
  const hits = [];
  const walk = (v, path) => {
    if (Array.isArray(v))
      return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (SECRET_KEY.test(k) && x !== void 0 && x !== null && x !== "" && typeof x !== "boolean")
          hits.push(path ? `${path}.${k}` : k);
        else
          walk(x, path ? `${path}.${k}` : k);
      }
      return;
    }
    if (typeof v === "string" && SECRET_VALUE.test(v))
      hits.push(path || "(value)");
  };
  walk(raw, "");
  return hits.length ? { ok: false, why: `It holds ${hits.length === 1 ? "a field" : "fields"} that may be a credential (${hits.slice(0, 3).join(", ")}${hits.length > 3 ? ", \u2026" : ""}), so the app keeps only what changed.` } : { ok: true };
}
var CONFIG_HISTORY_KEEP = 10;
var CONFIG_HISTORY_DAYS = 90;
var CONFIG_HISTORY_PREFIX = "dsconfig/";

// shared/sources/datasets.ts
function datasetsWrittenBy(config) {
  const ids = [config.export?.datasetId, config.lake?.datasetId, ...(config.lake?.destinations ?? []).map((d) => d.export?.datasetId)];
  return [...new Set(ids.filter((x) => !!x))];
}
function lakeNameConflict(id, existing) {
  const lower = id.toLowerCase();
  for (const d of existing) {
    if (d.id.toLowerCase() !== lower)
      continue;
    if (d.deletionStartedAt) {
      return `Lake dataset ${d.id} is still being deleted, so a new dataset called ${id} could clash with it. Wait for the deletion to finish, or choose another name.`;
    }
    if (d.id !== id)
      return `Lake dataset ${d.id} already exists and differs from ${id} only in letter case. Choose another name, or write into ${d.id}.`;
  }
  return void 0;
}
var CRIBL_MANAGED_TYPES = /* @__PURE__ */ new Set(["cribl_edge", "cribl_leader", "cribl_meta"]);
function editability(ds4) {
  const type = ds4.type ?? "";
  if (ds4.view)
    return { ok: false, reason: "A Dataset view. Change it in Cribl Search, under Data \u203A Dataset Views." };
  if (CRIBL_MANAGED_TYPES.has(type) || CRIBL_MANAGED_TYPES.has(ds4.provider ?? ""))
    return { ok: false, reason: "Cribl manages this dataset; its settings can't be changed." };
  if (ds4.id.startsWith(CACHE_DATASET_PREFIX))
    return { ok: false, reason: "A cache dataset the app made for a run. It goes when the run is done." };
  const lakehouse = ds4.lakehouse || LAKEHOUSE_DATASET_TYPES.has(type);
  return {
    ok: true,
    mode: FORM_TYPES.has(type) ? "form" : "json",
    versioned: VERSIONED_TYPES.has(type),
    duplicable: !lakehouse,
    ...type === "cribl_lake" ? { note: "Retention and format are Cribl Lake settings: change them in Cribl Lake." } : {}
  };
}

// shared/api/data.ts
var ChangedSinceError = class extends Error {
  constructor(id, current) {
    super(`${id} changed in Cribl since you opened it. Reload to see its settings now, then make your change again.`);
    this.name = "ChangedSinceError";
    this.current = current;
  }
};
var editCheck = (raw, what) => {
  const e = editability({ id: String(raw.id ?? ""), type: typeOf(raw) || void 0, provider: typeof raw.provider === "string" ? raw.provider : void 0, lakehouse: isLakehouseRecord(raw) });
  if (!e.ok)
    throw new Error(`Refusing to ${what} ${String(raw.id)}: ${e.reason}`);
};
var CriblData = class extends CriblStream {
  // ---- Notification targets and saved searches (run alerts, shared/alerts/notify.ts) --------------------
  /** Every notification target (all types; pickableTargets filters them). Empty when none exist. */
  async notificationTargets() {
    const res = await this.call("/notification-targets");
    if (res.status === 404)
      return [];
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.filter((t) => t.id).map((t) => ({ id: String(t.id), type: String(t.type ?? "") }));
  }
  /** Creates a notification target. Throws when Cribl refuses it; 409 means the ID is taken. */
  async createNotificationTarget(body) {
    const res = await this.call("/notification-targets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.status === 409)
      throw new ApiError(409, `A notification target named ${String(body.id)} already exists.`);
    if (!res.ok)
      return toError(res);
  }
  /** A saved search, or undefined when it doesn't exist. Includes its notifications under
   * schedule.notifications.items. */
  async getSavedSearch(id) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/saved/${encodeURIComponent(id)}`);
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    return (body?.items ?? [body])[0];
  }
  /** Ids of the saved searches in Search, optionally only those starting with a prefix. */
  async listSavedSearchIds(prefix = "") {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/saved`);
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    return (body?.items ?? []).map((s) => String(s.id ?? "")).filter((id) => id && id.startsWith(prefix));
  }
  /** Deletes one of the app's own alert saved searches (refuses any other id). Gone already is fine. */
  async deleteSavedSearch(id) {
    if (!isAlertSearchId(id))
      throw new Error(`Refusing to delete saved search ${id}: the app deletes only its own alert searches (${APP_PREFIX}alert_\u2026).`);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/saved/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
  /** Creates a saved search. Returns false if it already existed. */
  async createSavedSearch(body) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/saved`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.status === 409)
      return false;
    if (!res.ok)
      return toError(res);
    return true;
  }
  /** Adds a notification to a saved search. Returns false if one with that id already existed. */
  async createSavedSearchNotification(savedId, body) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/saved/${encodeURIComponent(savedId)}/notifications`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.status === 409)
      return false;
    if (!res.ok)
      return toError(res);
    return true;
  }
  /**
   * Sends Cribl's test message through a notification target, like Test Target in Cribl
   * (POST /notification-targets/:id/test). For email targets Cribl sends right away and answers
   * with the delivery error when it fails, so this is how to check a target can deliver.
   */
  async testNotificationTarget(id, testEmails) {
    const res = await this.call(`/notification-targets/${encodeURIComponent(id)}/test`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ testEmails })
    });
    if (!res.ok)
      return toError(res);
  }
  /** Cribl System Message (the notification bell): POST /system/messages. */
  async postSystemMessage(msg) {
    const res = await this.call("/system/messages", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(msg)
    });
    if (!res.ok)
      return toError(res);
  }
  // ---- Lake datasets -----------------------------------------------------------------------------
  datasets(lakeId, suffix = "") {
    return `/products/lake/lakes/${encodeURIComponent(lakeId)}/datasets${suffix}`;
  }
  /** Creates the dataset. Returns false if it already existed (safe to call again). */
  /**
   * Creates a Lake dataset. `searchVersion` sets `searchConfig.searchVersion`; leaving it out lets
   * Cribl pick its default (v1). Cribl answers 403 to v2 when Search v2 is not licensed or enabled.
   */
  async createDataset(lakeId, id, retentionDays, description, searchVersion, layout) {
    return (await this.createLakeDataset(lakeId, id, retentionDays, description, searchVersion, layout)).created;
  }
  /**
   * createDataset, saying whether Cribl took the layout. `layout` adds `format` and `acceleratedFields`
   * (Lake Partitions). When Cribl answers 400 to a body with a layout, the dataset is created again
   * without it, so the run still goes ahead, and `layoutRefused` carries Cribl's reason.
   */
  async createLakeDataset(lakeId, id, retentionDays, description, searchVersion, layout, datatypes) {
    const extras = {};
    if (layout?.format)
      extras.format = layout.format;
    if (layout?.partitions?.length)
      extras.acceleratedFields = layout.partitions.slice(0, 3);
    const post = (withLayout) => this.call(this.datasets(lakeId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, retentionPeriodInDays: retentionDays, description, ...searchVersion || datatypes?.length ? { searchConfig: { ...searchVersion ? { searchVersion } : {}, ...datatypes?.length ? { datatypes } : {} } } : {}, ...withLayout ? extras : {} })
    });
    let res = await post(true);
    let layoutRefused;
    if (res.status === 400 && Object.keys(extras).length) {
      layoutRefused = (await res.text().catch(quiet("api/data", ""))).slice(0, 300) || "HTTP 400";
      res = await post(false);
    }
    const done = (created) => ({ created, ...layoutRefused ? { layoutRefused } : {} });
    if (res.status === 409)
      return done(false);
    if (res.status === 403 && searchVersion === "v2") {
      const body = await res.text().catch(quiet("api/data", ""));
      if (/v2|licen/i.test(body)) {
        throw new Error(`Cribl refused a Search v2 dataset (it needs an Enterprise license with Search v2 turned on). Start the run again with dataset type v1. ${body.slice(0, 200)}`.trim());
      }
      throw new Error(`HTTP 403 Forbidden: ${body.slice(0, 300)}`);
    }
    if (!res.ok)
      return toError(res);
    return done(true);
  }
  async deleteDataset(lakeId, id) {
    const res = await this.call(this.datasets(lakeId, `/${encodeURIComponent(id)}`), { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
  async listDatasets(lakeId) {
    const res = await this.call(this.datasets(lakeId));
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.filter((d) => d.id).map((d) => ({
      id: String(d.id),
      description: typeof d.description === "string" ? d.description : void 0,
      retentionDays: typeof d.retentionPeriodInDays === "number" ? d.retentionPeriodInDays : void 0,
      deletionStartedAt: typeof d.deletionStartedAt === "number" && d.deletionStartedAt > 0 ? d.deletionStartedAt : void 0
    }));
  }
  // ---- Lakehouse engines ------------------------------------------------------------------------
  /** Cribl Search's limits, with dynamic concurrency's live cap (shared/plan/searchCapacity.ts). */
  async searchLimits() {
    const res = await this.call(`/m/${SEARCH_GROUP}/system/search-limits`);
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const item = Array.isArray(body?.items) ? body.items[0] : body;
    return item && typeof item === "object" ? item : void 0;
  }
  /**
   * The workspace's limit on app backend calls a minute per installation (Settings > Global > App
   * Platform > Leader requests limit): GET /system/settings/conf → `apps.appBackendMaxCallbacksPerInstallation`
   * (live 2026-12-15: 100). Undefined when it isn't there.
   */
  async appCallLimit() {
    const res = await this.call("/system/settings/conf");
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    const v = (body.items?.[0] ?? body).apps?.appBackendMaxCallbacksPerInstallation;
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : void 0;
  }
  /** The Leader's CPU count (GET /system/info), which percentage search limits are shares of. */
  async leaderCpus() {
    const res = await this.call("/system/info");
    if (!res.ok)
      return toError(res);
    return cpusOf(await res.json());
  }
  /** Usage Groups visible to the caller (all of them for a Search Admin, else only their own). */
  async listUsageGroups() {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/usage-groups`);
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.filter((g) => g && typeof g.id === "string").map((g) => ({ ...g, rules: g.rules ?? {} }));
  }
  /** Replaces a Usage Group (the endpoint takes the complete group). Needs Search Admin. */
  async updateUsageGroup(g) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/usage-groups/${encodeURIComponent(g.id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(g)
    });
    if (!res.ok)
      return toError(res);
    return (await res.json().catch(quiet("api/data")))?.items?.[0];
  }
  /** Every lakehouse engine, with its size and status (provisioning, ready, failed, …). */
  async listEngines() {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/local_search/engines`);
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    return items.filter((e) => typeof e.id === "string" && e.id).map(toEngine).sort((a, b) => a.id.localeCompare(b.id));
  }
  async getEngine(id) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/local_search/engines/${encodeURIComponent(id)}`);
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const item = (await res.json())?.items?.[0];
    return item ? toEngine(item) : void 0;
  }
  /** Starts provisioning an engine. Returns false if one with that ID already exists. Billed by size. */
  async createEngine(id, tierSize, description) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/local_search/engines`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, tierSize, description })
    });
    if (res.status === 409)
      return false;
    if (!res.ok) {
      const text2 = await res.clone().text().catch(quiet("api/data", ""));
      if (res.status === 400 && /already exists/i.test(text2))
        return false;
      return toError(res);
    }
    return true;
  }
  /** Creates a Lakehouse (Search) dataset on `engine`. Returns false if it already exists. */
  async createSearchDataset(id, engine, retentionDays, description, expectedRelativeTimeRange) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, provider: "lakehouse", type: "cribl_search", engine, retentionPeriod: retentionDays, description, ...expectedRelativeTimeRange ? { expectedRelativeTimeRange } : {} })
    });
    if (res.status === 409)
      return false;
    if (!res.ok) {
      const text2 = await res.clone().text().catch(quiet("api/data", ""));
      if (res.status === 400 && /already exists/i.test(text2))
        return false;
      return toError(res);
    }
    return true;
  }
  // ---- Search datasets and Dataset Intelligence ----------------------------------------------------
  /** Every Search dataset the caller can read, with Dataset Intelligence status where available. */
  async searchDatasets() {
    const [res, views] = await Promise.all([this.call(`/m/${SEARCH_GROUP}/search/datasets?datasetIntelligence=1`), this.datasetViews()]);
    if (!res.ok)
      return toError(res);
    const items = (await res.json())?.items ?? [];
    const datasets = items.filter((d) => typeof d.id === "string" && d.id && !isEdgeDataset(d)).map((d) => {
      const type = typeof d.type === "string" ? d.type : void 0;
      return {
        id: String(d.id),
        type,
        provider: typeof d.provider === "string" ? d.provider : void 0,
        description: typeof d.description === "string" ? d.description : void 0,
        lakehouse: !!type && LAKEHOUSE_TYPES.test(type),
        migratable: !!type && MIGRATABLE_TYPES.test(type),
        intelligenceEnabled: typeof d.intelligenceEnabled === "boolean" ? d.intelligenceEnabled : void 0,
        engine: typeof d.engine === "string" ? d.engine : void 0,
        path: typeof d.path === "string" && d.path ? d.path : void 0,
        bucket: typeof d.bucket === "string" && d.bucket ? d.bucket : void 0,
        enabledEndpoints: Array.isArray(d.enabledEndpoints) ? d.enabledEndpoints.map(String) : void 0,
        searchVersion: typeof d.searchVersion === "string" ? d.searchVersion : void 0,
        ...typeof d.minEventTime === "number" ? { minEventTime: d.minEventTime } : {},
        ...typeof d.maxEventTime === "number" ? { maxEventTime: d.maxEventTime } : {},
        ...typeof d.totalEventCount === "number" ? { totalEventCount: d.totalEventCount } : {},
        ...typeof d.retentionPeriod === "number" ? { retentionDays: d.retentionPeriod } : {},
        ...Array.isArray(d.acceleratedFields) ? { acceleratedFields: d.acceleratedFields.map((f) => f && typeof f === "object" ? String(f.id ?? "") : String(f)).filter(Boolean) } : {},
        ...typeof d.searchCount30d === "number" ? { searchCount30d: d.searchCount30d } : {}
      };
    });
    const ids = new Set(datasets.map((d) => d.id));
    return [...datasets, ...views.filter((v) => !ids.has(v.id))].sort((a, b) => a.id.localeCompare(b.id));
  }
  /**
   * Dataset views (1.3.63), as datasets of type DATASET_VIEW_TYPE. Cribl lists them apart from datasets,
   * at search/dataset/views. Where the feature is off (404) or the caller can't read them, there are none.
   */
  async datasetViews() {
    let res;
    try {
      res = await this.call(`/m/${SEARCH_GROUP}/search/dataset/views`);
    } catch (quietErr) {
      noteQuiet("api/data", quietErr);
      return [];
    }
    if (!res.ok)
      return [];
    const body = await res.json().catch(quiet("api/data"));
    const items = Array.isArray(body?.items) ? body.items : [];
    return items.filter((v) => typeof v.id === "string" && v.id).map((v) => ({
      id: String(v.id),
      type: DATASET_VIEW_TYPE,
      description: typeof v.description === "string" && v.description ? v.description : void 0,
      lakehouse: false,
      migratable: false,
      view: true,
      query: typeof v.query === "string" ? v.query : ""
    }));
  }
  /** A Generic HTTP API provider's endpoints (shared/sources/httpProvider.ts), or undefined if Cribl has none by that id. */
  async httpProvider(id) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/dataset-providers/${encodeURIComponent(id)}`);
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const body = await res.json();
    return readProvider(body?.items?.[0] ?? body);
  }
  /**
   * Creates a Generic HTTP API provider (Connect to Splunk, shared/sources/splunkSetup.ts), or updates it when
   * `update` is set (PATCH takes a partial provider). Only the app's own provider ids are written.
   */
  async saveHttpProvider(body, update) {
    if (!body.id.startsWith(APP_PREFIX))
      throw new Error(`Refusing to write provider ${body.id}: the app only writes its own (${APP_PREFIX}*).`);
    const path = `/m/${SEARCH_GROUP}/search/dataset-providers${update ? `/${encodeURIComponent(body.id)}` : ""}`;
    const res = await this.call(path, { method: update ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok)
      return toError(res);
  }
  /** Creates a Generic HTTP API dataset on a provider. Returns false if it already exists. */
  async createHttpDataset(body) {
    if (!body.id.startsWith(APP_PREFIX))
      throw new Error(`Refusing to create dataset ${body.id}: the app only creates its own (${APP_PREFIX}*).`);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409)
      return false;
    if (!res.ok) {
      const text2 = await res.clone().text().catch(quiet("api/data", ""));
      if (res.status === 400 && /already exists/i.test(text2))
        return false;
      return toError(res);
    }
    return true;
  }
  // ---- Event size (1.3.103, shared/sources/eventSize.ts) ------------------------------------------------
  /** A Search dataset's raw config (paths and their datatypes, breaker rulesets); undefined when it isn't one (a view, a 404). */
  async searchDatasetConfig(id) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(id)}`);
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const item = (await res.json())?.items?.[0];
    return item && typeof item === "object" ? item : void 0;
  }
  /** Cribl Search's datatypes (v2), Cribl's own and custom ones. Read-only. */
  async searchDatatypes() {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datatypes`);
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items ?? [];
  }
  /** The Search group's v1 rulesets. Read-only. */
  async searchRulesets() {
    const res = await this.call(`/m/${SEARCH_GROUP}/lib/breakers`);
    if (!res.ok)
      return toError(res);
    return (await res.json())?.items ?? [];
  }
  /**
   * Raises the Max Event Bytes of a custom datatype, keeping everything else as it is. Only on the
   * user's confirmed press of Raise the limit (shared/sources/eventSize.ts). Cribl's own datatypes can't be
   * changed: use copySearchDatatype.
   */
  async setDatatypeMaxBytes(id, bytes) {
    const all = await this.searchDatatypes();
    const dt = all.find((d) => d.id === id);
    if (!dt)
      throw new Error(`Datatype ${id} wasn't found in Cribl Search.`);
    if (dt.lib !== "custom")
      throw new Error(`${id} is one of Cribl's datatypes and can't be changed; a copy is made instead.`);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datatypes/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...dt, maxEventBytes: bytes }) });
    if (!res.ok)
      return toError(res);
  }
  /** Copies one of Cribl's datatypes as a custom one (`copy`) with a higher Max Event Bytes, or raises the copy if it exists. */
  async copySearchDatatype(id, copy, bytes) {
    const all = await this.searchDatatypes();
    if (all.some((d) => d.id === copy))
      return this.setDatatypeMaxBytes(copy, bytes);
    const dt = all.find((d) => d.id === id);
    if (!dt)
      throw new Error(`Datatype ${id} wasn't found in Cribl Search.`);
    const body = { ...dt, id: copy, lib: "custom", maxEventBytes: bytes, description: `Copy of ${id} with Max Event Bytes ${bytes}, made by Chunker` };
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datatypes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok)
      return toError(res);
  }
  /** Points every path filter of a dataset that uses datatype `from` at `to`; nothing else changes. */
  async repointDatasetDatatype(datasetId, from, to) {
    const ds4 = await this.searchDatasetConfig(datasetId);
    if (!ds4)
      throw new Error(`Dataset ${datasetId} wasn't found in Cribl Search.`);
    const paths = (Array.isArray(ds4.paths) ? ds4.paths : []).map((p) => ({
      ...p,
      ...Array.isArray(p.filters) ? { filters: p.filters.map((f) => f.dataTypeId === from ? { ...f, dataTypeId: to } : f) } : {}
    }));
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(datasetId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ds4, paths }) });
    if (!res.ok)
      return toError(res);
  }
  /**
   * 1.3.116: widens a Lakehouse dataset's expected time range (events older than its earliest get
   * today's time), keeping everything else. Only on the user's confirmed choice in New run.
   */
  async setDatasetEarliest(datasetId, earliest) {
    const ds4 = await this.searchDatasetConfig(datasetId);
    if (!ds4)
      throw new Error(`Dataset ${datasetId} wasn't found in Cribl Search.`);
    const range = { ...ds4.expectedRelativeTimeRange, earliest };
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(datasetId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ds4, expectedRelativeTimeRange: range }) });
    if (!res.ok)
      return toError(res);
  }
  /**
   * 1.3.141 Accelerate these: sets a Lakehouse dataset's accelerated fields to `ids`, keeping everything
   * else. Sends `{id}` per field: Cribl keeps createdAt for fields it already has and stamps new ones
   * (DatasetMgr). Only on the user's confirmed press (or an approved Ask Chunker card). Returns the
   * fields Cribl reports afterwards.
   */
  async setAcceleratedFields(datasetId, ids) {
    const bad = ids.filter((f) => !/^[a-zA-Z0-9][\w-]{0,63}$/.test(f));
    if (bad.length)
      throw new Error(`Cribl doesn't take ${bad.join(", ")} as accelerated fields.`);
    const ds4 = await this.searchDatasetConfig(datasetId);
    if (!ds4)
      throw new Error(`Dataset ${datasetId} wasn't found in Cribl Search.`);
    if (ds4.provider !== "lakehouse" && ds4.type !== "cribl_search" && ds4.type !== "cribl_local")
      throw new Error(`${datasetId} isn't a Lakehouse dataset: only those take accelerated fields.`);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(datasetId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...ds4, acceleratedFields: ids.map((id) => ({ id })) }) });
    if (!res.ok)
      return toError(res);
    const item = (await res.json().catch(() => void 0))?.items?.[0];
    const back = Array.isArray(item?.acceleratedFields) ? item.acceleratedFields.map((f) => f && typeof f === "object" ? String(f.id ?? "") : String(f)).filter(Boolean) : void 0;
    return back ?? ids;
  }
  // ---- Dataset settings (1.3.153, shared/sources/datasetConfig.ts) ----------------------------------
  /**
   * Saves a dataset's settings. Reads it fresh first: when its hash isn't `expectedHash` (someone
   * changed it since the page read it) nothing is written and ChangedSinceError carries the record
   * now. Otherwise PATCHes the whole record (`forSave`: Cribl's PATCH replaces it), after
   * `beforeWrite(fresh)` (the caller keeps the old settings for Put back there). Only on the user's
   * confirmed Save, Put back or approved card. Returns the record before and as Cribl saved it.
   */
  async updateSearchDataset(id, next, expectedHash, beforeWrite) {
    const fresh = await this.searchDatasetConfig(id);
    if (!fresh)
      throw new Error(`Dataset ${id} wasn't found in Cribl Search.`);
    editCheck(fresh, "change");
    if (configHash(fresh) !== expectedHash)
      throw new ChangedSinceError(id, fresh);
    const body = forSave(fresh, next);
    const problems = configProblems(body, fresh);
    if (problems.length)
      throw new Error(`Cribl would refuse these settings: ${problems.map((p) => p.text).join(" ")}`);
    await beforeWrite?.(fresh);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 403 && body.searchVersion === "v2" && fresh.searchVersion !== "v2")
      await this.v2Refused(res);
    if (!res.ok)
      return toError(res);
    const item = (await res.json().catch(quiet("api/data")))?.items?.[0];
    return { before: fresh, after: item && typeof item === "object" ? item : body };
  }
  /**
   * Creates a Search dataset from a whole record (Duplicate as…). Returns false when the id is taken.
   * Lakehouse datasets are refused (a copy would hold no data); Cribl's 403 to v2 gets the license reason.
   */
  async createSearchDatasetRaw(body) {
    if (typeof body.id !== "string" || !body.id)
      throw new Error("A new dataset needs an id.");
    editCheck(body, "create");
    if (isLakehouseRecord(body))
      throw new Error("Refusing to copy a Lakehouse dataset: a copy would hold no data.");
    const problems = configProblems(body);
    if (problems.length)
      throw new Error(`Cribl would refuse these settings: ${problems.map((p) => p.text).join(" ")}`);
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 409)
      return false;
    if (res.status === 403 && body.searchVersion === "v2")
      await this.v2Refused(res);
    if (!res.ok) {
      const text2 = await res.clone().text().catch(quiet("api/data", ""));
      if (res.status === 400 && /already exists/i.test(text2))
        return false;
      return toError(res);
    }
    return true;
  }
  /** Cribl's 403 to a Search v2 dataset: the license reason when it says so. Throws. */
  async v2Refused(res) {
    const body = await res.text().catch(quiet("api/data", ""));
    if (/v2|licen/i.test(body))
      throw new Error(`Cribl refused a Search v2 dataset (it needs an Enterprise license with Search v2 turned on). Use Search v1 instead. ${body.slice(0, 200)}`.trim());
    throw new Error(`HTTP 403 Forbidden: ${body.slice(0, 300)}`);
  }
  /** The app's large-record rulesets (shared/sources/searchRulesets.ts) a dataset using `ids` still needs written. */
  async searchRulesetWrites(ids) {
    if (!ids.some((r) => SEARCH_APP_RULESETS.includes(r)))
      return [];
    return rulesetWrites(ids, await this.searchRulesets());
  }
  /**
   * Saves one of the app's Search v1 rulesets: POST, or PATCH when it is there but different. Refuses
   * any id not the app's. Returns what it did. Search has no commit or deploy step.
   */
  async saveSearchRuleset(body) {
    assertAppId(body.id, "Event Breaker ruleset", "change");
    const id = body.id;
    const have = (await this.searchRulesets()).find((r) => r.id === id);
    if (have && sameRuleset(have, body))
      return "same";
    const path = `/m/${SEARCH_GROUP}/lib/breakers${have ? `/${encodeURIComponent(id)}` : ""}`;
    const res = await this.call(path, { method: have ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok)
      return toError(res);
    return have ? "updated" : "created";
  }
  /** Deletes a Search (Lakehouse) dataset with all of its data. Cannot be undone. */
  async deleteSearchDataset(id) {
    const res = await this.call(`/m/${SEARCH_GROUP}/search/datasets/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.status === 404)
      return;
    if (!res.ok)
      return toError(res);
  }
};

// shared/api.ts
var CriblApi = class extends CriblData {
  // ---- Billy (Cribl AI Copilot); see shared/app/billy.ts ---------------------------------------------
  /** Plain English to KQL with Billy's KQL assistant. */
  async billyKql(prompt, datasets, currentQuery, fields, appId, signal) {
    const res = await this.call("/ai/q/kql", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "x-context": xContext(appId) },
      body: JSON.stringify(kqlRequest(prompt, datasets, currentQuery, fields)),
      signal
    });
    if (!res.ok)
      return toError(res);
    return cleanKql(replyText(await res.text()));
  }
  /** One conversation turn with a Billy chat agent. Returns the assistant's text. */
  async billyChat(agent, messages, sessionId, appId, signal) {
    const res = await this.call(`/ai/q/agents/${encodeURIComponent(agent)}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, application/x-ndjson, text/event-stream", "x-context": xContext(appId) },
      body: JSON.stringify(agentRequest(messages, sessionId, newUuid())),
      signal
    });
    if (!res.ok)
      return toError(res);
    return replyText(await res.text());
  }
  /**
   * Billy with the app's tools as native tools (shared/agent/native.ts): posts the request and
   * returns the open NDJSON response, so the caller can read it as it streams.
   */
  async billyAgent(agent, body, appId, signal) {
    const res = await this.call(`/ai/q/agents/${encodeURIComponent(agent)}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/x-ndjson, application/json", "x-context": xContext(appId) },
      body: JSON.stringify(body),
      signal
    });
    if (!res.ok)
      return toError(res);
    return res;
  }
  intelligence(datasetId) {
    return `/ai/settings/dataset-intelligence/${encodeURIComponent(datasetId)}`;
  }
  /** The Dataset Intelligence file, or undefined when none has been generated. */
  async getIntelligence(datasetId) {
    const res = await this.call(this.intelligence(datasetId));
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      return toError(res);
    const b = await res.json();
    return { status: b?.status ?? "processing", content: b?.content, failureReason: b?.failureReason };
  }
  /** Starts the Dataset Intelligence agent (about 2-3 minutes). Returns false when a run is already in progress. */
  async enableIntelligence(datasetId) {
    const res = await this.call(this.intelligence(datasetId), { method: "POST" });
    if (res.status === 409)
      return false;
    if (!res.ok)
      return toError(res);
    return true;
  }
  /** Removes the Dataset Intelligence file (turns it off). */
  async disableIntelligence(datasetId) {
    const res = await this.call(this.intelligence(datasetId), { method: "DELETE" });
    if (!res.ok && res.status !== 404)
      return toError(res);
  }
};

// shared/alerts/alertCleanup.ts
var ALERT_MARK_PREFIX = "alertsearch/";
var ALERT_FOREIGN_PREFIX = "alertforeign/";
var ALERT_IDLE_MS = 30 * 6e4;
var ALERT_CLEANUP_EVERY_MIN = 10;
async function markAlertSearches(kv, savedIds, at2) {
  await Promise.all(savedIds.map((id) => kv.put(`${ALERT_MARK_PREFIX}${id}/${at2}`, { at: at2 })));
}
function lastAlertTimes(markerKeys) {
  const last = /* @__PURE__ */ new Map();
  for (const k of markerKeys) {
    const m = k.slice(ALERT_MARK_PREFIX.length).match(/^(.+)\/(\d+)$/);
    if (!m)
      continue;
    last.set(m[1], Math.max(last.get(m[1]) ?? 0, Number(m[2])));
  }
  return last;
}
function idleAlertSearches(savedIds, markerKeys, now) {
  const last = lastAlertTimes(markerKeys);
  return savedIds.filter((id) => isAlertSearchId(id) && (last.get(id) ?? 0) < now - ALERT_IDLE_MS);
}
var ALERT_CLEANUP_MIN_CALLS = 3;
var isAlertCleanupMinute = (now) => Math.floor(now / 6e4) % ALERT_CLEANUP_EVERY_MIN === 0;
async function cleanupAlertSearches(api, kv, now, maxCalls = Infinity) {
  if (maxCalls < ALERT_CLEANUP_MIN_CALLS)
    return { deleted: [], errors: [] };
  let left = maxCalls - ALERT_CLEANUP_MIN_CALLS;
  const [ids, keys, foreign] = await Promise.all([api.listSavedSearchIds().then((ids2) => ids2.filter(isAlertSearchId)), kv.keys(ALERT_MARK_PREFIX), kv.keys(ALERT_FOREIGN_PREFIX)]);
  const theirs = new Set(foreign.map((k) => k.slice(ALERT_FOREIGN_PREFIX.length)));
  const idle = new Set(idleAlertSearches(ids, keys, now).filter((id) => !theirs.has(id)));
  const last = lastAlertTimes(keys);
  const deleted = [];
  const errors = [];
  for (const id of idle) {
    if (left < 1)
      break;
    left--;
    try {
      await api.deleteSavedSearch(id);
      deleted.push(id);
    } catch (e) {
      errors.push(`${id}: ${errMsg(e)}`);
      if (e instanceof ApiError && e.status === 403 && left > 0) {
        left--;
        await kv.put(`${ALERT_FOREIGN_PREFIX}${id}`, { at: now }).catch(quiet("alertCleanup"));
      }
    }
  }
  const stale = keys.filter((k) => {
    const m = k.slice(ALERT_MARK_PREFIX.length).match(/^(.+)\/(\d+)$/);
    if (!m)
      return true;
    return deleted.includes(m[1]) || !ids.includes(m[1]) || Number(m[2]) < (last.get(m[1]) ?? 0);
  });
  const goneForeign = foreign.filter((k) => !ids.includes(k.slice(ALERT_FOREIGN_PREFIX.length)));
  await Promise.all([...stale, ...goneForeign].slice(0, Math.max(0, left)).map((k) => kv.delete(k).catch(quiet("alertCleanup"))));
  return { deleted, errors };
}

// shared/stream/streamRouting.ts
var CRIBL_HTTP_INPUT = `cribl_http:${CRIBL_HTTP_ID}`;
function buildLakeOutput(datasetId, format = "json") {
  return {
    id: lakeOutputId(datasetId),
    type: "cribl_lake",
    destPath: datasetId,
    storageLocationId: "cribl_lake",
    dynamicDataset: false,
    compress: "gzip",
    format,
    onBackpressure: "block",
    systemFields: ["cribl_pipe"],
    streamtags: [],
    description: `Added by the Chunker app: writes to Cribl Lake dataset ${datasetId}. Kept between runs; remove it in Stream when no Route uses it.`
  };
}
function touchesOutputs(s) {
  return !!s.routerId || !!s.lakeOutputs?.length;
}
var PASSTHRU = "passthru";
function lakeDestinationsOf(r) {
  const ids = [...(r.lakeOutputs ?? []).map((l) => lakeOutputId(l.datasetId)), ...r.lakeDestinations ?? []];
  return [...new Set(ids)].filter((id) => r.outputs.includes(id));
}
var DEPLOY_WAIT_MS = 3 * 6e4;
function checkCriblHttp(input) {
  if (!input)
    return { state: "missing", text: `This Worker Group has no Cribl HTTP Source named ${CRIBL_HTTP_ID}, so send has nowhere to deliver. Add one in Stream (Data > Sources > Cribl HTTP, port 10200).` };
  const port = typeof input.port === "number" ? input.port : void 0;
  const at2 = port ? ` (port ${port})` : "";
  if (input.disabled === true)
    return { state: "disabled", port, text: `The Cribl HTTP Source ${CRIBL_HTTP_ID}${at2} is turned off, so events sent to this group are refused.` };
  if (input.sendToRoutes === false)
    return { state: "notRoutes", port, text: `The Cribl HTTP Source ${CRIBL_HTTP_ID}${at2} uses QuickConnect, so its events skip Routes and the app's Route would never see them. Switch it to Send to Routes, or choose "I'll set up Stream myself".` };
  return { state: "ok", port, text: `Cribl HTTP Source ${CRIBL_HTTP_ID} is on${at2} and sends to Routes.` };
}
function routeFilter(marker) {
  return `__inputId=='${CRIBL_HTTP_INPUT}' && ${MARKER_FIELD}=='${marker}'`;
}
var safe = (s) => s.replace(/[^A-Za-z0-9_]/g, "_");
function routedTargets(config) {
  const out = [];
  if (config.delivery === "direct" && config.send?.routing)
    out.push({ key: "send", send: config.send });
  if (config.delivery === "lake") {
    for (const d of config.lake?.destinations ?? [])
      if (d.kind === "stream" && d.send?.routing)
        out.push({ key: d.id, send: d.send });
  }
  return out;
}
function plannedSetups(runId, config) {
  return routedTargets(config).filter((t) => t.send.routing?.mode === "route" && t.send.group !== CUSTOM_URL_GROUP).map(({ key, send }) => setupFor(runId, key, send));
}
function setupFor(runId, key, send) {
  const r = send.routing;
  const group = send.group || "default";
  const shared = !!r.reuse;
  const marker = targetMarker(send, runId, key);
  const id = shared ? `${ROUTE_PREFIX}${marker}` : `${ROUTE_PREFIX}${safe(runId)}_${safe(key)}`;
  const outputs = shared ? [...r.outputs].sort() : [...r.outputs];
  return {
    key,
    group,
    marker,
    routeId: id,
    routerId: outputs.length > 1 ? id : void 0,
    outputs,
    ...shared ? { shared: true } : {},
    ...r.pipeline && r.pipeline !== PASSTHRU ? { pipeline: r.pipeline } : {},
    ...r.lakeOutputs?.length ? { lakeOutputs: r.lakeOutputs.map((l) => ({ ...l })) } : {},
    state: "pending",
    cleanup: "pending"
  };
}
var pipelineOf = (s) => s.pipeline || PASSTHRU;
function buildRoute(s, runName) {
  if (s.shared) {
    return {
      id: s.routeId,
      name: `Chunker: reusable route to ${s.outputs.join(", ")}`.slice(0, 120),
      filter: routeFilter(s.marker),
      pipeline: pipelineOf(s),
      output: s.routerId ?? s.outputs[0],
      final: true,
      disabled: false,
      description: `Added by the Chunker app as a reusable Route: every run that routes to ${s.outputs.join(", ")} in this group sends its events (${MARKER_FIELD}=${s.marker}) here${pipelineOf(s) === PASSTHRU ? " unchanged" : ` through Pipeline ${pipelineOf(s)}`}. Kept between runs; remove it in Stream when no longer needed.`
    };
  }
  return {
    id: s.routeId,
    name: `Chunker: ${runName}`.slice(0, 120),
    filter: routeFilter(s.marker),
    pipeline: pipelineOf(s),
    output: s.routerId ?? s.outputs[0],
    final: true,
    disabled: false,
    description: `Added by the Chunker app for one run. Sends its events (${MARKER_FIELD}=${s.marker})${pipelineOf(s) === PASSTHRU ? " unchanged" : ` through Pipeline ${pipelineOf(s)}`} to ${s.outputs.join(", ")}. Removed or disabled when the run ends.`
  };
}
function buildRouter(s) {
  return {
    id: s.routerId,
    type: "router",
    description: `Added by the Chunker app for one run: copies its events to ${s.outputs.join(", ")}.`,
    rules: s.outputs.map((o, i) => ({ filter: "true", output: o, final: i === s.outputs.length - 1, description: `Chunker \u2192 ${o}` }))
  };
}
function withRoute(table, route) {
  assertAppId(route.id, "route");
  return { ...table, routes: [route, ...table.routes.filter((r) => r.id !== route.id)] };
}
function withoutRoute(table, routeId, mode) {
  assertAppId(routeId, "route");
  return {
    ...table,
    routes: mode === "remove" ? table.routes.filter((r) => r.id !== routeId) : table.routes.map((r) => r.id === routeId ? { ...r, disabled: true } : r)
  };
}
function routeInPlace(table, route) {
  const r = table.routes.find((x) => x.id === route.id);
  return !!r && r.disabled !== true && r.filter === route.filter && r.pipeline === route.pipeline && r.output === route.output && (r.final ?? true) === route.final;
}
function routerInPlace(outputs, router) {
  const o = outputs.find((x) => x.id === router.id);
  if (!o || o.type !== "router" || !Array.isArray(o.rules))
    return false;
  const want = router.rules;
  const have = o.rules;
  return have.length === want.length && want.every((w, i) => have[i].output === w.output && (have[i].final ?? true) === w.final && have[i].filter === w.filter);
}
function hasRoute(table, routeId, enabled = true) {
  return table.routes.some((r) => r.id === routeId && (!enabled || r.disabled !== true));
}
function configFiles(group, opts2) {
  const dir = `groups/${group}/local/cribl`;
  return [`${dir}/pipelines/route.yml`, ...opts2.router ? [`${dir}/outputs.yml`] : [], ...opts2.input ? [`${dir}/inputs.yml`] : []];
}
function statusPaths(st) {
  const renamed = (st.renamed ?? []).flatMap((r) => typeof r === "string" ? [r] : [r.from, r.to].filter((x) => !!x));
  return [...st.modified ?? [], ...st.created ?? [], ...st.deleted ?? [], ...st.not_added ?? [], ...st.staged ?? [], ...st.conflicted ?? [], ...renamed];
}
function pendingConflicts(st, files) {
  if (!st)
    return [];
  const pending = new Set(statusPaths(st));
  return files.filter((f) => pending.has(f));
}
function uncommittedPaths(st) {
  return new Set(st ? statusPaths(st) : []);
}
function undeployedChanges(group, changedSinceDeployed, st) {
  if (!changedSinceDeployed)
    return [];
  const pending = uncommittedPaths(st);
  const dir = `groups/${group}/`;
  return [...new Set(changedSinceDeployed)].filter((f) => f.startsWith(dir) && !pending.has(f)).sort();
}
function shortFiles(files, group) {
  return files.map((f) => group ? f.replace(`groups/${group}/local/cribl/`, "") : f.replace(/^groups\/[^/]+\/local\/cribl\//, "")).join(", ");
}
function cleanupLabel(mode) {
  return mode === "remove" ? "removed" : mode === "disable" ? "disabled" : "kept";
}

// shared/stream/streamObjModel.ts
var OBJ_PREFIX = "streamobj/";
var UNDO_PREFIX = "streamobj-undo/";
var HISTORY_PREFIX = "streamobj-history/";
var SWEEP_EVERY_MIN = 10;
var RECORD_RUNS = 10;
var DAY2 = 864e5;
var KIND_LABEL = { collector: "Collector", ruleset: "Event Breaker ruleset", route: "Route", router: "Output Router", lake: "Cribl Lake Destination" };
var objLabel = (o) => `${KIND_LABEL[o.kind]} ${o.id}`;
var ruleClass = (k) => k === "collector" ? "collectors" : k === "ruleset" ? "rulesets" : "routes";
function isKindFile(kind, path) {
  if (kind === "collector")
    return isJobsFile(path);
  if (kind === "ruleset")
    return isBreakersFile(path);
  if (kind === "route")
    return /(^|\/)local\/cribl\/pipelines\/route\.yml$/.test(path);
  return /(^|\/)local\/cribl\/outputs\.yml$/.test(path);
}
var DEFAULT_CLEANUP = { mode: "quiet", rules: { collectors: "unused", rulesets: "keep", routes: "keep" }, days: 7, quietStart: 22, quietEnd: 6 };
var RULES = ["keep", "after_run", "unused"];
function cleanupSettings(s) {
  const int = (v, d, lo, hi) => typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
  const rule = (v, d) => RULES.includes(v) ? v : d;
  return {
    mode: s.objectCleanupMode === "auto" || s.objectCleanupMode === "quiet" || s.objectCleanupMode === "press" ? s.objectCleanupMode : DEFAULT_CLEANUP.mode,
    rules: { collectors: rule(s.cleanupCollectors, DEFAULT_CLEANUP.rules.collectors), rulesets: rule(s.cleanupRulesets, DEFAULT_CLEANUP.rules.rulesets), routes: rule(s.cleanupRoutes, DEFAULT_CLEANUP.rules.routes) },
    days: int(s.cleanupUnusedDays, DEFAULT_CLEANUP.days, 1, 365),
    quietStart: int(s.cleanupQuietStart, DEFAULT_CLEANUP.quietStart, 0, 23),
    quietEnd: int(s.cleanupQuietEnd, DEFAULT_CLEANUP.quietEnd, 0, 23)
  };
}
function inQuietHours(c, now) {
  const h = new Date(now).getUTCHours();
  if (c.quietStart === c.quietEnd)
    return true;
  return c.quietStart < c.quietEnd ? h >= c.quietStart && h < c.quietEnd : h >= c.quietStart || h < c.quietEnd;
}
function ruleText(rule, days) {
  return rule === "keep" ? "Kept until you remove it" : rule === "after_run" ? "Removed once no run uses it" : `Removed after ${days} ${days === 1 ? "day" : "days"} unused`;
}
var keyPart = (s) => s.replace(/[^A-Za-z0-9_.-]/g, "_");
var recordKey = (group, kind, id) => `${OBJ_PREFIX}${keyPart(group)}/${kind}/${keyPart(id)}`;
var undoKey = (group, kind, id) => `${UNDO_PREFIX}${keyPart(group)}/${kind}/${keyPart(id)}`;
function stable(v) {
  if (Array.isArray(v))
    return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).filter((k) => k !== "status" && k !== "notes").sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}
function confHash(conf) {
  let h = 2166136261;
  const s = stable(conf);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
function touchRecord(prev, o, run, now, saved = false) {
  const runs = [{ id: run.id, name: run.name, at: now }, ...(prev?.runs ?? []).filter((r) => r.id !== run.id)].slice(0, RECORD_RUNS);
  const next = { ...prev ?? { firstSeen: now }, group: o.group, kind: o.kind, id: o.id, runs };
  if (saved)
    delete next.confHash;
  delete next.hold;
  delete next.holdSince;
  return next;
}
async function noteObjects(kv, objs, run, now) {
  await Promise.all(objs.filter((o) => isAppId(o.id)).map(async (o) => {
    const key = recordKey(o.group, o.kind, o.id);
    const prev = await kv.get(key).catch(quiet("streamObjects"));
    await kv.put(key, touchRecord(prev, o, { id: run.id, name: run.config.name }, now, o.saved));
  }));
}
async function readGroup(api, group) {
  const partial = [];
  const soft = (what, p, d) => p.catch((e) => {
    partial.push(`${what}: ${errMsg(e)}`);
    return d;
  });
  const [routes, outputs, jobs, breakers, inputs, status] = await Promise.all([
    api.routesTable(group),
    api.streamOutputs(group),
    soft("Collectors", api.streamJobs(group), []),
    soft("Event Breaker rulesets", api.streamBreakerConfs(group), []),
    soft("Sources", api.streamInputs(group), []),
    api.versionStatus(group).catch(quiet("streamObjects"))
  ]);
  return { group, jobs, breakers, routes, outputs, inputs, status, ...partial.length ? { partial } : {} };
}
function runObjects(run) {
  const out = [];
  const c = run.config.collect;
  if (c && run.collect?.jobId)
    out.push({ group: c.group, kind: "collector", id: run.collect.jobId });
  if (c)
    for (const r of collectorRulesets(c.source))
      out.push({ group: c.group, kind: "ruleset", id: r });
  if (c?.output && isAppLakeOutput(c.output))
    out.push({ group: c.group, kind: "lake", id: c.output });
  for (const s of run.streamSetup ?? []) {
    if (s.cleanup === "completed" && !s.shared)
      continue;
    out.push({ group: s.group, kind: "route", id: s.routeId });
    if (s.routerId)
      out.push({ group: s.group, kind: "router", id: s.routerId });
    for (const id of s.createdOutputs ?? [])
      out.push({ group: s.group, kind: "lake", id });
  }
  return out;
}
var confRulesets = (conf) => {
  const v = conf?.input?.breakerRulesets ?? conf?.breakerRulesets;
  return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
};
function collectorDetail(j) {
  const c = j.collector;
  if (!c)
    return void 0;
  const conf = c.conf ?? {};
  const unq = (v) => String(v ?? "?").replace(/^(['"`])(.*)\1$/, "$2");
  if (c.type === "s3")
    return `S3 bucket ${unq(conf.bucket)}${conf.path ? `, path ${String(conf.path)}` : ""}`;
  if (c.type === "cribl_lake")
    return `Cribl Lake dataset ${unq(conf.dataset)}`;
  return c.type;
}
function inventoryOf(snap, records, runs, active, c, now) {
  const g = snap.group;
  const pending = new Set(snap.status ? statusPaths(snap.status) : []);
  const uncommitted = (kind) => [...pending].some((p) => p.startsWith(`groups/${g}/`) && isKindFile(kind, p));
  const runOf = new Map(runs.map((r) => [r.id, r]));
  const items = [];
  const add = (kind, conf, extra = {}) => {
    const id = String(conf.id);
    const rec = records.get(recordKey(g, kind, id));
    const usedByRuns = active.get(`${g}/${kind}/${id}`) ?? [];
    const known = (rec?.runs ?? []).map((r) => ({ r, at: Math.max(r.at, runOf.get(r.id)?.updatedAt ?? 0) }));
    const owner = kind === "route" || kind === "router" ? runs.filter((r) => (stripAppPrefix(id) ?? "").startsWith(`${r.id}_`)).sort((a, b) => b.id.length - a.id.length)[0] : void 0;
    if (owner && !known.some((k) => k.r.id === owner.id))
      known.push({ r: { id: owner.id, name: owner.name, at: owner.updatedAt }, at: owner.updatedAt });
    known.sort((a, b) => b.at - a.at);
    const last = known[0];
    const edited = (kind === "collector" || kind === "ruleset") && !!rec?.confHash && rec.confHash !== confHash(conf);
    items.push({
      group: g,
      kind,
      id,
      conf,
      status: usedByRuns.length ? "in_use" : rec?.keep ? "kept" : "left_over",
      usedByRuns,
      usedBy: [],
      ...last ? { lastRun: { id: last.r.id, name: last.r.name }, lastUsed: usedByRuns.length ? now : last.at } : {},
      firstSeen: rec?.firstSeen,
      uncommitted: uncommitted(kind),
      edited,
      keep: rec?.keep,
      hold: rec?.hold,
      ...extra
    });
  };
  for (const j of snap.jobs)
    if (j.type === "collection" && isAppId(j.id))
      add("collector", j, { detail: collectorDetail(j) });
  for (const b of snap.breakers)
    if (isAppId(b.id))
      add("ruleset", b, { detail: `${Array.isArray(b.rules) ? b.rules.length : 0} rule${Array.isArray(b.rules) && b.rules.length === 1 ? "" : "s"}` });
  for (const r of snap.routes.routes)
    if (isAppId(r.id))
      add("route", r, { disabled: r.disabled === true, reusable: isSharedRouteId(String(r.id)), detail: `${r.pipeline ? `Pipeline ${String(r.pipeline)}, ` : ""}to ${String(r.output ?? "?")}` });
  for (const o of snap.outputs) {
    if (!isAppId(o.id))
      continue;
    const lake = isAppLakeOutput(String(o.id));
    const ds4 = o.destPath ?? o.dest;
    add(lake ? "lake" : "router", o, { reusable: !lake && isSharedRouteId(String(o.id)), ...lake && typeof ds4 === "string" ? { dataset: ds4, detail: `Lake dataset ${ds4}` } : {} });
  }
  for (const i of items) {
    if (i.kind === "ruleset") {
      i.usedBy = [
        ...snap.inputs.filter((x) => confRulesets(x).includes(i.id)).map((x) => `Source ${String(x.id)}`),
        ...snap.jobs.filter((x) => x.id !== i.id && confRulesets(x).includes(i.id)).map((x) => `Collector ${String(x.id)}`)
      ];
    } else if (i.kind === "router" || i.kind === "lake") {
      i.usedBy = [
        ...snap.routes.routes.filter((r) => r.output === i.id && r.disabled !== true).map((r) => `Route ${String(r.id)}`),
        ...snap.outputs.filter((o) => o.id !== i.id && JSON.stringify(o.rules ?? o.conf ?? "").includes(`"${i.id}"`)).map((o) => `Output Router ${String(o.id)}`),
        ...snap.jobs.filter((j) => j.input?.output === i.id).map((j) => `Collector ${String(j.id)}`)
      ];
    }
    if (i.usedBy.length && i.status === "left_over")
      i.status = "in_use";
    i.blocked = i.usedByRuns.length ? `Run ${i.usedByRuns.map((r) => r.name).join(", ")} ${i.usedByRuns.length === 1 ? "uses" : "use"} it.` : i.usedBy.length ? `${i.usedBy.slice(0, 3).join(", ")}${i.usedBy.length > 3 ? ", \u2026" : ""} ${i.usedBy.length === 1 ? "uses" : "use"} it.` : void 0;
    const d = dueFor(i, c, now);
    i.due = d.due;
    i.dueWhy = d.why;
  }
  return items;
}
function dueFor(i, c, now) {
  const rule = c.rules[ruleClass(i.kind)];
  if (i.blocked)
    return { due: false, why: i.blocked };
  if (i.keep)
    return { due: false, why: "You chose Keep." };
  if (i.edited)
    return { due: false, why: "Changed in Stream since the app saved it, so no rule removes it. Remove it yourself if no one needs it." };
  if (rule === "keep")
    return { due: false, why: `${ruleText(rule, c.days)} (Settings).` };
  const since = i.lastUsed ?? i.firstSeen;
  if (rule === "after_run")
    return { due: true, why: "No run uses it." };
  if (since === void 0)
    return { due: false, why: "Not used yet." };
  const left = since + c.days * DAY2 - now;
  if (left <= 0)
    return { due: true, why: `Unused for ${Math.floor((now - since) / DAY2)} days.` };
  return { due: false, why: `Due in ${Math.ceil(left / DAY2)} ${Math.ceil(left / DAY2) === 1 ? "day" : "days"} if no run uses it.` };
}

// shared/plan/limits.ts
function rowLimitApplies(config) {
  if (config.delivery === "search" || config.delivery === "direct")
    return true;
  if (config.delivery === "export")
    return config.export?.kind === "search" && !!config.export.tee;
  return false;
}
function sourceCapped(config, count) {
  const lim = config.sourceLimit;
  return !!lim && lim > 0 && count !== void 0 && count >= lim;
}
function keptResultsCapCount(config) {
  return config.delivery === "export" && config.export?.kind === "lake" && !!config.export.tee;
}
function retrySafe(run) {
  if (!writesAsItRuns(run.config.delivery))
    return true;
  return run.config.delivery === "export" && !!run.config.export?.tag;
}

// shared/run/chunking.ts
function chunkLabel(amount, unit) {
  const singular = unit.slice(0, -1);
  return `${amount} ${amount === 1 ? singular : unit}`;
}
function countChunks(earliest, latest, size2) {
  if (!(size2 > 0) || !(latest > earliest))
    return 0;
  return Math.ceil((latest - earliest) / size2);
}
function planChunks(earliest, latest, size2) {
  const n4 = countChunks(earliest, latest, size2);
  const chunks = [];
  for (let i = 0; i < n4; i++) {
    const start = earliest + i * size2;
    chunks.push({
      id: `c${i + 1}`,
      earliest: start,
      latest: Math.min(start + size2, latest),
      status: "pending",
      attempts: 0
    });
  }
  return chunks;
}
function launchOrder(chunks, order) {
  const sorted = [...chunks].sort((a, b) => a.earliest - b.earliest);
  return order === "newest" ? sorted.reverse() : sorted;
}
function splitChunk(chunk, minSeconds) {
  if (chunk.sourceJobId)
    return void 0;
  const width = chunk.latest - chunk.earliest;
  const mid = chunk.earliest + Math.floor(width / 2);
  if (mid - chunk.earliest < minSeconds || chunk.latest - mid < minSeconds)
    return void 0;
  const resume = {
    ...chunk.part ? { part: { ...chunk.part } } : {},
    ...chunk.skipTags?.length ? { skipTags: [...chunk.skipTags] } : {},
    ...chunk.partOf || chunk.keptTags?.length ? { partOf: chunk.partOf ?? chunk.id } : {}
  };
  const base = { status: "pending", attempts: 0, splitFrom: chunk.id, ...resume };
  return [
    { ...base, id: `${chunk.id}a`, earliest: chunk.earliest, latest: mid, ...chunk.keptTags?.length ? { keptTags: [...chunk.keptTags] } : {} },
    { ...base, id: `${chunk.id}b`, earliest: mid, latest: chunk.latest }
  ];
}
function leafChunks(chunks) {
  return chunks.filter((c) => c.status !== "split").sort((a, b) => a.earliest - b.earliest);
}
function isUnstarted(c) {
  return c.status === "pending" && c.attempts === 0 && !c.jobId && !c.lastJobId && !c.part && !c.skipTags?.length && !c.keptTags?.length;
}
function replanUnstarted(chunks, size2, prefix) {
  if (!(size2 > 0) || chunks.some((c) => c.sourceJobId))
    return { chunks, removed: 0, added: 0 };
  const leaves = leafChunks(chunks);
  const stretches = [];
  let cur;
  for (const c of leaves) {
    if (isUnstarted(c) && cur && cur.latest === c.earliest) {
      cur.latest = c.latest;
      cur.ids.add(c.id);
    } else if (isUnstarted(c)) {
      cur = { earliest: c.earliest, latest: c.latest, ids: /* @__PURE__ */ new Set([c.id]) };
      stretches.push(cur);
    } else
      cur = void 0;
  }
  const drop = new Set(stretches.flatMap((s) => [...s.ids]));
  const taken = new Set(chunks.map((c) => c.id));
  let n4 = 0;
  const nextId = () => {
    let id;
    do
      id = `${prefix}${++n4}`;
    while (taken.has(id));
    taken.add(id);
    return id;
  };
  const added = [];
  for (const s of stretches)
    for (const c of planChunks(s.earliest, s.latest, size2))
      added.push({ ...c, id: nextId() });
  const out = [...chunks.filter((c) => !drop.has(c.id)), ...added].sort((a, b) => a.earliest - b.earliest || (a.status === "split" ? -1 : 0));
  return { chunks: out, removed: drop.size, added: added.length };
}
var chunkTries = (c) => Math.max(c.tries ?? 0, c.attempts);

// shared/engine/core.ts
var LAUNCH_GRACE_MS = 2 * 6e4;
var VERIFY_INTERVAL_MS = 3e4;
var VERIFY_DEADLINE_MS = 15 * 6e4;
var MAX_LOG = 300;
var MAX_POLL_ERRORS = 5;
var MAX_TEXT = 600;
var clip = (t) => t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT - 1)}\u2026` : t;
function log(run, at2, level, message, chunkId) {
  run.log.push({ at: at2, level, message: clip(message), ...chunkId ? { chunkId } : {} });
  if (run.log.length > MAX_LOG)
    run.log.splice(0, run.log.length - MAX_LOG);
}
var clone2 = (v) => JSON.parse(JSON.stringify(v));
function isChunkTerminal(c) {
  return c.status === "completed" || c.status === "failed" || c.status === "canceled" || c.status === "split";
}
function backoffMs(attempt, base = 5e3, cap = 12e4) {
  return Math.min(cap, base * 2 ** Math.max(0, attempt - 1));
}
function errMessage(e) {
  return errMsg(e);
}
function resetChunk(c) {
  c.tries = Math.max(c.tries ?? 0, c.attempts);
  c.status = "pending";
  c.attempts = 0;
  for (const k of [
    "notBefore",
    "jobId",
    "jobStatus",
    "cacheTag",
    "eventCount",
    "sentCount",
    "droppedCount",
    "maybeTruncated",
    "sourceCapped",
    "splunk",
    "countIsMinimum",
    "error",
    "startedAt",
    "completedAt",
    "launchedAt",
    "pollErrors",
    "throttles",
    "check",
    "writtenCount",
    "progress",
    "bytesRead",
    "eventsScanned",
    "provisioning",
    "provisionedMs",
    "provisionCheckedAt",
    "stoppedMidway",
    "skipped"
  ]) {
    delete c[k];
  }
  if (c.skipTags?.length)
    c.resume = {};
}
function isHeavyFailure(reason) {
  return isOutOfMemory(reason) || /unable to connect to host|internal_service_error|timed? ?out|timeout/i.test(reason);
}
function isOutOfMemory(reason) {
  return /last few GCs|mark-compact|heap out of memory|javascript heap|out of memory|allocation failure|\bOOM\b/i.test(reason);
}
function noteHeavy(c, reason) {
  if (!isHeavyFailure(reason))
    return;
  const oom = isOutOfMemory(reason);
  c.heavy = Math.max((c.heavy ?? 0) + 1, oom ? 2 : 0);
  if (oom)
    c.heavyOom = true;
  else
    delete c.heavyOom;
}
function halveHeavy(run, c, now, when = "before its next attempt") {
  if ((c.heavy ?? 0) < 2 || c.part)
    return false;
  const halves = splitChunk(c, run.config.minChunkSeconds);
  if (!halves)
    return false;
  for (const h of halves)
    if (h.skipTags?.length)
      h.resume = {};
  if (c.jobId)
    c.lastJobId = c.jobId;
  c.status = "split";
  c.completedAt = now;
  delete c.notBefore;
  run.chunks.splice(run.chunks.indexOf(c) + 1, 0, ...halves);
  const why = c.heavyOom ? "Its search ran a Cribl Search worker out of memory" : `Timed out or dropped by Cribl Search ${c.heavy} times`;
  log(run, now, "info", `${why}, so it was split in half by time ${when} (${halves[0].id} and ${halves[1].id}); each half reads less.${halves.some((h) => h.skipTags?.length) ? " Each still writes only the events not written yet." : ""}`, c.id);
  return true;
}
function failMaybeWrote(run, c, now, reason) {
  if (resumable(run.config) && c.cacheTag) {
    const tag = c.cacheTag;
    c.skipTags = [.../* @__PURE__ */ new Set([...c.skipTags ?? [], tag])];
    c.keptTags = [.../* @__PURE__ */ new Set([...c.keptTags ?? [], tag])];
    delete c.cacheTag;
    failAttempt(run, c, now, `${reason} It may have written part of its events, so Chunker counts them first and the next attempt writes only the rest.`, true);
    if (c.status === "pending")
      c.resume = {};
    return;
  }
  const safe2 = retrySafe(run);
  failAttempt(run, c, now, safe2 ? reason : `${reason} It may already have ${run.config.delivery === "export" ? "written some events to the dataset" : "sent some events"}, so it was not run again automatically. Check the destination, then use Retry if needed.`, safe2);
}
function failAttempt(run, c, now, reason, retryable = true) {
  const maxAttempts = run.config.retries + 1;
  run.lastFinishedAt = now;
  if (c.jobId)
    c.lastJobId = c.jobId;
  delete c.jobId;
  delete c.pollErrors;
  delete c.provisioning;
  delete c.provisionedMs;
  delete c.provisionCheckedAt;
  noteHeavy(c, reason);
  if (retryable && c.attempts < maxAttempts) {
    if (c.splunk) {
      if (c.splunk.phase === "page" && (c.splunk.pages ?? 0) > 0 && !retrySafe(run))
        c.splunk.retry = true;
      else
        delete c.splunk;
    }
    c.status = "pending";
    c.notBefore = now + backoffMs(c.attempts, 2e3, 6e4);
    c.error = clip(`Attempt ${c.attempts} failed: ${reason} Retrying.`);
    log(run, now, "warn", `Attempt ${c.attempts} failed: ${reason} Retrying.`, c.id);
    if (!c.skipTags?.length)
      halveHeavy(run, c, now);
  } else {
    c.status = "failed";
    c.error = clip(reason);
    c.completedAt = now;
    log(run, now, "error", `Failed: ${reason}`, c.id);
  }
}
function permissionHint(message) {
  const grant = runtimeGrant(message);
  if (grant) {
    return `${message} This needs the Search permission ${grant}: an admin can grant it to the app (GET on /m/default_search/search/srr/${grant}, included in the app's policies) or to your role.`;
  }
  if (/not allowed to (export|send)|permission denied|unauthori[sz]ed/i.test(message)) {
    return `${message} Exporting to Lake or sending to Stream needs that permission and access to the dataset.`;
  }
  if (/forbidden|HTTP 403/i.test(message)) {
    return `${message} The call was not allowed. Check that the app is shared with you, that its policies were approved, and your own role.`;
  }
  return void 0;
}
function runtimeGrant(message) {
  if (/not allowed to export data to lake dataset/i.test(message))
    return "exportToLake";
  if (/not allowed to export data to lakehouse engine dataset/i.test(message))
    return "exportToSearchEngine";
  if (/not allowed to send .*(worker ?group|group)/i.test(message))
    return "sendToCustomWorkerGroup";
  if (/not allowed to send .*url/i.test(message))
    return "sendToUrl";
  return void 0;
}
function isQueryError(e) {
  if (!(e instanceof ApiError) || e.status !== 400)
    return false;
  return /KustoError|mismatched input|no viable alternative|extraneous input|missing .* at|syntax error|parse error/i.test(e.message);
}
function isDatasetDenied(e) {
  return /datasets addressed in this query are disallowed by permissions/i.test(errMessage(e));
}
function datasetDeniedText(msg) {
  return `${msg.replace(/\s*\(HTTP \d+\)\s*$/, "")}. Cribl Search would not let the run read the dataset: it needs GET on the dataset (or, for a Dataset view, on the view) for the app and for your role. Since 1.3.66 the app's policies include read access to Dataset views: after updating, an admin approves the new policies when Cribl asks, then start the run again. Every chunk reads the same datasets, so the other chunks were not started.`;
}
var QUERY_ERROR = /Cribl Search could not read the query|Cribl Search would not let the run read the dataset/;
function queryErrorText(msg) {
  return `Cribl Search could not read the query: ${msg} Every chunk runs the same query, so the other chunks were not started. Fix the query (Test query on New run shows the error) and start the run again.`;
}
var REFUSAL_RETRIES = 6;
function refusedUnderStrain(e, run) {
  if (!(e instanceof ApiError) || e.status !== 403)
    return false;
  if ((run.refusals?.streak ?? 0) >= REFUSAL_RETRIES)
    return false;
  return run.chunks.some((c) => c.status === "completed" || !!c.jobId || !!c.lastJobId);
}
function refusedText(msg, streak) {
  return `${msg.replace(/\s*\(HTTP \d+\)\s*$/, "")}: Cribl Search refused to start this chunk's search ${streak} times in a row, so there is no search job to open. It accepted this run's searches before, so check whether the app's or your access to the dataset changed; if not, Cribl Search was probably overloaded. Re-run the chunk when it is quieter.`;
}
function permissionFailure(run, c, now, hint) {
  failAttempt(run, c, now, hint, false);
}
var CREATE_RETRY_MS = 15 * 6e4;
function isTransient(e) {
  if (e instanceof ApiError)
    return e.status === 408 || e.status === 429 || e.status >= 500;
  return e instanceof TypeError || e instanceof Error && /fetch failed|network|ECONNRESET|ETIMEDOUT|socket hang up|aborted/i.test(e.message);
}
function waitOnTransient(run, now, e, what) {
  const cache = run.cache;
  if (!isTransient(e))
    return false;
  cache.createErrorSince ??= now;
  if (now - cache.createErrorSince > CREATE_RETRY_MS)
    return false;
  const tries = cache.createRetries = (cache.createRetries ?? 0) + 1;
  cache.createRetryAt = now + backoffMs(tries, 5e3, 12e4) + (e instanceof ApiError && e.retryAfterMs ? Math.min(e.retryAfterMs, 12e4) : 0);
  if (tries === 1)
    log(run, now, "warn", `Could not create ${what} yet (${errMessage(e)}). Trying again for up to ${CREATE_RETRY_MS / 6e4} minutes.`);
  return true;
}
function createDue(run, now) {
  return (run.cache?.createRetryAt ?? 0) <= now;
}
function createDone(run) {
  delete run.cache.createErrorSince;
  delete run.cache.createRetries;
  delete run.cache.createRetryAt;
}
function layoutText(l) {
  const parts = [];
  if (l?.format)
    parts.push(`as ${l.format === "parquet" ? "Parquet" : "JSON"}`);
  if (l?.partitions?.length)
    parts.push(`Lake Partitions ${l.partitions.join(", ")}`);
  return parts.length ? ` (${parts.join(", ")}; hourly time partitions are automatic)` : "";
}
async function createLakeDatasetLogged(run, deps, lakeId, id, create, description, datatypes) {
  const layout = create.format || create.partitions?.length ? { format: create.format, partitions: create.partitions } : void 0;
  const r = await deps.api.createLakeDataset(lakeId, id, create.retentionDays, description, create.searchVersion, layout, datatypes);
  if (r.layoutRefused) {
    log(run, deps.now(), "warn", `Cribl did not take the format or Lake Partitions for ${id}, so it was created with Cribl's defaults (still partitioned by hour). Set them in Cribl Lake if you need them. ${r.layoutRefused}`);
  }
  return r.created;
}
function noteCanceledOutside(run, now, what, jobId, reason, chunkId) {
  if (reason && /queue limit reached|search queue (is )?full|too many (concurrent|queued) searches/i.test(reason))
    return false;
  if (!["running", "paused", "waiting_to_send"].includes(run.status))
    return false;
  run.canceledOutside ??= { at: now, jobId, what, ...reason ? { reason } : {}, ...chunkId ? { chunkId } : {} };
  return true;
}

// shared/plan/deliver.ts
var MAX_DESTINATIONS = 5;
var BATCH_MAX_CHUNKS = 24;
var BATCH_MAX_EVENTS = 5e6;
var DEST_KIND_LABEL = {
  stream: "Stream",
  lake: "Lake dataset",
  search: "Lakehouse dataset"
};
function routedText(outputs, plans = []) {
  const ds4 = (o) => plans.find((p) => lakeOutputId(p.datasetId) === o)?.datasetId ?? o.slice(LAKE_OUTPUT_PREFIX.length);
  return outputs.map((o) => o.startsWith(LAKE_OUTPUT_PREFIX) ? `Lake dataset ${ds4(o)}` : o).join(", ");
}
function describeDestination(d) {
  if (d.kind === "stream") {
    const s = d.send;
    if (!s)
      return "Stream (not set)";
    if (s.group === CUSTOM_URL_GROUP)
      return `Stream URL ${s.url ?? ""}`;
    const r = s.routing;
    return `Stream group ${s.group || "default"}${r?.mode === "route" && r.outputs.length ? `, routed to ${routedText(r.outputs, r.lakeOutputs)}` : ""}`;
  }
  return `${DEST_KIND_LABEL[d.kind]} ${d.export?.datasetId ?? ""}`;
}
function newEngineDestinations(dests = []) {
  return dests.filter((d) => d.kind === "search" && d.export?.create?.newEngine && d.export.create.engineId);
}
function destinationKey(d) {
  if (d.kind === "stream")
    return d.send ? `send:${d.send.url ? `url:${d.send.url}` : `group:${d.send.group}`}` : void 0;
  return d.export ? `export:${d.export.kind}:${d.export.datasetId}` : void 0;
}
function validateDestinations(dests) {
  const out = [];
  if (!dests.length)
    return ["Add at least one destination."];
  if (dests.length > MAX_DESTINATIONS)
    out.push(`A run can deliver to at most ${MAX_DESTINATIONS} destinations.`);
  const keys = /* @__PURE__ */ new Set();
  const ids = /* @__PURE__ */ new Set();
  dests.forEach((d, i) => {
    const label3 = `Destination ${i + 1}`;
    if (!/^[a-z0-9]+$/.test(d.id) || ids.has(d.id))
      out.push(`${label3}: internal id ${d.id} is missing or repeated.`);
    ids.add(d.id);
    if (d.kind === "stream") {
      if (!d.send)
        out.push(`${label3}: choose the Worker Group or URL.`);
      else {
        const e = validateSendTarget(d.send);
        if (e)
          out.push(`${label3}: ${e}`);
      }
    } else if (d.kind === "lake" || d.kind === "search") {
      const x = d.export;
      if (!x || x.kind !== d.kind)
        out.push(`${label3}: choose the dataset.`);
      else {
        const e = validateExportTarget(x);
        if (e)
          out.push(`${label3}: ${e}`);
        if (x.datasetId.startsWith(CACHE_DATASET_PREFIX))
          out.push(`${label3}: that is a temporary cache dataset. Choose a dataset you keep.`);
        if (x.create?.suffix)
          out.push(`${label3}: destinations do not add the date suffix.`);
      }
    } else
      out.push(`${label3}: unknown type.`);
    const eng = d.export?.create?.newEngine ? d.export.create.engineId : void 0;
    if (eng && dests.some((o, j) => j < i && o.export?.create?.newEngine && o.export.create.engineId === eng))
      out.push(`${label3}: engine ${eng} is already created by another destination. Pick it as an existing engine there, or use one new engine.`);
    const k = destinationKey(d);
    if (k && keys.has(k))
      out.push(`${label3}: ${describeDestination(d)} is listed twice.`);
    if (k)
      keys.add(k);
  });
  return out;
}
function planBatchGroups(leaves) {
  const cached = leaves.filter((c) => c.cacheTag).sort((a, b) => a.earliest - b.earliest);
  const groups = [];
  let cur;
  for (const c of cached) {
    const n4 = c.eventCount ?? 0;
    if (!cur || cur.tags.length >= BATCH_MAX_CHUNKS || cur.events > 0 && cur.events + n4 > BATCH_MAX_EVENTS) {
      cur = { tags: [], earliest: c.earliest, latest: c.latest, events: 0 };
      groups.push(cur);
    }
    cur.tags.push(c.cacheTag);
    cur.earliest = Math.min(cur.earliest, c.earliest);
    cur.latest = Math.max(cur.latest, c.latest);
    cur.events += n4;
  }
  return groups;
}
function planDeliveries(leaves, dests) {
  const out = [];
  planBatchGroups(leaves).forEach((g, i) => {
    for (const d of dests)
      out.push({ dest: d.id, n: i + 1, tags: g.tags, earliest: g.earliest, latest: g.latest, status: "pending", tries: 0 });
  });
  return out;
}
function deliveryTag(runId, b, attempt) {
  return `${runId}-${b.dest}-b${b.n}-${attempt}`;
}
function deliveryQuery(cacheDataset, runId, b, d, maxResults, tryTag) {
  const read = `${resultsLimitPrefix(maxResults)}cribl dataset=${kqlString(cacheDataset)}${cacheTagFilter(b.tags)} | project-away sc_run, sc_try`;
  if (d.kind === "stream") {
    if (!d.send)
      throw new Error("Stream destination without a target.");
    const send = { ...d.send, tee: false };
    return `${read}${markerStage(send, runId, d.id)} | ${sendClause(send)}`;
  }
  if (!d.export)
    throw new Error("Dataset destination without a dataset.");
  const tag = d.export.tag ? ` | extend sc_run=${kqlString(runId)}, sc_try=${kqlString(tryTag ?? deliveryTag(runId, b, b.tries))}` : "";
  return `${read}${tag} | ${exportClause({ ...d.export, tee: false })}`;
}
function deliveryProgress(dests, batches = []) {
  return dests.map((dest) => {
    const mine = batches.filter((b) => b.dest === dest.id);
    return {
      dest,
      total: mine.length,
      completed: mine.filter((b) => b.status === "completed").length,
      failed: mine.filter((b) => b.status === "failed").length,
      running: mine.filter((b) => b.status === "running").length,
      events: mine.reduce((n4, b) => n4 + (b.events ?? 0), 0),
      dropped: mine.reduce((n4, b) => n4 + (b.dropped ?? 0), 0),
      partial: mine.reduce((n4, b) => n4 + (b.oldTags?.length ?? 0), 0),
      partialTags: mine.flatMap((b) => b.oldTags ?? []),
      errors: [...new Set(mine.map((b) => b.error).filter((e) => !!e))]
    };
  });
}

// shared/plan/stagger.ts
var MAX_STAGGER_MINUTES = 24 * 60;
function applyStart(run, start, now) {
  if (!start)
    return run;
  const at2 = start.at ?? (start.delayMinutes ? now + Math.min(start.delayMinutes, MAX_STAGGER_MINUTES) * 6e4 : void 0);
  const out = { ...run };
  if (at2 && at2 > now)
    out.startAt = at2;
  if (start.afterRunId)
    out.after = start.afterRunId;
  return out;
}
function jitterOffsetMs(seed, jitterMinutes) {
  if (!jitterMinutes || jitterMinutes <= 0)
    return 0;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const span = Math.min(jitterMinutes, MAX_STAGGER_MINUTES) * 6e4;
  return Math.floor(h / 4294967296 * span / 1e3) * 1e3;
}
function waitingToStart(run, now) {
  return !!run.startAt && run.startAt > now && !run.chunks.some((c) => c.attempts > 0 || (c.tries ?? 0) > 0);
}

// shared/run/arrival.ts
var LAKE_ARRIVAL_MIN_SECONDS = 300;
var LAKE_ARRIVAL_MAX_SECONDS = 3600;
var ARRIVAL_RECOUNT_MS = 6e4;
var ARRIVAL_SETTLE_MS = 10 * 6e4;
var ARRIVAL_TRIES = 3;
function stagedLakeOutputs(config) {
  return [...new Set(routedTargets(config).flatMap((t) => t.send.routing ? lakeDestinationsOf(t.send.routing) : []))];
}
function arrivalApplies(config) {
  return config.lakeArrivalCheck !== false && stagedLakeOutputs(config).length > 0;
}
function arrivalWaitSeconds(config) {
  const asked = config.lakeArrivalWaitSeconds;
  const s = Number.isFinite(asked) ? Math.round(asked) : LAKE_ARRIVAL_MIN_SECONDS;
  return Math.min(LAKE_ARRIVAL_MAX_SECONDS, Math.max(LAKE_ARRIVAL_MIN_SECONDS, s));
}
function waitText(seconds) {
  if (seconds >= 3600 && seconds % 3600 === 0)
    return seconds === 3600 ? "1 hour" : `${seconds / 3600} hours`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (!m)
    return `${s} seconds`;
  return s ? `${m} min ${s} s` : `${m} ${m === 1 ? "minute" : "minutes"}`;
}
function lastSentAt(run) {
  if (run.config.delivery === "direct") {
    const at2 = leafChunks(run.chunks).map((c) => c.completedAt ?? 0);
    return at2.length ? Math.max(...at2) || void 0 : void 0;
  }
  const batches = (run.cache?.deliveries ?? []).map((b) => b.completedAt ?? 0);
  const last = batches.length ? Math.max(...batches) : 0;
  if (last)
    return last;
  return run.cache?.send === "completed" ? run.finishedAt : void 0;
}
function sentTo(run, key) {
  if (run.config.delivery === "direct") {
    const done = leafChunks(run.chunks).filter((c) => c.status === "completed" || c.sentCount !== void 0);
    if (!done.length || done.some((c) => c.sentCount === void 0))
      return void 0;
    return done.reduce((n4, c) => n4 + (c.sentCount ?? 0), 0);
  }
  const mine = (run.cache?.deliveries ?? []).filter((b) => b.dest === key && (b.status === "completed" || b.events !== void 0));
  if (mine.length)
    return mine.some((b) => b.events === void 0) ? void 0 : mine.reduce((n4, b) => n4 + (b.events ?? 0), 0);
  return run.cache?.sendEvents;
}
function arrivalTargets(run) {
  const out = [];
  for (const t of routedTargets(run.config)) {
    const r = t.send.routing;
    if (!r)
      continue;
    const created = new Map((r.lakeOutputs ?? []).map((l) => [lakeOutputId(l.datasetId), l.datasetId]));
    for (const outputId of lakeDestinationsOf(r)) {
      out.push({
        key: t.key,
        group: t.send.group || "default",
        outputId,
        ...created.has(outputId) ? { dataset: created.get(outputId) } : {},
        marker: targetMarker(t.send, run.id, t.key),
        ...r.mode === "route" && r.reuse ? { shared: true } : {},
        ...sentTo(run, t.key) !== void 0 ? { expected: sentTo(run, t.key) } : {}
      });
    }
  }
  return out;
}
function arrivalCountQuery(dataset, marker) {
  return `dataset=${kqlString(dataset)} | where ${MARKER_FIELD} == ${kqlString(marker)} | summarize n=count()`;
}
function arrivalRange(config, now) {
  return config.eventTime?.field ? [0, Math.ceil(now / 1e3)] : [config.earliest, config.latest];
}
function targetDone(t) {
  if (t.stable)
    return true;
  if (!t.dataset)
    return !!t.error;
  if (t.found !== void 0 && t.expected !== void 0 && t.found >= t.expected)
    return true;
  return !!t.error && !t.jobId && (t.tries ?? 0) >= ARRIVAL_TRIES;
}
function targetResult(t) {
  if (t.found === void 0 || t.expected === void 0)
    return "unknown";
  if (t.found < t.expected)
    return "missing";
  if (t.found > t.expected && !t.shared)
    return "extra";
  return "pass";
}
function line(t) {
  const where = t.dataset ? `${t.dataset} (${t.outputId})` : t.outputId;
  const found = t.found === void 0 ? "?" : numText(t.found);
  const sent = t.expected === void 0 ? "?" : numText(t.expected);
  switch (targetResult(t)) {
    case "pass":
      return `${where}: ${found} of ${sent} sent${t.shared ? " (a reusable Route: the count can include other runs\u2019 events)" : ""}.`;
    case "missing":
      return `${where}: ${found} of ${sent} sent, ${numText(t.expected - t.found)} not there yet.`;
    case "extra":
      return `${where}: ${found}, more than the ${sent} sent (a retried chunk can send some events twice).`;
    default:
      return `${where}: ${t.error ?? (t.expected === void 0 ? "Cribl reported no send count to compare with." : "not counted.")}`;
  }
}
function describeArrival(ac) {
  return `Counted in Lake ${waitText(ac.waitSeconds)} or more after the last send. ${ac.targets.map(line).join(" ")}`;
}
function arrivalState(ac) {
  if (!ac || ac.state === "pending" || ac.state === "running")
    return "unknown";
  const r = ac.targets.map(targetResult);
  if (r.includes("missing"))
    return "fail";
  if (ac.state === "failed" || r.includes("unknown") || r.includes("extra"))
    return "warn";
  return "pass";
}

// shared/alerts/notify.ts
function alertEvents(alert) {
  if (!alert)
    return [];
  if (alert.events)
    return ALERT_EVENT_ORDER.filter((e) => alert.events.includes(e));
  return alert.on === "always" ? ["failure", "success"] : ["failure"];
}
var ALERT_EVENT_ORDER = ["failure", "stuck", "progress", "cache_ready", "success"];
var PROGRESS_EVERY_JOBS = 25;
var PROGRESS_EVERY_MINUTES = 30;
var PROGRESS_MIN_GAP_MS = 5 * 6e4;
var PROGRESS_JOBS_RANGE = [1, 1e4];
var PROGRESS_MINUTES_RANGE = [5, 1440];
var clampInt = (v, [lo, hi], dflt2) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt2;
function progressCadence(alert) {
  return {
    jobs: clampInt(alert?.progressEveryJobs, PROGRESS_JOBS_RANGE, PROGRESS_EVERY_JOBS),
    minutes: clampInt(alert?.progressEveryMinutes, PROGRESS_MINUTES_RANGE, PROGRESS_EVERY_MINUTES)
  };
}
var FINISHED = /* @__PURE__ */ new Set(["completed", "failed", "canceled"]);
function jobsDone(chunks) {
  const leaves = chunks.filter((c) => c.status !== "split");
  return { done: leaves.filter((c) => FINISHED.has(c.status)).length, total: leaves.length, failed: leaves.filter((c) => c.status === "failed").length };
}
function progressDue(run, now) {
  if (run.status !== "running" || !alertEvents(run.config.alert).includes("progress"))
    return false;
  const { done, total } = jobsDone(run.chunks);
  const last = run.progressAlerted;
  const since = done - (last?.done ?? 0);
  if (since <= 0 || done >= total)
    return false;
  if (last && now - last.at < PROGRESS_MIN_GAP_MS)
    return false;
  const { jobs, minutes } = progressCadence(run.config.alert);
  const from = last?.at ?? run.startedAt ?? now;
  return since >= jobs || now - from >= minutes * 6e4;
}
function progressMessage(run) {
  const { done, total, failed } = jobsDone(run.chunks);
  const since = done - (run.progressAlerted?.done ?? 0);
  const fresh = run.chunks.filter((c) => c.status === "completed" && (c.completedAt ?? 0) > (run.progressAlerted?.at ?? 0));
  const events = fresh.reduce((n4, c) => n4 + (c.sentCount ?? c.eventCount ?? 0), 0);
  const span = fresh.length ? ` covering ${utcMin(Math.min(...fresh.map((c) => c.earliest)) * 1e3)} to ${utcMin(Math.max(...fresh.map((c) => c.latest)) * 1e3)} UTC` : "";
  return `"${run.config.name}": ${numText(since)} more ${since === 1 ? "job" : "jobs"} finished${span}${events ? `, ${numText(events)} events` : ""}. ${numText(done)} of ${numText(total)} done${failed ? `, ${failed} failed` : ""}.`;
}
var utcMin = (ms2) => new Date(ms2).toISOString().replace("T", " ").slice(0, 16);
function alertsOnStatus(alert, status) {
  if (!alert)
    return false;
  const ev = alertEvents(alert);
  if (status === "failed" || status === "completed_with_errors")
    return ev.includes("failure");
  if (status === "completed")
    return ev.includes("success");
  return !alert.events && alert.on === "always";
}
var ALERTS_LAKE = "default";
var ALERTS_RETENTION_DAYS = 30;
var ALERT_LEAD_MS = 6e4;
var ALERT_EARLIEST = "-1h";
var ALERT_LATEST = "now";
var ALERT_DELAY_TEXT = "within about 1 to 3 minutes";
var NOTIFY_TYPES = {
  webhook: "Webhook",
  slack: "Slack",
  pager_duty: "PagerDuty",
  sns: "Amazon SNS",
  smtp: "Email",
  bulletin_message: "System Messages"
};
var SYSTEM_MESSAGES_TARGET = "system_notifications";
var SYSTEM_EMAIL_TARGET = "system_email";
var ALERT_SUBJECT = "Chunker";
function plain(s) {
  return s.replace(/\{\{|\}\}/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, 120);
}
var STATUS_WORD = {
  progress: "progress",
  completed: "finished",
  failed: "failed",
  completed_with_errors: "finished with errors",
  canceled: "was stopped",
  test: "test alert",
  restore_ready: "restore ready",
  stuck: "on hold"
};
var DELIVERY_WORD = { direct: "Direct to Stream", lake: "Lake cache", search: "Search only" };
function deliveryWord(c) {
  if (c.delivery === "export")
    return `${c.export?.kind === "search" ? "Export to Lakehouse" : "Export to Lake"}${c.export?.datasetId ? ` (${c.export.datasetId})` : ""}`;
  return DELIVERY_WORD[c.delivery] ?? c.delivery;
}
function alertText(run, override = {}) {
  const leaves = run.chunks.filter((c) => c.status !== "split");
  const done = leaves.filter((c) => c.status === "completed").length;
  const failed = leaves.filter((c) => c.status === "failed").length;
  const status = override.status ?? run.status;
  const name = plain(run.config.name) || "Run";
  const line2 = plain(override.message ?? alertMessage({ status: run.status, config: { ...run.config, name } }, done, leaves.length, failed));
  const word = STATUS_WORD[status] ?? status.replaceAll("_", " ");
  if (status === "test") {
    return { message: `${ALERT_SUBJECT}: ${line2}`, subject: `${ALERT_SUBJECT}: test alert`, body: `${line2}
No run was involved.` };
  }
  const ac = status === "completed" && run.arrivalCheck && run.arrivalCheck.state !== "pending" && run.arrivalCheck.state !== "running" ? run.arrivalCheck : void 0;
  const lake = ac ? `Lake arrival: ${describeArrival(ac)}` : "";
  const lakeBad = ac ? arrivalState(ac) === "fail" : false;
  const held = heldText(run.alertsHeld);
  const body = [
    line2,
    ...lake ? [lake.replace(/[\r\n]+/g, " ").replace(/\{\{|\}\}/g, "")] : [],
    ...held ? [held] : [],
    `Chunks: ${done} of ${leaves.length} done${failed ? `, ${failed} failed` : ""}.`,
    `Delivery: ${deliveryWord(run.config)}.`,
    `Run id: ${run.id}.`,
    "Open Chunker, Runs, for details."
  ].join("\n");
  const lakeShort = lakeBad ? " Some events are not in Lake yet: see the run's Validation tab." : "";
  return { message: `${ALERT_SUBJECT}: ${line2}${lakeShort}`, subject: `${ALERT_SUBJECT}: "${name}" ${word}${lakeBad ? ", events missing in Lake" : ""}`, body };
}
function heldText(h) {
  const n4 = (h?.count ?? 0) - (h?.told ?? 0);
  if (!h || n4 <= 0)
    return void 0;
  return `The alert limit held back ${n4} ${n4 === 1 ? "alert" : "alerts"} since ${new Date(h.first).toISOString().slice(0, 16).replace("T", " ")} UTC.`;
}
function alertTargets(targets) {
  const isBell = (t) => t.id === SYSTEM_MESSAGES_TARGET || t.type === "bulletin_message";
  return targets.some((t) => !isBell(t)) ? targets.filter((t) => !isBell(t)) : targets;
}
function fnv(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36);
}
function notifyKey(t) {
  const base = t.id.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "target";
  const to = normalizeRecipients(t.to);
  return to ? `${base}_${fnv(to)}` : base;
}
function normalizeRecipients(to) {
  return (to ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean).join(",");
}
function alertId(runId, nowMs, key) {
  return key ? `a${fnv(runId)}${fnv(key)}${fnv(`${runId}|${key}`)}` : `a${Math.floor(nowMs).toString(36)}${fnv(runId)}`;
}
var ALERT_LIMIT_DEFAULT = { count: 20, minutes: 60 };
var ALERT_LIMIT_COUNT_RANGE = [1, 500];
var ALERT_LIMIT_MINUTES_RANGE = [5, 10080];
function alertLimit(alert) {
  return {
    count: clampInt(alert?.limit?.count, ALERT_LIMIT_COUNT_RANGE, ALERT_LIMIT_DEFAULT.count),
    minutes: clampInt(alert?.limit?.minutes, ALERT_LIMIT_MINUTES_RANGE, ALERT_LIMIT_DEFAULT.minutes),
    finishCounts: !!alert?.limit?.finishCounts
  };
}
function windowText(minutes) {
  const plural3 = (n4, w) => `${n4} ${w}${n4 === 1 ? "" : "s"}`;
  if (minutes % 1440 === 0)
    return plural3(minutes / 1440, "day");
  if (minutes % 60 === 0)
    return plural3(minutes / 60, "hour");
  return plural3(minutes, "minute");
}
function anyWindow(minutes) {
  return `any ${windowText(minutes).replace(/^1 /, "")}`;
}
function alertLimitText(l) {
  return `at most ${l.count} ${l.count === 1 ? "alert" : "alerts"} in ${anyWindow(l.minutes)}${l.finishCounts ? ", the finish alert included" : "; the finish alert always goes out"}`;
}
function validateAlertLimit(limit) {
  if (!limit)
    return [];
  const out = [];
  const [cl, ch] = ALERT_LIMIT_COUNT_RANGE;
  const [ml, mh] = ALERT_LIMIT_MINUTES_RANGE;
  if (!Number.isInteger(limit.count) || limit.count < cl || limit.count > ch)
    out.push(`The alert limit must be a whole number of alerts from ${cl} to ${ch}.`);
  if (!Number.isInteger(limit.minutes) || limit.minutes < ml || limit.minutes > mh)
    out.push(`The alert limit's time frame must be from ${ml} minutes to ${windowText(mh)}.`);
  return out;
}
function alertCap(l, key) {
  return key.startsWith("finish:") && !l.finishCounts ? Number.POSITIVE_INFINITY : l.count;
}
function alertSavedSearchId(alert) {
  return `${ALERT_SEARCH_PREFIX}${alert}`;
}
function alertNotificationId(t, alert) {
  return `${alertSavedSearchId(alert)}__${notifyKey(t)}_notify`;
}
function alertFireAt(nowMs) {
  return Math.ceil((nowMs + ALERT_LEAD_MS) / 6e4) * 6e4;
}
function onceCron(atMs) {
  const d = new Date(atMs);
  return `${d.getUTCMinutes()} ${d.getUTCHours()} ${d.getUTCDate()} ${d.getUTCMonth() + 1} *`;
}
function validateNotify(targets) {
  const out = [];
  for (const t of targets ?? []) {
    if (!t.id)
      out.push("An alert target has no id.");
    if (t.type === "smtp") {
      const to = normalizeRecipients(t.to);
      if (!to)
        out.push(`Email target "${t.id}" needs at least one recipient.`);
      else if (to.split(",").some((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)))
        out.push(`Email target "${t.id}" has an address that doesn't look right.`);
    }
  }
  return out;
}
function notifyEventQuery(run, alert, nowSec, override = {}) {
  const leaves = run.chunks.filter((c) => c.status !== "split");
  const done = leaves.filter((c) => c.status === "completed").length;
  const failed = leaves.filter((c) => c.status === "failed").length;
  const fields = [
    `_time=${Math.floor(nowSec)}`,
    `sourcetype=${kqlString("chunker:alert")}`,
    `run_id=${kqlString(run.id)}`,
    `run_name=${kqlString(run.config.name)}`,
    `status=${kqlString(override.status ?? run.status)}`,
    `delivery=${kqlString(run.config.delivery)}`,
    `chunks=${leaves.length}`,
    `chunks_completed=${done}`,
    `chunks_failed=${failed}`,
    `alert_id=${kqlString(alert)}`,
    `message=${kqlString(override.message ?? alertMessage(run, done, leaves.length, failed))}`
  ];
  return `print ${fields.join(", ")} | export to lake ${ALERTS_DATASET}`;
}
function alertMessage(run, done, total, failed) {
  const name = `"${run.config.name}"`;
  if (run.status === "completed")
    return `${name} finished: ${done} of ${total} chunks.`;
  if (run.status === "failed")
    return `${name} failed: ${done} of ${total} chunks done${failed ? `, ${failed} failed` : ""}.`;
  if (run.status === "completed_with_errors")
    return `${name} finished with errors: ${failed} of ${total} chunks failed.`;
  return `${name} ${run.status === "canceled" ? "was stopped" : run.status.replaceAll("_", " ")}: ${done} of ${total} chunks done.`;
}
function alertSavedSearchName(runName, alert) {
  const name = runName.replace(/[^a-zA-Z0-9 _-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return `Chunker alert ${name ? `${name} ` : ""}${alert}`.slice(0, 256);
}
function alertSavedSearch(alert, runName, nowMs) {
  return {
    id: alertSavedSearchId(alert),
    name: alertSavedSearchName(runName, alert),
    description: "Created by the Chunker app for one run alert. It runs once, a minute or two after the run finishes, notifies the alert's targets, and the app deletes it about 30 minutes later.",
    query: `dataset=${kqlString(ALERTS_DATASET)} | where alert_id == ${kqlString(alert)} | project message, run_id`,
    earliest: ALERT_EARLIEST,
    latest: ALERT_LATEST,
    schedule: { enabled: true, cronSchedule: onceCron(alertFireAt(nowMs)), tz: "UTC", jitterPercent: 0, keepLastN: 1, notifications: { disabled: false } }
  };
}
function alertNotification(t, alert, text2) {
  const savedQueryId = alertSavedSearchId(alert);
  const to = normalizeRecipients(t.to);
  return {
    id: alertNotificationId(t, alert),
    condition: "search",
    disabled: false,
    conf: { savedQueryId, triggerType: "resultsCount", triggerComparator: ">", triggerCount: 0, message: text2.message },
    targets: [t.id],
    // includeResults off: the text is already in the message, so no result table is attached or inlined.
    targetConfigs: [
      t.type === "smtp" ? { id: t.id, conf: { includeResults: false, emailRecipient: { to }, subject: text2.subject, body: text2.body } } : { id: t.id, conf: { includeResults: false } }
    ]
  };
}
function describeTarget(t) {
  if (t.id === SYSTEM_MESSAGES_TARGET || t.type === "bulletin_message")
    return "System Messages (the Cribl notification bell)";
  const kind = NOTIFY_TYPES[t.type ?? ""] ?? "Target";
  return `${kind} ${t.id}${t.type === "smtp" && t.to ? ` (to ${normalizeRecipients(t.to)})` : ""}`;
}

// shared/alerts/alertConfirm.ts
var CONFIRM_AFTER_MS = 2 * 6e4;
var CONFIRM_RETRY_MS = 2 * 6e4;
var CONFIRM_GIVE_UP_MS = 12 * 6e4;
var DISABLED_LOOKBACK_S = 24 * 3600;
var DISABLED_TEXT = "its notifications will not be sent";
function newConfirm(alert, fireAt, targets) {
  return { state: "pending", alert, fireAt, targets: targets.map((t) => ({ id: t.id, ...t.type ? { type: t.type } : {}, channel: alertNotificationId(t, alert) })), checkAt: fireAt + CONFIRM_AFTER_MS };
}
function confirmQuery(alert) {
  const saved = alertSavedSearchId(alert);
  return `dataset="cribl_internal_logs" ("${saved}" or "${DISABLED_TEXT}") | where (source endswith "/notifications.log" and channel startswith "${saved}__") or message contains "${DISABLED_TEXT}" | summarize n=count(), at=max(_time) by channel, message`;
}
function confirmRange(c, nowMs) {
  return [Math.floor(c.fireAt / 1e3) - DISABLED_LOOKBACK_S, Math.ceil(nowMs / 1e3) + 60];
}
function readConfirm(c, rows) {
  const byChannel = new Map(c.targets.map((t) => [t.channel, t.id]));
  const sent = [];
  const disabled = /* @__PURE__ */ new Set();
  for (const r of rows) {
    const channel = String(r.channel ?? "");
    const id = byChannel.get(channel);
    if (id) {
      const at2 = Number(r.at);
      if (!sent.some((s) => s.id === id))
        sent.push({ id, at: Number.isFinite(at2) ? Math.round(at2 * 1e3) : c.fireAt });
      continue;
    }
    const m = String(r.message ?? "").match(/target (\S+) is disabled/) ?? channel.match(/^output:(.+)$/);
    if (m && String(r.message ?? "").includes(DISABLED_TEXT) && c.targets.some((t) => t.id === m[1]))
      disabled.add(m[1]);
  }
  return { sent, disabled: [...disabled] };
}
function confirmText(c) {
  const hhmm = (ms2) => new Date(ms2).toISOString().slice(11, 16);
  const sent = c.sent ?? [];
  const missing = c.targets.filter((t) => !sent.some((s) => s.id === t.id) && !(c.disabled ?? []).includes(t.id));
  const parts = [];
  if (sent.length) {
    const email = c.targets.some((t) => sent.some((s) => s.id === t.id) && (t.type === "smtp" || t.id === "system_email"));
    parts.push(`Cribl sent the alert notification to ${sent.map((s) => `${s.id} at ${hhmm(s.at)} UTC`).join(", ")}.${email ? " Cribl doesn't report email delivery: if it doesn't arrive, check spam and the recipients, and allow the criblcloud.email domain for system_email." : ""}`);
  }
  for (const id of c.disabled ?? []) {
    parts.push(`Cribl reports that the ${id} target is turned off for this workspace, so its notifications are not sent (Send test email still says it worked). Pick another target, or ask Cribl Support to turn it on.`);
  }
  if (missing.length && c.state === "missing") {
    parts.push(`Cribl hadn't sent the alert to ${missing.map((t) => t.id).join(", ")} ${Math.round(CONFIRM_GIVE_UP_MS / 6e4)} minutes after its send time. Logs shows the alert search; check that it ran, and that the target is set up in Cribl.`);
  }
  return parts.join(" ");
}

// shared/alerts/stuck.ts
var STUCK_AFTER_MS = 10 * 6e4;
var STUCK_IDLE_MS = 60 * 6e4;
var RUNNING = /* @__PURE__ */ new Set(["running", "paused"]);
function stuckReason(run, now) {
  if (!RUNNING.has(run.status) || run.status === "paused")
    return void 0;
  const awaiting = run.streamSetup?.find((s) => s.awaiting);
  if (awaiting)
    return { key: awaiting.awaiting === "deploy" ? "deploy" : "commit", text: `On hold: Worker Group ${awaiting.group} needs someone to ${awaiting.awaiting === "deploy" ? "deploy" : "commit and deploy"} the app's Stream changes.` };
  if (run.collect?.hold)
    return { key: "collect", text: `On hold: ${run.collect.hold}` };
  if (run.sharing?.state === "paused")
    return { key: "sharing", text: `Held back for other people's searches${run.sharing.why ? `: ${run.sharing.why}` : "."}` };
  const running = run.chunks.some((c) => c.status === "running" || c.status === "launching");
  if (!running)
    return void 0;
  const last = Math.max(run.startedAt ?? run.createdAt, ...run.chunks.map((c) => c.completedAt ?? 0));
  if (now - last >= STUCK_IDLE_MS)
    return { key: "idle", text: "No chunk has finished for an hour or more while chunks run." };
  return void 0;
}
function trackStuck(prev, reason, now) {
  if (!reason)
    return void 0;
  if (prev && prev.key === reason.key)
    return { ...prev, text: reason.text };
  return { key: reason.key, since: now, text: reason.text };
}
function stuckDue(s, now) {
  if (!s || s.alertedAt)
    return false;
  return s.key === "idle" || now - s.since >= STUCK_AFTER_MS;
}

// shared/stream/trial.ts
var TRIAL_MIN_SECONDS = 60;
var TRIAL_CHECK_MS = 3e4;
var TRIAL_LAKEHOUSE_DEADLINE_MS = 5 * 6e4;
var TRIAL_LAKE_WAIT_MS = 5 * 6e4;
var TRIAL_LAKE_DEADLINE_MS = 15 * 6e4;
function trialSeconds(c) {
  if (!c?.trial)
    return void 0;
  const s = c.trial.seconds ?? 0;
  return s > 0 ? Math.max(TRIAL_MIN_SECONDS, Math.round(s)) : 0;
}
function withTrialChunk(chunks, order, seconds) {
  const first = launchOrder(chunks, order)[0];
  if (!first)
    return { chunks };
  const width = first.latest - first.earliest;
  const take = seconds > 0 ? Math.min(seconds, width) : width;
  if (chunks.length === 1 && take >= width)
    return { chunks };
  if (take >= width)
    return { chunks, trial: { chunkId: first.id, earliest: first.earliest, latest: first.latest } };
  const newest = order === "newest";
  const t = { ...first, id: `${first.id}t`, earliest: newest ? first.latest - take : first.earliest, latest: newest ? first.latest : first.earliest + take };
  const rest = { ...first, earliest: newest ? first.earliest : first.earliest + take, latest: newest ? first.latest - take : first.latest };
  const out = chunks.flatMap((c) => c.id === first.id ? newest ? [rest, t] : [t, rest] : [c]);
  return { chunks: out, trial: { chunkId: t.id, earliest: t.earliest, latest: t.latest } };
}
var q = (s) => JSON.stringify(s);
function trialQuery(c, latest) {
  const land = c.land;
  if (!land?.dataset)
    return void 0;
  if (land.kind === "lake")
    return `dataset=${q(land.dataset)} | summarize found=countif(_time < ${latest}), readTime=countif(_time >= ${latest})`;
  const ds4 = `dataset == ${q(land.dataset)}`;
  return `(dataset=${q(land.dataset)} or dataset="main") | summarize found=countif(${ds4} and _time < ${latest}), retimed=countif(${ds4} and isnotempty(_original_time)), readTime=countif(${ds4} and _time >= ${latest} and isempty(_original_time)), inMain=countif(dataset == "main" and isnotempty(_dataset_reason))`;
}
function trialSampleQuery(c, latest) {
  const land = c.land;
  if (!land?.dataset)
    return void 0;
  return `dataset=${q(land.dataset)} | where _time < ${latest} | limit 5 | project _time, ${land.kind === "lakehouse" ? "_original_time, datatype, " : ""}dataset`;
}
function readCounts(row) {
  const n4 = (k) => {
    const v = Number(row?.[k]);
    return Number.isFinite(v) ? v : 0;
  };
  return { found: n4("found"), retimed: n4("retimed"), readTime: n4("readTime"), inMain: n4("inMain") };
}
function minus(a, b) {
  if (!b)
    return a;
  const d = (k) => Math.max(0, a[k] - b[k]);
  return { found: d("found"), retimed: d("retimed"), readTime: d("readTime"), inMain: d("inMain") };
}
function trialVerdict(t, kind, dataset, settled2) {
  const sent = t.sent ?? 0;
  const c = t.counts ?? { found: 0, retimed: 0, readTime: 0, inMain: 0 };
  const num4 = (n4) => numText(n4);
  if (!sent)
    return { verdict: "none", why: "The Collector sent no events for this window, so there was nothing to check. Try a window that holds data, or check the source with Check a sample." };
  if (c.retimed)
    return { verdict: "retimed", why: `${num4(c.retimed)} of the events got the time they arrived instead of their own: they are older than ${dataset} expects. Their real time is kept in _original_time, but searches by time will miss them. Widen the dataset's expected time range before you continue.` };
  if (c.readTime)
    return { verdict: "readtime", why: `${num4(c.readTime)} of the events in ${dataset} carry the time they were read, not their own: the Collector's Event Breaker didn't read their time. Searches by time will put them in the wrong place. Pick or make a ruleset that reads the time (Event breaking, under Sources) before you continue.` };
  if (c.inMain)
    return { verdict: "main", why: `${num4(c.inMain)} events went to main instead of ${dataset}, with _dataset_reason saying why (often a dataset that doesn't exist on that engine). Search dataset="main" | where isnotempty(_dataset_reason) to see the reason.` };
  if (!c.found)
    return { verdict: "none", why: settled2 ? `The Collector sent ${num4(sent)} events but none can be found in ${dataset} yet.${kind === "lake" ? " Lake writes each file when it closes; give it a few more minutes and Check again." : " Check again in a minute; if still none, check the Destination and the dataset."}` : "Still counting." };
  const share = c.found / sent;
  if (share < 0.95)
    return { verdict: "partly", why: `${num4(c.found)} of the ${num4(sent)} events sent are in ${dataset} so far (${Math.round(share * 100)}%).${kind === "lake" ? " Lake may still be writing files." : ""} A Collector can count a few more than land; Check again, or continue if that is close enough.` };
  return { verdict: "landed", why: `${num4(c.found)} events are in ${dataset} with their own time (the Collector sent ${num4(sent)}). Continue sends the rest.` };
}
function trialText(t) {
  if (!t)
    return void 0;
  if (t.state === "sending")
    return "Sending the tried window first.";
  if (t.state === "checking")
    return "Checking where the tried window's events landed.";
  if (t.state === "paused")
    return `Paused after the tried window: ${t.why ?? t.verdict ?? "checked"}`;
  return void 0;
}

// shared/engine/trial.ts
function trialNeedsBaseline(run) {
  const land = run.config.collect?.land;
  return !!land?.dataset && !land.create && !!run.trial && !run.trial.baseline;
}
function derivedFrom(run, id, root) {
  let x = run.chunks.find((c) => c.id === id);
  for (let i = 0; x && i < 32; i++) {
    if (x.id === root)
      return true;
    const from = x.splitFrom;
    x = from ? run.chunks.find((c) => c.id === from) : void 0;
  }
  return false;
}
function trialChunks(run, root) {
  return run.chunks.filter((c) => c.status !== "split" && derivedFrom(run, c.id, root));
}
function trialAllows(run, chunkId) {
  const t = run.trial;
  if (!t || t.state === "done")
    return true;
  return t.state === "sending" && derivedFrom(run, chunkId, t.chunkId) && !trialNeedsBaseline(run);
}
async function search(t, deps, query, earliest, latest) {
  if (deps.canSpend && !deps.canSpend(3))
    return void 0;
  if (!t.jobId) {
    try {
      t.jobId = await deps.api.createJob(query, earliest, latest);
    } catch (e) {
      return { error: errMessage(e) };
    }
    return void 0;
  }
  let status;
  try {
    status = await deps.api.jobStatus(t.jobId);
  } catch (e) {
    delete t.jobId;
    return { error: errMessage(e) };
  }
  if (!isTerminalJobStatus(status))
    return void 0;
  const id = t.jobId;
  delete t.jobId;
  if (status !== "completed")
    return { error: await deps.api.jobFailureReason(id).catch(quiet("engine/trial")) ?? `The search ${status}.` };
  const { rows } = await deps.api.results(id, 20);
  return { rows };
}
function pauseForUser(run, t, now) {
  t.state = "paused";
  t.checkedAt = now;
  delete t.checkAt;
  if (run.status === "running") {
    run.status = "paused";
    run.pausedAt = now;
    run.pauseWhy = "trial";
    run.pauses = [...run.pauses ?? [], { at: now }].slice(-20);
  }
  log(run, now, t.verdict === "landed" || t.verdict === "sent" ? "info" : "warn", `Paused after the tried window: ${t.why ?? ""} Continue sends the rest.`);
}
async function stepTrial(run, deps) {
  const t = run.trial;
  const c = run.config.collect;
  if (!t || !c || t.state === "done" || t.state === "paused")
    return;
  const now = deps.now();
  const nowSec = Math.floor(now / 1e3);
  const land = c.land;
  const query = trialQuery(c, t.latest);
  if (t.state === "sending") {
    if (query && trialNeedsBaseline(run)) {
      const r = await search(t, deps, query, t.earliest, nowSec + 3600);
      if (r && "rows" in r)
        t.baseline = readCounts(r.rows[0]);
      if (r && "error" in r) {
        t.baseline = { found: 0, retimed: 0, readTime: 0, inMain: 0 };
        log(run, now, "warn", `Could not count what ${land.dataset} already holds in the tried window (${r.error}); the check counts everything there.`);
      }
      return;
    }
    const parts = trialChunks(run, t.chunkId);
    if (!parts.length || !parts.every(isChunkTerminal))
      return;
    t.sentAt = now;
    t.sent = parts.reduce((a, x) => a + (x.sentCount ?? x.eventCount ?? 0), 0);
    const bad = parts.find((x) => x.status !== "completed");
    if (bad) {
      t.verdict = "failed";
      t.why = `The tried window's Collector run ${bad.status}${parts.length > 1 ? ` (${bad.id}, one of the ${parts.length} parts it was split into)` : ""}${bad.error ? `: ${bad.error}` : ""}.`;
      return pauseForUser(run, t, now);
    }
    if (!query || !land) {
      t.verdict = "sent";
      t.why = `The Collector sent ${numText(t.sent)} events to ${c.output || "the group's Routes"}. Check them there.`;
      return pauseForUser(run, t, now);
    }
    t.state = "checking";
    t.checkFrom = now;
    t.checkAt = now + (land.kind === "lake" ? TRIAL_LAKE_WAIT_MS : 1e4);
    log(run, now, "info", `The tried window sent ${numText(t.sent)} events; ${land.kind === "lake" ? "checking Lake once it has written its files (about 5 minutes)" : "checking where they landed"}.`);
    return;
  }
  if (!query || !land)
    return;
  if (!t.settled) {
    if ((t.checkAt ?? 0) > now && !t.jobId)
      return;
    const r = await search(t, deps, query, t.earliest, nowSec + 3600);
    if (!r)
      return;
    if ("error" in r) {
      t.error = r.error;
      t.verdict = "none";
      t.why = `The check could not run: ${r.error}. Search the dataset yourself, then Continue or Stop.`;
      return pauseForUser(run, t, now);
    }
    delete t.error;
    const counts = minus(readCounts(r.rows[0]), t.baseline);
    t.prevFound = t.counts?.found;
    t.counts = counts;
    const deadline = (t.checkFrom ?? now) + (land.kind === "lake" ? TRIAL_LAKE_WAIT_MS + TRIAL_LAKE_DEADLINE_MS : TRIAL_LAKEHOUSE_DEADLINE_MS);
    const all = counts.found + counts.retimed + counts.readTime + counts.inMain >= (t.sent ?? 0);
    const stable2 = t.prevFound === counts.found && counts.found > 0;
    if (!(all || stable2) && now < deadline) {
      t.checkAt = now + TRIAL_CHECK_MS;
      return;
    }
    t.settled = true;
  }
  if (!t.sample && t.counts && t.counts.found > 0) {
    const sq = trialSampleQuery(c, t.latest);
    const r = sq ? await search(t, deps, sq, t.earliest, t.latest) : { rows: [] };
    if (!r)
      return;
    t.sample = "rows" in r ? r.rows.slice(0, 5) : [];
  }
  const v = trialVerdict(t, land.kind, land.dataset, true);
  t.verdict = v.verdict;
  t.why = v.why;
  pauseForUser(run, t, now);
}
function recheckTrial(run, now) {
  const t = run.trial;
  if (!t || t.state !== "paused" || !run.config.collect?.land)
    return false;
  t.state = "checking";
  t.checkAt = now;
  t.checkFrom = now;
  delete t.counts;
  delete t.settled;
  delete t.prevFound;
  delete t.sample;
  delete t.jobId;
  return true;
}

// shared/sources/schema.ts
var REF = String.raw`(?:\[\s*"(?:[^"\\]|\\.)*"\s*\]|[A-Za-z_][A-Za-z0-9_.]*)`;
var DS_EQ = String.raw`dataset\s*==\s*("(?:[^"\\]|\\.)*")`;
var CASE_ITEM = new RegExp(String.raw`^(${REF})\s*=\s*case\(\s*((?:${DS_EQ}\s*,\s*${REF}\s*,\s*)+)dynamic\(null\)\s*\)$`, "i");
var IFF_ITEM = new RegExp(String.raw`^(${REF})\s*=\s*iff\(\s*((?:${DS_EQ}\s*(?:or\s+)?)+)\s*,\s*(${REF})\s*,\s*dynamic\(null\)\s*\)$`, "i");
var COPY_ITEM = new RegExp(String.raw`^(${REF})\s*=\s*(${REF})$`);

// shared/app/flow.ts
var DEFAULT_STALL_MINUTES = 15;
var DEFAULT_LAUNCH_GAP_SECONDS = 10;
var PROGRESS_SAMPLE_MS = 6e4;
var FLOW_MIN_WINDOW_MS = 5 * 6e4;
var FLOW_MAX_WINDOW_MS = 30 * 6e4;
var FLOW_GAIN = 0.1;
var FLOW_HOLD_MS = 15 * 6e4;
function recordProgress(c, value, out, now) {
  const prev = c.progress;
  if (!prev || value !== prev.value)
    c.progress = { at: now, value, out, changedAt: now };
  else
    c.progress = { ...prev, at: now, out };
}
var PROGRESS_FIRST_MS = 2 * 6e4;
function progressDue2(c, now) {
  if (!c.progress)
    return now - (c.startedAt ?? 0) >= PROGRESS_FIRST_MS;
  return now - c.progress.at >= PROGRESS_SAMPLE_MS;
}
function launchAllowance(gapMs, lastLaunchAt, now) {
  if (!gapMs || !lastLaunchAt)
    return Infinity;
  return Math.floor((now - lastLaunchAt) / gapMs);
}
function isStalled(c, stallMinutes, now) {
  if (!stallMinutes || stallMinutes <= 0 || !c.progress)
    return false;
  return now - c.progress.changedAt >= stallMinutes * 6e4;
}
function movedEvents(run) {
  return leafChunks(run.chunks).reduce((n4, c) => n4 + (c.status === "completed" ? c.eventCount ?? c.sentCount ?? 0 : 0), 0);
}
function flowWindowMs(run) {
  const done = leafChunks(run.chunks).filter((c) => c.status === "completed" && c.startedAt && c.completedAt);
  if (!done.length)
    return FLOW_MIN_WINDOW_MS;
  const avg = done.reduce((n4, c) => n4 + (c.completedAt - c.startedAt), 0) / done.length;
  return Math.min(FLOW_MAX_WINDOW_MS, Math.max(FLOW_MIN_WINDOW_MS, avg * 1.5));
}
var flowStartLimit = (concurrency) => Math.min(concurrency, Math.max(2, Math.ceil(concurrency / 2)));
var flowStep = (limit) => Math.max(1, Math.round(limit / 4));
function tuneFlow(run, now, pending) {
  const max2 = run.config.concurrency;
  if (!run.config.tuneConcurrency || max2 < 2) {
    delete run.flow;
    return { limit: max2 };
  }
  const moved = movedEvents(run);
  if (!run.flow) {
    run.flow = { limit: flowStartLimit(max2), since: now, movedAtStart: moved, rates: {} };
    return { limit: run.flow.limit, message: `Throughput tuning: starting at ${run.flow.limit} of up to ${max2} parallel searches at a time, adding more while events per minute keep rising.` };
  }
  const f = run.flow;
  if (f.limit > max2)
    f.limit = max2;
  const restart2 = () => {
    f.since = now;
    f.movedAtStart = moved;
  };
  if (!pending) {
    restart2();
    return { limit: f.limit };
  }
  const elapsed = now - f.since;
  const finished = leafChunks(run.chunks).filter((c) => c.status === "completed" && (c.completedAt ?? 0) > f.since).length;
  if (elapsed < flowWindowMs(run) || finished < 2 && elapsed < FLOW_MAX_WINDOW_MS)
    return { limit: f.limit };
  const L = f.limit;
  const rate = (moved - f.movedAtStart) / (elapsed / 6e4);
  f.rates[L] = rate;
  restart2();
  const fmt2 = (n4) => numText(Math.round(n4));
  if (f.holdUntil && now < f.holdUntil)
    return { limit: L };
  if (f.holdUntil) {
    delete f.holdUntil;
    if (L < max2) {
      const next = Math.min(max2, L + flowStep(L));
      delete f.rates[next];
      f.prev = L;
      f.limit = next;
      return { limit: f.limit, message: `Throughput tuning: trying ${f.limit} parallel searches at a time again.` };
    }
    return { limit: L };
  }
  const below = f.prev !== void 0 && f.prev < L ? f.prev : L - 1;
  const prev = f.rates[below];
  if (prev !== void 0 && rate < prev * (1 + FLOW_GAIN)) {
    f.limit = below;
    delete f.prev;
    f.holdUntil = now + FLOW_HOLD_MS;
    return {
      limit: f.limit,
      message: `Throughput tuning: ${L} parallel searches at a time delivered ${fmt2(rate)} events a minute, no more than ${below} (${fmt2(prev)}), so Cribl Search looks saturated (often the coordinator that every export goes through). Running ${below} at a time; trying more again in ${FLOW_HOLD_MS / 6e4} minutes.`
    };
  }
  if (L < max2) {
    const next = Math.min(max2, L + flowStep(L));
    f.prev = L;
    f.limit = next;
    return { limit: f.limit, message: `Throughput tuning: ${L} at a time delivered ${fmt2(rate)} events a minute${prev !== void 0 ? ` (${fmt2(prev)} with ${below})` : ""}; trying ${next}.` };
  }
  return { limit: L };
}

// shared/plan/searchLoad.ts
var QUEUED_AFTER_MS = 3e4;
var QUEUE_NOTICE_MS = 6e4;
var LOAD_CHECK_MS = 2 * 6e4;
var LOAD_CHECK_JOBS = 100;
var QUEUED_STATUSES = /* @__PURE__ */ new Set(["queued", "pending", "waiting"]);
function isQueuedSearch(c, now) {
  if (c.status !== "running" || !c.jobId)
    return false;
  const s = (c.jobStatus ?? "").toLowerCase();
  if (QUEUED_STATUSES.has(s))
    return true;
  return (s === "new" || s === "") && c.startedAt !== void 0 && now - c.startedAt >= QUEUED_AFTER_MS;
}
function queuedCount(run, now) {
  return run.chunks.filter((c) => isQueuedSearch(c, now)).length;
}
function otherSearches(jobs, mine) {
  let outside = 0;
  let outsideQueued = 0;
  let app = 0;
  const users = /* @__PURE__ */ new Set();
  for (const j of jobs) {
    if (!j.id || mine.has(j.id) || isTerminalJobStatus(j.status))
      continue;
    if (j.appOwned) {
      app++;
      continue;
    }
    outside++;
    if (QUEUED_STATUSES.has(j.status.toLowerCase()) || j.status === "new" && !j.started)
      outsideQueued++;
    const who = j.displayUser ?? j.user;
    if (who)
      users.add(who);
  }
  return { outside, outsideQueued, app, users: [...users].slice(0, 5) };
}
var plural2 = (n4, one, many = `${one}es`) => plural(n4, one, many);
function loadText(load, concurrency) {
  const parts = [`${plural2(load.queued, "search")} of this run ${load.queued === 1 ? "is" : "are"} waiting in the Cribl Search queue instead of running, so ${load.queued === 1 ? "it holds a slot" : "they hold slots"} of the run's ${concurrency} at a time without doing work.`];
  if (load.outside !== void 0) {
    parts.push(load.outside ? `Cribl Search is also running ${plural2(load.outside, "other search", "other searches")} from outside this app${load.users?.length ? ` (${load.users.join(", ")})` : ""}${load.outsideQueued ? `, ${numText(load.outsideQueued)} of them queued too` : ""}${load.app ? `, and ${plural2(load.app, "search", "searches")} from other runs of this app` : ""}.` : load.app ? `Other runs of this app have ${plural2(load.app, "search", "searches")} going; nothing else visible to the app is running.` : "No other unfinished searches are visible to the app, so the queue is probably this run alone: its parallel searches at a time is above what your Usage Group allows.");
  }
  parts.push("To get going again: lower Parallel searches at a time (running searches are not interrupted), pause the run until the other searches finish, or wait; the queued searches start as slots free up.");
  return parts.join(" ");
}
async function trackSearchLoad(run, now, api, canSpend) {
  const queued = queuedCount(run, now);
  const prev = run.load;
  if (!queued) {
    if (!prev)
      return void 0;
    delete run.load;
    return prev.noticedAt ? { level: "info", message: "The run's searches are no longer waiting in the Cribl Search queue." } : void 0;
  }
  const load = { ...prev ?? { since: now }, queued };
  run.load = load;
  if (now - load.since < QUEUE_NOTICE_MS)
    return void 0;
  if ((!load.checkedAt || now - load.checkedAt >= LOAD_CHECK_MS) && (!canSpend || canSpend(1))) {
    load.checkedAt = now;
    try {
      const { items } = await api.listJobs({ limit: LOAD_CHECK_JOBS });
      const mine = new Set(run.chunks.flatMap((c) => c.jobId ? [c.jobId] : []));
      Object.assign(load, otherSearches(items, mine));
    } catch (quietErr) {
      noteQuiet("searchLoad", quietErr);
    }
  }
  if (load.noticedAt)
    return void 0;
  load.noticedAt = now;
  return { level: "warn", message: loadText(load, run.config.concurrency) };
}

// shared/engine/searchCap.ts
var SEARCH_CAP_CHECK_MS = 5 * 6e4;
var SEARCH_CAP_IDLE_MS = 30 * 6e4;
var DEFAULT_MEMBER_IDS = ["chunker"];
function searchCapLimit(run) {
  const n4 = run.searchCap?.limit;
  return n4 !== void 0 && n4 >= 1 ? n4 : Infinity;
}
async function checkSearchCap(run, deps) {
  if (run.config.delivery === "collect" || run.status !== "running")
    return;
  if (!run.chunks.some((c) => c.status === "pending"))
    return;
  const now = deps.now();
  if (run.config.concurrency <= 1)
    return;
  const every = queuedCount(run, now) > 0 ? SEARCH_CAP_CHECK_MS : SEARCH_CAP_IDLE_MS;
  if (run.searchCap && now - run.searchCap.at < every)
    return;
  if (deps.canSpend && !deps.canSpend(4))
    return;
  const prev = searchCapLimit(run);
  const cap = await readCapacity(deps.api, deps.memberIds ?? DEFAULT_MEMBER_IDS, { running: false }).catch(quiet("engine/searchCap"));
  if (!cap || !(cap.now >= 1)) {
    run.searchCap = { ...run.searchCap, at: now };
    return;
  }
  run.searchCap = { at: now, limit: cap.now, setBy: cap.setBy };
  const want = run.config.concurrency;
  const was = Math.min(prev, want);
  const is = Math.min(cap.now, want);
  if (is === was)
    return;
  if (is < want)
    log(run, now, "info", `Cribl Search allows ${numText(cap.now)} ${cap.now === 1 ? "search" : "searches"} at a time now (set by ${cap.setBy}), so the run starts at most ${numText(is)} at once instead of ${numText(want)}.`);
  else
    log(run, now, "info", `Cribl Search allows ${numText(cap.now)} searches at a time now; back to ${numText(want)} at once.`);
}

// shared/plan/sharing.ts
var DEFAULT_SHARING = { mode: "ask", busyAt: 1, quietMinutes: 5, askSeconds: 30, fairShare: true };
var SHARING_CHECK_MS = 2 * 6e4;
var DECLINE_MS = 60 * 6e4;
var STALE_SEARCH_MS = 6 * 60 * 6e4;
var SHARING_JOBS = 100;
var QUEUED = /* @__PURE__ */ new Set(["queued", "pending", "waiting"]);
function countOthers(jobs, appIds, mine, now) {
  const apps = new Set(appIds.flatMap((a) => [a, a.replace(/^__dev__/, "")]));
  let outside = 0;
  let queued = 0;
  const users = /* @__PURE__ */ new Set();
  for (const j of jobs) {
    if (!j.id || mine.has(j.id) || isTerminalJobStatus(j.status))
      continue;
    if (j.appId && apps.has(j.appId))
      continue;
    if (j.created && now - j.created > STALE_SEARCH_MS)
      continue;
    outside++;
    const s = j.status.toLowerCase();
    if (QUEUED.has(s) || s === "new" && !j.started)
      queued++;
    const who = j.displayUser ?? j.user;
    if (who)
      users.add(who);
  }
  return { at: now, outside, queued, users: [...users].slice(0, 5) };
}
var RANK = { normal: 0, lowered: 1, paused: 2 };
var n = (x, one, many) => `${numText(x)} ${x === 1 ? one : many}`;
var whose = (o) => o.users.length ? ` (${o.users.join(", ")})` : "";
function wanted(o, base, s) {
  if (o.queued > 0)
    return { state: "paused", why: `${n(o.queued, "search", "searches")} from outside this app ${o.queued === 1 ? "is" : "are"} waiting in the Cribl Search queue${whose(o)}, so the run starts nothing new until ${o.queued === 1 ? "it starts" : "they start"}. Running chunks finish.` };
  if (o.outside >= Math.max(1, s.busyAt) && base > 1) {
    const limit = Math.max(1, Math.floor(base / 2));
    return { state: "lowered", limit, why: `${n(o.outside, "other search is", "other searches are")} running${whose(o)}, so the run starts ${limit} at a time instead of ${base} to leave them room.` };
  }
  return { state: "normal", why: o.outside ? "Other searches are running, but the run already starts one at a time." : "Nothing else is searching." };
}
function fairShare(cap, peers) {
  return Math.max(1, Math.floor(cap / (1 + Math.max(0, peers))));
}
function decide(prev, o, base, s, now) {
  const cur = prev ? { ...prev, others: o } : { state: "normal", since: now, others: o };
  const want = wanted(o, base, s);
  const apply = (c, level, how) => {
    const next = { state: c.state, since: now, others: o, ...c.limit !== void 0 ? { limit: c.limit } : {}, ...c.state !== "normal" ? { why: c.why } : {}, ...cur.declinedUntil ? { declinedUntil: cur.declinedUntil } : {} };
    if (cur.peers !== void 0)
      Object.assign(next, { peers: cur.peers, share: cur.share });
    return { sharing: next, log: { level, message: `${how}${c.state === "normal" ? `back to ${base} at a time.` : c.why}` } };
  };
  if (RANK[want.state] < RANK[cur.state] || want.state === cur.state && want.state === "lowered" && (want.limit ?? 0) > (cur.limit ?? 0)) {
    delete cur.ask;
    delete cur.advice;
    if (cur.relaxSince === void 0)
      return { sharing: { ...cur, relaxSince: now } };
    if (now - cur.relaxSince < s.quietMinutes * 6e4)
      return { sharing: cur };
    return apply(want, "info", want.state === "normal" ? `Search sharing: other searches have quietened for ${s.quietMinutes} minutes, so ` : "Search sharing: ");
  }
  delete cur.relaxSince;
  if (want.state === cur.state && (want.limit ?? 0) >= (cur.limit ?? 0)) {
    delete cur.ask;
    delete cur.advice;
    return { sharing: cur };
  }
  if (cur.declinedUntil && now < cur.declinedUntil) {
    delete cur.ask;
    return { sharing: { ...cur, advice: { ...want, at: cur.advice?.at ?? now } } };
  }
  if (s.mode === "auto")
    return apply(want, "info", "Search sharing: ");
  if (s.mode === "advise") {
    if (cur.advice?.state === want.state && cur.advice.limit === want.limit)
      return { sharing: cur };
    return { sharing: { ...cur, advice: { ...want, at: now } }, log: { level: "info", message: `Search sharing suggests: ${want.why} Nothing changes unless you choose it on the run page.` } };
  }
  if (cur.ask && cur.ask.state === want.state && cur.ask.limit === want.limit) {
    if (now < cur.ask.deadline)
      return { sharing: cur };
    return apply(want, "info", `Search sharing: no one said Not now within ${s.askSeconds} seconds, so `);
  }
  delete cur.advice;
  return { sharing: { ...cur, ask: { ...want, at: now, deadline: now + s.askSeconds * 1e3 } }, log: { level: "info", message: `Search sharing asks: ${want.why} It applies in ${s.askSeconds} seconds unless someone chooses Not now.` } };
}
function sharingLimit(sh) {
  if (!sh)
    return Infinity;
  const own = sh.state === "paused" ? 0 : sh.state === "lowered" ? sh.limit ?? 1 : Infinity;
  return Math.min(own, sh.share ?? Infinity);
}
function answer(sh, a, now) {
  if (!sh)
    return void 0;
  const pend = sh.ask ?? sh.advice;
  if (a === "apply") {
    if (!pend)
      return void 0;
    const next2 = { state: pend.state, since: now, ...pend.limit !== void 0 ? { limit: pend.limit } : {}, why: pend.why, ...sh.others ? { others: sh.others } : {}, ...sh.peers !== void 0 ? { peers: sh.peers, share: sh.share } : {} };
    return { sharing: next2, log: { level: "info", message: `Search sharing, applied by request: ${pend.why}` } };
  }
  const next = { ...sh, declinedUntil: now + DECLINE_MS };
  delete next.ask;
  delete next.advice;
  delete next.relaxSince;
  if (a === "full") {
    next.state = "normal";
    next.since = now;
    delete next.limit;
    delete next.why;
    return { sharing: next, log: { level: "info", message: "Search sharing: keeping full speed for an hour by request, whatever else is searching." } };
  }
  return { sharing: next, log: { level: "info", message: "Search sharing: Not now. The run keeps its speed for an hour; after that it may ask again." } };
}
function sharingText(sh) {
  if (!sh)
    return void 0;
  if (sh.state === "paused")
    return "Paused for other searches";
  if (sh.state === "lowered")
    return `Slowed for other searches (${sh.limit ?? 1} at a time)`;
  if (sh.ask)
    return "Asking to make room for other searches";
  if (sh.share !== void 0 && sh.peers)
    return `Sharing with ${sh.peers} other ${sh.peers === 1 ? "run" : "runs"} (${sh.share} at a time)`;
  return void 0;
}
function sharingSettings(s) {
  const num4 = (v, d, lo, hi) => typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
  const mode = s.sharingMode === "off" || s.sharingMode === "advise" || s.sharingMode === "ask" || s.sharingMode === "auto" ? s.sharingMode : DEFAULT_SHARING.mode;
  return {
    mode,
    busyAt: num4(s.sharingBusyAt, DEFAULT_SHARING.busyAt, 1, 100),
    quietMinutes: num4(s.sharingQuietMinutes, DEFAULT_SHARING.quietMinutes, 1, 120),
    askSeconds: num4(s.sharingAskSeconds, DEFAULT_SHARING.askSeconds, 10, 600),
    fairShare: typeof s.sharingFairShare === "boolean" ? s.sharingFairShare : DEFAULT_SHARING.fairShare
  };
}
var SharingPeers = class {
  constructor(read, appIds, now = Date.now) {
    this.searching = /* @__PURE__ */ new Map();
    this.otherSearches = () => {
      const t = this.now();
      if (!this.cached || t - this.cached.at >= SHARING_CHECK_MS)
        this.cached = { at: t, value: this.read().then((jobs) => countOthers(jobs, this.appIds, /* @__PURE__ */ new Set(), this.now()), () => void 0) };
      return this.cached.value;
    };
    this.peers = (runId) => [...this.searching].filter(([id, on]) => on && id !== runId).length;
    this.read = read;
    this.appIds = appIds;
    this.now = now;
  }
  /** The read for this tick (each backend tick has its own API client and call budget). */
  setRead(read) {
    this.read = read;
  }
  /** After a run's pass: whether it is searching; and the runs still active (others are forgotten). */
  seen(runId, searching, active) {
    this.searching.set(runId, searching);
    if (active) {
      for (const id of [...this.searching.keys()])
        if (!active.includes(id))
          this.searching.delete(id);
    }
  }
};

// shared/plan/pacing.ts
var DEFAULT_EXPORT_PAUSE_SECONDS = 10;
function waitsForEach(config) {
  return config.waitForEach ?? config.delivery === "export";
}
function pauseAfterEach(config) {
  if (!waitsForEach(config))
    return 0;
  return config.pauseSeconds ?? (config.waitForEach === void 0 ? DEFAULT_EXPORT_PAUSE_SECONDS : 0);
}

// shared/engine/chunks.ts
var STATUS_BATCH = 50;
async function batchStates(run, deps) {
  const out = /* @__PURE__ */ new Map();
  if (run.config.delivery === "collect" || typeof deps.api.jobStates !== "function")
    return out;
  const ids = run.chunks.filter((c) => c.status === "running" && c.jobId).map((c) => c.jobId);
  for (let i = 0; i < ids.length; i += STATUS_BATCH) {
    if (deps.canSpend && !deps.canSpend(1))
      break;
    try {
      for (const [k, v] of await deps.api.jobStates(ids.slice(i, i + STATUS_BATCH)))
        out.set(k, v);
    } catch (quietErr) {
      noteQuiet("engine/chunks", quietErr);
    }
  }
  return out;
}
async function pollChunks(run, deps) {
  const timeoutMs = run.config.jobTimeoutMinutes * 6e4;
  const batch = await batchStates(run, deps);
  for (const c of run.chunks) {
    const now = deps.now();
    if (c.status === "launching" && !c.jobId) {
      if ((c.launchedAt ?? 0) + LAUNCH_GRACE_MS > now)
        continue;
      if (writesAsItRuns(run.config.delivery) && !(c.splunk && c.splunk.phase !== "page")) {
        c.status = "failed";
        c.completedAt = now;
        c.error = `The engine stopped while launching this chunk, so it may or may not have run and ${run.config.delivery === "export" ? "written events to the dataset" : "sent events"}. Check the destination, then use Retry if needed.`;
        log(run, now, "error", c.error, c.id);
      } else {
        c.status = "pending";
        const tagged = run.config.delivery === "lake" || run.config.delivery === "export" && !!run.config.export?.tag;
        if (tagged && c.splunk?.phase === "page")
          delete c.splunk;
        log(run, now, "warn", "Launch was interrupted; launching again.", c.id);
      }
      continue;
    }
    if (c.status !== "running" || !c.jobId)
      continue;
    const known = batch.get(c.jobId);
    if (!(known && !isTerminalJobStatus(known.status)) && deps.canSpend && !deps.canSpend(3))
      return;
    let status;
    try {
      const st = known ?? await deps.api.jobState(c.jobId);
      status = st.status;
      if (st.provisioning) {
        if (!c.provisioning)
          log(run, now, "info", "Cribl Search is provisioning compute for this search (Provisioning instances...). The first search on a dataset after a quiet spell can take a minute or two.", c.id);
        c.provisionedMs = (c.provisionedMs ?? 0) + (c.provisioning && c.provisionCheckedAt ? now - c.provisionCheckedAt : 0);
        c.provisioning = st.provisioning;
        c.provisionCheckedAt = now;
      } else if (c.provisioning) {
        c.provisionedMs = (c.provisionedMs ?? 0) + (c.provisionCheckedAt ? now - c.provisionCheckedAt : 0);
        delete c.provisioning;
        delete c.provisionCheckedAt;
      }
      delete c.pollErrors;
    } catch (e) {
      const fail = (why) => writesAsItRuns(run.config.delivery) ? failMaybeWrote(run, c, now, why) : failAttempt(run, c, now, why, true);
      if (e instanceof ApiError && e.status === 404) {
        fail("The search job no longer exists in Cribl Search.");
      } else if ((c.pollErrors = (c.pollErrors ?? 0) + 1) >= MAX_POLL_ERRORS) {
        const jobId = c.jobId;
        const canceled = await deps.api.cancelJob(jobId);
        if (!canceled)
          rememberCancel(run, jobId, now);
        fail(`Could not check the job status: ${errMessage(e)}`);
      }
      continue;
    }
    c.jobStatus = status;
    if (known?.ranMs !== void 0)
      c.criblMs = known.ranMs;
    if (!isTerminalJobStatus(status)) {
      if (status === "running" && run.config.stallMinutes && progressDue2(c, now) && (!deps.canSpend || deps.canSpend(4))) {
        const p = await deps.api.jobProgress(c.jobId);
        if (p)
          recordProgress(c, p.value, p.out, now);
      }
      if (status === "running" && isStalled(c, run.config.stallMinutes, now)) {
        await handleStall(run, c, now, deps);
        continue;
      }
      if (c.startedAt && now - c.startedAt - Math.min(c.provisionedMs ?? 0, PROVISIONING_GRACE_MS) > timeoutMs) {
        if (!await deps.api.cancelJob(c.jobId))
          rememberCancel(run, c.jobId, now);
        if (run.config.adaptive && run.config.delivery === "search") {
          const halves = splitChunk(c, run.config.minChunkSeconds);
          if (halves) {
            c.status = "split";
            c.completedAt = now;
            c.error = `Timed out after ${run.config.jobTimeoutMinutes} minutes.`;
            run.chunks.splice(run.chunks.indexOf(c) + 1, 0, ...halves);
            log(run, now, "info", `Timed out after ${run.config.jobTimeoutMinutes} minutes. Split into ${halves[0].id} and ${halves[1].id} (adaptive chunk sizing).`, c.id);
            continue;
          }
        }
        if (run.config.delivery === "export") {
          slowDown(run, c, now);
          failMaybeWrote(run, c, now, `Timed out after ${run.config.jobTimeoutMinutes} minutes.`);
        } else
          failAttempt(run, c, now, `Timed out after ${run.config.jobTimeoutMinutes} minutes.`, !writesAsItRuns(run.config.delivery));
      }
      continue;
    }
    if (status !== "completed") {
      const failure = await deps.api.jobFailure(c.jobId);
      const reason = failure.reason ?? `The search ${status}.`;
      const hint = permissionHint(reason);
      if (hint) {
        permissionFailure(run, c, now, hint);
      } else if (isQueueFull(reason)) {
        delete c.jobId;
        if (c.splunk && c.splunk.phase !== "job") {
          c.attempts += 1;
          c.tries = (c.tries ?? 0) + 1;
        }
        throttle(run, c, now, run.chunks.filter((x) => x.status === "running" || x.status === "launching").length, reason);
      } else if (status === "canceled" && noteCanceledOutside(run, now, run.config.delivery === "collect" ? "Collector job" : "search", c.jobId, failure.reason, c.id)) {
        return;
      } else if (status === "canceled") {
        failAttempt(run, c, now, reason, false);
      } else if (run.config.delivery === "export") {
        if (isDropped(reason))
          slowDown(run, c, now);
        failMaybeWrote(run, c, now, reason);
      } else if (retrySafe(run)) {
        failAttempt(run, c, now, reason, true);
      } else {
        const m = run.config.delivery === "direct" || run.config.delivery === "collect" ? await deps.api.sendMetrics(c.jobId).catch(quiet("engine/chunks")) : void 0;
        const nothingSent = !!m && (m.sent ?? 0) === 0 && (m.dropped ?? 0) === 0;
        failAttempt(
          run,
          c,
          now,
          nothingSent ? reason : `${reason} It may already have sent some events, so it was not run again automatically. Check the destination, then use Retry if needed.`,
          nothingSent
        );
      }
      continue;
    }
    await completeChunk(run, c, deps);
  }
}
async function handleStall(run, c, now, deps) {
  const jobId = c.jobId;
  if (!await deps.api.cancelJob(jobId))
    rememberCancel(run, jobId, now);
  c.stalls = (c.stalls ?? 0) + 1;
  const mins = run.config.stallMinutes;
  const why = `Made no progress for ${mins} minutes, so its search was canceled${c.stalls > 1 ? ` (stall ${c.stalls})` : ""}.`;
  if (resumable(run.config) && c.cacheTag) {
    c.lastJobId = jobId;
    failMaybeWrote(run, c, now, why);
    return;
  }
  const safe2 = retrySafe(run) || run.config.delivery === "direct" && (c.progress?.out ?? 0) === 0;
  if (safe2 && c.stalls >= 2) {
    const halves = splitChunk(c, run.config.minChunkSeconds);
    if (halves) {
      c.lastJobId = jobId;
      c.status = "split";
      c.completedAt = now;
      c.error = why;
      run.chunks.splice(run.chunks.indexOf(c) + 1, 0, ...halves);
      log(run, now, "warn", `${why} It stalled before too, so it was split into ${halves[0].id} and ${halves[1].id}.`, c.id);
      return;
    }
  }
  failAttempt(
    run,
    c,
    now,
    safe2 ? why : `${why} It may already have ${run.config.delivery === "export" ? "written some events to the dataset" : "sent some events"}, so it was not run again automatically. Check the destination, then use Retry if needed.`,
    safe2
  );
}
async function completeChunk(run, c, deps) {
  const now = deps.now();
  const { delivery, rowLimit } = run.config;
  const paged = run.config.splunk?.mode === "paged";
  if (paged && c.splunk && c.splunk.phase !== "page") {
    await splunkControlDone(run, c, deps);
    return;
  }
  if (paged && c.splunk)
    for (const k of PAGE_FIELDS)
      delete c[k];
  if (delivery === "collect") {
    const m = await deps.api.sendMetrics(c.jobId).catch(quiet("engine/chunks"));
    if (m?.bytesIn !== void 0)
      c.bytesRead = m.bytesIn;
    if (m?.eventsIn !== void 0)
      c.eventsScanned = m.eventsIn;
    c.sentCount = m?.sent;
    c.eventCount = m?.sent;
  } else if (delivery === "direct") {
    const m = await deps.api.sendMetrics(c.jobId);
    if (m?.bytesIn !== void 0)
      c.bytesRead = m.bytesIn;
    if (m?.eventsIn !== void 0)
      c.eventsScanned = m.eventsIn;
    c.sentCount = m?.sent;
    c.droppedCount = m?.dropped;
    c.eventCount = m?.sent ?? (run.config.send?.tee ? await deps.api.resultCount(c.jobId) : void 0);
  } else if (delivery === "search") {
    c.eventCount = await deps.api.resultCount(c.jobId);
  } else if (delivery === "export") {
    if (run.config.export?.tee) {
      c.eventCount = await deps.api.resultCount(c.jobId);
      c.sentCount = c.eventCount;
    } else {
      const m = await deps.api.exportStats(c.jobId);
      c.sentCount = m?.sent;
      c.droppedCount = m?.dropped;
      c.eventCount = m?.sent;
    }
  } else if (delivery === "lake") {
    const m = await deps.api.exportStats(c.jobId).catch(quiet("engine/chunks"));
    if (m?.sent !== void 0)
      c.writtenCount = m.sent;
    else
      delete c.writtenCount;
  }
  if (c.bytesRead === void 0 && (!deps.canSpend || deps.canSpend(10))) {
    const read = await deps.api.readStats(c.jobId).catch(() => ({}));
    if (read.bytes !== void 0)
      c.bytesRead = read.bytes;
    else
      delete c.bytesRead;
    if (read.events !== void 0)
      c.eventsScanned = read.events;
    else
      delete c.eventsScanned;
  }
  if (paged && c.splunk && splunkPageDone(run, c, now))
    return;
  const shortOfSplunk = paged && c.maybeTruncated === true;
  const atLimit = !paged && rowLimit > 0 && c.eventCount !== void 0 && c.eventCount >= rowLimit;
  const bySource = sourceCapped(run.config, c.eventCount ?? c.sentCount);
  c.maybeTruncated = atLimit && rowLimitApplies(run.config) || bySource || shortOfSplunk;
  if (bySource)
    c.sourceCapped = true;
  else
    delete c.sourceCapped;
  c.countIsMinimum = atLimit && keptResultsCapCount(run.config);
  if (!c.countIsMinimum)
    delete c.countIsMinimum;
  c.completedAt = now;
  c.jobStatus = "completed";
  delete c.error;
  run.lastFinishedAt = now;
  if (c.maybeTruncated && (run.config.autoSplit && delivery === "search" || bySource && retrySafe(run)) && trySplit(run, c, now, bySource ? "source" : "rows"))
    return;
  c.status = "completed";
  if (c.droppedCount) {
    c.error = `${numText(c.droppedCount)} events were dropped by the ${delivery === "export" ? "export" : "send"} operator.`;
    log(run, now, "warn", c.error, c.id);
  }
  if (c.sourceCapped) {
    log(run, now, "warn", `Returned ${numText(c.eventCount ?? c.sentCount)} events, the data source's limit per request (${numText(run.config.sourceLimit)}), so the API probably cut it off. ${retrySafe(run) ? "It is already at the minimum chunk size." : "This delivery may already have sent those events, so it is not re-run on its own: re-run it with smaller chunks if events are missing."}`, c.id);
  } else if (c.maybeTruncated) {
    log(run, now, "warn", `Returned ${numText(c.eventCount)} events, at or above the row limit. Results may be truncated.`, c.id);
  }
  if (c.countIsMinimum) {
    log(run, now, "info", `The search job kept only the first ${numText(c.eventCount)} results (tee=true), so at least that many events were exported. The export itself wrote every event${run.config.export?.tag ? "; the exact count follows when the run finishes" : ""}.`, c.id);
  }
}
var PAGE_FIELDS = ["eventCount", "sentCount", "droppedCount", "writtenCount", "bytesRead", "eventsScanned"];
async function splunkControlDone(run, c, deps) {
  const now = deps.now();
  const st = c.splunk;
  const s = run.config.splunk;
  const tool = jobTool(s);
  const xsiam = s.api === "xsiam";
  let rows = [];
  try {
    rows = (await deps.api.results(c.jobId, 5)).rows;
  } catch (e) {
    failAttempt(run, c, now, `Could not read the ${tool} ${st.phase === "job" ? xsiam ? "query id" : "search job id" : "job status"}: ${errMessage(e)}`, true);
    return;
  }
  const next = (phase, notBefore) => {
    st.phase = phase;
    c.status = "pending";
    c.jobStatus = phase === "wait" ? `waiting for ${tool}` : "reading pages";
    delete c.jobId;
    if (notBefore)
      c.notBefore = notBefore;
    else
      delete c.notBefore;
  };
  if (st.phase === "job") {
    const sid = readSid(rows);
    if (!sid) {
      failAttempt(run, c, now, xsiam ? `XSIAM didn't return a query id. Check the XQL, the API key and its ID (${JSON.stringify(rows[0] ?? {}).slice(0, 300)}).` : `Splunk didn't return a search job id (sid). Check that ${s.dataset} creates a job (POST /services/search/jobs with output_mode=json and no data field).`, true);
      return;
    }
    Object.assign(st, { sid, offset: 0, pages: 0, total: {}, jobs: [], since: now });
    log(run, now, "info", `${tool} ${xsiam ? "XQL query" : "search job"} ${sid} started.`, c.id);
    next(s.statusDataset ? "wait" : "page");
    return;
  }
  const status = readStatus(rows);
  if (!status) {
    failAttempt(run, c, now, xsiam ? `Could not read the XSIAM query's status from ${s.statusDataset} (get_query_results should return reply.status).` : `Could not read the Splunk job's status from ${s.statusDataset}. It should return the job's entry (isDone, resultCount): GET /services/search/v2/jobs/\${sid}?output_mode=json with data field entry.`, true);
    return;
  }
  if (status.failed) {
    failAttempt(run, c, now, `${tool}: ${status.failed}`, true);
    return;
  }
  if (!status.done) {
    if (now - (st.since ?? now) > run.config.jobTimeoutMinutes * 6e4) {
      failAttempt(run, c, now, `${tool}'s ${xsiam ? "query" : "search job"} ${st.sid} didn't finish within ${run.config.jobTimeoutMinutes} minutes.`, true);
      return;
    }
    next("wait", now + SPLUNK_WAIT_MS);
    return;
  }
  if (status.resultCount !== void 0)
    st.expected = status.resultCount;
  if (xsiam && st.expected !== void 0 && st.expected > runPageSize(run.config)) {
    c.eventCount = st.expected;
    if (trySplit(run, c, now, "source"))
      return;
  }
  log(run, now, "info", `${tool} finished the ${xsiam ? "query" : "search"}${st.expected !== void 0 ? `: ${numText(st.expected)} events` : ""}; reading them ${xsiam ? "in one call" : `${numText(runPageSize(run.config))} at a time`}.`, c.id);
  next("page");
}
var SPLUNK_WAIT_MS = 1e4;
function splunkPageDone(run, c, now) {
  const st = c.splunk;
  const t = st.total ??= {};
  const page = { events: c.eventCount, sent: c.sentCount, dropped: c.droppedCount, written: c.writtenCount, bytes: c.bytesRead, scanned: c.eventsScanned };
  for (const [k, v] of Object.entries(page))
    if (v !== void 0)
      t[k] = (t[k] ?? 0) + v;
  st.pages = (st.pages ?? 0) + 1;
  st.jobs = [...st.jobs ?? [], c.jobId].slice(-50);
  const d = run.config.delivery;
  const got = d === "lake" ? page.written : d === "direct" ? page.sent === void 0 ? void 0 : page.sent + (page.dropped ?? 0) : page.events;
  const size2 = runPageSize(run.config);
  const offset = st.offset ?? 0;
  c.eventCount = t.events;
  c.sentCount = t.sent;
  c.droppedCount = t.dropped;
  c.writtenCount = t.written;
  c.bytesRead = t.bytes;
  c.eventsScanned = t.scanned;
  for (const k of PAGE_FIELDS)
    if (c[k] === void 0)
      delete c[k];
  let more;
  const tool = jobTool(run.config.splunk);
  if (run.config.splunk?.api === "xsiam")
    more = false;
  else if (st.expected !== void 0)
    more = offset + size2 < st.expected;
  else if (got === void 0) {
    failAttempt(run, c, now, `Could not tell how many events the ${tool} page had, so the next page is unknown.`, retrySafe(run));
    return true;
  } else
    more = got >= size2;
  if (more) {
    st.offset = offset + size2;
    c.status = "pending";
    c.jobStatus = "reading pages";
    delete c.jobId;
    if (st.pages % 10 === 0)
      log(run, now, "info", `Read ${st.pages} pages from ${tool} (${numText(st.offset)} events so far).`, c.id);
    return true;
  }
  const delivered = d === "lake" ? t.written : d === "direct" ? t.sent : t.events;
  if (st.expected !== void 0) {
    c.check = { ...c.check, source: st.expected };
    if (delivered !== void 0 && delivered < st.expected) {
      c.maybeTruncated = true;
      log(run, now, "warn", `${tool} found ${numText(st.expected)} events; ${numText(delivered)} came through its ${st.pages} ${st.pages === 1 ? "page" : "pages"}.`, c.id);
    }
  }
  log(run, now, "info", `Read all ${st.pages} ${st.pages === 1 ? "page" : "pages"} of ${tool} job ${st.sid}${delivered !== void 0 ? ` (${numText(delivered)} events)` : ""}.`, c.id);
  return false;
}
function trySplit(run, c, now, why = "rows") {
  const halves = splitChunk(c, run.config.minChunkSeconds);
  const what = why === "source" ? "the data source's limit per request" : "the row limit";
  if (!halves) {
    log(run, now, "warn", `Hit ${what} but is already at the minimum chunk size, so it was not split.`, c.id);
    return false;
  }
  c.status = "split";
  const idx = run.chunks.indexOf(c);
  run.chunks.splice(idx + 1, 0, ...halves);
  log(run, now, "info", `Hit ${what} (${numText(c.eventCount ?? c.sentCount)} events). Split into ${halves[0].id} and ${halves[1].id}.`, c.id);
  return true;
}
function isDropped(reason) {
  return isHeavyFailure(reason);
}
function slowDown(run, c, now) {
  if (waitsForEach(run.config) || (run.throttle?.limit ?? run.config.concurrency) <= 1)
    return;
  run.throttle = { limit: 1, at: now };
  log(run, now, "warn", "Cribl Search dropped or timed out the search, which usually means it is overloaded. Running 1 chunk at a time for now; smaller chunks or a pause after each (Pacing) help too.", c.id);
}
function isQueueFull(reason) {
  return /queue limit reached|search queue (is )?full|too many (concurrent|queued) searches/i.test(reason);
}
function throttle(run, c, now, inFlight, reason, retryAfterMs2) {
  c.attempts -= 1;
  if (c.tries)
    c.tries -= 1;
  c.status = "pending";
  c.jobStatus = "throttled";
  c.throttles = (c.throttles ?? 0) + 1;
  c.notBefore = now + Math.max(backoffMs(c.throttles), Math.min(retryAfterMs2 ?? 0, 10 * 6e4));
  delete c.pollErrors;
  const lowered = Math.max(1, Math.min(run.throttle?.limit ?? run.config.concurrency, inFlight || 1) - (inFlight > 1 ? 1 : 0));
  if (!run.throttle || lowered < run.throttle.limit) {
    run.throttle = { limit: lowered, at: now };
    log(run, now, "warn", run.config.delivery === "collect" ? `${reason ? `${reason} ` : ""}Worker Group ${run.config.collect?.group} reached its limit of Collector jobs at once; running at most ${lowered} at a time for now, and raising it again as Stream accepts them.` : `${reason ? `${reason} ` : ""}Cribl Search is throttling new searches; running at most ${lowered} at a time for now, and raising it again as searches are accepted.`, c.id);
  } else
    run.throttle.at = now;
}
function rememberCancel(run, jobId, now = Date.now()) {
  run.pendingCancels = [.../* @__PURE__ */ new Set([...run.pendingCancels ?? [], jobId])].slice(-200);
  run.pendingCancelSince = { ...run.pendingCancelSince, [jobId]: run.pendingCancelSince?.[jobId] ?? now };
}
var CANCEL_GIVE_UP_MS = 15 * 6e4;
async function retryCancels(run, deps) {
  if (!run.pendingCancels?.length)
    return;
  const now = deps.now();
  const left = [];
  const gaveUp = [];
  for (const id of run.pendingCancels) {
    if (deps.canSpend && !deps.canSpend(2)) {
      left.push(id);
      continue;
    }
    if (await deps.api.cancelJob(id))
      continue;
    const since2 = run.pendingCancelSince?.[id] ?? now;
    if (now - since2 >= CANCEL_GIVE_UP_MS)
      gaveUp.push(id);
    else
      left.push(id);
  }
  const since = Object.fromEntries(left.map((id) => [id, run.pendingCancelSince?.[id] ?? now]));
  if (gaveUp.length) {
    log(run, now, "warn", `Cribl Search refused to cancel ${gaveUp.length === 1 ? "search" : "searches"} ${gaveUp.join(", ")} for ${Math.round(CANCEL_GIVE_UP_MS / 6e4)} minutes, so the run no longer waits for ${gaveUp.length === 1 ? "it" : "them"}. If Jobs and logs still shows ${gaveUp.length === 1 ? "it" : "one"} running, choose Cancel there, or cancel it in Cribl Search.`);
  }
  if (left.length) {
    run.pendingCancels = left;
    run.pendingCancelSince = since;
  } else {
    delete run.pendingCancels;
    delete run.pendingCancelSince;
    if (!gaveUp.length)
      log(run, now, "info", "Canceled the searches that could not be canceled earlier.");
  }
}
async function launchChunks(run, deps) {
  const inFlight = run.chunks.filter((c) => c.status === "running" || c.status === "launching").length;
  const now0 = deps.now();
  if (run.throttle && now0 - run.throttle.at >= THROTTLE_RECOVER_MS) {
    run.throttle = { limit: run.throttle.limit + 1, at: now0 };
    if (run.throttle.limit >= run.config.concurrency) {
      delete run.throttle;
      log(run, now0, "info", run.config.delivery === "collect" ? `Stream is taking Collector jobs again; back to ${run.config.concurrency} at a time.` : `Cribl Search stopped throttling; back to ${run.config.concurrency} at a time.`);
    }
  }
  const pending = run.chunks.some((c) => c.status === "pending");
  const flow = tuneFlow(run, now0, pending);
  if (flow.message)
    log(run, now0, "info", flow.message);
  let limit = Math.min(run.config.concurrency, run.throttle?.limit ?? Infinity, flow.limit, run.stream?.limit ?? Infinity, run.config.delivery === "collect" ? Infinity : searchCapLimit(run));
  const shared = sharingLimit(run.sharing);
  if (shared <= 0)
    return;
  limit = Math.min(limit, shared);
  if (waitsForEach(run.config)) {
    if (inFlight || run.chunks.some((c) => c.resume?.jobId))
      return;
    if (!run.startNow && (run.lastFinishedAt ?? 0) + pauseAfterEach(run.config) * 1e3 > now0)
      return;
    limit = 1;
  }
  let slots = Math.max(0, limit - inFlight);
  if (!slots)
    return;
  const gapMs = (run.config.launchGapSeconds ?? 0) * 1e3;
  if (!run.startNow)
    slots = Math.min(slots, launchAllowance(gapMs, run.lastLaunchAt, now0));
  if (!slots)
    return;
  const batch = [];
  let calls = 0;
  for (const c of launchOrder(run.chunks, run.config.order)) {
    if (batch.length >= slots)
      break;
    if (c.status !== "pending" || !run.startNow && (c.notBefore ?? 0) > now0 || c.resume)
      continue;
    if (!trialAllows(run, c.id))
      continue;
    if (deps.canSpend && !deps.canSpend(calls + (batch.length ? 1 : 4)))
      break;
    calls += batch.length ? 1 : 4;
    batch.push(c);
  }
  if (!batch.length)
    return;
  delete run.startNow;
  const paged = run.config.splunk?.mode === "paged";
  const continuing = /* @__PURE__ */ new Set();
  for (const c of batch) {
    if (paged && c.splunk && !c.splunk.retry)
      continuing.add(c);
    else {
      c.attempts += 1;
      c.tries = Math.max((c.tries ?? 0) + 1, c.attempts);
      if (run.config.delivery === "lake" || run.config.delivery === "export" && run.config.export?.tag)
        c.cacheTag = newCacheTag(run.id, c.id, c.tries);
      if (paged) {
        if (c.splunk)
          delete c.splunk.retry;
        else
          c.splunk = { phase: "job" };
      }
    }
    c.status = "launching";
    c.launchedAt = now0;
    delete c.jobId;
    delete c.error;
  }
  const unpick = (c, notBefore) => {
    if (c.status !== "launching" || c.jobId)
      return;
    if (!continuing.has(c)) {
      c.attempts -= 1;
      if (c.tries)
        c.tries -= 1;
      delete c.cacheTag;
      if (c.splunk?.phase === "job")
        delete c.splunk;
    }
    c.status = "pending";
    delete c.launchedAt;
    if (notBefore)
      c.notBefore = notBefore;
  };
  if (deps.checkpoint) {
    try {
      await deps.checkpoint(run);
    } catch (e) {
      for (const c of batch)
        unpick(c, now0 + 15e3);
      log(run, now0, "warn", `Could not save the launch before starting it (${errMessage(e)}); trying again shortly.`, batch[0].id);
      return;
    }
  }
  const giveBack = (from) => {
    for (const r of batch.slice(from))
      unpick(r);
  };
  for (const [i, c] of batch.entries()) {
    const now = deps.now();
    try {
      const query = chunkQuery(run.config, run.id, c.cacheTag, c);
      const id = await deps.api.createJob(query, c.earliest, c.latest);
      c.jobId = id;
      c.status = "running";
      c.jobStatus = "new";
      c.startedAt = deps.now();
      delete c.criblMs;
      run.lastLaunchAt = c.startedAt;
      delete c.progress;
      delete c.notBefore;
      delete c.throttles;
      delete run.refusals;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 429 || e.status === 503 && retrySafe(run))) {
        giveBack(i + 1);
        if (continuing.has(c)) {
          c.attempts += 1;
          c.tries = (c.tries ?? 0) + 1;
        }
        throttle(run, c, now, inFlight, void 0, e.retryAfterMs);
        return;
      }
      const msg = errMessage(e);
      const hint = permissionHint(msg);
      if (refusedUnderStrain(e, run)) {
        const streak = (run.refusals?.streak ?? 0) + 1;
        run.refusals = { streak, since: run.refusals?.since ?? now };
        giveBack(i + 1);
        if (continuing.has(c)) {
          c.attempts += 1;
          c.tries = (c.tries ?? 0) + 1;
        }
        throttle(run, c, now, inFlight);
        log(run, now, "warn", `Cribl Search refused to start ${c.id}'s search (${msg.replace(/\s*The call was not allowed.*$/, "")}), though it accepted this run's searches before. This happens while Cribl Search is under strain (a search ran out of memory, or it was throttling), so the chunk waits and tries again (refusal ${streak} of ${REFUSAL_RETRIES} in a row before it counts as a permission problem).`, c.id);
        return;
      }
      if ((run.refusals?.streak ?? 0) >= REFUSAL_RETRIES && e instanceof ApiError && e.status === 403) {
        giveBack(i + 1);
        failAttempt(run, c, now, refusedText(msg, run.refusals.streak), false);
        run.refusals = { streak: REFUSAL_RETRIES - 1, since: run.refusals.since };
        return;
      }
      if (isQueryError(e) || isDatasetDenied(e)) {
        const denied = isDatasetDenied(e);
        giveBack(i + 1);
        failAttempt(run, c, now, denied ? datasetDeniedText(msg) : queryErrorText(msg), false);
        for (const o of leafChunks(run.chunks)) {
          if (o === c || o.status !== "pending")
            continue;
          o.status = "failed";
          o.error = denied ? "Not started: Cribl Search would not let the run read the dataset (see the first failed chunk)." : "Not started: the query has an error (see the first failed chunk).";
          o.completedAt = now;
        }
        return;
      } else if (hint) {
        permissionFailure(run, c, now, hint);
        if (run.engine !== deps.engine)
          return giveBack(i + 1);
      } else if (!retrySafe(run) && !(e instanceof ApiError && e.status >= 400 && e.status < 500)) {
        failAttempt(run, c, now, `${msg} The search may have started anyway, so it was not run again automatically. Check the destination and Cribl Search's job list, then use Retry if needed.`, false);
        if (e instanceof ApiError && e.status === 503)
          return giveBack(i + 1);
      } else {
        failAttempt(run, c, now, msg, true);
      }
    }
  }
}
var TERMINAL = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
var THROTTLE_RECOVER_MS = 2 * 6e4;
var ADAPT_SHARE = 0.8;
function adaptChunks(run, now) {
  const leaves = leafChunks(run.chunks);
  const done = leaves.filter((c) => c.status === "completed" && c.eventCount !== void 0 && c.startedAt && c.completedAt);
  if (done.length < 2)
    return 0;
  const seconds = done.reduce((a, c) => a + (c.latest - c.earliest), 0);
  const peakRate = Math.max(...done.map((c) => c.eventCount / Math.max(1, c.latest - c.earliest)));
  const avgRate = done.reduce((a, c) => a + c.eventCount, 0) / Math.max(1, seconds);
  const rate = Math.max(avgRate, peakRate * 0.75);
  const msPerSec = Math.max(...done.map((c) => (c.completedAt - c.startedAt) / Math.max(1, c.latest - c.earliest)));
  const rows = rowLimitApplies(run.config) && run.config.rowLimit > 0 ? run.config.rowLimit : Infinity;
  const timeoutMs = run.config.jobTimeoutMinutes * 6e4;
  let split = 0;
  for (const c of [...leaves]) {
    if (!isUnstarted(c) || split >= 50)
      continue;
    const width = c.latest - c.earliest;
    const tooMany = rate * width > rows * ADAPT_SHARE || !!run.config.targetEvents && rate * width > run.config.targetEvents * 1.5;
    const tooSlow = msPerSec * width > timeoutMs * 0.5;
    if (!tooMany && !tooSlow)
      continue;
    const halves = splitChunk(c, run.config.minChunkSeconds);
    if (!halves)
      continue;
    c.status = "split";
    run.chunks.splice(run.chunks.indexOf(c) + 1, 0, ...halves);
    split++;
  }
  if (split)
    log(run, now, "info", `Adaptive chunk sizing: halved ${split} unstarted ${split === 1 ? "chunk" : "chunks"}, because finished chunks show ${run.config.chunkLabel} chunks come close to the row limit or the chunk timeout${run.config.targetEvents ? `, or hold well over the ${numText(run.config.targetEvents)} events per chunk you chose` : ""}.`);
  return split;
}

// shared/engine/countJobs.ts
var COUNT_POLL_GIVE_UP_MS = 10 * 6e4;
var COUNT_JOB_MAX_MS = 30 * 6e4;
async function dropCountJob(run, deps, k, why) {
  const id = k.jobId;
  delete k.jobId;
  delete k.jobSeenAt;
  delete k.errorSince;
  k.error = why;
  if (id && !await deps.api.cancelJob(id).catch(() => false))
    rememberCancel(run, id, deps.now());
}
async function countJobStatus(run, deps, k) {
  const now = deps.now();
  k.jobSeenAt ??= now;
  let status;
  try {
    status = await deps.api.jobStatus(k.jobId);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      delete k.jobId;
      delete k.jobSeenAt;
      delete k.errorSince;
      k.error = "The count search no longer exists.";
      return void 0;
    }
    k.errorSince ??= now;
    if (now - k.errorSince >= COUNT_POLL_GIVE_UP_MS) {
      await dropCountJob(run, deps, k, `Could not check the count search for ${COUNT_POLL_GIVE_UP_MS / 6e4} minutes: ${errMessage(e)}`);
    }
    return void 0;
  }
  delete k.errorSince;
  if (!isTerminalJobStatus(status) && now - k.jobSeenAt >= COUNT_JOB_MAX_MS) {
    await dropCountJob(run, deps, k, `The count search was still running after ${COUNT_JOB_MAX_MS / 6e4} minutes, so it was canceled.`);
    return void 0;
  }
  if (isTerminalJobStatus(status))
    delete k.jobSeenAt;
  return status;
}

// shared/engine/arrival.ts
var ARRIVAL_JOB_GRACE_MS = 5 * 6e4;
var CHECKED = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "canceled", "failed"]);
var utc = (ms2) => new Date(ms2).toISOString().replace("T", " ").slice(0, 19);
function scheduleArrival(run, now) {
  if (run.arrivalCheck || !CHECKED.has(run.status) || !arrivalApplies(run.config))
    return;
  const sentAt = lastSentAt(run);
  if (!sentAt)
    return;
  const targets = arrivalTargets(run);
  if (!targets.length || targets.every((t) => t.expected === 0))
    return;
  const waitSeconds = arrivalWaitSeconds(run.config);
  const dueAt = sentAt + waitSeconds * 1e3;
  run.arrivalCheck = { state: "pending", dueAt, waitSeconds, sentAt, targets };
  log(run, now, "info", `Checking that the events arrived in Lake at ${utc(dueAt)} UTC, ${waitText(waitSeconds)} after the last send: Stream stages events for ${[...new Set(targets.map((t) => t.outputId))].join(", ")} and writes each file to Lake only when it closes. Until then the run is not fully verified, and its Stream cleanup waits${run.status === "completed" && alertEvents(run.config.alert).includes("success") && !run.alerted ? ", and so does the success alert, which then says whether the events landed" : ""}.`);
}
function arrivalDue(run, now) {
  const ac = run.arrivalCheck;
  if (!ac)
    return false;
  if (ac.state === "pending")
    return ac.dueAt <= now;
  return ac.state === "running" && (ac.nextAt ?? 0) <= now;
}
function arrivalHolding(run) {
  const s = run.arrivalCheck?.state;
  return s === "pending" || s === "running";
}
async function prepare(run, deps, now) {
  const ac = run.arrivalCheck;
  for (const group of [...new Set(ac.targets.map((t) => t.group))]) {
    if (deps.canSpend && !deps.canSpend(1))
      return false;
    let outputs;
    try {
      outputs = await deps.api.streamOutputs(group);
    } catch (e) {
      for (const t of ac.targets.filter((x) => x.group === group && !x.dataset))
        t.error = `Couldn't read the Destination ${t.outputId} in Worker Group ${group}: ${errMessage(e)}`;
      continue;
    }
    for (const t of ac.targets.filter((x) => x.group === group)) {
      const o = outputs.find((x) => x.id === t.outputId);
      if (!o) {
        if (!t.dataset)
          t.error = `The Destination ${t.outputId} is no longer in Worker Group ${group}, so its dataset is unknown.`;
        continue;
      }
      if (!t.dataset && typeof o.destPath === "string" && o.destPath)
        t.dataset = o.destPath;
      if (!t.dataset)
        t.error = `The Destination ${t.outputId} writes to a dataset chosen per event, so the app can't count it. Search the Lake dataset yourself.`;
      const open = Number(o.maxFileOpenTimeSec);
      if (Number.isFinite(open) && open > ac.waitSeconds) {
        const longer = Math.min(LAKE_ARRIVAL_MAX_SECONDS, Math.round(open));
        if (longer > ac.waitSeconds) {
          ac.waitSeconds = longer;
          ac.dueAt = ac.sentAt + longer * 1e3;
          log(run, now, "info", `The Destination ${t.outputId} keeps files open up to ${waitText(Math.round(open))} (Max file open time), so the Lake check waits ${waitText(longer)} after the last send, until ${utc(ac.dueAt)} UTC.`);
        }
      }
    }
  }
  return true;
}
async function runArrival(run, deps) {
  const ac = run.arrivalCheck;
  const now = deps.now();
  if (ac.state === "pending") {
    if (!await prepare(run, deps, now))
      return;
    if (ac.dueAt > now)
      return;
    ac.state = "running";
    ac.startedAt = now;
    ac.giveUpAt = now + ARRIVAL_SETTLE_MS;
    const fresh = new Map(arrivalTargets(run).map((t) => [`${t.key}|${t.outputId}`, t.expected]));
    for (const t of ac.targets)
      t.expected ??= fresh.get(`${t.key}|${t.outputId}`);
  }
  for (const t of ac.targets) {
    if (!t.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(3))
      return;
    const status = await countJobStatus(run, deps, t);
    if (!status || !isTerminalJobStatus(status))
      continue;
    const jobId = t.jobId;
    delete t.jobId;
    if (status !== "completed") {
      const reason = await deps.api.jobFailureReason(jobId).catch(quiet("engine/arrival")) ?? `The count search ${status}.`;
      if (isQueueFull(reason))
        t.tries = Math.max(0, (t.tries ?? 1) - 1);
      t.error = reason;
      continue;
    }
    try {
      const n4 = Number((await deps.api.results(jobId, 10)).rows[0]?.n ?? 0);
      if (Number.isFinite(n4)) {
        t.found = n4;
        t.tries = 0;
        delete t.error;
      } else
        t.error = "The count search returned no number.";
    } catch (e) {
      t.error = `Could not read the count: ${errMessage(e)}`;
    }
  }
  const late = now >= (ac.giveUpAt ?? Infinity);
  if (now >= (ac.giveUpAt ?? Infinity) + ARRIVAL_JOB_GRACE_MS) {
    for (const t of ac.targets)
      if (t.jobId)
        await dropCountJob(run, deps, t, "The count search was still running when the check stopped waiting, so it was canceled.");
  }
  if (late) {
    for (const t of ac.targets)
      if (!t.jobId && !targetDone(t))
        t.stable = true;
  }
  if ((ac.nextAt ?? 0) <= now && !late) {
    const [earliest, latest] = arrivalRange(run.config, now);
    let launched = false;
    for (const t of ac.targets) {
      if (t.jobId || targetDone(t) || !t.dataset)
        continue;
      if (deps.canSpend && !deps.canSpend(4))
        return;
      t.tries = (t.tries ?? 0) + 1;
      try {
        t.jobId = await deps.api.createJob(arrivalCountQuery(t.dataset, t.marker), earliest, latest);
        launched = true;
      } catch (e) {
        t.error = errMessage(e);
        if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
          t.tries -= 1;
          return;
        }
        if ((t.tries ?? 0) >= ARRIVAL_TRIES)
          t.stable = true;
      }
    }
    if (launched)
      ac.nextAt = now + ARRIVAL_RECOUNT_MS;
  }
  if (ac.targets.some((t) => t.jobId || !targetDone(t)))
    return;
  ac.finishedAt = deps.now();
  delete ac.nextAt;
  const counted = ac.targets.filter((t) => t.found !== void 0);
  ac.state = counted.length ? "completed" : "failed";
  const missing = ac.targets.some((t) => t.found !== void 0 && t.expected !== void 0 && t.found < t.expected);
  log(run, ac.finishedAt, missing || !counted.length ? "warn" : "info", `Lake arrival: ${describeArrival(ac)}${missing ? " Events still missing after the wait can arrive later (search the dataset again), or were dropped by a Pipeline or the Destination: check its Status in Stream." : ""}`);
}

// shared/engine/alerts.ts
function shouldAlert(run) {
  return alertsOnStatus(run.config.alert, run.status);
}
function finishAlertDue(run) {
  if (!run.config.alert || run.alerted)
    return false;
  return !(run.status === "completed" && arrivalHolding(run) && shouldAlert(run));
}
async function raiseProgressAlert(run, deps) {
  const now = deps.now();
  const message = progressMessage(run);
  const done = run.chunks.filter((c) => c.status !== "split" && (c.status === "completed" || c.status === "failed" || c.status === "canceled")).length;
  const count = (run.progressAlerted?.count ?? 0) + 1;
  const notify = run.config.alert?.notify ?? [];
  if (!notify.length) {
    run.progressAlerted = { at: now, done, count };
    log(run, now, "info", `Progress: ${message}`);
    return;
  }
  try {
    const r = await queueAlert(deps.api, run, notify, now, { status: "progress", message }, deps.markAlertSearches, { key: `progress:${count}`, claim: deps.claimAlert });
    if (r.repeat) {
      run.progressAlerted = { at: now, done, count, notified: r.ready.map((t) => t.id) };
      log(run, now, "warn", `Progress digest ${count} was already sent; not sent again.`);
      return;
    }
    run.progressAlerted = { at: now, done, count, notified: r.ready.map((t) => t.id), ...r.problems.length ? { error: r.problems.join("; ") } : {} };
    if (r.ready.length)
      log(run, now, "info", `Progress digest ${count} queued for ${r.ready.map(describeTarget).join(", ")} (${ALERT_DELAY_TEXT}): ${message}`);
    if (r.held)
      log(run, now, "info", `Progress digest ${count} held back: ${heldReason(run, r)}.`);
    else if (r.problems.length)
      log(run, now, "warn", `Could not send progress digest ${count} to ${r.problems.join("; ")}.`);
  } catch (e) {
    run.progressAlerted = { at: now, done, count, error: errMessage(e) };
    log(run, now, "warn", `Could not send progress digest ${count}: ${errMessage(e)}${notifyHint(e)}.`);
  }
}
function stuckAlertDue(run, now) {
  return alertEvents(run.config.alert).includes("stuck") && stuckDue(run.stuck, now);
}
async function raiseStuckAlert(run, deps) {
  const now = deps.now();
  const s = run.stuck;
  const mins = Math.max(1, Math.round((now - s.since) / 6e4));
  const message = `"${run.config.name}" ${s.key === "idle" ? "looks stuck" : "is on hold"}: ${s.text.replace(/^On hold: /, "")}${s.key === "idle" ? "" : ` Since ${mins} ${mins === 1 ? "minute" : "minutes"}.`}`;
  run.stuck = { ...s, alertedAt: now };
  const notify = run.config.alert?.notify ?? [];
  if (!notify.length) {
    log(run, now, "warn", message);
    return;
  }
  try {
    const r = await queueAlert(deps.api, run, notify, now, { status: "stuck", message }, deps.markAlertSearches, { key: `stuck:${s.key}:${s.since}`, claim: deps.claimAlert });
    if (r.repeat)
      return;
    if (r.ready.length)
      log(run, now, "info", `On-hold alert queued for ${r.ready.map(describeTarget).join(", ")} (${ALERT_DELAY_TEXT}): ${message}`);
    if (r.held)
      log(run, now, "info", `On-hold alert held back: ${heldReason(run, r)}.`);
    else if (r.problems.length)
      log(run, now, "warn", `Could not send the on-hold alert to ${r.problems.join("; ")}.`);
  } catch (e) {
    log(run, now, "warn", `Could not send the on-hold alert: ${errMessage(e)}${notifyHint(e)}.`);
  }
}
function cacheAlertDue(run) {
  return !!run.config.lake && !run.cacheAlerted && run.cache?.verify === "completed" && alertEvents(run.config.alert).includes("cache_ready");
}
async function raiseCacheAlert(run, deps) {
  const now = deps.now();
  const events = run.cache?.verifyCount ?? 0;
  const auto = !!run.config.lake?.autoSend;
  const message = `"${run.config.name}": cache ready, ${numText(events)} events. ${run.cache?.sendRequested || auto ? "Delivering now." : "Choose Deliver in Chunker."}`;
  const notify = run.config.alert?.notify ?? [];
  if (!notify.length) {
    run.cacheAlerted = { at: now };
    log(run, now, "info", "Alert: the Lake cache is complete. Shown on the Runs page.");
    return;
  }
  try {
    const r = await queueAlert(deps.api, run, notify, now, { status: "cache_ready", message }, deps.markAlertSearches, { key: "cache_ready", claim: deps.claimAlert });
    run.cacheAlerted = { at: now, notified: r.ready.map((t) => t.id), ...r.problems.length ? { error: r.problems.join("; ") } : {} };
    if (r.ready.length)
      log(run, now, "info", `Cache-complete alert queued for ${r.ready.map(describeTarget).join(", ")} (${ALERT_DELAY_TEXT}).`);
    if (r.held)
      log(run, now, "info", `The cache-complete alert held back: ${heldReason(run, r)}.`);
    else if (r.problems.length)
      log(run, now, "warn", `Could not send the cache-complete alert to ${r.problems.join("; ")}.`);
  } catch (e) {
    run.cacheAlerted = { at: now, error: errMessage(e) };
    log(run, now, "warn", `Could not send the cache-complete alert: ${errMessage(e)}${notifyHint(e)}.`);
  }
}
async function raiseAlert(run, deps) {
  const now = deps.now();
  if (!shouldAlert(run)) {
    run.alerted = { at: now };
    return;
  }
  const notify = run.config.alert.notify ?? [];
  const target2 = run.config.alert.send;
  if (!target2 && !notify.length) {
    run.alerted = { at: now };
    log(run, now, run.status === "completed" ? "info" : "warn", `Alert: the run finished ${run.status.replaceAll("_", " ")}. Shown on the Runs page.`);
    return;
  }
  if (notify.length)
    await notifyTargets(run, notify, deps, now);
  if (!target2)
    return;
  try {
    await deps.api.createJob(alertQuery(run, target2), Math.floor(now / 1e3) - 60, Math.floor(now / 1e3));
    run.alerted = { ...run.alerted, at: now, sent: true };
    log(run, now, "info", `Alert sent to ${target2.url ? "the custom URL" : `Stream group ${target2.group}`}.`);
  } catch (e) {
    run.alerted = { ...run.alerted, at: now, error: errMessage(e) };
    log(run, now, "warn", `Could not send the alert: ${errMessage(e)}. It is still shown on the Runs page.`);
  }
}
async function queueAlert(api, run, targets, nowMs, override, mark, once) {
  const alert = alertId(run.id, nowMs, once?.key);
  const savedId = alertSavedSearchId(alert);
  const fireAt = alertFireAt(nowMs);
  const fail = (why) => ({ ready: [], problems: [why], alert, savedId, fireAt });
  const lim = alertLimit(run.config.alert);
  if (once?.claim) {
    let c;
    const group = alertGroup(run.config);
    try {
      c = await once.claim(run.id, once.key, nowMs, { max: group ? lim.count : alertCap(lim, once.key), windowMs: lim.minutes * 6e4, ...group ? { group } : {} });
    } catch (e) {
      return fail(`recording the alert before sending it, so it was not sent (it could otherwise go out twice): ${errMessage(e)}`);
    }
    if (c === "seen")
      return { ready: alertTargets(targets), problems: [], alert, savedId, fireAt, repeat: true };
    if (c === "flood") {
      const h = run.alertsHeld;
      run.alertsHeld = { count: (h?.count ?? 0) + 1, first: h?.first ?? nowMs, last: nowMs };
      return { ...fail(`${floodText()}, so it was held back`), held: true, flood: true };
    }
    if (c === "cap") {
      const h = run.alertsHeld;
      run.alertsHeld = { count: (h?.count ?? 0) + 1, first: h?.first ?? nowMs, last: nowMs };
      return { ...fail(`the alert limit (${lim.count} in ${anyWindow(lim.minutes)}) was reached, so it was held back. Change the limit under Alerts`), held: true };
    }
  }
  await mark?.([savedId], nowMs).catch(quiet("engine/alerts"));
  await api.createDataset(ALERTS_LAKE, ALERTS_DATASET, ALERTS_RETENTION_DAYS, "Chunker run alerts, read by the chunker_alert_* saved searches.");
  const nowSec = Math.floor(nowMs / 1e3);
  try {
    await api.createJob(notifyEventQuery(run, alert, nowSec, override), nowSec - 60, nowSec);
  } catch (e) {
    return fail(`writing the alert event: ${errMessage(e)}`);
  }
  try {
    await api.createSavedSearch(alertSavedSearch(alert, run.config.name, nowMs));
  } catch (e) {
    return fail(`creating the alert search ${savedId}: ${errMessage(e)}${notifyHint(e)}`);
  }
  const ready2 = [];
  const problems = [];
  const text2 = alertText(run, override);
  for (const t of alertTargets(targets)) {
    try {
      await api.createSavedSearchNotification(savedId, alertNotification(t, alert, text2));
      ready2.push(t);
    } catch (e) {
      problems.push(`${describeTarget(t)}: ${errMessage(e)}${notifyHint(e)}`);
    }
  }
  if (ready2.length && run.alertsHeld)
    run.alertsHeld.told = run.alertsHeld.count;
  return { ready: ready2, problems, alert, savedId, fireAt };
}
async function notifyTargets(run, targets, deps, now) {
  let r;
  try {
    r = await queueAlert(deps.api, run, targets, now, void 0, deps.markAlertSearches, { key: `finish:${run.alertResends ?? 0}`, claim: deps.claimAlert });
  } catch (e) {
    run.alerted = { at: now, error: errMessage(e) };
    log(run, now, "warn", `Could not create the alerts dataset ${ALERTS_DATASET}: ${errMessage(e)}${notifyHint(e)}. The alert is still shown on the Runs page.`);
    return;
  }
  const { ready: ready2, problems } = r;
  if (r.repeat) {
    run.alerted = { at: now, notified: ready2.map((t) => t.id) };
    log(run, now, "warn", "The finish alert was already sent; not sent again.");
    return;
  }
  run.alerted = {
    at: now,
    notified: ready2.map((t) => t.id),
    ...problems.length ? { error: problems.join("; ") } : {},
    // A few minutes after the send time, Cribl's logs say whether it sent each notification (shared/alerts/alertConfirm.ts).
    ...ready2.length && r.alert && r.fireAt ? { confirm: newConfirm(r.alert, r.fireAt, ready2) } : {}
  };
  if (ready2.length)
    log(run, now, "info", `Alert queued for ${ready2.map(describeTarget).join(", ")}. Cribl runs the alert search ${r.savedId} at ${new Date(r.fireAt).toISOString().slice(11, 16)} UTC and notifies ${ready2.length === 1 ? "it" : "them"} then (${ALERT_DELAY_TEXT}).`);
  if (r.held)
    log(run, now, "info", `The finish alert held back: ${heldReason(run, r)}. It is still shown on the Runs page.`);
  else if (problems.length)
    log(run, now, "warn", `Could not alert ${problems.join("; ")}. The alert is still shown on the Runs page.`);
}
function heldReason(run, r) {
  if (r?.flood)
    return `${floodText()}. Nothing more goes out until the hour has passed`;
  return `the alert limit is ${alertLimitText(alertLimit(run.config.alert))}${alertGroup(run.config) ? `, shared by every run of this ${run.config.copyId ? "copy" : "schedule"}` : ""}, and it was reached. Change it under Alerts on New run, or with Send alert`;
}
function notifyHint(e) {
  return e instanceof ApiError && e.status === 403 ? " (the app needs the saved-search and notification grants in config/policies.yml, and notification targets need a license that includes them)" : "";
}
function alertConfirmDue(run, now) {
  const c = run.alerted?.confirm;
  return !!c && (c.state === "pending" || c.state === "running") && (c.state === "running" || c.checkAt <= now);
}
async function checkAlertSent(run, deps) {
  const c = run.alerted?.confirm;
  if (!c)
    return;
  const now = deps.now();
  if (deps.canSpend && !deps.canSpend(3))
    return;
  try {
    if (!c.jobId) {
      const [e, l] = confirmRange(c, now);
      c.jobId = await deps.api.createJob(confirmQuery(c.alert), e, l);
      c.state = "running";
      return;
    }
    const st = (await deps.api.jobState(c.jobId)).status;
    if (!isTerminalJobStatus(st))
      return;
    if (st !== "completed")
      throw new Error((await deps.api.jobFailure(c.jobId).catch(quiet("engine/alerts")))?.reason ?? `the log search ${st}`);
    const { rows } = await deps.api.results(c.jobId, 200);
    const found = readConfirm(c, rows);
    c.sent = found.sent;
    c.disabled = found.disabled.length ? found.disabled : void 0;
    delete c.jobId;
    const open = c.targets.filter((t) => !found.sent.some((x) => x.id === t.id) && !found.disabled.includes(t.id));
    if (open.length && now < c.fireAt + CONFIRM_GIVE_UP_MS) {
      c.state = "pending";
      c.checkAt = now + CONFIRM_RETRY_MS;
      return;
    }
    c.state = found.sent.length === c.targets.length ? "sent" : "missing";
    const text2 = confirmText(c);
    if (text2)
      log(run, now, c.state === "sent" ? "info" : "warn", text2);
  } catch (e) {
    c.state = "unknown";
    c.error = errMessage(e);
    delete c.jobId;
    log(run, now, "info", `Couldn't check Cribl's logs for the alert notification (${errMessage(e)}). Logs shows when Cribl sent it.`);
  }
}
async function checkAlertTargets(run, deps) {
  const notify = (run.config.alert?.notify ?? []).filter((t) => t.id !== SYSTEM_MESSAGES_TARGET && t.id !== SYSTEM_EMAIL_TARGET);
  const now = deps.now();
  if (!notify.length) {
    run.targetCheck = { at: now, missing: [] };
    return;
  }
  let have;
  try {
    have = await deps.api.notificationTargets();
  } catch (e) {
    run.targetCheck = { at: now, missing: [], error: errMessage(e) };
    return;
  }
  const ids = new Set(have.map((t) => t.id));
  const missing = notify.filter((t) => !ids.has(t.id)).map((t) => t.id);
  run.targetCheck = { at: now, missing };
  if (!missing.length)
    return;
  const left = (run.config.alert?.notify ?? []).filter((t) => !missing.includes(t.id));
  log(run, now, "warn", `Alert target ${missing.join(", ")} ${missing.length === 1 ? "no longer exists" : "no longer exist"} in Cribl, so this run's alerts can't reach ${missing.length === 1 ? "it" : "them"}${left.length ? `; they still go to ${left.map((t) => t.id).join(", ")}` : ""}. Pick a target that exists (Run again, or edit the schedule or template).`);
  if (!left.length && (!deps.floodGate || await deps.floodGate(now))) {
    await deps.api.postSystemMessage({
      id: `chunker_${run.id}_targets`,
      severity: "warn",
      time: now,
      title: "Chunker: alert target missing",
      text: `"${run.config.name}" can't send its alerts: ${missing.join(", ")} no longer exists in Cribl.`
    }).catch(quiet("engine/alerts"));
  }
}
async function resendAlert(run, deps) {
  const req = run.alertResend;
  if (!req)
    return;
  delete run.alertResend;
  const now = deps.now();
  const notify = run.config.alert?.notify ?? [];
  if (!notify.length)
    return;
  const n4 = (run.alertResends ?? 0) + 1;
  try {
    const r = await queueAlert(deps.api, run, notify, now, void 0, deps.markAlertSearches, { key: `finish:${n4}`, claim: deps.claimAlert });
    run.alertResends = n4;
    run.alerted = {
      ...run.alerted,
      at: now,
      notified: r.ready.map((t) => t.id),
      ...r.problems.length ? { error: r.problems.join("; ") } : { error: void 0 },
      ...r.ready.length && r.alert && r.fireAt ? { confirm: newConfirm(r.alert, r.fireAt, r.ready) } : { confirm: void 0 }
    };
    if (r.ready.length)
      log(run, now, "info", `Alert sent again${req.by ? ` for ${req.by}` : ""}: queued for ${r.ready.map(describeTarget).join(", ")}. Cribl runs the alert search ${r.savedId} at ${new Date(r.fireAt).toISOString().slice(11, 16)} UTC (${ALERT_DELAY_TEXT}).`);
    if (r.held)
      log(run, now, "info", `Sending the alert again held back: ${heldReason(run, r)}.`);
    else if (r.problems.length)
      log(run, now, "warn", `Could not send the alert again to ${r.problems.join("; ")}.`);
  } catch (e) {
    log(run, now, "warn", `Could not send the alert again: ${errMessage(e)}${notifyHint(e)}.`);
  }
}

// shared/math.ts
function median(xs) {
  if (!xs.length)
    return void 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// shared/run/stats.ts
function chunkEvents(c) {
  return c.sentCount ?? c.eventCount;
}
function runStats(run, now) {
  const leaves = leafChunks(run.chunks);
  const by = (s) => leaves.filter((c) => s.includes(c.status)).length;
  const completed = by(["completed"]);
  const running = by(["running", "launching"]);
  const pending = by(["pending"]);
  const failed = by(["failed"]);
  const canceled = by(["canceled"]);
  const total = leaves.length;
  let events = run.cache?.sendEvents ?? run.cache?.verifyCount;
  if (events === void 0) {
    for (const c of leaves) {
      const n4 = chunkEvents(c);
      if (n4 !== void 0)
        events = (events ?? 0) + n4;
    }
  }
  const start = run.startedAt ?? run.createdAt;
  const end = run.finishedAt ?? now;
  const elapsedMs = Math.max(0, end - start);
  const durations = leaves.filter((c) => c.status === "completed" && c.startedAt && c.completedAt).map((c) => c.completedAt - c.startedAt);
  const typicalChunkMs = median(durations);
  let etaMs;
  const remaining = running + pending;
  if ((run.status === "running" || run.status === "paused") && remaining > 0 && typicalChunkMs !== void 0) {
    const slots = Math.max(1, run.config.concurrency);
    const waves = Math.ceil(pending / slots);
    etaMs = Math.round(waves * typicalChunkMs + (running ? typicalChunkMs / 2 : 0));
  }
  if (etaMs === void 0 && (run.status === "running" || run.status === "paused") && run.estimate?.totalSeconds !== void 0 && total > 0) {
    etaMs = Math.round(run.estimate.totalSeconds * 1e3 * (remaining / total));
  }
  const workingMs = run.status === "paused" && run.pausedAt ? Math.max(0, run.pausedAt - start) : elapsedMs;
  const totalMs = etaMs !== void 0 ? workingMs + etaMs : run.finishedAt ? elapsedMs : run.estimate?.totalSeconds !== void 0 ? run.estimate.totalSeconds * 1e3 : void 0;
  return {
    total,
    completed,
    running,
    pending,
    failed,
    canceled,
    retried: leaves.filter((c) => chunkTries(c) > 1).length,
    truncated: leaves.filter((c) => c.maybeTruncated).length,
    fraction: total ? completed / total : 0,
    events,
    eventsPerMinute: events !== void 0 && elapsedMs > 3e4 ? Math.round(events / elapsedMs * 6e4) : void 0,
    typicalChunkMs,
    etaMs,
    totalMs,
    elapsedMs
  };
}

// shared/alerts/stageMessages.ts
var n2 = (v) => numText(v ?? 0);
function currentStage(run) {
  switch (run.status) {
    case "completed":
    case "completed_with_errors":
    case "failed":
    case "canceled":
      return run.status;
    case "waiting_to_send":
      return run.cache?.sendRequested ? "delivering" : "ready";
    case "running":
      if (run.streamSetup?.some((x) => x.awaiting && x.state === "pending"))
        return "held";
      return run.chunks.some((c) => c.attempts > 0) ? "started" : void 0;
    default:
      return void 0;
  }
}
function stageMessage(run, stage, nowMs) {
  const name = `"${run.config.name}"`;
  const leaves = leafChunks(run.chunks);
  const failed = leaves.filter((c) => c.status === "failed").length;
  const events = runStats(run, nowMs).events;
  const lake = run.config.delivery === "lake";
  const groups = [...new Set((run.streamSetup ?? []).filter((x) => x.awaiting).map((x) => x.group))].join(", ");
  const m = {
    started: ["info", "started", `${name} started: ${n2(leaves.length)} chunks of ${run.config.chunkLabel}.`],
    held: ["warn", "on hold", `${name} is waiting for you: commit and deploy ${groups || "the Worker Group"} in Stream.`],
    ready: ["warn", "ready to deliver", `${name}: cache ready, ${n2(run.cache?.verifyCount)} events. Choose Deliver in Chunker.`],
    delivering: ["info", "delivering", `${name}: delivering ${n2(run.cache?.verifyCount)} events.`],
    completed: ["info", "finished", lake ? `${name} delivered ${n2(run.cache?.verifyCount ?? events)} events.` : `${name} finished: ${n2(events)} events.`],
    completed_with_errors: ["warn", "finished with errors", `${name} finished with errors: ${n2(failed)} of ${n2(leaves.length)} chunks failed.`],
    failed: ["error", "failed", `${name} failed. Open it in Chunker to see why.`],
    canceled: ["info", "stopped", `${name} was stopped.`]
  };
  const [severity, word, text2] = m[stage];
  return { id: `chunker_${run.id}_${stage}`, severity, title: `Chunker: ${word}`, text: text2, time: nowMs };
}
function alertCovers(run, stage) {
  const a = run.config.alert;
  if (!a?.notify?.length)
    return false;
  if (stage === "ready")
    return alertEvents(a).includes("cache_ready");
  return ["completed", "completed_with_errors", "failed", "canceled"].includes(stage) && alertsOnStatus(a, stage);
}

// shared/engine/stages.ts
async function postStageMessage(run, deps) {
  if (!run.config.stageMessages)
    return;
  const stage = currentStage(run);
  if (!stage || run.stageMessages?.includes(stage))
    return;
  run.stageMessages = [...run.stageMessages ?? [], stage];
  if (alertCovers(run, stage))
    return;
  const now = deps.now();
  if (deps.floodGate && !await deps.floodGate(now).catch(quiet("engine/stages", false))) {
    if (!run.log.some((l) => l.message.startsWith("Stage System Messages held back")))
      log(run, now, "info", `Stage System Messages held back: ${floodText()}. The run carries on.`);
    return;
  }
  try {
    await deps.api.postSystemMessage(stageMessage(run, stage, now));
  } catch (e) {
    if (!run.log.some((l) => l.message.startsWith("Could not post a System Message")))
      log(run, now, "warn", `Could not post a System Message for this stage: ${errMessage(e)}.`);
  }
}

// shared/run/countCheck.ts
function sourceCountQuery(query) {
  return `${trimTrailingPipe(query)} | summarize n=count()`;
}
function chunkCountQuery(config, c) {
  if (config.splunk) {
    if (config.splunk.mode === "paged")
      throw new Error("Counting a Splunk job + pages run needs its status dataset, which reports Splunk's own count.");
    return splunkCountQuery(config.splunk);
  }
  const part = c.part && config.export?.keyField ? ` | where hash(tostring(${fieldRef(config.export.keyField)}), ${c.part.mod}) == ${c.part.rem}` : "";
  return sourceCountQuery(`${trimTrailingPipe(chunkSourceQuery(config, c))}${part}`);
}
var CHECK_TRIES = 3;
function deliveredCount(run, c) {
  const d = run.config.delivery;
  if (d === "direct")
    return { n: c.sentCount, exact: c.sentCount !== void 0, how: "sent to Stream" };
  if (d === "lake")
    return { n: c.eventCount, exact: c.eventCount !== void 0, how: "in the cache" };
  if (d === "export") {
    const tagged = !!run.config.export?.tag;
    return { n: c.eventCount, exact: c.eventCount !== void 0 && !c.countIsMinimum, how: tagged ? "in the dataset" : "reported written" };
  }
  return { n: c.eventCount, exact: c.eventCount !== void 0 && !c.maybeTruncated, how: "kept in the job" };
}
function compareCounts(run, chunks) {
  let checked = 0;
  let matched = 0;
  let missing = 0;
  let extra = 0;
  let unknown = 0;
  const mismatched = [];
  const groups = /* @__PURE__ */ new Map();
  for (const c of chunks) {
    if (c.status !== "completed")
      continue;
    const k = c.partOf ?? c.id;
    groups.set(k, [...groups.get(k) ?? [], c]);
  }
  for (const g of groups.values()) {
    let src = 0;
    let n4 = 0;
    let known = true;
    for (const c of g) {
      const got = deliveredCount(run, c);
      if (c.check?.source === void 0 || !got.exact || got.n === void 0)
        known = false;
      else {
        src += c.check.source;
        n4 += got.n;
      }
    }
    if (!known) {
      unknown += g.length;
      continue;
    }
    checked += g.length;
    if (n4 === src)
      matched += g.length;
    else {
      mismatched.push(...g.map((c) => c.id));
      if (src > n4)
        missing += src - n4;
      else
        extra += n4 - src;
    }
  }
  return { checked, matched, mismatched, missing, extra, unknown };
}
function describeCheck(cc) {
  const n4 = (x) => numText(x ?? 0);
  const bad = cc.mismatched?.length ?? 0;
  const parts = [
    bad === 0 ? `All ${n4(cc.checked)} checked ${cc.checked === 1 ? "chunk matches" : "chunks match"} the source.` : `${numText(bad)} of ${n4(cc.checked)} checked ${cc.checked === 1 ? "chunk" : "chunks"} ${bad === 1 ? "differs" : "differ"} from the source: ${n4(cc.missing)} events missing, ${n4(cc.extra)} extra.`
  ];
  if (cc.unknown)
    parts.push(`${n4(cc.unknown)} ${cc.unknown === 1 ? "chunk" : "chunks"} could not be compared exactly.`);
  if (cc.missing)
    parts.push("Missing events can also be late data that arrived after the chunk ran.");
  if (cc.extra)
    parts.push("Extra events usually mean a retried attempt was delivered twice.");
  return parts.join(" ");
}
function chunksToCount(chunks) {
  return chunks.filter((c) => c.status === "completed" && c.check?.source === void 0 && !(c.check?.error && (c.check.tries ?? 0) >= CHECK_TRIES));
}
var LATE_RECOUNT_MAX_MINUTES = 7 * 24 * 60;
function lateBaseline(run, c) {
  return c.check?.source ?? deliveredCount(run, c).n;
}
function chunksToRecount(chunks) {
  return chunks.filter((c) => c.status === "completed" && c.late?.source === void 0 && !(c.late?.error && (c.late.tries ?? 0) >= CHECK_TRIES));
}
function describeLate(lc2) {
  const grew = lc2.grew?.length ?? 0;
  if (!grew)
    return `No late data: all ${numText(lc2.checked ?? 0)} chunks still hold what the run counted.`;
  return `${numText(grew)} of ${numText(lc2.checked ?? 0)} chunks gained ${numText(lc2.lateEvents ?? 0)} events after the run counted them (data that arrived late). The run did not deliver those events.`;
}

// shared/engine/exports.ts
var ENGINE_READY_TIMEOUT_MS = 60 * 6e4;
var ENGINE_DEAD = /* @__PURE__ */ new Set(["failed", "terminated"]);
async function createExportDataset(run, deps) {
  const t = run.config.export;
  const cache = run.cache;
  const now = deps.now();
  const what = t.kind === "search" ? "Search dataset" : "Lake dataset";
  if (!createDue(run, now))
    return false;
  try {
    if (t.kind === "search") {
      const engineId = t.create.engineId;
      if (t.create.newEngine && cache.engineRequestedAt === void 0) {
        const created3 = await deps.api.createEngine(engineId, t.create.newEngine.tierSize, `Created by Chunker for run "${run.config.name}".`);
        cache.engineRequestedAt = now;
        log(run, now, "info", created3 ? `Requested lakehouse engine ${engineId} (${t.create.newEngine.tierSize}). Waiting for it to be Ready.` : `Lakehouse engine ${engineId} already exists; using it.`);
      }
      const engine = await deps.api.getEngine(engineId);
      const status = engine?.status ?? (engine ? "ready" : "missing");
      if (status !== cache.engineStatus) {
        if (cache.engineStatus !== void 0 || status !== "ready")
          log(run, now, "info", `Lakehouse engine ${engineId}: ${status}.`);
        cache.engineStatus = status;
      }
      if (!engine || ENGINE_DEAD.has(status) || engine.deleting) {
        throw new Error(!engine ? `Lakehouse engine ${engineId} was not found.` : `Lakehouse engine ${engineId} is ${engine.deleting ? "being deleted" : status}.`);
      }
      if (status !== "ready") {
        const since = cache.engineRequestedAt ?? run.startedAt ?? now;
        if (now - since > ENGINE_READY_TIMEOUT_MS) {
          throw new Error(`Lakehouse engine ${engineId} was still ${status} after ${ENGINE_READY_TIMEOUT_MS / 6e4} minutes.`);
        }
        return false;
      }
      const created2 = await deps.api.createSearchDataset(t.datasetId, engineId, t.create.retentionDays, `Created by Chunker for run "${run.config.name}".`);
      cache.create = "completed";
      createDone(run);
      log(run, now, "info", created2 ? `Created Search dataset ${t.datasetId} on engine ${engineId}.` : `Search dataset ${t.datasetId} already exists; exporting into it.`);
      return true;
    }
    const conflict = lakeNameConflict(t.datasetId, await deps.api.listDatasets(t.lakeId ?? "default"));
    if (conflict)
      throw new Error(conflict);
    const created = await createLakeDatasetLogged(run, deps, t.lakeId ?? "default", t.datasetId, t.create, `Created by Chunker for run "${run.config.name}".`);
    cache.create = "completed";
    createDone(run);
    log(run, now, "info", created ? `Created Lake dataset ${t.datasetId}${t.create.searchVersion ? ` (Search ${t.create.searchVersion})` : ""}${layoutText(t.create)}.` : `Lake dataset ${t.datasetId} already exists; exporting into it.`);
    return true;
  } catch (e) {
    if (waitOnTransient(run, now, e, `the ${what}`))
      return false;
    const hint = permissionHint(errMessage(e));
    cache.create = "failed";
    cache.error = clip(`Could not create the ${what}: ${hint ?? errMessage(e)}`);
    setFinal(run, "failed", now);
    log(run, now, "error", cache.error);
    return false;
  }
}
async function verifyExport(run, deps) {
  const cache = run.cache;
  const t = run.config.export;
  const now = deps.now();
  if (cache.verify === "pending" || cache.verify === "failed") {
    cache.verify = "running";
    cache.verifyStartedAt = now;
    delete cache.verifyCount;
    delete cache.verifyStableAt;
    delete cache.verifyNextAt;
    delete cache.verifyJobId;
    delete cache.error;
    log(run, now, "info", `All chunks exported. Counting the events in ${t.datasetId} until the totals settle.`);
  }
  const counts = await settleCount(run, deps, exportCountQuery(t.datasetId, run.id), `dataset ${t.datasetId}`);
  if (!counts)
    return;
  const leaves = leafChunks(run.chunks);
  const limit = run.config.rowLimit;
  let kept = 0;
  for (const c of leaves) {
    const tags = chunkTags(c);
    if (!tags.length)
      continue;
    c.eventCount = tags.reduce((n4, t2) => n4 + (counts.byTag.get(t2) ?? 0), 0);
    c.sentCount = c.eventCount;
    c.sourceCapped = sourceCapped(run.config, c.eventCount) || void 0;
    if (!c.sourceCapped)
      delete c.sourceCapped;
    c.maybeTruncated = limit > 0 && c.eventCount >= limit && rowLimitApplies(run.config) || !!c.sourceCapped;
    delete c.countIsMinimum;
    kept += c.eventCount;
  }
  cache.verify = "completed";
  delete cache.verifyNextAt;
  cache.verifyCount = kept;
  cache.superseded = counts.total - kept;
  const finalTags = new Set(leaves.flatMap(chunkTags));
  cache.supersededTags = [...counts.byTag.keys()].filter((tag) => !finalTags.has(tag)).slice(0, 200);
  cache.note = cache.superseded ? `${numText(kept)} events written to ${t.datasetId}. Another ${numText(cache.superseded)} come from attempts that were retried; the Validation tab has a query that excludes them.` : `${numText(kept)} events written to ${t.datasetId}.`;
  log(run, now, cache.superseded ? "warn" : "info", cache.note);
  finalize(run, cache.superseded || leaves.some((c) => c.maybeTruncated) ? "completed_with_errors" : "completed", now);
}
function verifyFailedOrWait(run, now, message, hard = false) {
  const cache = run.cache;
  if (hard || now - (cache.verifyStartedAt ?? now) > VERIFY_DEADLINE_MS) {
    cache.verify = "failed";
    cache.error = message;
    setFinal(run, "completed_with_errors", now);
    log(run, now, "error", message);
    return;
  }
  cache.verifyNextAt = now + VERIFY_INTERVAL_MS;
  log(run, now, "warn", `${message} Trying again.`);
}

// shared/engine/counts.ts
async function checkCounts(run, deps) {
  const cc = run.countCheck;
  const now = deps.now();
  cc.state = "running";
  const leaves = leafChunks(run.chunks);
  for (const c of leaves) {
    const k = c.check;
    if (!k?.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(3))
      return;
    const status = await countJobStatus(run, deps, k);
    if (!status || !isTerminalJobStatus(status))
      continue;
    const jobId = k.jobId;
    delete k.jobId;
    if (status !== "completed") {
      const reason = await deps.api.jobFailureReason(jobId).catch(quiet("engine/counts")) ?? `The count search ${status}.`;
      if (status === "canceled" && noteCanceledOutside(run, now, "count search", jobId, reason))
        return;
      if (isQueueFull(reason))
        k.tries = Math.max(0, (k.tries ?? 1) - 1);
      k.error = reason;
      continue;
    }
    try {
      const { rows } = await deps.api.results(jobId, 10);
      const n4 = Number(rows[0]?.n ?? 0);
      if (Number.isFinite(n4)) {
        k.source = n4;
        delete k.error;
      } else
        k.error = "The count search returned no number.";
    } catch (e) {
      k.error = `Could not read the count: ${errMessage(e)}`;
    }
  }
  let inFlight = leaves.filter((c) => c.check?.jobId).length;
  for (const c of chunksToCount(leaves)) {
    if (inFlight >= run.config.concurrency)
      break;
    if (c.check?.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(4))
      return;
    const k = c.check ??= {};
    k.tries = (k.tries ?? 0) + 1;
    try {
      k.jobId = await deps.api.createJob(chunkCountQuery(run.config, c), c.earliest, c.latest);
      inFlight++;
    } catch (e) {
      k.error = errMessage(e);
      if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
        k.tries -= 1;
        return;
      }
    }
  }
  if (leaves.some((c) => c.check?.jobId) || chunksToCount(leaves).length)
    return;
  Object.assign(cc, compareCounts(run, leaves), { finishedAt: now });
  const failedChecks = leaves.filter((c) => c.status === "completed" && c.check?.source === void 0).length;
  cc.state = failedChecks && !cc.checked ? "failed" : "completed";
  const line2 = describeCheck(cc);
  log(run, now, cc.mismatched?.length || failedChecks ? "warn" : "info", `Verify counts: ${line2}${failedChecks ? ` ${failedChecks} count ${failedChecks === 1 ? "search" : "searches"} failed.` : ""}`);
  for (const id of cc.mismatched ?? []) {
    const c = leaves.find((x) => x.id === id);
    const got = deliveredCount(run, c);
    log(run, now, "warn", `Source has ${numText(c.check.source)} events; ${numText(got.n)} ${got.how}.`, c.id);
  }
  const then = cc.then === "completed" && (cc.mismatched?.length || failedChecks) ? "completed_with_errors" : cc.then;
  if (then === "waiting_to_send")
    enterWaitingToSend(run, now);
  else
    setFinal(run, then, now);
}
async function settleCount(run, deps, query, what) {
  const cache = run.cache;
  const now = deps.now();
  if (cache.verifyNextAt && cache.verifyNextAt > now)
    return void 0;
  if (deps.canSpend && !deps.canSpend(4))
    return void 0;
  if (!cache.verifyJobId) {
    try {
      cache.verifyJobId = await deps.api.createJob(query, run.config.earliest, run.config.latest);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
        cache.verifyNextAt = now + 15e3;
        return void 0;
      }
      verifyFailedOrWait(run, now, `Could not count ${what}: ${errMessage(e)}`);
      return void 0;
    }
  }
  let status;
  try {
    status = await deps.api.jobStatus(cache.verifyJobId);
  } catch (e) {
    delete cache.verifyJobId;
    verifyFailedOrWait(run, now, `Could not count ${what}: ${errMessage(e)}`);
    return void 0;
  }
  if (!isTerminalJobStatus(status))
    return void 0;
  const jobId = cache.verifyJobId;
  delete cache.verifyJobId;
  if (status !== "completed") {
    const reason = await deps.api.jobFailureReason(jobId);
    if (status === "canceled" && noteCanceledOutside(run, now, "cache count search", jobId, reason))
      return void 0;
    verifyFailedOrWait(run, now, reason ?? `The count search ${status}.`);
    return void 0;
  }
  const { rows } = await deps.api.results(jobId, 1e4);
  const byTag = /* @__PURE__ */ new Map();
  let total = 0;
  for (const r of rows) {
    const n4 = Number(r.n);
    if (!Number.isFinite(n4))
      continue;
    const tag = String(r.sc_try ?? "");
    byTag.set(tag, (byTag.get(tag) ?? 0) + n4);
    total += n4;
  }
  if (cache.verifyCount !== total || cache.verifyStableAt === void 0) {
    if (cache.verifyCount !== total) {
      cache.verifyCount = total;
      cache.verifyStableAt = void 0;
    } else {
      cache.verifyStableAt = now;
    }
    cache.verifyNextAt = now + VERIFY_INTERVAL_MS;
    if (cache.verifyStableAt === void 0 && now - (cache.verifyStartedAt ?? now) > VERIFY_DEADLINE_MS) {
      verifyFailedOrWait(
        run,
        now,
        `The number of events in ${what} was still changing after ${VERIFY_DEADLINE_MS / 6e4} minutes (${numText(total)} so far).`,
        true
      );
      return void 0;
    }
    if (cache.verifyStableAt === void 0)
      return void 0;
  }
  return { byTag, total };
}

// shared/engine/cache.ts
async function createCache(run, deps) {
  const lake = run.config.lake;
  const cache = run.cache;
  const now = deps.now();
  if (!createDue(run, now))
    return false;
  try {
    const conflict = lakeNameConflict(lake.datasetId, await deps.api.listDatasets(lake.lakeId));
    if (conflict)
      throw new Error(conflict);
    const created = await deps.api.createDataset(
      lake.lakeId,
      lake.datasetId,
      lake.retentionDays,
      `Temporary cache for a Chunker run (${run.config.name}). Safe to delete once the run is finished.`,
      lake.searchVersion
    );
    cache.create = "completed";
    createDone(run);
    log(run, now, "info", created ? `Created cache dataset ${lake.datasetId}.` : `Cache dataset ${lake.datasetId} already exists; reusing it.`);
    return true;
  } catch (e) {
    if (waitOnTransient(run, now, e, "the Lake dataset"))
      return false;
    cache.create = "failed";
    cache.error = `Could not create the Lake dataset: ${errMessage(e)}`;
    setFinal(run, "failed", now);
    log(run, now, "error", cache.error);
    return false;
  }
}
async function verifyCache(run, deps) {
  const cache = run.cache;
  const lake = run.config.lake;
  const now = deps.now();
  if (cache.verify === "completed") {
    finalize(run, "waiting_to_send", now);
    return;
  }
  if (cache.verify === "pending" || cache.verify === "failed") {
    cache.verify = "running";
    cache.verifyStartedAt = now;
    delete cache.verifyCount;
    delete cache.verifyStableAt;
    delete cache.verifyNextAt;
    delete cache.verifyJobId;
    delete cache.error;
    log(run, now, "info", "All chunks saved to the cache. Counting events until the totals settle.");
  }
  const leaves = leafChunks(run.chunks);
  const tags = leaves.map((c) => c.cacheTag).filter((t) => !!t);
  const counts = await settleCount(run, deps, verifyQuery(lake.datasetId, tags), "the cache");
  if (!counts)
    return;
  const { byTag, total } = counts;
  const short = leaves.filter((c) => c.cacheTag && c.writtenCount !== void 0 && (byTag.get(c.cacheTag) ?? 0) < c.writtenCount);
  if (short.length) {
    const missing = short.reduce((n4, c) => n4 + c.writtenCount - (byTag.get(c.cacheTag) ?? 0), 0);
    const msg = `The cache shows ${numText(missing)} fewer events than ${short.length === 1 ? `chunk ${short[0].id}` : `${short.length} chunks`} reported writing.`;
    if (now - (cache.verifyStartedAt ?? now) > VERIFY_DEADLINE_MS) {
      verifyFailedOrWait(run, now, `${msg} Check the cache dataset before sending.`, true);
      return;
    }
    cache.verifyStableAt = void 0;
    cache.verifyNextAt = now + VERIFY_INTERVAL_MS;
    const last = run.log[run.log.length - 1];
    if (!last?.message.startsWith("The cache shows"))
      log(run, now, "info", `${msg} Waiting for Lake to make them searchable.`);
    return;
  }
  const limit = run.config.rowLimit;
  let split = 0;
  for (const c of leaves) {
    if (!c.cacheTag)
      continue;
    c.eventCount = byTag.get(c.cacheTag) ?? 0;
    const bySource = sourceCapped(run.config, c.eventCount);
    c.maybeTruncated = limit > 0 && c.eventCount >= limit && rowLimitApplies(run.config) || bySource;
    if (bySource)
      c.sourceCapped = true;
    else
      delete c.sourceCapped;
    if (c.maybeTruncated && (run.config.autoSplit || bySource) && trySplit(run, c, now, bySource ? "source" : "rows"))
      split++;
  }
  if (split) {
    cache.verify = "pending";
    delete cache.verifyCount;
    delete cache.verifyStableAt;
    delete cache.verifyNextAt;
    log(run, now, "info", `Split ${split} ${split === 1 ? "chunk" : "chunks"} that hit the row limit or the data source's limit per request; running the halves.`);
    return;
  }
  cache.verify = "completed";
  delete cache.verifyNextAt;
  cache.note = total === 0 ? "The cache is empty. If your search should have matched events, check the query and time range before sending." : `The cache holds ${numText(total)} events across ${leaves.length} ${leaves.length === 1 ? "chunk" : "chunks"}.`;
  log(run, now, "info", cache.note);
  finalize(run, "waiting_to_send", now);
}
function enterWaitingToSend(run, now) {
  const cache = run.cache;
  run.status = "waiting_to_send";
  if (!run.config.lake?.autoSend || cache.sendRequested)
    return;
  const button = run.config.lake.destinations?.length ? "Deliver" : "Send to Stream";
  if ((cache.verifyCount ?? 0) === 0) {
    log(run, now, "warn", `Auto-send skipped because the cache is empty. Check the query and time range, then choose ${button} if this is expected.`);
  } else if (run.countCheck?.mismatched?.length) {
    log(run, now, "warn", `Auto-send skipped because some chunks differ from the source. Check the Validation tab, then choose ${button} if this is expected.`);
  } else {
    cache.sendRequested = true;
    log(run, now, "info", "Sending automatically (auto-send is on).");
  }
}
function finalize(run, status, now) {
  if (run.config.verifyCounts && run.countCheck?.state !== "completed" && run.countCheck?.state !== "failed") {
    run.countCheck = { state: "pending", then: status, startedAt: now };
    log(run, now, "info", "Counting what the query matches in each chunk, to compare with what was delivered (Verify counts).");
    return;
  }
  if (status === "waiting_to_send")
    enterWaitingToSend(run, now);
  else
    setFinal(run, status, now);
}

// shared/engine/resume.ts
function settled(run, c, n4, now) {
  delete c.resume;
  delete c.notBefore;
  if (n4 === 0) {
    delete c.skipTags;
    log(run, now, "info", "The failed attempt wrote nothing, so the next attempt writes the whole chunk.", c.id);
    halveHeavy(run, c, now);
    return;
  }
  if (!run.config.export?.keyField) {
    c.resume = { needKey: true, count: n4 };
    return;
  }
  if (halveHeavy(run, c, now))
    return;
  const k = partsFor(n4);
  if (k === 1) {
    log(run, now, "info", `Earlier attempts wrote ${numText(n4)} of this chunk's events. The next attempt writes only the rest.`, c.id);
    return;
  }
  const parts = partitionChunk(c, k);
  c.status = "split";
  c.completedAt = now;
  run.chunks.splice(run.chunks.indexOf(c) + 1, 0, ...parts);
  log(run, now, "info", `Earlier attempts wrote ${numText(n4)} of this chunk's events, more than one search can skip at once (Cribl joins read at most 50,000). Split into ${k} parts by event ID (${parts[0].id} to ${parts[k - 1].id}); each writes only its missing events.`, c.id);
}
function noKey(run, c, now) {
  const skip = new Set(c.skipTags ?? []);
  c.keptTags = (c.keptTags ?? []).filter((t) => !skip.has(t));
  if (!c.keptTags.length)
    delete c.keptTags;
  delete c.skipTags;
  delete c.resume;
  log(run, now, "warn", "No field unique per event was found in what the failed attempt wrote, so the next attempt writes the whole chunk again. Validation reports the earlier attempt's events and gives a query that leaves them out. Set Event ID field in New run to avoid this.", c.id);
  halveHeavy(run, c, now);
}
function giveUp(run, c, now) {
  const why = c.resume?.error;
  delete c.resume;
  c.status = "failed";
  c.completedAt = now;
  c.error = clip(`Could not count what the earlier attempts wrote${why ? `: ${why}` : ""}. Retry counts again and then writes only the missing events.`);
  log(run, now, "error", `Failed: ${c.error}`, c.id);
}
function uncanceledJob(run, c) {
  const pending = new Set(run.pendingCancels ?? []);
  if (!pending.size)
    return void 0;
  let x = c;
  for (let i = 0; x && i < 32; i++) {
    if (x.lastJobId && pending.has(x.lastJobId))
      return x.lastJobId;
    const from = x.splitFrom ?? x.partOf;
    x = from ? run.chunks.find((y) => y.id === from) : void 0;
  }
  return void 0;
}
async function countResumes(run, deps) {
  if (!resumable(run.config) || !run.chunks.some((c) => c.resume))
    return;
  for (const c of [...run.chunks]) {
    const r = c.resume;
    if (!r || c.status !== "pending")
      continue;
    const now = deps.now();
    if (!c.skipTags?.length) {
      delete c.resume;
      continue;
    }
    if (r.needKey) {
      if (r.keyJobId) {
        if (deps.canSpend && !deps.canSpend(3))
          return;
        let status;
        try {
          status = await deps.api.jobStatus(r.keyJobId);
        } catch (e) {
          delete r.keyJobId;
          r.error = errMessage(e);
          continue;
        }
        if (!isTerminalJobStatus(status))
          continue;
        const jobId = r.keyJobId;
        delete r.keyJobId;
        const rows = status === "completed" ? await deps.api.results(jobId, 1).then((x) => x.rows, () => void 0) : void 0;
        if (!rows) {
          r.error = `The search for an event ID field ${status === "completed" ? "could not be read" : status}.`;
          if ((r.tries ?? 0) >= RESUME_COUNT_TRIES)
            noKey(run, c, now);
          continue;
        }
        const key = rows[0] ? suggestKeyField(Object.keys(rows[0])) : void 0;
        if (!key) {
          noKey(run, c, now);
          continue;
        }
        run.config.export = { ...run.config.export, keyField: key };
        log(run, now, "info", `Found ${key} in the events the failed attempt wrote and uses it as the event ID field.`, c.id);
        settled(run, c, r.count ?? 0, now);
        continue;
      }
      if ((r.tries ?? 0) >= RESUME_COUNT_TRIES) {
        noKey(run, c, now);
        continue;
      }
      if (deps.canSpend && !deps.canSpend(4))
        return;
      r.tries = (r.tries ?? 0) + 1;
      try {
        r.keyJobId = await deps.api.createJob(resumeSampleQuery(run.config, run.id, c), c.earliest - RIGHT_SLACK_SECONDS, c.latest + RIGHT_SLACK_SECONDS);
      } catch (e) {
        r.error = errMessage(e);
        c.notBefore = now + 15e3;
      }
      continue;
    }
    if (r.jobId) {
      if (deps.canSpend && !deps.canSpend(3))
        return;
      let status;
      try {
        status = await deps.api.jobStatus(r.jobId);
      } catch (e) {
        delete r.jobId;
        r.error = errMessage(e);
        continue;
      }
      if (!isTerminalJobStatus(status))
        continue;
      const jobId = r.jobId;
      delete r.jobId;
      if (status !== "completed") {
        r.error = await deps.api.jobFailureReason(jobId).catch(quiet("engine/resume")) ?? `The count search ${status}.`;
        if ((r.tries ?? 0) >= RESUME_COUNT_TRIES)
          giveUp(run, c, now);
        continue;
      }
      let n4;
      try {
        const { rows } = await deps.api.results(jobId, 10);
        n4 = Number(rows[0]?.n ?? 0);
      } catch (e) {
        r.error = `Could not read the count: ${errMessage(e)}`;
        continue;
      }
      if (!Number.isFinite(n4)) {
        r.error = "The count search returned no number.";
        continue;
      }
      if (r.count === n4 && r.countedAt !== void 0)
        settled(run, c, n4, now);
      else {
        r.count = n4;
        r.countedAt = now;
        c.notBefore = now + RESUME_SETTLE_MS;
        delete r.error;
      }
      continue;
    }
    if ((c.notBefore ?? 0) > now)
      continue;
    const waiting = uncanceledJob(run, c);
    if (waiting) {
      if (deps.canSpend && !deps.canSpend(3))
        return;
      const ended = await deps.api.jobStatus(waiting).then(isTerminalJobStatus, (e) => e instanceof ApiError && e.status === 404);
      if (!ended) {
        if (r.waitJob !== waiting)
          log(run, now, "info", `Waiting for the failed attempt's search ${waiting} to stop before counting what it wrote: its cancel hasn't gone through yet.`, c.id);
        r.waitJob = waiting;
        c.notBefore = now + 15e3;
        continue;
      }
    }
    delete r.waitJob;
    if ((r.tries ?? 0) >= RESUME_COUNT_TRIES) {
      giveUp(run, c, now);
      continue;
    }
    if (deps.canSpend && !deps.canSpend(4))
      return;
    r.tries = (r.tries ?? 0) + 1;
    try {
      r.jobId = await deps.api.createJob(resumeCountQuery(run.config, run.id, c), c.earliest - RIGHT_SLACK_SECONDS, c.latest + RIGHT_SLACK_SECONDS);
    } catch (e) {
      r.error = errMessage(e);
      if (e instanceof ApiError && (e.status === 429 || e.status === 503))
        r.tries -= 1;
      c.notBefore = now + 15e3;
    }
  }
}

// shared/plan/searchKinds.ts
var STALE_MS = 6 * 60 * 6e4;

// shared/run/runControl.ts
function controlMode(cfg) {
  return cfg.control ?? (cfg.tuneConcurrency ? "auto" : "manual");
}
function effectiveSharing(cfg, s) {
  if (s && cfg.sharingMode && s.mode !== "off")
    s = { ...s, mode: cfg.sharingMode };
  if (!s || cfg.control !== "manual" || s.mode === "off" || s.mode === "advise")
    return s;
  return { ...s, mode: "advise" };
}
function setControl(run, mode, now) {
  const was = controlMode(run.config);
  run.config.control = mode;
  if (mode === was)
    return void 0;
  if (mode === "auto") {
    run.config.tuneConcurrency = true;
    const at2 = Math.max(1, Math.min(run.config.concurrency, run.flow?.limit ?? run.config.concurrency));
    run.flow = { limit: at2, since: now, movedAtStart: movedEvents(run), rates: {} };
    return `Auto: the app now sets parallel searches (up to ${run.config.concurrency}) and slows down for other searches by itself, starting from ${at2} at a time.`;
  }
  run.config.tuneConcurrency = false;
  delete run.flow;
  if (run.sharing?.state && run.sharing.state !== "normal")
    delete run.sharing;
  return `Manual: ${run.config.concurrency} at a time, as set; the app only suggests changes (Cribl throttling, dropped searches and Stream backing up still slow it down).`;
}

// shared/engine/sharing.ts
function sharingApplies(run, s) {
  return !!s && s.mode !== "off" && !run.config.noSharing && run.config.delivery !== "collect";
}
function isSearching(run) {
  return run.status === "running" && run.config.delivery !== "collect" && run.chunks.some((c) => c.status === "pending" || c.status === "running" || c.status === "launching");
}
async function readOthers(run, deps) {
  if (deps.canSpend && !deps.canSpend(1))
    return void 0;
  try {
    const { items } = await deps.api.listJobs({ limit: SHARING_JOBS });
    const mine = new Set(run.chunks.flatMap((c) => c.jobId ? [c.jobId] : []));
    return countOthers(items, deps.memberIds ?? DEFAULT_MEMBER_IDS, mine, deps.now());
  } catch (quietErr) {
    noteQuiet("engine/sharing", quietErr);
    return void 0;
  }
}
async function shareSearches(run, deps) {
  const s = effectiveSharing(run.config, deps.sharing);
  const now = deps.now();
  if (!sharingApplies(run, s) || !run.chunks.some((c) => c.status === "pending")) {
    if (run.sharing && run.sharing.state !== "normal")
      log(run, now, "info", !sharingApplies(run, s) ? "Search sharing is off for this run now: back to its own speed." : "Search sharing: no chunks left to start.");
    delete run.sharing;
    return;
  }
  const cap = searchCapLimit(run);
  const own = Math.min(run.config.concurrency, cap);
  const peers = s.fairShare && Number.isFinite(cap) ? deps.peers?.(run.id) ?? 0 : 0;
  const share = peers > 0 ? fairShare(cap, peers) : void 0;
  const base = Math.min(own, share ?? Infinity);
  let o = run.sharing?.others;
  if (!o || now - o.at >= SHARING_CHECK_MS)
    o = (deps.otherSearches ? await deps.otherSearches().catch(quiet("engine/sharing")) : await readOthers(run, deps)) ?? o;
  if (!o)
    return;
  const d = decide(run.sharing, o, base, s, now);
  if (share !== void 0 && share < own)
    Object.assign(d.sharing, { peers, share });
  else {
    delete d.sharing.peers;
    delete d.sharing.share;
  }
  const prevShare = run.sharing?.share;
  run.sharing = d.sharing;
  if (d.log)
    log(run, now, d.log.level, d.log.message);
  if (d.sharing.share !== prevShare) {
    if (d.sharing.share !== void 0)
      log(run, now, "info", `Search sharing: ${peers} other ${peers === 1 ? "run" : "runs"} of this app ${peers === 1 ? "is" : "are"} searching too, so this run starts at most ${d.sharing.share} of the ${cap} searches Cribl allows the app at once.`);
    else if (prevShare !== void 0)
      log(run, now, "info", `Search sharing: no other run of this app is searching, so back to ${own} at a time.`);
  }
}

// shared/engine/delivery.ts
async function sendAndCleanup(run, deps) {
  const cache = run.cache;
  const lake = run.config.lake;
  const target2 = run.config.send;
  const now = deps.now();
  if (cache.send !== "completed") {
    if (cache.send !== "running") {
      if (deps.canSpend && !deps.canSpend(2))
        return;
      const tags = leafChunks(run.chunks).map((c) => c.cacheTag).filter((t) => !!t);
      cache.send = "running";
      delete cache.sendJobId;
      if (deps.checkpoint) {
        try {
          await deps.checkpoint(run);
        } catch (e) {
          cache.send = "pending";
          throw e;
        }
      }
      try {
        cache.sendJobId = await deps.api.createJob(finalSendQuery(lake.datasetId, tags, target2, run.config.maxResults, run.id), run.config.earliest, run.config.latest);
        cache.sendJobStatus = "new";
        log(run, now, "info", "Sending the cache to Stream in one search.");
      } catch (e) {
        if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
          cache.send = "pending";
          return;
        }
        const hint = permissionHint(errMessage(e));
        return sendFailed(run, now, hint ?? errMessage(e));
      }
      return;
    }
    if (!cache.sendJobId) {
      return sendFailed(run, now, "The engine stopped while starting the send, so it may or may not have run.");
    }
    let status;
    try {
      status = await deps.api.jobStatus(cache.sendJobId);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404)
        return sendFailed(run, now, "The send job no longer exists.");
      return;
    }
    cache.sendJobStatus = status;
    if (!isTerminalJobStatus(status))
      return;
    if (status !== "completed") {
      const reason = await deps.api.jobFailureReason(cache.sendJobId) ?? `The send search ${status}.`;
      if (status === "canceled" && noteCanceledOutside(run, now, "send search", cache.sendJobId, reason))
        return;
      return sendFailed(run, now, permissionHint(reason) ?? reason);
    }
    const m = await deps.api.sendMetrics(cache.sendJobId);
    cache.sendEvents = m?.sent;
    cache.sendDropped = m?.dropped;
    cache.send = "completed";
    log(
      run,
      now,
      m?.dropped ? "warn" : "info",
      m ? `Send finished: ${m.sent?.toLocaleString() ?? "?"} delivered, ${numText(m.dropped ?? 0)} dropped.` : "Send finished."
    );
  }
  await cleanupAndFinish(run, deps, now);
}
function failBatch(b, now, reason) {
  b.status = "failed";
  b.error = reason;
  b.completedAt = now;
  if (b.tryTag)
    b.oldTags = [.../* @__PURE__ */ new Set([...b.oldTags ?? [], b.tryTag])];
  delete b.jobId;
}
async function requestEngine(run, d, deps, now) {
  const cache = run.cache;
  const c = d.export.create;
  const st = (cache.destEngines ??= {})[d.id] ??= {};
  if (st.requestedAt !== void 0 || st.error)
    return;
  try {
    const created = await deps.api.createEngine(c.engineId, c.newEngine.tierSize, `Created by Chunker for run "${run.config.name}".`);
    st.requestedAt = now;
    log(run, now, "info", created ? `Requested lakehouse engine ${c.engineId} (${c.newEngine.tierSize}) for ${describeDestination(d)}. It provisions while the chunks run; delivery to it waits until it is Ready.` : `Lakehouse engine ${c.engineId} already exists; ${describeDestination(d)} uses it.`);
  } catch (e) {
    if (isTransient(e))
      return;
    st.error = `Could not create lakehouse engine ${c.engineId}: ${permissionHint(errMessage(e)) ?? errMessage(e)}`;
    log(run, now, "error", `${st.error} Delivery to ${describeDestination(d)} will fail; the other destinations are not affected.`);
  }
}
async function requestDestinationEngines(run, deps) {
  const now = deps.now();
  for (const d of newEngineDestinations(run.config.lake?.destinations)) {
    if (deps.canSpend && !deps.canSpend(1))
      return;
    await requestEngine(run, d, deps, now);
  }
}
async function lakehouseEngineReady(run, d, deps, now) {
  const cache = run.cache;
  const c = d.export.create;
  const engineId = c.engineId;
  if (c.newEngine)
    await requestEngine(run, d, deps, now);
  const st = (cache.destEngines ??= {})[d.id] ??= {};
  if (st.error)
    throw new Error(st.error);
  if (c.newEngine && st.requestedAt === void 0)
    return false;
  const engine = await deps.api.getEngine(engineId);
  const status = engine?.status ?? (engine ? "ready" : "missing");
  if (status !== st.status) {
    if (st.status !== void 0 || status !== "ready")
      log(run, now, "info", `Lakehouse engine ${engineId} for ${describeDestination(d)}: ${status}.`);
    st.status = status;
  }
  if (!engine || ENGINE_DEAD.has(status) || engine.deleting) {
    throw new Error(!engine ? `Lakehouse engine ${engineId} was not found.` : `Lakehouse engine ${engineId} is ${engine.deleting ? "being deleted" : status}.`);
  }
  if (status === "ready")
    return true;
  st.waitSince ??= now;
  if (now - (st.requestedAt ?? st.waitSince) > ENGINE_READY_TIMEOUT_MS)
    throw new Error(`Lakehouse engine ${engineId} was still ${status} after ${ENGINE_READY_TIMEOUT_MS / 6e4} minutes.`);
  return false;
}
async function prepareDestination(run, d, deps, now) {
  const cache = run.cache;
  const x = d.export;
  if (d.kind === "stream" || !x?.create || cache.destReady?.includes(d.id))
    return true;
  try {
    let created;
    if (d.kind === "search") {
      if (!await lakehouseEngineReady(run, d, deps, now))
        return false;
      created = await deps.api.createSearchDataset(x.datasetId, x.create.engineId, x.create.retentionDays, `Created by Chunker for run "${run.config.name}".`);
    } else {
      const conflict = lakeNameConflict(x.datasetId, await deps.api.listDatasets(x.lakeId ?? "default"));
      if (conflict)
        throw new Error(conflict);
      created = await createLakeDatasetLogged(run, deps, x.lakeId ?? "default", x.datasetId, x.create, `Created by Chunker for run "${run.config.name}".`);
    }
    cache.destReady = [...cache.destReady ?? [], d.id];
    if (cache.destErrorSince) {
      delete cache.destErrorSince[d.id];
      if (!Object.keys(cache.destErrorSince).length)
        delete cache.destErrorSince;
    }
    log(run, now, "info", created ? `Created ${describeDestination(d)}.` : `${describeDestination(d)} already exists; delivering into it.`);
    return true;
  } catch (e) {
    const since = (cache.destErrorSince ??= {})[d.id] ??= now;
    if (isTransient(e) && now - since <= CREATE_RETRY_MS) {
      if (since === now)
        log(run, now, "warn", `Could not create ${describeDestination(d)} yet (${errMessage(e)}). Trying again for up to ${CREATE_RETRY_MS / 6e4} minutes.`);
      return false;
    }
    delete cache.destErrorSince[d.id];
    if (!Object.keys(cache.destErrorSince).length)
      delete cache.destErrorSince;
    const reason = `Could not create ${describeDestination(d)}${isTransient(e) ? ` after trying for ${CREATE_RETRY_MS / 6e4} minutes` : ""}: ${permissionHint(errMessage(e)) ?? errMessage(e)}`;
    for (const b of cache.deliveries ?? [])
      if (b.dest === d.id && b.status === "pending")
        failBatch(b, now, reason);
    log(run, now, "error", reason);
    return false;
  }
}
async function deliverAll(run, deps) {
  const cache = run.cache;
  const lake = run.config.lake;
  const dests = lake.destinations;
  const byId = new Map(dests.map((d) => [d.id, d]));
  const now = deps.now();
  if (!cache.deliveries) {
    cache.deliveries = planDeliveries(leafChunks(run.chunks), dests);
    const batches = cache.deliveries.length / dests.length;
    log(run, now, "info", `Delivering the cache to ${dests.map(describeDestination).join(", ")}: ${batches} ${batches === 1 ? "batch" : "batches"} each, ${run.config.concurrency} ${run.config.concurrency === 1 ? "search" : "searches"} at a time. The source is not read again.`);
  }
  if (cache.send !== "running") {
    let again = 0;
    for (const b of cache.deliveries) {
      if (b.status !== "failed")
        continue;
      b.status = "pending";
      delete b.error;
      delete b.completedAt;
      again++;
    }
    if (again)
      log(run, now, "info", `Delivering ${again} failed ${again === 1 ? "batch" : "batches"} again.`);
    cache.send = "running";
    delete cache.error;
  }
  for (const b of cache.deliveries) {
    if (b.status !== "running")
      continue;
    if (!b.jobId) {
      if (now - (b.startedAt ?? now) > LAUNCH_GRACE_MS)
        failBatch(b, now, "The engine stopped while starting this batch, so it may or may not have run.");
      continue;
    }
    if (deps.canSpend && !deps.canSpend(2))
      break;
    let status;
    try {
      status = await deps.api.jobStatus(b.jobId);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404)
        failBatch(b, now, "The delivery search no longer exists.");
      continue;
    }
    b.jobStatus = status;
    if (!isTerminalJobStatus(status))
      continue;
    const d = byId.get(b.dest);
    if (status !== "completed") {
      const reason = await deps.api.jobFailureReason(b.jobId) ?? `The delivery search ${status}.`;
      if (status === "canceled" && noteCanceledOutside(run, now, `delivery search (batch ${b.n})`, b.jobId, reason))
        return;
      failBatch(b, now, permissionHint(reason) ?? reason);
      log(run, now, "warn", `Batch ${b.n} to ${describeDestination(d)} failed: ${b.error}`);
      continue;
    }
    const m = d.kind === "stream" ? await deps.api.sendMetrics(b.jobId) : await deps.api.exportStats(b.jobId);
    b.events = m?.sent;
    b.dropped = m?.dropped;
    b.status = "completed";
    b.completedAt = now;
  }
  let running = cache.deliveries.filter((b) => b.status === "running").length;
  const limit = Math.max(1, Math.min(run.config.concurrency, run.throttle?.limit ?? Infinity, run.stream?.limit ?? Infinity));
  const checked = /* @__PURE__ */ new Map();
  for (const b of cache.deliveries) {
    if (running >= limit)
      break;
    if (b.status !== "pending")
      continue;
    const d = byId.get(b.dest);
    if (!d) {
      failBatch(b, now, `Destination ${b.dest} is no longer in the run.`);
      continue;
    }
    if (!checked.has(d.id))
      checked.set(d.id, await prepareDestination(run, d, deps, now));
    if (!checked.get(d.id) || b.status !== "pending")
      continue;
    if (deps.canSpend && !deps.canSpend(2))
      break;
    b.status = "running";
    b.tries++;
    b.startedAt = now;
    delete b.jobId;
    delete b.events;
    delete b.dropped;
    b.tryTag = d.kind !== "stream" && d.export?.tag ? deliveryTag(run.id, b, b.tries) : void 0;
    if (deps.checkpoint) {
      try {
        await deps.checkpoint(run);
      } catch (e) {
        b.status = "pending";
        b.tries--;
        delete b.startedAt;
        delete b.tryTag;
        throw e;
      }
    }
    try {
      b.jobId = await deps.api.createJob(deliveryQuery(lake.datasetId, run.id, b, d, run.config.maxResults, b.tryTag), b.earliest, b.latest);
      b.jobStatus = "new";
      running++;
    } catch (e) {
      if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
        b.status = "pending";
        break;
      }
      delete b.tryTag;
      failBatch(b, now, permissionHint(errMessage(e)) ?? errMessage(e));
      log(run, now, "warn", `Batch ${b.n} to ${describeDestination(d)} could not start: ${b.error}`);
    }
  }
  if (cache.deliveries.some((b) => b.status === "pending" || b.status === "running"))
    return;
  const progress = deliveryProgress(dests, cache.deliveries);
  cache.sendEvents = progress.reduce((n4, p) => n4 + p.events, 0);
  cache.sendDropped = progress.reduce((n4, p) => n4 + p.dropped, 0);
  for (const p of progress) {
    log(
      run,
      now,
      p.failed || p.dropped ? "warn" : "info",
      `${describeDestination(p.dest)}: ${p.completed} of ${p.total} ${p.total === 1 ? "batch" : "batches"} delivered, ${numText(p.events)} events${p.dropped ? `, ${numText(p.dropped)} dropped` : ""}${p.failed ? `, ${p.failed} failed` : ""}.`
    );
  }
  const failed = progress.filter((p) => p.failed);
  if (failed.length) {
    cache.send = "failed";
    cache.sendRequested = false;
    cache.error = `${failed.map((p) => `${describeDestination(p.dest)}: ${p.failed} ${p.failed === 1 ? "batch" : "batches"} failed (${p.errors[0] ?? "unknown error"})`).join("; ")}. A failed batch may have delivered some of its events. Deliver again reruns only the failed batches; the cache is kept until every destination has its data.`;
    log(run, now, "error", cache.error);
    setFinal(run, "completed_with_errors", now);
    return;
  }
  cache.send = "completed";
  await cleanupAndFinish(run, deps, now);
}
function sendFailed(run, now, reason) {
  const cache = run.cache;
  cache.send = "failed";
  cache.sendRequested = false;
  cache.error = `${reason} Some events may already have been delivered, so check the destination before sending again.`;
  setFinal(run, "completed_with_errors", now);
  log(run, now, "error", cache.error);
}

// shared/engine/late.ts
function scheduleLateRecount(run, status, now) {
  const minutes = Math.min(run.config.lateRecountMinutes ?? 0, LATE_RECOUNT_MAX_MINUTES);
  if (!(minutes > 0) || run.config.source || run.config.delivery === "collect" || run.lateCheck || status !== "completed" && status !== "completed_with_errors")
    return;
  if (!leafChunks(run.chunks).some((c) => c.status === "completed"))
    return;
  run.lateCheck = { state: "pending", dueAt: now + minutes * 6e4 };
  log(run, now, "info", `Counting each chunk again in ${minutes} minutes, to report data that arrives late.`);
}
function lateRecountDue(run, now) {
  const lc2 = run.lateCheck;
  return !!lc2 && (lc2.state === "running" || lc2.state === "pending" && lc2.dueAt <= now);
}
async function runLateRecount(run, deps) {
  const lc2 = run.lateCheck;
  const now = deps.now();
  if (lc2.state === "pending") {
    lc2.state = "running";
    lc2.startedAt = now;
  }
  const leaves = leafChunks(run.chunks);
  for (const c of leaves) {
    const k = c.late;
    if (!k?.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(3))
      return;
    const status = await countJobStatus(run, deps, k);
    if (!status || !isTerminalJobStatus(status))
      continue;
    const jobId = k.jobId;
    delete k.jobId;
    if (status !== "completed") {
      const reason = await deps.api.jobFailureReason(jobId).catch(quiet("engine/late")) ?? `The count search ${status}.`;
      if (isQueueFull(reason))
        k.tries = Math.max(0, (k.tries ?? 1) - 1);
      k.error = reason;
      continue;
    }
    try {
      const n4 = Number((await deps.api.results(jobId, 10)).rows[0]?.n ?? 0);
      if (Number.isFinite(n4)) {
        k.source = n4;
        delete k.error;
      } else
        k.error = "The count search returned no number.";
    } catch (e) {
      k.error = `Could not read the count: ${errMessage(e)}`;
    }
  }
  let inFlight = leaves.filter((c) => c.late?.jobId).length;
  for (const c of chunksToRecount(leaves)) {
    if (inFlight >= run.config.concurrency)
      break;
    if (c.late?.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(4))
      return;
    const k = c.late ??= {};
    k.tries = (k.tries ?? 0) + 1;
    try {
      k.jobId = await deps.api.createJob(chunkCountQuery(run.config, c), c.earliest, c.latest);
      inFlight++;
    } catch (e) {
      k.error = errMessage(e);
      if (e instanceof ApiError && (e.status === 429 || e.status === 503)) {
        k.tries -= 1;
        return;
      }
    }
  }
  if (leaves.some((c) => c.late?.jobId) || chunksToRecount(leaves).length)
    return;
  const counted = leaves.filter((c) => c.status === "completed" && c.late?.source !== void 0);
  const grew = counted.flatMap((c) => {
    const before = lateBaseline(run, c);
    return before !== void 0 && c.late.source > before ? [{ id: c.id, earliest: c.earliest, latest: c.latest, before, after: c.late.source }] : [];
  });
  Object.assign(lc2, { checked: counted.length, grew, lateEvents: grew.reduce((a, g) => a + g.after - g.before, 0), finishedAt: deps.now() });
  const failed = leaves.filter((c) => c.status === "completed" && c.late?.source === void 0).length;
  lc2.state = failed && !counted.length ? "failed" : "completed";
  log(run, deps.now(), grew.length || failed ? "warn" : "info", `Late recount: ${describeLate(lc2)}${failed ? ` ${failed} count ${failed === 1 ? "search" : "searches"} failed.` : ""}`);
}

// shared/engine/restore.ts
var day = (ms2) => new Date(ms2).toISOString().slice(0, 10);
var list = (a) => a.join(", ");
var restoreConfig = (run) => run.config.splunk?.restore;
function restoreHolding(run) {
  return !!restoreConfig(run) && run.restore?.state !== "ready";
}
function restoreChoreDue(run, nowMs) {
  const rc = restoreConfig(run);
  if (!rc)
    return false;
  const st = run.restore;
  if (TERMINAL.has(run.status))
    return !st?.clearReminded;
  return !!st?.readyAt && !st.expiryWarned && nowMs - st.readyAt > RESTORE_WARN_DAYS * 864e5;
}
function restoreChores(run, nowMs) {
  const rc = restoreConfig(run);
  if (!rc)
    return;
  const st = run.restore ??= { state: "waiting", since: nowMs, checks: 0 };
  if (TERMINAL.has(run.status)) {
    if (st.clearReminded)
      return;
    st.clearReminded = true;
    const until = day(restoreExpiresAt(st.readyAt ?? rc.requestedAt));
    log(run, nowMs, "info", `When you no longer need the restored data, clear the DDAA restore of ${list(rc.indexes)} in Splunk (Settings \u203A Indexes \u203A the index \u203A Restore \u203A Clear), or press Clear restore on this run. Splunk removes it by itself around ${until}.`);
    return;
  }
  if (st.readyAt && !st.expiryWarned && nowMs - st.readyAt > RESTORE_WARN_DAYS * 864e5) {
    st.expiryWarned = true;
    log(run, nowMs, "warn", `The restored DDAA data goes away around ${day(restoreExpiresAt(st.readyAt))} (${RESTORE_KEEP_DAYS} days after it became searchable), and this run is still copying. Chunks not done by then find nothing.`);
  }
}
async function readJob(deps, id) {
  let status;
  try {
    status = await deps.api.jobStatus(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404)
      return { state: "error", error: "The search no longer exists." };
    return { state: "running" };
  }
  if (!isTerminalJobStatus(status))
    return { state: "running" };
  if (status !== "completed")
    return { state: "error", error: await deps.api.jobFailureReason(id).catch(quiet("engine/restore")) ?? `The search ${status}.` };
  try {
    return { state: "done", rows: (await deps.api.results(id, 100)).rows };
  } catch (e) {
    return { state: "error", error: errMessage(e) };
  }
}
function failRestore(run, st, now, message) {
  st.state = "failed";
  st.error = message;
  delete st.countJob;
  delete st.statusJobs;
  run.status = "failed";
  run.finishedAt = now;
  log(run, now, "error", message);
  return "failed";
}
async function markRestoreReady(run, deps, by) {
  const rc = restoreConfig(run);
  const now = deps.now();
  const st = run.restore ??= { state: "waiting", since: now, checks: 0 };
  st.state = "ready";
  st.readyAt = now;
  st.readyBy = by;
  delete st.countJob;
  delete st.statusJobs;
  const n4 = st.lastCount;
  const why = by === "status" ? "Splunk reports Success" : by === "user" ? "you chose Start copying now" : `the count rose to ${numText(n4)} events and held`;
  const message = `"${run.config.name}": the DDAA restore of ${list(rc.indexes)} is searchable (${why}). Copying now. Splunk keeps it until about ${day(restoreExpiresAt(now))}.`;
  log(run, now, "info", `Restore ready: ${why}. Copying now; Splunk keeps the restored data until about ${day(restoreExpiresAt(now))}.`);
  const notify = run.config.alert?.notify ?? [];
  if (!notify.length)
    return;
  try {
    const r = await queueAlert(deps.api, run, notify, now, { status: "restore_ready", message }, deps.markAlertSearches, { key: "restore_ready", claim: deps.claimAlert });
    st.alerted = { at: now, notified: r.ready.map((t) => t.id), ...r.problems.length ? { error: r.problems.join("; ") } : {} };
    if (r.ready.length)
      log(run, now, "info", `Restore-ready alert queued for ${r.ready.map(describeTarget).join(", ")} (${ALERT_DELAY_TEXT}).`);
    if (r.held)
      log(run, now, "info", `The restore-ready alert held back: ${heldReason(run, r)}.`);
    else if (r.problems.length)
      log(run, now, "warn", `Could not send the restore-ready alert to ${r.problems.join("; ")}.`);
  } catch (e) {
    st.alerted = { at: now, error: errMessage(e) };
    log(run, now, "warn", `Could not send the restore-ready alert: ${errMessage(e)}.`);
  }
}
async function stepRestore(run, deps) {
  const rc = restoreConfig(run);
  const now = deps.now();
  const st = run.restore ??= { state: "waiting", since: now, checks: 0 };
  if (st.state === "ready")
    return "ready";
  if (st.state === "failed")
    return "failed";
  if (!st.checks && !st.countJob && !st.nextAt) {
    log(run, now, "info", `Waiting for the DDAA restore of ${list(rc.indexes)} (${rc.via === "app" ? "asked for by the app" : "asked for in Splunk Web"}). The run checks Splunk every ${rc.pollMinutes} minutes and gives up after ${rc.maxWaitHours} hours; Splunk takes up to 24.`);
  }
  if (now - st.since > rc.maxWaitHours * 36e5) {
    return failRestore(run, st, now, `The DDAA restore was not searchable after ${rc.maxWaitHours} hours (last count ${st.lastCount?.toLocaleString("en-US") ?? "none"}). Check its status in Splunk (Settings \u203A Indexes \u203A the index \u203A Restore), then Retry the run, or start a new one with a longer wait.`);
  }
  const { earliest, latest } = run.config;
  if (!st.countJob && !st.statusJobs && now >= (st.nextAt ?? 0)) {
    const calls = 1 + (rc.statusDataset ? rc.indexes.length : 0);
    if (deps.canSpend && !deps.canSpend(calls + 1))
      return "wait";
    try {
      st.countJob = await deps.api.createJob(restoreCountQuery(rc.countDataset, rc.indexes), earliest, latest);
      if (rc.statusDataset) {
        st.statusJobs = {};
        for (const idx of rc.indexes)
          st.statusJobs[idx] = await deps.api.createJob(ddaaQuery(rc.statusDataset, idx), earliest, latest);
      }
    } catch (e) {
      st.error = `Could not start the restore check: ${errMessage(e)}`;
      st.nextAt = now + rc.pollMinutes * 6e4;
      log(run, now, "warn", st.error);
    }
    return "wait";
  }
  if (!st.countJob && !st.statusJobs)
    return "wait";
  const reads = [];
  if (st.countJob)
    reads.push({ read: await readJob(deps, st.countJob) });
  for (const [idx, id] of Object.entries(st.statusJobs ?? {}))
    reads.push({ index: idx, read: await readJob(deps, id) });
  if (reads.some((r) => r.read.state === "running"))
    return "wait";
  delete st.countJob;
  delete st.statusJobs;
  st.checks += 1;
  st.nextAt = now + rc.pollMinutes * 6e4;
  delete st.error;
  const statuses = reads.filter((r) => r.index);
  for (const r of statuses) {
    if (r.read.state !== "done")
      continue;
    const e = statusForRange(readRestores(r.read.rows), earliest, latest);
    if (!e?.status)
      continue;
    (st.splunk ??= {})[r.index] = e.status;
    if (e.id)
      (st.ids ??= {})[r.index] = e.id;
  }
  const bad = Object.entries(st.splunk ?? {}).find(([, s]) => s === "Failed" || s === "Expired" || s === "Cleared");
  if (bad)
    return failRestore(run, st, now, `Splunk reports the DDAA restore of ${bad[0]} as ${bad[1]}. Restore it again in Splunk (or with the walkthrough on New run), then Retry this run.`);
  const count = reads.find((r) => !r.index).read;
  if (count.state === "done") {
    const n4 = Number(count.rows[0]?.n ?? 0);
    if (Number.isFinite(n4)) {
      const v = countSaysReady(rc.baseline ?? 0, st.lastCount, n4, st.stable ?? 0);
      st.lastCount = n4;
      st.stable = v.stable;
      if (rc.indexes.every((i) => st.splunk?.[i] === "Success")) {
        await markRestoreReady(run, deps, "status");
        return "ready";
      }
      if (v.ready) {
        await markRestoreReady(run, deps, "count");
        return "ready";
      }
    }
  } else if (count.state === "error") {
    st.error = `The restore check's count failed: ${count.error}`;
    if (st.checks === 1 || st.checks % 6 === 0)
      log(run, now, "warn", st.error);
  }
  if (statuses.length && rc.indexes.every((i) => st.splunk?.[i] === "Success")) {
    await markRestoreReady(run, deps, "status");
    return "ready";
  }
  return "wait";
}
async function clearRestore(run, deps) {
  const rc = restoreConfig(run);
  const now = deps.now();
  if (!rc)
    return;
  const st = run.restore ??= { state: "waiting", since: now, checks: 0 };
  if (!rc.clearDataset) {
    st.cleared = { at: now, error: "This connection has no Clear call. Clear the restore in Splunk Web." };
    log(run, now, "warn", st.cleared.error);
    return;
  }
  const problems = [];
  for (const idx of rc.indexes) {
    try {
      await deps.api.createJob(ddaaQuery(rc.clearDataset, idx, { restoreId: st.ids?.[idx] ?? rc.restoreIds?.[idx] ?? "" }), run.config.earliest, run.config.latest);
    } catch (e) {
      problems.push(`${idx}: ${errMessage(e)}`);
    }
  }
  st.cleared = { at: now, ...problems.length ? { error: problems.join("; ") } : {} };
  log(run, now, problems.length ? "warn" : "info", problems.length ? `Clear restore: Splunk didn't take it for ${problems.join("; ")}. Clear it in Splunk Web.` : `Clear restore sent for ${list(rc.indexes)}. Splunk clears it in the background; check Settings \u203A Indexes \u203A Restore.`);
}

// shared/engine/collect.ts
var Refused = class extends Error {
};
var COLLECT_HOLD_POLL_MS = 3e4;
function hold(run, s, now, why, holdFor) {
  if (s.hold !== why)
    log(run, now, "warn", `On hold: ${why} Checked again every ${COLLECT_HOLD_POLL_MS / 1e3} seconds; Stop the run to give up.`);
  s.hold = why;
  s.holdFor = holdFor;
  s.holdSince ??= now;
  s.retryAt = now + COLLECT_HOLD_POLL_MS;
  return false;
}
function endHold(run, s, now) {
  log(run, now, "info", "No longer on hold: nothing of anyone else's is in the way in Stream now.");
  delete s.hold;
  delete s.holdSince;
  delete s.holdFor;
}
function collectPending(run) {
  return run.config.delivery === "collect" && run.collect?.state === "pending";
}
var sameVersion = (a, b) => !!a && !!b && (a.startsWith(b) || b.startsWith(a));
async function setupCollect(run, deps) {
  const cfg = run.config.collect;
  const s = run.collect ??= { state: "pending" };
  if (s.state === "ready")
    return true;
  if (s.state === "failed")
    return false;
  const now = deps.now();
  if ((s.retryAt ?? 0) > now)
    return false;
  try {
    if (!cfg)
      throw new Refused("This Stream Replay run has no Collector set.");
    const g = cfg.group;
    if (s.commit && !s.deployedAt) {
      const live = await deps.api.groupConfigVersion(g);
      if (live && !sameVersion(live, s.commit) && (!s.baseVersion || !sameVersion(live, s.baseVersion))) {
        log(run, deps.now(), "info", `Worker Group ${g} was deployed since the app committed ${s.commit.slice(0, 7)} (it now runs ${live.slice(0, 7)}), so the app didn't deploy its older commit over it.`);
        s.commit = live;
        s.deployedAt = deps.now();
        return false;
      }
      await deps.api.deployGroup(g, s.commit);
      s.deployedAt = deps.now();
      log(run, deps.now(), "info", `Deployed Worker Group ${g} (${s.commit.slice(0, 7)}), the commit with Collector ${s.jobId}.`);
      return false;
    }
    if (s.deployedAt) {
      const live = await deps.api.groupConfigVersion(g);
      const late = now - s.deployedAt > DEPLOY_WAIT_MS;
      if (!sameVersion(live, s.commit)) {
        if (late)
          ready(run, now, `Worker Group ${g} has not reported version ${s.commit?.slice(0, 7)} after ${DEPLOY_WAIT_MS / 6e4} minutes (it reports ${live ?? "nothing"}). Starting anyway.`, "warn");
        return s.state === "ready";
      }
      const w = await deps.api.groupWorkers(g).then((ws) => workersSettled(ws, s.commit), () => void 0);
      if (w && !w.ok) {
        delete s.settledAt;
        if (late) {
          ready(run, now, `Worker Group ${g} runs version ${s.commit?.slice(0, 7)}, but after ${DEPLOY_WAIT_MS / 6e4} minutes ${w.why}. Starting anyway; a chunk whose tasks fail can be re-run.`, "warn");
          return true;
        }
        if (s.settleWhy !== w.why)
          log(run, now, "info", `Waiting for Worker Group ${g} to settle after the deploy: ${w.why}.`);
        s.settleWhy = w.why;
        return false;
      }
      s.settledAt ??= now;
      const steady = !w || now - s.settledAt >= WORKERS_STEADY_MS;
      if (steady && now - s.deployedAt >= WORKERS_SETTLE_MIN_MS || late) {
        delete s.settledAt;
        delete s.settleWhy;
        ready(run, now, `Worker Group ${g} is running Collector ${s.jobId}${w ? ", and every Worker is healthy on the new version" : " (its Workers could not be read, so the app waited the minimum after the deploy)"}.`);
        return true;
      }
      return false;
    }
    if (cfg.land)
      await prepareDatasets(run, deps, cfg);
    const land = cfg.land;
    const wantOut = land?.kind === "lake" && cfg.output && isAppLakeOutput(cfg.output) ? { ...buildLakeOutput(land.dataset, land.create?.format), id: cfg.output } : void 0;
    let haveOut;
    if (cfg.output) {
      const outputs = await deps.api.streamOutputs(g);
      haveOut = outputs.find((o) => String(o.id) === cfg.output);
      if (!haveOut && !wantOut)
        throw new Refused(`Worker Group ${g} has no Destination ${cfg.output}.`);
      if (cfg.pipeline && !await deps.api.streamPipelineExists(g, cfg.pipeline))
        throw new Refused(`Worker Group ${g} has no Pipeline ${cfg.pipeline}.`);
    }
    const outSame = !wantOut || sameLakeOutput(haveOut, wantOut);
    const id = collectorId(cfg.source);
    s.jobId = id;
    const have = await deps.api.savedCollector(g, id);
    const isSaved = cfg.source.kind === "saved";
    const spec = ownRuleset(cfg.source);
    const wantRs = spec ? buildAppRuleset(spec) : void 0;
    const haveRs = wantRs ? await deps.api.streamBreaker(g, String(wantRs.id)) : void 0;
    const rsSame = !wantRs || sameRuleset(haveRs, wantRs);
    const runRules = isSaved ? collectorRulesets(cfg.source) : [];
    if (isSaved) {
      if (!have)
        throw new Refused(`Worker Group ${g} has no saved Collector ${id}.`);
      if (have.type !== "collection")
        throw new Refused(`${id} in Worker Group ${g} is not a Collector.`);
      if (outSame && !s.outputSaved && rsSame && !s.rulesetSaved) {
        ready(run, now, `Using Collector ${id} (${have.collector?.type ?? "collector"}) in Worker Group ${g}${runRules.length ? `, breaking events with ${runRules.join(", ")} for this run (the saved Collector keeps its own Event Breakers)` : ""}${target(cfg)}. Nothing changed in Stream.`);
        return true;
      }
    }
    if (cfg.source.kind === "s3") {
      const cloud = await deps.api.groupCloud(g).catch(quiet("engine/collect"));
      if (cloud?.provider === "azure")
        throw new Refused(`Worker Group ${g} runs on Azure, and Azure-based Workers have no AWS identity, so the S3 Collector couldn't sign in with a role. Save an S3 Collector with access keys (or a secret) in Stream and choose A saved Collector, or use an AWS-based group.`);
    }
    const want = cfg.source.kind === "saved" ? void 0 : buildCollector(cfg.source, `Saved by the Chunker app for Stream Replay (first used by run ${run.config.name}).`);
    const jobsSame = !want || !!have && sameCollector(have, want);
    if (want && have && !jobsSame && !s.saved) {
      const rec = await deps.objectRecord?.(g, "collector", id).catch(quiet("engine/collect"));
      if (rec?.keep || /^Made in Chunker/.test(String(have.description ?? ""))) {
        return hold(run, s, now, `Worker Group ${g} already has a Collector ${id} that is kept (made with Create Collector, or marked Keep on the Stream map), and it reads something else, so the app won't change it. Rename or remove it in Stream, or pick it as A saved Collector, and the run carries on by itself.`, "commit");
      }
    }
    const resumeCommit = (!!s.saved || !!s.rulesetSaved || !!s.outputSaved) && jobsSame && rsSame && outSame;
    const note2 = (savedJobs, savedRules) => deps.noteObjects?.([
      ...isSaved ? [] : [{ group: g, kind: "collector", id, saved: savedJobs }],
      ...collectorRulesets(cfg.source).map((r) => ({ group: g, kind: "ruleset", id: r, saved: savedRules && r === wantRs?.id })),
      ...wantOut ? [{ group: g, kind: "lake", id: String(wantOut.id) }] : []
    ], run);
    if (jobsSame && rsSame && outSame && !resumeCommit) {
      if (s.hold)
        endHold(run, s, now);
      await note2(false, false);
      ready(run, now, `Using Collector ${id}${wantRs ? ` and Event Breaker ruleset ${String(wantRs.id)}` : ""}${wantOut ? ` and Lake Destination ${String(wantOut.id)}` : ""}, saved by an earlier run, in Worker Group ${g}${target(cfg)}. Nothing changed in Stream.`);
      return true;
    }
    const writesJobs = !jobsSame || !!s.saved;
    const writesRules = !rsSame || !!s.rulesetSaved;
    const writesOuts = !outSame || !!s.outputSaved;
    const mine = (p) => writesJobs && isJobsFile(p) || writesRules && isBreakersFile(p) || writesOuts && isOutputsFile(p);
    const wroteBefore = (p) => !!s.saved && isJobsFile(p) || !!s.rulesetSaved && isBreakersFile(p) || !!s.outputSaved && isOutputsFile(p);
    const what = `its ${[writesJobs ? "Collector" : "", wantRs && writesRules ? "Event Breaker ruleset" : "", writesOuts ? "Lake Destination" : ""].filter(Boolean).join(" and ") || "Collector"}`;
    const before = await deps.api.versionStatus(g);
    const theirs = (before ? statusPaths(before) : []).filter((p) => p.startsWith(`groups/${g}/`));
    const shared = theirs.filter((p) => !wroteBefore(p) && (mine(p) || !!wantRs && isBreakersFile(p)));
    if (shared.length)
      return hold(run, s, now, `Worker Group ${g} has someone else's uncommitted changes in ${shortFiles(shared, g)}, the file${shared.length === 1 ? "" : "s"} the app would commit ${what} in. Cribl commits whole files, so committing now would take their change along. Commit or undo it in Stream and the run carries on by itself.`, "commit");
    s.baseVersion = await deps.api.groupConfigVersion(g);
    const changed = s.baseVersion ? await deps.api.filesChangedSince(g, s.baseVersion).catch(quiet("engine/collect")) : void 0;
    const others = undeployedChanges(g, changed, before);
    if (others.length)
      return hold(run, s, now, `Worker Group ${g} has changes committed but not deployed (${shortFiles(others, g)}). A deploy makes every commit up to it live, so deploying ${what} would make those live too. Deploy or revert them in Stream and the run carries on by itself.`, "deploy");
    if (resumeCommit && s.wroteDiffs) {
      const now2 = await diffPrints(deps.api, g, Object.keys(s.wroteDiffs));
      const edited = Object.keys(s.wroteDiffs).filter((f) => now2[f] !== s.wroteDiffs[f]);
      if (edited.length)
        return hold(run, s, now, `${shortFiles(edited, g)} in Worker Group ${g} changed since the app wrote ${what} there, perhaps by someone else. Cribl commits whole files, so committing now would take that change along. Commit or undo it in Stream and the run carries on by itself.`, "commit");
    }
    if (s.hold)
      endHold(run, s, now);
    if (!resumeCommit) {
      const rulesNow = !!wantRs && !rsSame;
      const jobsNow = !jobsSame;
      const outsNow = !outSame;
      if (rulesNow)
        s.rulesetSaved = true;
      if (jobsNow)
        s.saved = true;
      if (outsNow) {
        s.outputSaved = true;
        if (!s.createdOutputs?.includes(String(wantOut.id)) && !haveOut)
          (s.createdOutputs ??= []).push(String(wantOut.id));
      }
      await deps.checkpoint?.(run);
      if (wantRs && rulesNow) {
        await deps.api.saveBreaker(g, wantRs, !!haveRs);
        log(run, deps.now(), "info", `${haveRs ? "Updated" : "Made"} Event Breaker ruleset ${String(wantRs.id)} in Worker Group ${g} (${rulesetWhat(spec)}).`);
      }
      if (jobsNow)
        await deps.api.saveCollector(g, want, !!have);
      if (outsNow) {
        await deps.api.putStreamOutput(g, wantOut);
        log(run, deps.now(), "info", `${haveOut ? "Updated" : "Added"} Cribl Lake Destination ${String(wantOut.id)} in Worker Group ${g}, writing to Lake dataset ${land.dataset}${land.kind === "lake" && land.create?.format === "parquet" ? " as Parquet" : ""}. It stays for later runs; the Stream map lists it.`);
      }
      await note2(jobsNow, rulesNow);
    }
    const after = await deps.api.versionStatus(g);
    if (!resumeCommit) {
      const files = (after ? statusPaths(after) : []).filter((p) => p.startsWith(`groups/${g}/`) && mine(p) && !theirs.includes(p));
      if (files.length) {
        s.wroteDiffs = await diffPrints(deps.api, g, files);
        await deps.checkpoint?.(run);
      }
    }
    const ours = (after ? statusPaths(after) : []).filter((p) => p.startsWith(`groups/${g}/`) && mine(p) && (wroteBefore(p) || !theirs.includes(p)));
    const leftAlone = (after ? statusPaths(after) : []).filter((p) => p.startsWith(`groups/${g}/`) && !ours.includes(p));
    if (!resumeCommit && !jobsSame && cfg.source.kind !== "saved")
      log(run, deps.now(), "info", `${have ? "Updated" : "Saved"} Collector ${id} in Worker Group ${g} (${cfg.source.kind === "lake" ? `Cribl Lake dataset ${cfg.source.dataset}` : `S3 bucket ${cfg.source.bucket}${cfg.source.path ? `, path ${cfg.source.path}` : ""}, ${cfg.source.assumeRoleArn ? "assuming the role you gave" : "with the Workers' IAM role"}`}${collectorRulesets(cfg.source).length ? `, Event Breakers ${collectorRulesets(cfg.source).join(", ")}` : ""}).`);
    if (!ours.length) {
      ready(run, deps.now(), `Collector ${id} has nothing to commit in Worker Group ${g}; starting now.`);
      return true;
    }
    const since = s.baseVersion ? await deps.api.filesChangedSince(g, s.baseVersion).catch(quiet("engine/collect")) : void 0;
    const lateOthers = undeployedChanges(g, since, after);
    if (lateOthers.length)
      return hold(run, s, deps.now(), `Worker Group ${g} got changes committed but not deployed (${shortFiles(lateOthers, g)}) while the app saved ${what}. A deploy makes every commit up to it live, so the app waits. Deploy or revert them in Stream and the run carries on by itself.`, "deploy");
    const named2 = [writesJobs ? `Collector ${id}` : "", wantRs && writesRules ? `Event Breaker ruleset ${String(wantRs.id)}` : "", writesOuts && wantOut ? `Lake Destination ${String(wantOut.id)}` : ""].filter(Boolean).join(" and ");
    const commit = await deps.api.commitFiles(g, ours, `Chunker: ${named2} for Stream Replay run ${run.config.name}`);
    if (!commit) {
      ready(run, deps.now(), `Collector ${id} was already committed in Worker Group ${g}; starting now.`);
      return true;
    }
    s.commit = commit;
    await deps.checkpoint?.(run);
    await deps.api.deployGroup(g, commit);
    s.deployedAt = deps.now();
    delete s.error;
    delete s.errorSince;
    delete s.retries;
    log(run, deps.now(), "info", `Committed only ${shortFiles(ours, g)} and deployed Worker Group ${g} (${commit.slice(0, 7)}).${leftAlone.length ? ` Left ${leftAlone.length === 1 ? "1 other uncommitted file" : `${leftAlone.length} other uncommitted files`} in ${g} as ${leftAlone.length === 1 ? "it was" : "they were"} (${shortFiles(leftAlone.slice(0, 3), g)}${leftAlone.length > 3 ? ", \u2026" : ""}).` : ""} The run starts once the group runs it.`);
    return false;
  } catch (e) {
    if (!(e instanceof Refused) && isTransient(e)) {
      s.errorSince ??= now;
      if (now - s.errorSince <= CREATE_RETRY_MS) {
        const tries = s.retries = (s.retries ?? 0) + 1;
        s.error = `Trying again (attempt ${tries + 1}): ${errMessage(e)}`;
        s.retryAt = now + backoffMs(tries, 5e3, 12e4);
        if (tries === 1)
          log(run, now, "warn", `Could not set up the Collector yet (${errMessage(e)}). Trying again for up to ${CREATE_RETRY_MS / 6e4} minutes.`);
        return false;
      }
    }
    s.state = "failed";
    s.error = e instanceof Refused ? e.message : `Could not set up the Collector: ${permissionHint(errMessage(e)) ?? errMessage(e)}`;
    setFinal(run, "failed", now);
    log(run, now, "error", s.error);
    return false;
  }
}
async function diffPrints(api, group, files) {
  const out = {};
  for (const f of files)
    out[f] = confHash(await api.versionDiff(group, f).catch(quiet("engine/collect")) ?? null);
  return out;
}
function target(cfg) {
  if (cfg.land)
    return `, landing in ${landText(cfg.land)} through Destination ${cfg.output}`;
  return cfg.output ? `, sending straight to Destination ${cfg.output}${cfg.pipeline && cfg.pipeline !== "passthru" ? ` through Pipeline ${cfg.pipeline}` : ""}` : ", sending through the group's Routes";
}
var isOutputsFile = (path) => /(^|\/)local\/cribl\/outputs\.yml$/.test(path);
function sameLakeOutput(have, want) {
  return !!have && have.type === want.type && have.destPath === want.destPath && (have.format ?? "json") === want.format && have.dynamicDataset !== true;
}
async function prepareDatasets(run, deps, cfg) {
  const land = cfg.land;
  const s = run.collect;
  const key = `${land.kind}:${land.dataset}`;
  if (land.kind === "lakehouse") {
    if (land.create && !s.createdDatasets?.includes(key)) {
      if (!land.engine)
        throw new Refused("Choose the Lakehouse engine for the new dataset.");
      const range = newDatasetRange(run.config.earliest, Math.floor(deps.now() / 1e3));
      const made = await deps.api.createSearchDataset(land.dataset, land.engine, land.create.retentionDays, `Created by the Chunker app for Stream Replay run ${run.config.name}.`, range);
      (s.createdDatasets ??= []).push(key);
      await deps.checkpoint?.(run);
      log(run, deps.now(), "info", made ? `Created Lakehouse dataset ${land.dataset} on engine ${land.engine} (${land.create.retentionDays} days retention, expecting events from ${range.earliest} on, so the replay keeps its own times).` : `Lakehouse dataset ${land.dataset} already exists; using it as it is.`);
    }
    if (land.widen && !s.widened?.includes(land.dataset)) {
      await deps.api.setDatasetEarliest(land.dataset, land.widen);
      (s.widened ??= []).push(land.dataset);
      await deps.checkpoint?.(run);
      log(run, deps.now(), "info", `Widened Lakehouse dataset ${land.dataset} to expect events from ${land.widen} on, so older events keep their own time.`);
    }
    return;
  }
  if (land.create && !s.createdDatasets?.includes(key)) {
    const datatypes = land.datatype ? [land.datatype] : void 0;
    const made = await createLakeDatasetLogged(run, deps, land.lakeId ?? "default", land.dataset, { retentionDays: land.create.retentionDays, searchVersion: land.create.searchVersion, format: land.create.format }, `Created by the Chunker app for Stream Replay run ${run.config.name}.`, datatypes);
    (s.createdDatasets ??= []).push(key);
    await deps.checkpoint?.(run);
    log(run, deps.now(), "info", made ? `Created Lake dataset ${land.dataset} (${land.create.retentionDays} days retention, ${land.create.format ?? "json"}${land.datatype ? `, Search reads it as ${land.datatype}` : ""}).` : `Lake dataset ${land.dataset} already exists; using it as it is.`);
  }
}
function ready(run, now, message, level = "info") {
  const s = run.collect;
  s.state = "ready";
  delete s.error;
  delete s.errorSince;
  delete s.retries;
  delete s.retryAt;
  log(run, now, level, message);
}
function collectApi(api, run) {
  const cfg = run.config.collect;
  const g = cfg.group;
  const a = Object.create(api);
  const jobId = () => run.collect?.jobId ?? collectorId(cfg.source);
  a.createJob = async (_query, earliest, latest) => {
    const job = await api.savedCollector(g, jobId());
    if (!job)
      throw new ApiError(404, `Worker Group ${g} has no saved Collector ${jobId()} any more.`);
    return api.runCollectJob(g, runBody(job, cfg, Number(earliest), Number(latest)));
  };
  a.jobState = async (id) => ({ status: collectStatus(await api.collectJob(g, id)) });
  a.jobStates = async () => /* @__PURE__ */ new Map();
  a.jobFailure = async (id) => {
    const info = await api.collectJob(g, id).catch(quiet("engine/collect"));
    const errors = await api.collectJobErrors(g, id);
    const t = info?.tasks;
    const counts = t && (t.failed || t.orphaned) ? ` ${t.failed ?? 0} of ${t.count ?? "?"} tasks failed${t.orphaned ? `, ${t.orphaned} orphaned` : ""}.` : "";
    const detail = errors ?? info?.reason;
    const src = cfg.source.kind === "s3" ? cfg.source : void 0;
    const advice = collectErrorAdvice(detail, { group: g, bucket: src?.bucket, roleArn: src?.assumeRoleArn });
    return { reason: `The Collector job ${info?.state ?? "failed"} in Worker Group ${g}.${counts}${detail ? ` ${/[.!?)]$/.test(detail) ? detail : `${detail}.`}` : ""}${advice ? ` ${advice}` : ""}`, provisioning: false };
  };
  a.cancelJob = (id) => api.cancelCollectJob(g, id);
  a.jobProgress = async () => void 0;
  a.resultCount = async () => void 0;
  a.sendMetrics = async (id) => {
    const info = await api.collectJob(g, id);
    const nothing = (info.tasks?.finished ?? 0) === 0 && !info.events;
    return { sent: info.events ?? (nothing ? 0 : void 0), dropped: nothing ? 0 : void 0, bytesIn: info.bytes, eventsIn: info.events };
  };
  a.readStats = async (id) => {
    const info = await api.collectJob(g, id).catch(quiet("engine/collect"));
    return { bytes: info?.bytes, events: info?.events };
  };
  return a;
}

// shared/stream/cleanupPlan.ts
var cleanupAsks = (run) => run.config.cleanupApproval !== void 0;
var atStart = (run) => run.config.cleanupApproval === "approved";
var routingMode = (run, s) => {
  const r = routedTargets(run.config).find((t) => t.key === s.key)?.send.routing;
  if (s.shared)
    return s.cleanupMode ?? r?.reuseCleanup ?? "keep";
  return s.cleanupMode ?? r?.cleanup ?? "remove";
};
function routingChanges(run, s) {
  if (s.cleanup !== "pending" && s.cleanup !== "running")
    return false;
  const mode = routingMode(run, s);
  if (mode === "keep")
    return false;
  return s.shared ? s.state === "ready" || !!s.written && !s.reused : !!s.written;
}
var decided = (run, id) => run.cleanupDecisions?.[id];
function taskApproved(run, id) {
  const d = decided(run, id);
  return d ? d.approved : !cleanupAsks(run) || atStart(run);
}
var routingTaskId = (s) => `routing:${s.group}:${s.key}`;
var scaleTaskId = (group) => `scale:${group}`;
var collectorTaskId = (group, id) => `collector:${group}/${id}`;
var routingMayRun = (run, s) => !routingChanges(run, s) || taskApproved(run, routingTaskId(s));
function cleanupTasks(run) {
  const out = [];
  const state = (id, done) => {
    if (done)
      return "done";
    const d = decided(run, id);
    return d ? d.approved ? "approved" : "kept" : !cleanupAsks(run) || atStart(run) ? "approved" : "proposed";
  };
  for (const s of run.streamSetup ?? []) {
    const id = routingTaskId(s);
    const done = s.cleanup === "completed";
    if (!done && !routingChanges(run, s) && !decided(run, id))
      continue;
    if (done && !decided(run, id) && cleanupAsks(run) && !atStart(run))
      continue;
    const mode = routingMode(run, s);
    const verb = mode === "disable" ? "Turn off" : "Remove";
    const lines = [
      `${verb} ${s.shared ? "reusable " : ""}Route ${s.routeId}${s.shared ? " (only when no other run uses it)" : ""}.`,
      ...s.routerId && mode === "remove" ? [`Remove Output Router ${s.routerId}.`] : [],
      ...mode === "remove" ? (s.createdOutputs ?? []).map((o) => `Remove Lake Destination ${o}, unless something else sends to it (its dataset is kept).`) : [],
      `Then you commit and deploy ${s.group} in Stream: the app never commits a Route change itself.`
    ];
    out.push({ id, kind: "routing", group: s.group, title: `${verb} the run's Route in ${s.group}`, lines, state: state(id, done), ...decided(run, id) ? { decision: decided(run, id) } : {} });
  }
  const sc = run.scale;
  if (sc && (restoreOwed(sc) || sc.state === "restored" || decided(run, scaleTaskId(sc.group)))) {
    const id = scaleTaskId(sc.group);
    out.push({
      id,
      kind: "scale",
      group: sc.group,
      title: `Put ${sc.group}'s size back`,
      lines: [
        `Change Worker Group ${sc.group} from ${mbpsOf(sc.to)} MB/s back to ${mbpsOf(sc.from)} MB/s (unless someone changed it meanwhile). Cribl.Cloud bills the bigger size until then.`,
        ...sc.restoreBy ? [`The safety limit chosen at Start puts it back by ${new Date(sc.restoreBy).toISOString().slice(0, 16).replace("T", " ")} UTC anyway.`] : []
      ],
      state: state(id, sc.state === "restored"),
      ...decided(run, id) ? { decision: decided(run, id) } : {}
    });
  }
  const c = run.config.collect;
  if (c && run.collect?.saved && run.collect.jobId && isAppId(run.collect.jobId)) {
    const id = collectorTaskId(c.group, run.collect.jobId);
    out.push({
      id,
      kind: "collector",
      group: c.group,
      title: `Remove Collector ${run.collect.jobId}`,
      lines: [
        `Remove the Collector the app saved in ${c.group}, once no run uses it (a later run to the same source saves it again).`,
        `The automatic cleanup does it in the hours Settings > Stream cleanup allows: it commits only jobs.yml and deploys ${c.group}, and waits instead when someone else's change is pending there.`
      ],
      state: state(id, false),
      ...decided(run, id) ? { decision: decided(run, id) } : {}
    });
  }
  return out;
}
function openCleanup(run, terminal) {
  return terminal && run.config.cleanupApproval === "ask" ? cleanupTasks(run).filter((t) => t.state === "proposed") : [];
}
function decideCleanup(run, approve, by, now, ids, atStart2 = false) {
  const tasks = cleanupTasks(run).filter((t) => t.state !== "done" && (ids ? ids.includes(t.id) : t.state === "proposed" || !approve && t.state === "approved"));
  if (!tasks.length)
    return [];
  run.cleanupDecisions = { ...run.cleanupDecisions };
  for (const t of tasks)
    run.cleanupDecisions[t.id] = { approved: approve, at: now, ...by ? { by } : {}, ...atStart2 ? { atStart: atStart2 } : {} };
  return tasks;
}
function approvedCollectors(run) {
  if (!cleanupAsks(run))
    return [];
  return cleanupTasks(run).filter((t) => t.kind === "collector" && t.state === "approved").map((t) => ({ group: t.group, id: t.id.slice(`collector:${t.group}/`.length) }));
}

// shared/engine/scale.ts
var size = (rate) => `${mbpsOf(rate)} MB/s (${numText(rate)} GB a day)`;
var SCALE_LOCK_MS = 6e4;
function liveHolders(h, now, except) {
  return Object.entries(h?.holders ?? {}).filter(([id, by]) => id !== except && by > now).map(([id]) => id);
}
function liveHoldersMap(h, now) {
  return Object.fromEntries(Object.entries(h?.holders ?? {}).filter(([, by]) => by > now));
}
async function dropHolder(deps, group, runId, now) {
  const h = await deps.scaleHolds?.get(group).catch(quiet("engine/scale"));
  if (!h?.holders[runId])
    return;
  const holders = liveHoldersMap(h, now);
  delete holders[runId];
  await (Object.keys(holders).length ? deps.scaleHolds.put({ ...h, holders, at: now }) : deps.scaleHolds.delete(group)).catch(quiet("engine/scale"));
}
var runsText = (ids) => `${ids.slice(0, 3).join(", ")}${ids.length > 3 ? ` and ${ids.length - 3} more` : ""}`;
async function lockScale(deps, group) {
  if (!deps.scaleHolds || !deps.lock)
    return void 0;
  const release = await deps.lock(`scale/${group}`, SCALE_LOCK_MS);
  return release ?? false;
}
function scalePending(run) {
  const want = run.config.delivery === "collect" ? run.config.collect?.scale : void 0;
  if (!want)
    return false;
  const s = run.scale;
  return !s || s.state === "pending" || s.state === "waiting";
}
async function stepScale(run, deps) {
  const want = run.config.collect?.scale;
  const group = run.config.collect?.group;
  if (!want || !group)
    return true;
  const now = deps.now();
  if (run.scale && (run.scale.retryAt ?? 0) > now && run.scale.state === "pending")
    return false;
  if (run.scale && run.scale.state === "waiting" && (run.scale.checkedAt ?? 0) + SCALE_POLL_MS > now)
    return false;
  if (deps.canSpend && !deps.canSpend(3))
    return false;
  try {
    if (!run.scale || run.scale.state === "pending") {
      const release = await lockScale(deps, group);
      if (release === false)
        return false;
      try {
        return await scaleUp(run, deps, group, want, now);
      } finally {
        await release?.();
      }
    }
    return await waitReady(run, deps, group, now);
  } catch (e) {
    return scaleFailed(run, deps, group, want, now, e);
  }
}
async function scaleUp(run, deps, group, want, now) {
  {
    {
      const sz = await deps.api.groupSize(group);
      if (!sz?.managed || !sz.estimatedIngestRate) {
        run.scale = { group, from: sz?.estimatedIngestRate ?? 0, to: want.to, state: "skipped", note: `${group} is not a Cribl-managed group, so its size can't be changed from here.` };
        log(run, now, "warn", `Scale up skipped: ${run.scale.note} The run goes on at the size it has.`);
        return true;
      }
      const hours = Math.min(48, Math.max(1, want.maxHours ?? SCALE_MAX_HOURS));
      const restoreBy = run.scale?.restoreBy ?? now + hours * 36e5;
      const hold2 = await deps.scaleHolds?.get(group);
      const current = hold2 && hold2.to === sz.estimatedIngestRate ? hold2 : void 0;
      const others = liveHolders(current, now, run.id);
      const original = others.length || current?.holders[run.id] ? current.from : sz.estimatedIngestRate;
      if (run.scale?.requestedAt && run.scale.from && sz.estimatedIngestRate === want.to) {
        run.scale.applied = true;
        run.scale.state = "waiting";
        run.scale.checkedAt = now;
        await deps.scaleHolds?.put({ group, from: current?.from ?? run.scale.from, to: sz.estimatedIngestRate, holders: { ...liveHoldersMap(current, now), [run.id]: restoreBy }, at: now });
        return false;
      }
      if (sz.estimatedIngestRate >= want.to && (others.length || current && current.from < sz.estimatedIngestRate)) {
        run.scale = { group, from: original, to: sz.estimatedIngestRate, state: "waiting", joined: true, applied: true, before: sz.processes, target: processesFor(sz.estimatedIngestRate) ?? 0, requestedAt: now, checkedAt: now, restoreBy };
        await deps.checkpoint?.(run);
        await deps.scaleHolds.put({ group, from: original, to: sz.estimatedIngestRate, holders: { ...liveHoldersMap(current, now), [run.id]: restoreBy }, at: now });
        log(run, now, "info", `Worker Group ${group} is already scaled up to ${size(sz.estimatedIngestRate)}${others.length ? ` for ${runsText(others)}` : ""}; this run shares it. The group goes back to ${size(original)} when the last run using it ends. The first chunk starts once the Workers are healthy.`);
        return false;
      }
      if (sz.estimatedIngestRate >= want.to) {
        run.scale = { group, from: sz.estimatedIngestRate, to: want.to, state: "skipped", note: `${group} is already ${size(sz.estimatedIngestRate)}.` };
        log(run, now, "info", `Scale up not needed: ${run.scale.note}`);
        await fill(run, deps, sz.processes, now);
        return true;
      }
      run.scale = { group, from: original, to: want.to, state: "pending", ...run.scale?.tries ? { tries: run.scale.tries } : {}, ...others.length ? { joined: true } : {}, before: sz.processes, target: processesFor(want.to) ?? 0, requestedAt: now, restoreBy };
      run.scale.applied = true;
      await deps.checkpoint?.(run);
      await deps.scaleHolds?.put({ group, from: original, to: want.to, holders: { ...liveHoldersMap(current, now), [run.id]: restoreBy }, at: now });
      await deps.api.resizeGroup(group, want.to);
      run.scale.state = "waiting";
      run.scale.checkedAt = now;
      log(run, now, "info", others.length ? `Scaling Worker Group ${group} further up from ${size(sz.estimatedIngestRate)} (set for ${runsText(others)}) to ${size(want.to)} for this run. The group goes back to ${size(original)} when the last run using it ends, or by ${new Date(restoreBy).toISOString().slice(0, 16).replace("T", " ")} UTC at the latest.` : `Scaling Worker Group ${group} up from ${size(run.scale.from)} to ${size(want.to)} for this run. The first chunk starts once the new Workers are healthy (usually a few minutes). The original size is put back when the run ends, or by ${new Date(restoreBy).toISOString().slice(0, 16).replace("T", " ")} UTC at the latest.`);
      return false;
    }
  }
}
async function waitReady(run, deps, group, now) {
  {
    const s = run.scale;
    s.checkedAt = now;
    const [ws, version] = await Promise.all([deps.api.groupWorkers(group), deps.api.groupConfigVersion(group).catch(quiet("engine/scale"))]);
    const r = workersReady(ws, s.target ?? 0, s.before ?? 0, version);
    const grew = r.processes !== s.processes || r.healthy !== s.workers;
    s.processes = r.processes;
    s.workers = r.healthy;
    if (grew)
      log(run, now, "info", `Worker Group ${group}: ${r.healthy} healthy ${r.healthy === 1 ? "Worker" : "Workers"}, ${r.processes} Worker Processes${s.target ? ` of ${s.target}` : ""}.`);
    if (!r.ready) {
      delete s.steadySince;
      if (now - (s.requestedAt ?? now) < SCALE_READY_MS)
        return false;
      s.state = "ready";
      s.timedOut = true;
      s.readyAt = now;
      log(run, now, "warn", `The new Workers in ${group} were not all ready after ${Math.round(SCALE_READY_MS / 6e4)} minutes (${r.processes} Worker Processes${s.target ? ` of ${s.target}` : ""}), so the run starts now. More Workers join as Cribl.Cloud adds them.`);
      await fill(run, deps, Math.max(r.processes, s.target ?? 0), now);
      return true;
    }
    s.steadySince ??= now;
    if (now - s.steadySince < SCALE_STEADY_MS)
      return false;
    s.state = "ready";
    s.readyAt = now;
    log(run, now, "info", `Worker Group ${group} is ready at ${size(s.to)}: ${r.healthy} healthy Workers, ${r.processes} Worker Processes, after ${Math.round((now - (s.requestedAt ?? now)) / 1e3)} seconds.`);
    await fill(run, deps, r.processes, now);
    return true;
  }
}
async function scaleFailed(run, deps, group, want, now, e) {
  {
    const msg = errMessage(e);
    const s = run.scale;
    if (s && s.state === "pending" && s.applied) {
      const sz = await deps.api.groupSize(group).catch(quiet("engine/scale"));
      if (sz?.estimatedIngestRate === want.to) {
        s.state = "waiting";
        s.checkedAt = now;
        delete s.retryAt;
        log(run, now, "info", `The resize of ${group} answered with an error (${msg}), but the group now has ${size(want.to)}: waiting for the new Workers.`);
        return false;
      }
      s.applied = false;
      s.tries = (s.tries ?? 0) + 1;
      if (s.tries < 2) {
        s.retryAt = now + SCALE_POLL_MS;
        log(run, now, "warn", `Could not scale ${group} up (${msg}). Trying again in ${SCALE_POLL_MS / 1e3} seconds.`);
        return false;
      }
      s.state = "failed";
      s.error = msg;
      log(run, now, "warn", `Could not scale ${group} up (${msg}). The run goes on at ${size(s.from)}.`);
      await dropHolder(deps, group, run.id, now);
      return true;
    }
    if (!s) {
      run.scale = { group, from: 0, to: want.to, state: "failed", error: msg };
      log(run, now, "warn", `Could not read ${group}'s size to scale it up (${msg}). The run goes on at the size it has.`);
      return true;
    }
    s.error = msg;
    return false;
  }
}
async function fill(run, deps, processes, now) {
  if (!run.config.collect?.scale?.fill || !run.config.collect.group)
    return;
  const limits = await deps.api.jobLimits(run.config.collect.group).catch(() => jobLimitsOf(void 0));
  const want = Math.min(CONCURRENCY_LIMIT, slotsOf(processes, limits).jobsToFill);
  if (want <= run.config.concurrency)
    return;
  if (run.scale)
    run.scale.concurrencyFrom = run.config.concurrency;
  log(run, now, "info", `${want} Collector runs at a time (was ${run.config.concurrency}), to fill the ${slotsOf(processes, limits).slots} task slots of ${processes} Worker Processes.`);
  run.config.concurrency = want;
}
function scaleRestoreDue(run, now, terminal) {
  const s = run.scale;
  if (!restoreOwed(s))
    return false;
  if ((s.retryAt ?? 0) > now)
    return false;
  return terminal && taskApproved(run, scaleTaskId(s.group)) || s.restoreBy !== void 0 && now >= s.restoreBy;
}
async function restoreScale(run, deps) {
  const s = run.scale;
  if (!s || !restoreOwed(s))
    return;
  const now = deps.now();
  const early = s.restoreBy !== void 0 && now >= s.restoreBy && run.status !== "completed" && run.status !== "completed_with_errors" && run.status !== "failed" && run.status !== "canceled";
  const release = await lockScale(deps, s.group);
  if (release === false) {
    s.retryAt = now + SCALE_POLL_MS;
    return;
  }
  s.state = "restoring";
  try {
    const sz = await deps.api.groupSize(s.group);
    let target2 = s;
    const hold2 = deps.scaleHolds ? await deps.scaleHolds.get(s.group) : void 0;
    if (hold2?.holders[run.id] !== void 0) {
      const holders = liveHoldersMap(hold2, now);
      delete holders[run.id];
      const others = Object.keys(holders);
      if (others.length && hold2.to === sz?.estimatedIngestRate) {
        await deps.scaleHolds.put({ ...hold2, holders, at: now });
        s.state = "kept";
        s.applied = false;
        s.handedTo = others;
        delete s.error;
        delete s.retryAt;
        s.note = `${runsText(others)} still ${others.length === 1 ? "uses" : "use"} the bigger size, so the last of them puts ${s.group} back to ${size(hold2.from)}.`;
        log(run, now, "info", `Scale up: ${s.note}`);
        return;
      }
      target2 = { from: hold2.from, to: hold2.to };
      s.from = hold2.from;
      s.to = hold2.to;
    }
    const plan = restorePlan(target2, sz?.estimatedIngestRate);
    const done = async () => {
      if (hold2?.holders[run.id] !== void 0)
        await deps.scaleHolds.delete(s.group).catch(quiet("engine/scale"));
    };
    if (plan === "changed") {
      s.state = "kept";
      s.applied = false;
      s.note = `Someone changed ${s.group}'s size to ${sz?.estimatedIngestRate ? size(sz.estimatedIngestRate) : "another size"} while the run ran, so the app left it as it is.`;
      log(run, now, "warn", `Scale up: ${s.note}`);
      await done();
      return;
    }
    if (plan === "restore")
      await deps.api.resizeGroup(s.group, s.from);
    await done();
    s.state = "restored";
    s.applied = false;
    s.restoredAt = now;
    delete s.error;
    delete s.retryAt;
    if (early && s.concurrencyFrom !== void 0 && run.config.concurrency > s.concurrencyFrom)
      run.config.concurrency = s.concurrencyFrom;
    log(run, now, "info", early ? `Put Worker Group ${s.group} back to ${size(s.from)}: the run's safety deadline passed while it still runs. It goes on at the original size.` : `Put Worker Group ${s.group} back to ${size(s.from)}. Cribl.Cloud removes the extra Workers over the next few minutes.`);
  } catch (e) {
    const msg = errMessage(e);
    s.restoreTries = (s.restoreTries ?? 0) + 1;
    s.error = msg;
    if (s.restoreTries >= SCALE_RESTORE_TRIES) {
      s.state = "failed";
      await dropHolder(deps, s.group, run.id, now);
      log(run, now, "error", `Could not put Worker Group ${s.group} back to ${size(s.from)} after ${s.restoreTries} tries (${msg}). Set it in Stream: Worker Group Settings, or use Put size back on the run page.`);
      return;
    }
    s.state = "ready";
    s.retryAt = now + Math.min(10 * 6e4, SCALE_POLL_MS * 2 ** s.restoreTries);
    log(run, now, "warn", `Could not put Worker Group ${s.group} back to ${size(s.from)} yet (${msg}). Trying again.`);
  } finally {
    await release?.();
  }
}

// shared/engine/stop.ts
async function stopRun(run, deps, now, message) {
  const cancel = async (id) => {
    if (deps.canSpend && !deps.canSpend(1))
      rememberCancel(run, id, now);
    else if (!await deps.api.cancelJob(id))
      rememberCancel(run, id, now);
  };
  for (const c of run.chunks) {
    if (c.status === "running" || c.status === "launching") {
      if (c.jobId)
        await cancel(c.jobId);
      c.stoppedMidway = now;
      if (resumable(run.config) && c.cacheTag) {
        c.skipTags = [.../* @__PURE__ */ new Set([...c.skipTags ?? [], c.cacheTag])];
        c.keptTags = [.../* @__PURE__ */ new Set([...c.keptTags ?? [], c.cacheTag])];
        delete c.cacheTag;
      }
    }
    if (!isChunkTerminal(c)) {
      c.status = "canceled";
      c.completedAt = now;
      delete c.notBefore;
    }
  }
  if (run.cache) {
    if (run.cache.verifyJobId)
      await cancel(run.cache.verifyJobId);
    if (run.cache.send === "running" && run.cache.sendJobId)
      await cancel(run.cache.sendJobId);
    for (const b of run.cache.deliveries ?? []) {
      if (b.status !== "running")
        continue;
      if (b.jobId)
        await cancel(b.jobId);
      failBatch(b, now, "Canceled while delivering. Some events may already have been delivered.");
    }
    if (run.cache.verify === "running")
      run.cache.verify = "pending";
    if (run.cache.send === "running") {
      run.cache.send = "failed";
      run.cache.error = "Canceled while sending. Some events may already have been delivered.";
    }
    delete run.cache.verifyJobId;
    run.cache.sendRequested = false;
  }
  for (const c of run.chunks)
    if (c.check?.jobId) {
      await cancel(c.check.jobId);
      delete c.check.jobId;
    }
  await cancelSideSearches(run.chunks, cancel);
  if (run.trial?.jobId) {
    await cancel(run.trial.jobId);
    delete run.trial.jobId;
  }
  if (run.restore) {
    if (run.restore.countJob) {
      await cancel(run.restore.countJob);
      delete run.restore.countJob;
    }
    for (const id of Object.values(run.restore.statusJobs ?? {}))
      await cancel(id);
    delete run.restore.statusJobs;
  }
  for (const t of run.arrivalCheck?.targets ?? [])
    if (t.jobId) {
      await cancel(t.jobId);
      delete t.jobId;
    }
  if (run.dataProbe?.jobId) {
    await cancel(run.dataProbe.jobId);
    run.dataProbe = { at: run.dataProbe.at, before: run.dataProbe.before, found: true };
  }
  if (run.countCheck && (run.countCheck.state === "pending" || run.countCheck.state === "running")) {
    run.countCheck.state = "skipped";
    run.countCheck.finishedAt = now;
  }
  run.status = "canceled";
  run.finishedAt = now;
  const left = run.pendingCancels?.length ?? 0;
  log(run, now, "info", `${message}${left ? ` ${left} ${left === 1 ? "search" : "searches"} could not be canceled yet; the engine keeps trying.` : ""}`);
}
async function cancelSideSearches(chunks, cancel) {
  for (const c of chunks) {
    if (c.resume?.jobId) {
      await cancel(c.resume.jobId);
      delete c.resume.jobId;
    }
    if (c.resume?.keyJobId) {
      await cancel(c.resume.keyJobId);
      delete c.resume.keyJobId;
    }
    if (c.late?.jobId) {
      await cancel(c.late.jobId);
      delete c.late.jobId;
    }
  }
}
async function skipChunks(run, deps, now, ids, by) {
  const want = new Set(ids);
  const picked = leafChunks(run.chunks).filter((c) => want.has(c.id) && !isChunkTerminal(c));
  if (!picked.length)
    return;
  let stopped = 0;
  const cancel = async (id) => {
    if (deps.canSpend && !deps.canSpend(1))
      rememberCancel(run, id, now);
    else if (!await deps.api.cancelJob(id))
      rememberCancel(run, id, now);
  };
  await cancelSideSearches(picked, cancel);
  for (const c of picked)
    if (c.check?.jobId) {
      await cancel(c.check.jobId);
      delete c.check.jobId;
    }
  for (const c of picked) {
    if (c.status === "running" || c.status === "launching") {
      if (c.jobId) {
        await cancel(c.jobId);
        c.lastJobId = c.jobId;
        delete c.jobId;
      }
      c.stoppedMidway = now;
      if (resumable(run.config) && c.cacheTag) {
        c.skipTags = [.../* @__PURE__ */ new Set([...c.skipTags ?? [], c.cacheTag])];
        c.keptTags = [.../* @__PURE__ */ new Set([...c.keptTags ?? [], c.cacheTag])];
        delete c.cacheTag;
      }
      c.error = `Stopped by ${by ?? "you"} while searching; the rest of the run carries on.`;
      stopped++;
    } else
      c.error = `Skipped by ${by ?? "you"}: this window wasn't searched.`;
    c.status = "canceled";
    c.skipped = now;
    c.completedAt = now;
    delete c.notBefore;
  }
  const skipped = picked.length - stopped;
  const names = picked.length > 6 ? `${picked.slice(0, 6).map((c) => c.id).join(", ")} and ${picked.length - 6} more` : picked.map((c) => c.id).join(", ");
  log(run, now, "info", `${[stopped ? `Stopped ${stopped} running` : "", skipped ? `skipped ${skipped} waiting` : ""].filter(Boolean).join(" and ").replace(/^s/, "S")} ${picked.length === 1 ? "chunk" : "chunks"} (${names})${by ? `, asked by ${by}` : ""}. The other chunks carry on; Retry unfinished runs these later.`);
}
function placeOf(run) {
  return run.config.delivery === "collect" ? `Cribl Stream (Worker Group ${run.config.collect?.group ?? "?"})` : "Cribl Search";
}
async function stopCanceledOutside(run, deps, now, o) {
  const chunk = o.chunkId ? run.chunks.find((c) => c.id === o.chunkId) : void 0;
  if (chunk) {
    if (chunk.jobId)
      chunk.lastJobId = chunk.jobId;
    delete chunk.jobId;
    chunk.status = "canceled";
    chunk.completedAt = now;
    chunk.error = `Canceled in ${placeOf(run)}${o.reason ? ` (${o.reason.replace(/\.$/, "")})` : ""}.`;
  }
  const partial = run.config.delivery === "direct" || run.config.delivery === "collect" || run.config.delivery === "export" ? " What it sent before the cancel stays where it went." : "";
  await stopRun(run, deps, now, `Stopped: ${o.what} ${o.jobId} was canceled in ${placeOf(run)}, so the run stopped too instead of failing.${partial} Use Retry to run what didn't finish.`);
}

// shared/engine/dataStart.ts
var EMPTY_STREAK = 3;
var PROBE_TIMEOUT_MS = 5 * 6e4;
function probeable(cfg) {
  return !cfg.source && cfg.delivery !== "collect" && !cfg.splunk && /\bdataset\s*=/.test(firstStage(cfg.query));
}
function firstStage(query) {
  let quote = "";
  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (quote) {
      if (ch === "\\")
        i++;
      else if (ch === quote)
        quote = "";
    } else if (ch === '"' || ch === "'")
      quote = ch;
    else if (ch === "|")
      return query.slice(0, i).trim();
  }
  return query.trim();
}
var empty = (c) => c.status === "completed" && (c.eventCount ?? c.sentCount ?? c.writtenCount) === 0;
var utc2 = (t) => new Date(t * 1e3).toISOString().replace("T", " ").slice(0, 16) + " UTC";
function markNoData(run, before, now) {
  let n4 = 0;
  for (const c of run.chunks) {
    if (c.status !== "pending" || c.latest > before || c.attempts)
      continue;
    c.status = "completed";
    c.eventCount = 0;
    if (run.config.delivery === "direct" || run.config.delivery === "export")
      c.sentCount = 0;
    c.noDataBefore = before;
    c.completedAt = now;
    n4++;
  }
  return n4;
}
function probeDue(run) {
  if (run.config.order !== "newest" || run.dataProbe)
    return void 0;
  const newest = launchOrder(leafChunks(run.chunks), "newest");
  let done = 0;
  while (done < newest.length && newest[done].status === "completed")
    done++;
  if (done < EMPTY_STREAK || done === newest.length)
    return void 0;
  if (!newest.slice(done - EMPTY_STREAK, done).every(empty))
    return void 0;
  if (!newest.slice(done).some((c) => c.status === "pending" && !c.attempts))
    return void 0;
  const before = newest[done - 1].earliest;
  return before > run.config.earliest ? before : void 0;
}
async function skipBeforeData(run, deps) {
  if (run.status !== "running" || !probeable(run.config))
    return;
  const now = deps.now();
  const first = run.config.dataFirst;
  if (first !== void 0 && first > run.config.earliest) {
    const n4 = markNoData(run, Math.floor(first / 3600) * 3600, now);
    if (n4)
      log(run, now, "info", `Marked ${n4} chunk${n4 === 1 ? "" : "s"} before the data's first event (${utc2(first)}) as done with no data, without searching them.`);
  }
  const p = run.dataProbe;
  if (p?.jobId && p.found === void 0) {
    if (deps.canSpend && !deps.canSpend(2))
      return;
    try {
      const status = await deps.api.jobStatus(p.jobId);
      if (!isTerminalJobStatus(status)) {
        if (now - p.at < PROBE_TIMEOUT_MS)
          return;
        await deps.api.cancelJob(p.jobId).catch(quiet("engine/dataStart"));
        throw new Error(`no answer in ${PROBE_TIMEOUT_MS / 6e4} minutes`);
      }
      if (status !== "completed")
        throw new Error(`the search ${status}`);
      const found = (await deps.api.results(p.jobId, 1)).rows.length > 0;
      run.dataProbe = { at: p.at, before: p.before, found };
      if (found) {
        log(run, now, "info", `The last ${EMPTY_STREAK} chunks found nothing, but there is older data before ${utc2(p.before)}, so the run carries on.`);
        return;
      }
      const n4 = markNoData(run, p.before, now);
      log(run, now, "info", `The last ${EMPTY_STREAK} chunks found nothing and one search found no data at all before ${utc2(p.before)}, so ${n4} older chunk${n4 === 1 ? " was" : "s were"} marked done with no data instead of searched.`);
    } catch (e) {
      run.dataProbe = { at: p.at, before: p.before, found: true };
      log(run, now, "warn", `Couldn't check for older data (${errMessage(e)}); searching every chunk.`);
    }
    return;
  }
  const before = probeDue(run);
  if (before === void 0)
    return;
  if (deps.canSpend && !deps.canSpend(1))
    return;
  try {
    const jobId = await deps.api.createJob(`${firstStage(run.config.query)} | limit 1`, run.config.earliest, before);
    run.dataProbe = { at: now, before, jobId };
  } catch (e) {
    run.dataProbe = { at: now, before, found: true };
    log(run, now, "warn", `Couldn't check for older data (${errMessage(e)}); searching every chunk.`);
  }
}

// shared/engine/step.ts
async function stepRun(input, deps) {
  const sendPending = input.status === "waiting_to_send" && !!input.cache?.sendRequested;
  const paused = input.status === "paused";
  const cancels = !!input.pendingCancels?.length;
  const alertDue = TERMINAL.has(input.status) && finishAlertDue(input);
  const cleanupDue = TERMINAL.has(input.status) && routingCleanupDue(input, deps.now());
  const lateDue = TERMINAL.has(input.status) && lateRecountDue(input, deps.now());
  const arrival = TERMINAL.has(input.status) && arrivalDue(input, deps.now());
  const restoreChore = restoreChoreDue(input, deps.now());
  const confirmDue = TERMINAL.has(input.status) && alertConfirmDue(input, deps.now());
  const resendDue = TERMINAL.has(input.status) && !!input.alertResend;
  const scaleDue = scaleRestoreDue(input, deps.now(), TERMINAL.has(input.status));
  if (input.status !== "running" && !paused && !sendPending && !cancels && !alertDue && !cleanupDue && !lateDue && !arrival && !restoreChore && !confirmDue && !resendDue && !scaleDue)
    return { run: input, changed: false };
  const run = clone2(input);
  const before = JSON.stringify(run);
  const now = deps.now();
  run.startedAt ??= now;
  const jobs = run.config.delivery === "collect" && run.config.collect ? { ...deps, api: collectApi(deps.api, run) } : deps;
  try {
    if (stuckAlertDue(run, now))
      await raiseStuckAlert(run, deps).catch(quiet("engine/step"));
    await retryCancels(run, jobs);
    const scaling = run.status === "running" && scalePending(run) && !waitingToStart(run, now) ? !await stepScale(run, deps) : false;
    if (run.status === "running" && collectPending(run) && !waitingToStart(run, now)) {
      const ready2 = await setupCollect(run, deps);
      if (!ready2)
        return run.status === "failed" ? finishAfterAlert(run, before, now, deps) : finish(run, before, now, deps);
    }
    if (scaling)
      return finish(run, before, now, deps);
    if ((run.status === "running" || run.status === "waiting_to_send" && run.cache?.sendRequested) && routingPending(run).length && !waitingToStart(run, now) && !restoreHolding(run)) {
      const ready2 = await setupStreamRouting(run, deps);
      if (!ready2)
        return finishAfterAlert(run, before, now, deps);
    }
    if ((run.status === "running" || run.status === "waiting_to_send" && run.cache?.sendRequested) && run.streamSetup?.length) {
      await watchRouting(run, deps);
    }
    if (run.status === "running" && run.config.alert?.notify?.length && !run.targetCheck)
      await checkAlertTargets(run, deps);
    if (run.status === "running" && waitingToStart(run, now)) {
      if (!run.log.some((l) => l.message.startsWith("Starts at")))
        log(run, now, "info", `Starts at ${new Date(run.startAt).toISOString().replace("T", " ").slice(0, 16)} UTC.`);
      return finish(run, before, now, deps);
    }
    if (run.status === "running" && restoreHolding(run)) {
      const r = await stepRestore(run, deps);
      if (r === "failed")
        return finishAfterAlert(run, before, now, deps);
      if (r === "wait")
        return finish(run, before, now, deps);
    }
    if (run.status === "running" || run.status === "paused") {
      if (run.status === "running" && run.cache && run.config.lake && run.cache.create !== "completed") {
        const ok = await createCache(run, deps);
        if (!ok)
          return finishAfterAlert(run, before, now, deps);
      }
      if (run.status === "running" && run.cache && run.config.export?.create && run.cache.create === "pending") {
        const ok = await createExportDataset(run, deps);
        if (!ok)
          return finishAfterAlert(run, before, now, deps);
      }
      if (run.status === "running" && run.cache && newEngineDestinations(run.config.lake?.destinations).length)
        await requestDestinationEngines(run, deps);
      await pollChunks(run, jobs);
      if (await stoppedOutside(run, jobs))
        return finishAfterAlert(run, before, now, deps);
      if (run.status === "running" || run.status === "paused") {
        const note2 = await trackSearchLoad(run, deps.now(), deps.api, deps.canSpend);
        if (note2)
          log(run, deps.now(), note2.level, note2.message);
      } else
        delete run.load;
      if (run.status === "running")
        await watchStream(run, deps);
      if (run.engine === deps.engine && run.trial && run.collect?.state === "ready")
        await stepTrial(run, deps);
      if (run.config.adaptive)
        adaptChunks(run, now);
      const capFirst = !run.searchCap;
      if (capFirst && run.engine === deps.engine && run.status === "running")
        await checkSearchCap(run, deps);
      if (run.engine === deps.engine && run.status === "running")
        await countResumes(run, jobs);
      if (run.engine === deps.engine && run.status === "running")
        await skipBeforeData(run, jobs);
      if (run.engine === deps.engine && run.status === "running")
        await shareSearches(run, deps);
      if (run.engine === deps.engine && run.status === "running")
        await launchChunks(run, jobs);
      if (!capFirst && run.engine === deps.engine && run.status === "running")
        await checkSearchCap(run, deps);
      if (progressDue(run, deps.now()))
        await raiseProgressAlert(run, deps);
      const leaves = leafChunks(run.chunks);
      if (leaves.every(isChunkTerminal)) {
        const anyFailed = leaves.some((c) => c.status !== "completed");
        if (run.countCheck && (run.countCheck.state === "pending" || run.countCheck.state === "running")) {
          await checkCounts(run, deps);
        } else if (anyFailed && leaves.some((c) => c.error && QUERY_ERROR.test(c.error))) {
          setFinal(run, "failed", now);
          log(run, now, "error", "The query has an error, so no chunk ran. Fix it on New run (Test query shows the error) and start again.");
        } else if (anyFailed) {
          setFinal(run, "completed_with_errors", now);
          log(run, now, "warn", "Some chunks did not complete. Use Retry to run them again.");
        } else if (run.config.delivery === "export" && run.cache?.verify !== "skipped") {
          await verifyExport(run, deps);
        } else if (!run.config.lake) {
          log(run, now, "info", "All chunks completed.");
          finalize(run, "completed", now);
        } else {
          await verifyCache(run, deps);
        }
      }
    }
    if (await stoppedOutside(run, jobs))
      return finishAfterAlert(run, before, now, deps);
    if (cacheAlertDue(run))
      await raiseCacheAlert(run, deps);
    if (run.status === "waiting_to_send" && run.cache?.sendRequested) {
      if (run.config.lake?.destinations?.length) {
        await watchStream(run, deps);
        await deliverAll(run, deps);
      } else
        await sendAndCleanup(run, deps);
      if (await stoppedOutside(run, jobs))
        return finishAfterAlert(run, before, now, deps);
    }
    if (TERMINAL.has(run.status))
      scheduleArrival(run, deps.now());
    if (TERMINAL.has(run.status) && arrivalDue(run, deps.now()))
      await runArrival(run, deps);
    if (TERMINAL.has(run.status) && routingCleanupDue(run, deps.now())) {
      await cleanupStreamRouting(run, deps);
      await checkCleanupLive(run, deps);
    }
    if (scaleRestoreDue(run, deps.now(), TERMINAL.has(run.status)))
      await restoreScale(run, deps);
    if (TERMINAL.has(run.status) && finishAlertDue(run))
      await raiseAlert(run, deps);
    if (TERMINAL.has(run.status) && run.alertResend && finishAlertDue(run) === false)
      await resendAlert(run, deps);
    if (TERMINAL.has(run.status) && alertConfirmDue(run, deps.now()))
      await checkAlertSent(run, deps);
    if (restoreChoreDue(run, deps.now()))
      restoreChores(run, deps.now());
    if (TERMINAL.has(run.status) && lateRecountDue(run, deps.now()))
      await runLateRecount(run, deps);
  } catch (e) {
    const msg = errMessage(e);
    const last = run.log[run.log.length - 1];
    if (last?.message !== `Engine error: ${msg}`)
      log(run, now, "error", `Engine error: ${msg}`);
  }
  await postStageMessage(run, deps).catch(quiet("engine/step"));
  return finish(run, before, now, deps);
}
async function stoppedOutside(run, deps) {
  if (!run.canceledOutside)
    return false;
  const o = run.canceledOutside;
  delete run.canceledOutside;
  if (TERMINAL.has(run.status))
    return false;
  run.stoppedOutside = o;
  await stopCanceledOutside(run, deps, deps.now(), o);
  return true;
}
async function finishAfterAlert(run, before, now, deps) {
  if (TERMINAL.has(run.status))
    scheduleArrival(run, deps.now());
  if (scaleRestoreDue(run, deps.now(), TERMINAL.has(run.status)))
    await restoreScale(run, deps).catch(quiet("engine/step"));
  if (TERMINAL.has(run.status) && routingCleanupDue(run, deps.now())) {
    await cleanupStreamRouting(run, deps).catch(quiet("engine/step"));
    await checkCleanupLive(run, deps).catch(quiet("engine/step"));
  }
  if (TERMINAL.has(run.status) && finishAlertDue(run))
    await raiseAlert(run, deps).catch(quiet("engine/step"));
  if (restoreChoreDue(run, deps.now()))
    restoreChores(run, deps.now());
  await postStageMessage(run, deps).catch(quiet("engine/step"));
  return finish(run, before, now, deps);
}
function finish(run, before, now, deps) {
  const stuck = trackStuck(run.stuck, stuckReason(run, now), now);
  if (stuck)
    run.stuck = stuck;
  else
    delete run.stuck;
  const changed = JSON.stringify(run) !== before;
  run.heartbeat = { by: deps.engine, at: now };
  if (changed)
    run.updatedAt = now;
  return { run, changed };
}
function setFinal(run, status, now) {
  run.status = status;
  run.finishedAt = now;
  scheduleLateRecount(run, status, now);
}
async function cleanupAndFinish(run, deps, now) {
  const cache = run.cache;
  const lake = run.config.lake;
  if (lake.deleteAfterSend && cache.cleanup !== "completed") {
    try {
      await deps.api.deleteDataset(lake.lakeId, lake.datasetId);
      cache.cleanup = "completed";
      log(run, now, "info", `Deleted cache dataset ${lake.datasetId}.`);
    } catch (e) {
      cache.cleanup = "failed";
      cache.error = `The data was delivered, but the cache dataset could not be deleted: ${errMessage(e)}`;
      log(run, now, "error", cache.error);
      cache.sendRequested = false;
      setFinal(run, "completed_with_errors", now);
      return;
    }
  } else if (!lake.deleteAfterSend) {
    cache.cleanup = "skipped";
  }
  cache.sendRequested = false;
  setFinal(run, cache.sendDropped ? "completed_with_errors" : "completed", now);
}
async function watchStream(run, deps) {
  const inFlight = run.chunks.filter((c) => c.status === "running" || c.status === "launching").length + (run.cache?.deliveries ?? []).filter((b) => b.status === "running").length;
  for (const n4 of await trackStreamPressure(run, deps.now(), deps.api, inFlight, deps.canSpend))
    log(run, deps.now(), n4.level, n4.message);
}

// shared/engine/stream.ts
function routingOf(run, s) {
  return routedTargets(run.config).find((t) => t.key === s.key)?.send.routing;
}
function routingPending(run) {
  return (run.streamSetup ?? []).filter((s) => s.state === "pending");
}
function cleanupHeldForLake(run, now) {
  if (arrivalHolding(run))
    return true;
  if (run.arrivalCheck || !stagedLakeOutputs(run.config).length)
    return false;
  const sent = lastSentAt(run);
  return !!sent && sent + LAKE_ARRIVAL_MIN_SECONDS * 1e3 > now;
}
function routingCleanupDue(run, now) {
  const held = cleanupHeldForLake(run, now);
  return (run.streamSetup ?? []).some((s) => !held && (s.cleanup === "pending" || s.cleanup === "running") && (s.retryAt ?? 0) <= now && routingMayRun(run, s) || cleanupWatchDue(s, now));
}
var CLEANUP_WATCH_MS = 24 * 36e5;
function cleanupWatching(s) {
  return !!s.cleanupUncommitted && s.cleanup === "completed" && s.cleanupWatchUntil !== void 0;
}
function cleanupWatchDue(s, now) {
  return cleanupWatching(s) && ((s.cleanupCheckAt ?? 0) <= now || (s.cleanupWatchUntil ?? 0) <= now);
}
function watchCleanup(s, now, checkNow = false) {
  s.cleanupWatchUntil = now + CLEANUP_WATCH_MS;
  s.cleanupCheckAt = checkNow ? now : now + AWAIT_POLL_MS;
}
async function checkCleanupLive(run, deps) {
  for (const s of run.streamSetup ?? []) {
    const now = deps.now();
    if (!cleanupWatchDue(s, now))
      continue;
    if (s.cleanupWatchUntil <= now) {
      delete s.cleanupWatchUntil;
      delete s.cleanupCheckAt;
      log(run, now, "info", `Stopped checking Worker Group ${s.group} for the cleanup's commit and deploy after a day. Commit and deploy it in Stream, then choose Check again on the run page.`);
      continue;
    }
    s.cleanupCheckAt = now + AWAIT_POLL_MS;
    const files = s.commitFiles ?? configFiles(s.group, { router: !!s.routerId || !!s.removedOutputs?.length });
    let pending;
    let live;
    try {
      pending = pendingConflicts(await deps.api.versionStatus(s.group), files);
      live = await deps.api.groupConfigVersion(s.group).catch(quiet("engine/stream"));
    } catch (e) {
      if (isTransient(e))
        continue;
      throw e;
    }
    if (pending.length)
      continue;
    if (s.cleanupBaseVersion && (!live || sameVersion2(live, s.cleanupBaseVersion)))
      continue;
    delete s.cleanupUncommitted;
    delete s.commitFiles;
    delete s.cleanupWatchUntil;
    delete s.cleanupCheckAt;
    s.cleanupLiveAt = now;
    const gone = [s.written ? `Route ${s.routeId} is disabled` : `Route ${s.routeId}`, ...s.written ? [] : [...s.routerId ? [`Output Router ${s.routerId}`] : [], ...(s.removedOutputs ?? []).map((id) => `Cribl Lake Destination ${id}`)]];
    const list2 = s.written ? gone[0] : `${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} gone`;
    log(run, now, "info", s.cleanupBaseVersion ? `Cleanup is live in Stream: ${list2} in Worker Group ${s.group} (version ${live.slice(0, 7)}).` : `Cleanup is committed in Worker Group ${s.group}. The app can't read which version the group runs; make sure ${s.group} is deployed.`);
  }
}
function routingWait(run, s, now, e, what) {
  if (!isTransient(e))
    return false;
  s.errorSince ??= now;
  if (now - s.errorSince > CREATE_RETRY_MS)
    return false;
  const tries = s.retries = (s.retries ?? 0) + 1;
  s.error = `Trying again (attempt ${tries + 1}): could not ${what} yet: ${errMessage(e)}`;
  s.retryAt = now + backoffMs(tries, 5e3, 12e4) + (e instanceof ApiError && e.retryAfterMs ? Math.min(e.retryAfterMs, 12e4) : 0);
  if (tries === 1)
    log(run, now, "warn", `Could not ${what} in Worker Group ${s.group} yet (${errMessage(e)}). Trying again for up to ${CREATE_RETRY_MS / 6e4} minutes.`);
  return true;
}
function routingRetryDone(s) {
  delete s.errorSince;
  delete s.retries;
  delete s.retryAt;
}
function sameVersion2(a, b) {
  return !!a && !!b && (a.startsWith(b) || b.startsWith(a));
}
var AWAIT_POLL_MS = 3e4;
async function setupStreamRouting(run, deps) {
  for (const s of routingPending(run)) {
    const now = deps.now();
    if ((s.retryAt ?? 0) > now)
      continue;
    const r = routingOf(run, s);
    const release = s.awaiting || s.deployedAt ? void 0 : await lockGroup(run, s, deps, now);
    if (release === false)
      continue;
    try {
      try {
        if (s.awaiting) {
          await checkAwaiting(run, s, deps);
          continue;
        }
        if (!s.deployedAt) {
          const input = await deps.api.streamInput(s.group, CRIBL_HTTP_ID);
          const chk = checkCriblHttp(input);
          const enable = chk.state === "disabled" && !!r?.enableSource;
          if (chk.state !== "ok" && !enable)
            throw new SetupRefused(chk.text);
          const rawOutputs = await deps.api.streamOutputs(s.group);
          const outputs = new Set(rawOutputs.map((o) => String(o.id)));
          const lakeIds = new Set((s.lakeOutputs ?? []).map((l) => buildLakeOutput(l.datasetId).id));
          const missing = s.outputs.filter((o) => !outputs.has(o) && !lakeIds.has(o));
          if (missing.length)
            throw new SetupRefused(`Worker Group ${s.group} has no Destination ${missing.join(", ")}.`);
          const lakeMissing = (s.lakeOutputs ?? []).filter((l) => !outputs.has(buildLakeOutput(l.datasetId).id));
          const pipeline = pipelineOf(s);
          if (!await deps.api.streamPipelineExists(s.group, pipeline)) {
            throw new SetupRefused(pipeline === PASSTHRU ? `Worker Group ${s.group} has no ${PASSTHRU} Pipeline. Restore Stream's default passthru Pipeline, or set up Stream yourself.` : `Worker Group ${s.group} has no Pipeline ${pipeline}. Pick one the group has, or passthru.`);
          }
          const files = configFiles(s.group, { router: !!s.routerId || lakeMissing.length > 0, input: enable || s.enabledSource });
          if (s.shared && !enable && !s.written) {
            const table = await deps.api.routesTable(s.group);
            const inPlace = !lakeMissing.length && routeInPlace(table, buildRoute(s, run.config.name)) && (!s.routerId || routerInPlace(rawOutputs, buildRouter(s)));
            if (inPlace) {
              const pending = pendingConflicts(await deps.api.versionStatus(s.group), files);
              if (!pending.length) {
                const live2 = await deps.api.groupConfigVersion(s.group).catch(quiet("engine/stream"));
                const undeployed = live2 ? await deps.api.filesChangedSince(s.group, live2).catch(quiet("engine/stream")) : void 0;
                const waiting = undeployed?.filter((f) => files.includes(f)) ?? [];
                if (live2 && waiting.length) {
                  s.baseVersion = live2;
                  s.awaiting = "deploy";
                  s.commitFiles = waiting;
                  s.retryAt = now + AWAIT_POLL_MS;
                  log(run, now, "warn", `On hold: the reusable Route ${s.routeId} is committed in Worker Group ${s.group} but not deployed yet (${shortFiles(waiting)}). Deploy ${s.group} in Stream; the run starts sending by itself once ${s.group} runs that version.`);
                  continue;
                }
                s.state = "ready";
                delete s.broken;
                delete s.error;
                s.reused = true;
                routingRetryDone(s);
                await deps.noteObjects?.([{ group: s.group, kind: "route", id: s.routeId }, ...s.routerId ? [{ group: s.group, kind: "router", id: s.routerId }] : []], run);
                log(run, now, "info", `Using the reusable Route ${s.routeId} already in Worker Group ${s.group} (${s.routerId ? `Output Router ${s.routerId} to ${s.outputs.join(", ")}` : `to ${s.outputs[0]}`}). Nothing changed in Stream and nothing was deployed.`);
                continue;
              }
              s.baseVersion = await deps.api.groupConfigVersion(s.group);
              s.awaiting = "commit";
              s.commitFiles = pending;
              s.retryAt = now + AWAIT_POLL_MS;
              log(run, now, "warn", `On hold: the reusable Route ${s.routeId} is in Worker Group ${s.group}, but ${shortFiles(pending)} ${pending.length === 1 ? "is" : "are"} not committed yet. Commit and deploy ${s.group} in Stream; the run starts sending by itself once ${s.group} runs that version.`);
              continue;
            }
          }
          if (!s.written || !s.baseVersion) {
            const status = await deps.api.versionStatus(s.group);
            const theirs = pendingConflicts(status, files);
            s.othersInFiles = theirs.length ? theirs : void 0;
            if (theirs.length)
              log(run, now, "warn", `${shortFiles(theirs)} in Worker Group ${s.group} already ${theirs.length === 1 ? "has" : "have"} someone else's uncommitted edits. The run's changes go into the same ${theirs.length === 1 ? "file" : "files"}, so check those edits in Stream before you commit.`);
            s.baseVersion = await deps.api.groupConfigVersion(s.group);
            const changed = s.baseVersion ? await deps.api.filesChangedSince(s.group, s.baseVersion).catch(quiet("engine/stream")) : void 0;
            s.othersUndeployed = undeployedChanges(s.group, changed, status);
            s.written = true;
            await deps.checkpoint?.(run);
          }
          if (enable) {
            s.enabledSource = true;
            await deps.checkpoint?.(run);
            await deps.api.saveStreamInput(s.group, { ...input, disabled: false });
            log(run, deps.now(), "info", `Turned on the Cribl HTTP Source ${CRIBL_HTTP_ID} in Worker Group ${s.group}.`);
          }
          for (const l of lakeMissing) {
            if (l.create && !s.createdDatasets?.includes(l.datasetId)) {
              const made = await createLakeDatasetLogged(run, deps, "default", l.datasetId, l.create, `Created by the Chunker app for run ${run.config.name} (${run.id}), written through Stream.`);
              if (made) {
                (s.createdDatasets ??= []).push(l.datasetId);
                log(run, deps.now(), "info", `Created Lake dataset ${l.datasetId} (${l.create.retentionDays} days retention)${layoutText(l.create)}.`);
              }
            }
            const out = buildLakeOutput(l.datasetId);
            if (!s.createdOutputs?.includes(String(out.id))) {
              (s.createdOutputs ??= []).push(String(out.id));
              await deps.checkpoint?.(run);
            }
            await deps.api.putStreamOutput(s.group, out);
            log(run, deps.now(), "info", `Added Cribl Lake Destination ${out.id} in Worker Group ${s.group}, writing to Lake dataset ${l.datasetId}. Cleanup removes it after the run unless something else sends to it; the Lake dataset stays (Cleanup page).`);
          }
          if (s.routerId)
            await deps.api.putStreamOutput(s.group, buildRouter(s));
          const route = buildRoute(s, run.config.name);
          await changeRoutingTable(deps, s.group, (t) => withRoute(t, route), (t) => routeInPlace(t, route));
          await deps.noteObjects?.([{ group: s.group, kind: "route", id: s.routeId }, ...s.routerId ? [{ group: s.group, kind: "router", id: s.routerId }] : [], ...(s.createdOutputs ?? []).map((id) => ({ group: s.group, kind: "lake", id }))], run);
          const what = `${s.shared ? "the reusable " : ""}Route ${s.routeId} in Worker Group ${s.group} (${pipelineOf(s) === PASSTHRU ? "passthru" : `Pipeline ${pipelineOf(s)}`} ${s.routerId ? `through Output Router ${s.routerId} to ${s.outputs.join(", ")}` : `to ${s.outputs[0]}`})`;
          const toCommit = pendingConflicts(await deps.api.versionStatus(s.group), files);
          if (!toCommit.length) {
            s.state = "ready";
            delete s.broken;
            delete s.error;
            routingRetryDone(s);
            log(run, deps.now(), "warn", `${what[0].toUpperCase()}${what.slice(1)} was already in Stream and committed (perhaps by hand), so there is nothing to commit. If that commit isn't deployed yet, deploy ${s.group} in Stream; the run is starting now.`);
            continue;
          }
          s.awaiting = "commit";
          s.commitFiles = toCommit;
          delete s.error;
          routingRetryDone(s);
          s.retryAt = deps.now() + AWAIT_POLL_MS;
          log(run, deps.now(), "warn", `On hold: added ${what}. These changes aren't live until you commit and deploy them: in Stream, commit ${shortFiles(toCommit)} in Worker Group ${s.group} and deploy it${s.othersUndeployed?.length ? ` (the deploy also makes live ${shortFiles(s.othersUndeployed, s.group)}, committed earlier by someone else)` : ""}. The run starts sending by itself once ${s.group} runs that version.`);
          continue;
        }
        const live = await deps.api.groupConfigVersion(s.group);
        if (sameVersion2(live, s.commit)) {
          s.state = "ready";
          delete s.broken;
          delete s.error;
          routingRetryDone(s);
          log(run, deps.now(), "info", `Worker Group ${s.group} is running the new Route.`);
        } else if (deps.now() - s.deployedAt > DEPLOY_WAIT_MS) {
          s.state = "ready";
          delete s.broken;
          delete s.error;
          routingRetryDone(s);
          log(run, deps.now(), "warn", `Worker Group ${s.group} has not reported version ${s.commit.slice(0, 7)} after ${DEPLOY_WAIT_MS / 6e4} minutes (it reports ${live ?? "nothing"}). Starting anyway; events that arrive before its Workers update follow the group's other Routes.`);
        }
      } catch (e) {
        if (!(e instanceof SetupRefused) && routingWait(run, s, now, e, "set up the Route"))
          continue;
        s.state = "failed";
        s.error = e instanceof SetupRefused ? e.message : `Could not set up the Stream Route: ${permissionHint(errMessage(e)) ?? errMessage(e)}`;
        setFinal(run, "failed", now);
        log(run, now, "error", s.error);
        return false;
      }
    } finally {
      await release?.();
    }
  }
  return (run.streamSetup ?? []).every((s) => s.state === "ready");
}
async function checkAwaiting(run, s, deps) {
  const now = deps.now();
  s.retryAt = now + AWAIT_POLL_MS;
  const files = s.commitFiles?.length ? s.commitFiles : configFiles(s.group, { router: touchesOutputs(s), input: !!s.enabledSource });
  let pending;
  let live;
  try {
    pending = pendingConflicts(await deps.api.versionStatus(s.group), files);
    live = await deps.api.groupConfigVersion(s.group);
  } catch (e) {
    if (isTransient(e))
      return;
    throw e;
  }
  if (pending.length)
    return;
  if (s.awaiting === "commit" && s.baseVersion && (!live || sameVersion2(live, s.baseVersion))) {
    s.awaiting = "deploy";
    log(run, now, "info", `${shortFiles(files)} ${files.length === 1 ? "is" : "are"} committed in Worker Group ${s.group}. Waiting for ${s.group} to be deployed.`);
    return;
  }
  if (s.baseVersion && (!live || sameVersion2(live, s.baseVersion)))
    return;
  s.state = "ready";
  delete s.broken;
  delete s.awaiting;
  delete s.commitFiles;
  delete s.error;
  routingRetryDone(s);
  log(run, now, "info", s.baseVersion ? `Worker Group ${s.group} now runs version ${live.slice(0, 7)}, with the Route. Starting.` : `The Route is committed in Worker Group ${s.group}. The app can't read which version the group runs, so it is starting now; make sure ${s.group} is deployed.`);
}
var SetupRefused = class extends Error {
};
var GROUP_LOCK_MS = 5 * 6e4;
var LOCK_RETRY_MS = 15e3;
var LOCK_WAIT = "Waiting for another Chunker run to finish changing";
var TABLE_WRITE_ATTEMPTS = 3;
async function lockGroup(run, s, deps, now) {
  if (!deps.lock)
    return void 0;
  const release = await deps.lock(`stream/${s.group}`, GROUP_LOCK_MS).catch(quiet("engine/stream"));
  if (release) {
    if (s.error?.startsWith(LOCK_WAIT))
      delete s.error;
    return release;
  }
  s.retryAt = now + LOCK_RETRY_MS;
  if (!s.error?.startsWith(LOCK_WAIT)) {
    s.error = `${LOCK_WAIT} Worker Group ${s.group}.`;
    log(run, now, "info", `${s.error} Trying again every ${LOCK_RETRY_MS / 1e3} seconds.`);
  }
  return false;
}
async function changeRoutingTable(deps, group, change, landed) {
  for (let attempt = 1; ; attempt++) {
    const before = await deps.api.routesTable(group);
    if (landed(before))
      return;
    await deps.api.saveRoutesTable(group, change(before));
    if (landed(await deps.api.routesTable(group)))
      return;
    if (attempt >= TABLE_WRITE_ATTEMPTS) {
      throw new ApiError(503, `The Routing table in Worker Group ${group} kept changing while the app wrote to it (someone else is saving Routes), so its change did not stick after ${attempt} tries.`);
    }
  }
}
async function cleanupStreamRouting(run, deps) {
  if (cleanupHeldForLake(run, deps.now())) {
    if (!run.log.some((l) => l.message.startsWith("Stream cleanup waits"))) {
      log(run, deps.now(), "info", "Stream cleanup waits until the events have landed in Lake: Stream writes staged files to a Lake Destination only when they close, and the cleanup can remove that Destination.");
    }
    return;
  }
  for (const s of run.streamSetup ?? []) {
    if (s.cleanup !== "pending" && s.cleanup !== "running")
      continue;
    const now = deps.now();
    if ((s.retryAt ?? 0) > now)
      continue;
    if (!routingMayRun(run, s))
      continue;
    let mode = s.cleanupMode ?? routingOf(run, s)?.cleanup ?? "remove";
    if (s.shared) {
      const want = s.cleanupMode ?? routingOf(run, s)?.reuseCleanup ?? "keep";
      const users = want !== "keep" && deps.routeInUse ? await deps.routeInUse(s.routeId, run.id).catch(quiet("engine/stream")) : void 0;
      const ours = s.state === "ready" || !!s.written && !s.reused;
      const kept = want !== "keep" && s.reused && deps.objectRecord ? (await deps.objectRecord(s.group, "route", s.routeId).catch(quiet("engine/stream")))?.keep === true : false;
      if (kept) {
        s.cleanup = "skipped";
        log(run, now, "info", `Kept the reusable Route ${s.routeId} in Worker Group ${s.group}: it is marked Keep on the Stream map, and this run only reused it.`);
        continue;
      }
      if (want === "keep" || !deps.routeInUse || !users || users.length || !ours) {
        s.cleanup = "skipped";
        if (s.state === "ready") {
          log(run, now, "info", want === "keep" ? `Kept the reusable Route ${s.routeId} in Worker Group ${s.group} for later runs. Remove it in Stream when no run needs it.` : users?.length ? `Kept the reusable Route ${s.routeId} in Worker Group ${s.group}: ${users.slice(0, 3).join(", ")}${users.length > 3 ? ` and ${users.length - 3} more` : ""} still ${users.length === 1 ? "uses" : "use"} it. Remove or disable it in Stream once they finish.` : `Kept the reusable Route ${s.routeId} in Worker Group ${s.group}: the app couldn't check whether another run still uses it.`);
        }
        continue;
      }
      mode = want;
    } else if (!s.written) {
      s.cleanup = "skipped";
      continue;
    }
    if (mode === "keep") {
      s.cleanup = "skipped";
      log(run, now, "info", `Kept Route ${s.routeId} in Worker Group ${s.group}, as chosen. Remove it in Stream when you no longer need it.`);
      continue;
    }
    const release = await lockGroup(run, s, deps, now);
    if (release === false)
      continue;
    if (s.shared && deps.routeInUse) {
      const again = await deps.routeInUse(s.routeId, run.id).catch(quiet("engine/stream"));
      if (!again || again.length) {
        await release?.();
        s.cleanup = "skipped";
        log(run, now, "info", again?.length ? `Kept the reusable Route ${s.routeId} in Worker Group ${s.group}: ${again.slice(0, 3).join(", ")} started using it.` : `Kept the reusable Route ${s.routeId} in Worker Group ${s.group}: the app couldn't check whether another run still uses it.`);
        continue;
      }
    }
    s.cleanup = "running";
    try {
      try {
        const st = await deps.api.versionStatus(s.group).catch(quiet("engine/stream"));
        if (st) {
          const theirs = pendingConflicts(st, configFiles(s.group, { router: mode === "remove" && (!!s.routerId || !!s.createdOutputs?.length) }));
          s.othersInFiles = theirs.length ? theirs : void 0;
        }
        const table = await deps.api.routesTable(s.group);
        let wrote = false;
        if (hasRoute(table, s.routeId, false)) {
          const already = mode === "remove" ? false : !hasRoute(table, s.routeId);
          if (!already) {
            await changeRoutingTable(deps, s.group, (t) => withoutRoute(t, s.routeId, mode), (t) => mode === "remove" ? !hasRoute(t, s.routeId, false) : hasRoute(t, s.routeId, false) && !hasRoute(t, s.routeId));
            wrote = true;
          }
        }
        const removed = [];
        const keptLake = [];
        if (mode === "remove") {
          if (s.routerId) {
            await deps.api.deleteStreamOutput(s.group, s.routerId);
            removed.push(`Output Router ${s.routerId}`);
          }
          const lake = (s.createdOutputs ?? []).filter((id) => !s.removedOutputs?.includes(id));
          if (lake.length) {
            const [after, outputs] = await Promise.all([deps.api.routesTable(s.group), deps.api.streamOutputs(s.group)]);
            const senders = await senderConfs(deps.api, s.group);
            for (const id of lake) {
              if (!senders || outputUsed(id, after, outputs, s.routerId, senders) || (await deps.outputInUse?.(s.group, id, run.id))?.length) {
                keptLake.push(id);
                continue;
              }
              await deps.api.deleteStreamOutput(s.group, id);
              (s.removedOutputs ??= []).push(id);
              removed.push(`Cribl Lake Destination ${id}`);
            }
          }
        }
        const files = configFiles(s.group, { router: mode === "remove" && (!!s.routerId || removed.length > 0) });
        if (!wrote && !removed.length && st && !pendingConflicts(st, files).length) {
          s.cleanup = "completed";
          s.written = mode === "disable";
          delete s.cleanupUncommitted;
          delete s.commitFiles;
          delete s.error;
          routingRetryDone(s);
          log(run, deps.now(), "info", `Route ${s.routeId} was already ${mode === "remove" ? "gone from" : "turned off in"} Worker Group ${s.group}, so there was nothing to clean up or commit.`);
          continue;
        }
        const verb = mode === "remove" ? "Removed" : "Disabled";
        const what = `Route ${s.routeId}${removed.length ? `, ${removed.join(", ")}` : s.routerId && mode !== "remove" ? ` (Output Router ${s.routerId} kept, unused)` : ""} in Worker Group ${s.group}`;
        s.cleanupUncommitted = true;
        s.commitFiles = files;
        s.cleanupBaseVersion = await deps.api.groupConfigVersion(s.group).catch(quiet("engine/stream"));
        delete s.cleanupLiveAt;
        watchCleanup(s, deps.now());
        log(run, deps.now(), "warn", `${verb} ${what}. To finish, commit ${shortFiles(files)} in Worker Group ${s.group} in Stream and deploy it; until then the group keeps running the old version.${keptLake.length ? ` Kept ${keptLake.join(", ")}: another Route or Output Router still sends to ${keptLake.length === 1 ? "it" : "them"}.` : ""}${s.createdDatasets?.length && mode === "remove" ? ` The Lake ${s.createdDatasets.length === 1 ? "dataset" : "datasets"} ${s.createdDatasets.join(", ")} and ${s.createdDatasets.length === 1 ? "its" : "their"} events stay in Lake.` : ""}${s.enabledSource ? ` The Cribl HTTP Source ${CRIBL_HTTP_ID} stays on.` : ""}`);
        s.cleanup = "completed";
        s.written = mode === "disable";
        delete s.error;
        routingRetryDone(s);
      } catch (e) {
        if (!(e instanceof SetupRefused) && routingWait(run, s, now, e, `${cleanupLabel(mode) === "removed" ? "remove" : "disable"} the Route`)) {
          s.cleanup = "pending";
          continue;
        }
        s.cleanup = "failed";
        s.error = e instanceof SetupRefused ? e.message : `The run finished, but its Stream Route could not be cleaned up: ${errMessage(e)}. Choose Clean up now, or remove ${s.routeId} in Stream.`;
        routingRetryDone(s);
        log(run, now, "error", s.error);
      }
    } finally {
      await release?.();
    }
  }
}
function outputUsed(id, table, outputs, ownRouter, more) {
  if ((table.routes ?? []).some((r) => r.output === id))
    return true;
  if (outputs.some((o) => o.id !== ownRouter && o.id !== id && (o.defaultId === id || JSON.stringify(o.rules ?? o.conf ?? "").includes(`"${id}"`))))
    return true;
  if ((more?.inputs ?? []).some((i) => Array.isArray(i.connections) && i.connections.some((c) => c?.output === id)))
    return true;
  return (more?.jobs ?? []).some((j) => j.input?.output === id);
}
async function senderConfs(api, group) {
  try {
    const [inputs, jobs] = await Promise.all([api.streamInputs(group), api.streamJobs(group)]);
    return { inputs, jobs };
  } catch (e) {
    noteQuiet("engine/stream", e);
    return void 0;
  }
}
function reactivateRouting(run) {
  for (const s of run.streamSetup ?? []) {
    if (s.state === "pending" && s.cleanup === "pending")
      continue;
    resetSetup(s);
  }
}
function resetSetup(s) {
  s.state = "pending";
  s.cleanup = "pending";
  delete s.deployedAt;
  delete s.commit;
  delete s.cleanupCommit;
  delete s.error;
  delete s.reused;
  delete s.awaiting;
  delete s.baseVersion;
  delete s.othersUndeployed;
  delete s.cleanupUncommitted;
  delete s.cleanupBaseVersion;
  delete s.cleanupWatchUntil;
  delete s.cleanupCheckAt;
  delete s.cleanupLiveAt;
  delete s.removedOutputs;
  delete s.commitFiles;
  delete s.watchAt;
  if (s.shared)
    delete s.written;
  routingRetryDone(s);
}
var ROUTE_WATCH_MS = 5 * 6e4;
async function routingProblem(run, s, deps) {
  const table = await deps.api.routesTable(s.group);
  const route = table.routes.find((r) => r.id === s.routeId);
  if (!route)
    return `the Route ${s.routeId} is gone from Worker Group ${s.group}`;
  if (route.disabled === true)
    return `the Route ${s.routeId} is turned off in Worker Group ${s.group}`;
  if (!routeInPlace(table, buildRoute(s, run.config.name)))
    return `the Route ${s.routeId} in Worker Group ${s.group} was changed (its filter, Pipeline or Destination)`;
  const outputs = await deps.api.streamOutputs(s.group);
  const ids = new Set(outputs.map((o) => String(o.id)));
  if (s.routerId && !ids.has(s.routerId))
    return `the Output Router ${s.routerId} is gone from Worker Group ${s.group}`;
  const gone = s.outputs.filter((o) => !ids.has(o));
  if (gone.length)
    return `Worker Group ${s.group} no longer has the Destination ${gone.join(", ")}`;
  const chk = checkCriblHttp(await deps.api.streamInput(s.group, CRIBL_HTTP_ID));
  if (chk.state !== "ok")
    return chk.text.replace(/\.$/, "");
  return void 0;
}
async function watchRouting(run, deps) {
  const now = deps.now();
  for (const s of run.streamSetup ?? []) {
    if (s.state !== "ready" || s.cleanup !== "pending")
      continue;
    if (s.watchAt === void 0) {
      s.watchAt = now + ROUTE_WATCH_MS;
      continue;
    }
    if (s.watchAt > now)
      continue;
    if (deps.canSpend && !deps.canSpend(3))
      return;
    s.watchAt = now + ROUTE_WATCH_MS;
    let problem;
    try {
      problem = await routingProblem(run, s, deps);
    } catch (quietErr) {
      noteQuiet("engine/stream", quietErr);
      continue;
    }
    if (!problem)
      continue;
    resetSetup(s);
    s.broken = problem;
    const running = run.status === "running";
    if (running) {
      run.status = "paused";
      run.pausedAt = now;
    }
    const text2 = `${running ? "Paused" : "Delivery on hold"}: ${problem}. Events sent now would be lost. ${running ? "Resume" : "The next step"} checks Stream and sets the Route up again, then waits for you to commit and deploy ${s.group}.`;
    log(run, now, "warn", text2);
    const notify = run.config.alert?.notify ?? [];
    if (notify.length) {
      const r = await queueAlert(deps.api, run, notify, now, { status: running ? "paused" : "on hold", message: `"${run.config.name}" ${running ? "paused" : "on hold"}: ${problem}.` }, deps.markAlertSearches, { key: `stream:${s.group}:${run.log.filter((l) => /^(Paused|Delivery on hold): /.test(l.message)).length}`, claim: deps.claimAlert }).catch((e) => ({ ready: [], problems: [errMessage(e)] }));
      if (r.ready.length)
        log(run, now, "info", `Alert queued for ${r.ready.map((t) => t.id).join(", ")}.`);
      if ("held" in r && r.held)
        log(run, now, "info", `The alert held back: ${heldReason(run, r)}.`);
      else if (r.problems.length)
        log(run, now, "warn", `Could not alert ${r.problems.join("; ")}.`);
    }
  }
}

// shared/stream/streamObjCleanup.ts
async function cleanupGuard(api, group, kinds) {
  const status = await api.versionStatus(group);
  if (!status)
    return { hold: `The app couldn't read Worker Group ${group}'s uncommitted changes, so it can't tell whether a commit would take someone else's along.`, holdFor: "read", theirs: [] };
  const theirs = statusPaths(status).filter((p) => p.startsWith(`groups/${group}/`));
  const inFiles = theirs.filter((p) => kinds.some((k) => isKindFile(k, p)));
  if (inFiles.length)
    return { hold: `Worker Group ${group} has uncommitted changes in ${shortFiles(inFiles, group)}, the file${inFiles.length === 1 ? "" : "s"} this cleanup would commit. Cribl commits whole files, so committing now would take those changes along. Commit or undo them in Stream first.`, holdFor: "commit", theirs, status };
  const live = await api.groupConfigVersion(group).catch(quiet("streamObjects"));
  const changed = live ? await api.filesChangedSince(group, live).catch(quiet("streamObjects")) : void 0;
  const others = undeployedChanges(group, changed, status);
  if (others.length)
    return { hold: `Worker Group ${group} has changes committed but not deployed (${shortFiles(others, group)}). A deploy makes every commit up to it live, so the cleanup's deploy would make those live too. Deploy or revert them in Stream first.`, holdFor: "deploy", theirs, status };
  return { theirs, status };
}
var ORDER = ["route", "router", "lake", "collector", "ruleset"];
function undoCopy(conf) {
  const out = {};
  for (const [k, v] of Object.entries(conf)) {
    if (/secret|password|passwd|token|access_?key|private/i.test(k))
      continue;
    out[k] = v && typeof v === "object" && !Array.isArray(v) ? undoCopy(v) : v;
  }
  delete out.status;
  return out;
}
async function cleanupGroup(api, group, targets, activeUse, ctx) {
  const res = { group, removed: [], skipped: [] };
  const list2 = [...targets].filter((t) => isAppId(t.id)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  if (!list2.length)
    return res;
  const release = ctx.lock ? await ctx.lock(`stream/${group}`, GROUP_LOCK_MS) : void 0;
  if (ctx.lock && !release)
    return { ...res, hold: `A Chunker run is changing Worker Group ${group} right now.`, holdFor: "read" };
  try {
    const kinds = [...new Set(list2.map((t) => t.kind))];
    const guard = await cleanupGuard(api, group, kinds);
    if (guard.hold)
      return { ...res, hold: guard.hold, holdFor: guard.holdFor };
    const snap = await readGroup(api, group);
    const removing = new Set(list2.map((t) => `${t.kind}/${t.id}`));
    for (const t of list2) {
      assertAppId(t.id, KIND_LABEL[t.kind], "delete");
      const runs = activeUse.get(`${group}/${t.kind}/${t.id}`);
      if (runs?.length) {
        res.skipped.push({ ...t, why: `Run ${runs.map((r) => r.name).join(", ")} uses it.` });
        continue;
      }
      try {
        const conf = await removeOne(api, snap, t, removing);
        if (!conf) {
          res.skipped.push({ ...t, why: "Already gone." });
          continue;
        }
        if ("why" in conf) {
          res.skipped.push({ ...t, why: conf.why });
          continue;
        }
        res.removed.push({ kind: t.kind, id: t.id });
        if (ctx.kv && t.kind !== "route")
          await ctx.kv.put(undoKey(group, t.kind, t.id), { group, kind: t.kind, id: t.id, at: ctx.now(), by: ctx.by, conf: undoCopy(conf) }).catch(quiet("streamObjects"));
        await ctx.kv?.delete(recordKey(group, t.kind, t.id)).catch(quiet("streamObjects"));
      } catch (e) {
        res.skipped.push({ ...t, why: errMsg(e) });
      }
    }
    if (!res.removed.length)
      return res;
    const done = await commitOwn(api, group, [...new Set(res.removed.map((r) => r.kind))], guard.theirs, `Chunker: clean up ${res.removed.length === 1 ? objLabel(res.removed[0]) : `${res.removed.length} objects (${res.removed.map((r) => r.id).join(", ")})`}`, ctx.deploy !== false);
    Object.assign(res, done);
    await ctx.kv?.put(`${HISTORY_PREFIX}${ctx.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, { at: ctx.now(), by: ctx.by, action: "remove", group, objects: res.removed, commit: res.commit, files: res.files, deployed: res.deployed }).catch(quiet("streamObjects"));
    return res;
  } catch (e) {
    return { ...res, error: errMsg(e) };
  } finally {
    await release?.();
  }
}
async function removeOne(api, snap, t, removing) {
  const g = snap.group;
  if (t.kind === "route") {
    const r = snap.routes.routes.find((x) => x.id === t.id);
    if (!r)
      return void 0;
    await changeRoutingTable({ api }, g, (tb) => withoutRoute(tb, t.id, "remove"), (tb) => !hasRoute(tb, t.id, false));
    return r;
  }
  if (t.kind === "router" || t.kind === "lake") {
    const o = snap.outputs.find((x) => x.id === t.id);
    if (!o)
      return void 0;
    const table = await api.routesTable(g);
    const outputs = await api.streamOutputs(g);
    if (outputUsed(t.id, table, outputs.filter((x) => !removing.has(`router/${String(x.id)}`))))
      return { why: "Something still sends to it." };
    await api.deleteStreamOutput(g, t.id);
    return o;
  }
  if (t.kind === "collector") {
    const j = snap.jobs.find((x) => x.id === t.id);
    if (!j)
      return void 0;
    await api.deleteCollector(g, t.id);
    return j;
  }
  const b = snap.breakers.find((x) => x.id === t.id);
  if (!b)
    return void 0;
  const users = [
    ...snap.inputs.filter((x) => confRulesets(x).includes(t.id)).map((x) => `Source ${String(x.id)}`),
    ...snap.jobs.filter((x) => !removing.has(`collector/${String(x.id)}`) && confRulesets(x).includes(t.id)).map((x) => `Collector ${String(x.id)}`)
  ];
  if (users.length)
    return { why: `${users.join(", ")} ${users.length === 1 ? "uses" : "use"} it.` };
  await api.deleteBreaker(g, t.id);
  return b;
}
async function commitOwn(api, group, kinds, before, message, deploy) {
  const after = await api.versionStatus(group);
  const paths = (after ? statusPaths(after) : []).filter((p) => p.startsWith(`groups/${group}/`));
  const files = paths.filter((p) => kinds.some((k) => isKindFile(k, p)) && !before.includes(p));
  const leftAlone = paths.filter((p) => !files.includes(p));
  if (!files.length)
    return { files, leftAlone };
  let late = [];
  if (deploy) {
    const live = await api.groupConfigVersion(group).catch(quiet("streamObjects"));
    const changed = live ? await api.filesChangedSince(group, live).catch(quiet("streamObjects")) : void 0;
    late = undeployedChanges(group, changed, after);
  }
  const commit = await api.commitFiles(group, files, message.slice(0, 200));
  if (late.length)
    return { commit, files, leftAlone, deployed: false, undeployedOthers: late };
  if (!commit || !deploy)
    return { commit, files, leftAlone, deployed: false };
  await api.deployGroup(group, commit);
  return { commit, files, leftAlone, deployed: true };
}

// shared/stream/streamObjSweep.ts
var ACTIVE = /* @__PURE__ */ new Set(["running", "paused", "waiting_to_send"]);
async function readRecords(kv, group) {
  const keys = await kv.keys(group ? `${OBJ_PREFIX}${keyPart(group)}/` : OBJ_PREFIX);
  const recs = await Promise.all(keys.map(async (k) => [k, await kv.get(k).catch(quiet("streamObjects"))]));
  return new Map(recs.filter((r) => !!r[1]));
}
function newRecords(items, records, now) {
  const out = [];
  for (const i of items) {
    const key = recordKey(i.group, i.kind, i.id);
    const rec = records.get(key);
    const hashed = i.kind === "collector" || i.kind === "ruleset";
    if (!rec)
      out.push({ group: i.group, kind: i.kind, id: i.id, firstSeen: now, ...hashed && !i.usedByRuns.length ? { confHash: confHash(i.conf) } : {} });
    else if (!rec.confHash && !i.usedByRuns.length && hashed)
      out.push({ ...rec, confHash: confHash(i.conf) });
  }
  return out;
}
function runLinks(runs) {
  const out = [];
  for (const r of runs) {
    const c = r?.config.collect;
    if (!r || !c || c.source.kind !== "saved")
      continue;
    const rulesets = collectorRulesets(c.source);
    if (c.source.breakerRulesets || c.source.newRuleset)
      out.push({ group: c.group, collector: c.source.id, rulesets, run: { id: r.id, name: r.config.name } });
  }
  return out;
}
async function activeUses(store, summaries, links) {
  const map = /* @__PURE__ */ new Map();
  const active = summaries.filter((s) => ACTIVE.has(s.status));
  const runs = await Promise.all(active.map((s) => store.getRun(s.id).catch(quiet("streamObjects"))));
  if (links)
    links.push(...runLinks(runs));
  for (const r of runs) {
    if (!r)
      continue;
    for (const o of runObjects(r)) {
      const k = `${o.group}/${o.kind}/${o.id}`;
      map.set(k, [...(map.get(k) ?? []).filter((x) => x.id !== r.id), { id: r.id, name: r.config.name }]);
    }
  }
  return map;
}
var runUses = (summaries) => summaries.map((s) => ({ id: s.id, name: s.name, active: ACTIVE.has(s.status), updatedAt: s.updatedAt }));
var AWAITING_APPROVAL = "Waiting for your approval: approve it on the Stream map (Cleanup > Stream) or on the run that made it.";
function markApprovals(items, records, summaries) {
  const fromRuns = new Set(summaries.flatMap((s) => (s.cleanupApproved ?? []).map((a) => `${a.group}/collector/${a.id}`)));
  for (const i of items) {
    i.approved = !!records.get(recordKey(i.group, i.kind, i.id))?.approvedAt || fromRuns.has(`${i.group}/${i.kind}/${i.id}`);
    if (i.approved && !i.due && i.status === "left_over" && !i.keep && !i.edited && !i.usedBy.length) {
      i.due = true;
      i.dueWhy = "Its removal was approved and nothing uses it.";
    }
  }
  return items;
}
var isSweepMinute = (now) => Math.floor(now / 6e4) % SWEEP_EVERY_MIN === 5;
async function sweepStreamObjects(api, store, now, budget) {
  const settings = await store.settings();
  const c = cleanupSettings(settings);
  if (c.mode === "press")
    return { skipped: "on press only" };
  if (c.mode === "quiet" && !inQuietHours(c, now))
    return { skipped: "outside quiet hours" };
  if (budget < 30)
    return { skipped: "call budget" };
  const groups = await api.workerGroups();
  if (!groups.length)
    return { skipped: "no Worker Groups" };
  const turn = Math.floor(now / (SWEEP_EVERY_MIN * 6e4)) % groups.length;
  const rotated = [...groups.slice(turn), ...groups.slice(0, turn)].map((g) => g.id);
  const recorded = new Set((await store.kv.keys(OBJ_PREFIX)).map((k) => k.slice(OBJ_PREFIX.length).split("/")[0]));
  const order = [...rotated.filter((g) => recorded.has(keyPart(g))), ...rotated.filter((g) => !recorded.has(keyPart(g)))];
  let snap;
  for (const g of order) {
    snap = await readGroup(api, g).catch(quiet("streamObjects"));
    if (snap)
      break;
  }
  if (!snap)
    return { skipped: "no Worker Group could be read" };
  const group = snap.group;
  const [records, summaries] = await Promise.all([readRecords(store.kv, group), store.summaries()]);
  const active = await activeUses(store, summaries);
  const items = markApprovals(inventoryOf(snap, records, runUses(summaries), active, c, now), records, summaries);
  for (const r of newRecords(items, records, now))
    await store.kv.put(recordKey(r.group, r.kind, r.id), r);
  for (const i of items.filter((x) => x.due && !x.approved)) {
    const key = recordKey(group, i.kind, i.id);
    const rec = records.get(key) ?? { group, kind: i.kind, id: i.id, firstSeen: now };
    if (rec.hold !== AWAITING_APPROVAL)
      await store.kv.put(key, { ...rec, hold: AWAITING_APPROVAL, holdSince: rec.holdSince ?? now });
  }
  const due = items.filter((i) => i.due && i.approved);
  if (!due.length)
    return { group, removed: [], skipped: [] };
  const holder = `sweep-${now}`;
  const res = await cleanupGroup(api, group, due, active, {
    kv: store.kv,
    by: "Automatic cleanup",
    now: () => Date.now(),
    lock: async (name, ttl) => await store.acquireLease(name, holder, ttl) ? () => store.releaseLease(name, holder) : void 0
  });
  if (res.hold) {
    for (const i of due) {
      const key = recordKey(group, i.kind, i.id);
      const rec = records.get(key) ?? { group, kind: i.kind, id: i.id, firstSeen: now };
      if (rec.hold !== res.hold)
        await store.kv.put(key, { ...rec, hold: res.hold, holdSince: rec.holdSince ?? now });
    }
  }
  return res;
}

// shared/run/archive.ts
var GOING = ["running", "paused"];
var ARCHIVE_SUM = "archive/sum/";
var ARCHIVE_DOC = "archive/doc/";
var archivePartPrefix = (id) => `archive/part/${id}/`;
var DEFAULT_ARCHIVE_KEEP = 500;
var DEFAULT_ARCHIVE_DAYS = 90;
var MAX_ARCHIVE_KEEP = 5e3;
var DAY3 = 864e5;
function archiveSettings(s) {
  const n4 = (v, lo, hi, d) => typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
  return {
    enabled: s.archiveRuns !== false,
    keep: n4(s.archiveKeep, 1, MAX_ARCHIVE_KEEP, DEFAULT_ARCHIVE_KEEP),
    days: n4(s.archiveDays, 1, 3650, DEFAULT_ARCHIVE_DAYS)
  };
}
function archiveRow(summary, p) {
  return { ...summary, archivedAt: p.at, ...p.by ? { archivedBy: p.by } : {}, why: p.why, chunks: p.chunks };
}
function prunable(rows, now, cfg) {
  const sorted = [...rows].sort((a, b) => b.archivedAt - a.archivedAt);
  return sorted.filter((r, i) => i >= cfg.keep || now - r.archivedAt > cfg.days * DAY3).map((r) => r.id);
}
function restoredRun(run, now, by) {
  const ended = !GOING.includes(run.status);
  const notes = [];
  if (!ended)
    notes.push(`It was ${run.status} when it was deleted, so it is back as canceled.`);
  const streamSetup = run.streamSetup?.map((s) => {
    const owed = s.cleanup === "pending" || s.cleanup === "running";
    if (owed)
      notes.push(`Stream cleanup of Route ${s.routeId} in ${s.group} was not finished: use Clean up on this page.`);
    return { ...s, ...owed ? { cleanup: "failed" } : {}, cleanupWatchUntil: void 0 };
  });
  const out = {
    ...run,
    status: ended ? run.status : "canceled",
    chunks: ended ? run.chunks : run.chunks.map((c) => c.status === "running" || c.status === "launching" || c.status === "pending" ? { ...c, status: "canceled" } : c),
    pendingCancels: void 0,
    alertResend: void 0,
    arrivalCheck: run.arrivalCheck && (run.arrivalCheck.state === "pending" || run.arrivalCheck.state === "running") ? void 0 : run.arrivalCheck,
    lateCheck: run.lateCheck?.state === "pending" ? void 0 : run.lateCheck,
    alerted: run.alerted?.confirm && (run.alerted.confirm.state === "pending" || run.alerted.confirm.state === "running") ? { ...run.alerted, confirm: void 0 } : run.alerted,
    ...streamSetup ? { streamSetup } : {},
    finishedAt: run.finishedAt ?? now,
    updatedAt: now,
    log: [...run.log, { at: now, level: "info", message: `Restored from the archive by ${by ?? "user"}.${notes.length ? ` ${notes.join(" ")}` : ""}` }]
  };
  return out;
}

// shared/run/lineage.ts
var LINEAGE_PREFIX = "lineage/";
var MAX_SPANS = 50;
function lineageSegment(id) {
  return id.replace(/[^A-Za-z0-9_.-]/g, (ch) => `_${ch.codePointAt(0).toString(16)}_`);
}
function lineageKey(datasetId, runId) {
  return `${LINEAGE_PREFIX}${lineageSegment(datasetId)}/${lineageSegment(runId)}`;
}
function lineagePrefix(datasetId) {
  return `${LINEAGE_PREFIX}${lineageSegment(datasetId)}/`;
}
function mergeSpans(windows) {
  const sorted = windows.filter((w) => w.latest > w.earliest).sort((a, b) => a.earliest - b.earliest);
  const out = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && w.earliest <= last.latest)
      last.latest = Math.max(last.latest, w.latest);
    else
      out.push({ earliest: w.earliest, latest: w.latest });
  }
  return out;
}
function capSpans(spans, max2 = MAX_SPANS) {
  const out = spans.map((s) => ({ ...s }));
  while (out.length > max2) {
    let at2 = 0;
    for (let i = 1; i < out.length - 1; i++)
      if (out[i + 1].earliest - out[i].latest < out[at2 + 1].earliest - out[at2].latest)
        at2 = i;
    out.splice(at2, 2, { earliest: out[at2].earliest, latest: out[at2 + 1].latest });
  }
  return out;
}
var ENDED = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
function lineageEntries(run) {
  if (!ENDED.has(run.status))
    return [];
  const cfg = run.config;
  const base = {
    runId: run.id,
    runName: cfg.name,
    status: run.status,
    finishedAt: run.finishedAt ?? run.updatedAt,
    earliest: cfg.earliest,
    latest: cfg.latest,
    query: cfg.query ? cfg.query.slice(0, 500) : void 0
  };
  const out = [];
  const t = cfg.export;
  if (t?.datasetId && !t.datasetId.startsWith(CACHE_DATASET_PREFIX)) {
    const leaves = leafChunks(run.chunks);
    const done = leaves.filter((c) => c.status === "completed");
    const spans = mergeSpans(done);
    if (spans.length) {
      const tags = done.flatMap(chunkTags);
      out.push({
        ...base,
        datasetId: t.datasetId,
        kind: t.kind === "search" ? "search" : "lake",
        spans: capSpans(spans),
        missing: leaves.length - done.length,
        tagged: !!t.tag,
        retried: run.cache?.superseded || void 0,
        cleanQuery: t.tag ? exportCleanQuery(t.datasetId, run.id, run.cache?.supersededTags ?? [], tags) : void 0
      });
    }
  }
  for (const d of cfg.lake?.destinations ?? []) {
    const ex = d.export;
    if (d.kind !== "lake" && d.kind !== "search" || !ex?.datasetId)
      continue;
    const batches = (run.cache?.deliveries ?? []).filter((b) => b.dest === d.id);
    const done = batches.filter((b) => b.status === "completed");
    const spans = mergeSpans(done);
    if (!spans.length)
      continue;
    out.push({
      ...base,
      datasetId: ex.datasetId,
      kind: d.kind,
      spans: capSpans(spans),
      missing: batches.length - done.length,
      tagged: !!ex.tag,
      // Destinations are tagged per batch attempt; the run tag alone reads all of them.
      cleanQuery: ex.tag ? `dataset=${JSON.stringify(ex.datasetId)} | where sc_run == ${JSON.stringify(run.id)}` : void 0
    });
  }
  return out;
}

// node_modules/fflate/esm/browser.js
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  1,
  1,
  2,
  2,
  2,
  2,
  3,
  3,
  3,
  3,
  4,
  4,
  4,
  4,
  5,
  5,
  5,
  5,
  0,
  /* unused */
  0,
  0,
  /* impossible */
  0
]);
var fdeb = new u8([
  0,
  0,
  0,
  0,
  1,
  1,
  2,
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  7,
  7,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12,
  12,
  13,
  13,
  /* unused */
  0,
  0
]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i = 0; i < 31; ++i) {
    b[i] = start += 1 << eb[i - 1];
  }
  var r = new i32(b[30]);
  for (var i = 1; i < 30; ++i) {
    for (var j = b[i]; j < b[i + 1]; ++j) {
      r[j] = j - b[i] << 5 | i;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0; i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = function(cd, mb, r) {
  var s = cd.length;
  var i = 0;
  var l = new u16(mb);
  for (; i < s; ++i) {
    if (cd[i])
      ++l[cd[i] - 1];
  }
  var le = new u16(mb);
  for (i = 1; i < mb; ++i) {
    le[i] = le[i - 1] + l[i - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        var sv = i << 4 | cd[i];
        var r_1 = mb - cd[i];
        var v = le[cd[i] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i = 0; i < s; ++i) {
      if (cd[i]) {
        co[i] = rev[le[cd[i] - 1]++] >> 15 - cd[i];
      }
    }
  }
  return co;
};
var flt = new u8(288);
for (i = 0; i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144; i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256; i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280; i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0; i < 32; ++i)
  fdt[i] = 5;
var i;
var flm = /* @__PURE__ */ hMap(flt, 9, 0);
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i = 1; i < a.length; ++i) {
    if (a[i] > m)
      m = a[i];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  // determined by compression function
  "no callback",
  "invalid UTF-8 data",
  "invalid extra field",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data",
  // determined by unknown compression method
  "comment too long"
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var inflt = function(dat, st, buf, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0, tbts = sl * 8;
  var noBuf = !buf, fst = st.i;
  var resize = noBuf || fst != 2;
  var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, lm = st.l, dm = st.d, lbt = st.m, dbt = st.n;
  if (!sl || final && !lm)
    return noBuf ? new u8(0) : buf.subarray(0, st.b || 0);
  if (noBuf)
    buf = new u8(sl * 3);
  var cbuf = function(l2) {
    var bl = buf.length;
    if (l2 > bl) {
      var nbuf = new u8(Math.max(bl * 2, l2));
      nbuf.set(buf);
      buf = nbuf;
    }
  };
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (fst)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + l);
        buf.set(dat.subarray(s, Math.min(t, s + buf.length - bt)), bt);
        st.b = bt += l, st.p = pos = t * 8, st.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i = 0; i < hcLen; ++i) {
          clt[clim[i]] = bits(dat, pos + i * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i = 0; i < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i++] = s;
          } else {
            var c = 0, n4 = 0;
            if (s == 16)
              n4 = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i - 1];
            else if (s == 17)
              n4 = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n4 = 11 + bits(dat, pos, 127), pos += 7;
            while (n4--)
              ldt[i++] = c;
          }
        }
        var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt);
        dbt = max(dt);
        lm = hMap(lt, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (fst)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (; ; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (fst)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf[bt++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i = sym - 257, b = fleb[i];
          add = bits(dat, pos, (1 << b) - 1) + fl[i];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (fst)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + 131072);
        var end = bt + add;
        if (bt < dt) {
          var shift = dl - dt, dend = Math.min(dt, end);
          if (shift + bt < 0)
            err(3);
          for (; bt < dend; ++bt)
            buf[bt] = dict[shift + bt];
        }
        for (; bt < end; ++bt)
          buf[bt] = buf[bt - dt];
      }
    }
    st.l = lm, st.p = lpos, st.b = bt, st.f = final;
    if (lm)
      final = 1, st.m = lbt, st.d = dm, st.n = dbt;
  } while (!final && (resize || bt < buf.length));
  return bt != buf.length && noBuf ? slc(buf, 0, bt) : buf.subarray(0, bt);
};
var wbits = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
};
var wbits16 = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
  d[o + 2] |= v >> 16;
};
var hTree = function(d, mb) {
  var t = [];
  for (var i = 0; i < d.length; ++i) {
    if (d[i])
      t.push({ s: i, f: d[i] });
  }
  var s = t.length;
  var t2 = t.slice();
  if (s <= 1) {
    var c = s && t[0].s;
    var v = new u8(c + 1);
    v[c] = 1;
    return { t: v, l: 1 };
  }
  t.sort(function(a, b) {
    return a.f - b.f;
  });
  t.push({ s: -1, f: 25001 });
  var l = t[0], r = t[1], i0 = 0, i1 = 1, i2 = 2;
  t[0] = { s: -1, f: l.f + r.f, l, r };
  while (i1 != s - 1) {
    l = t[t[i0].f < t[i2].f ? i0++ : i2++];
    r = t[i0 != i1 && t[i0].f < t[i2].f ? i0++ : i2++];
    t[i1++] = { s: -1, f: l.f + r.f, l, r };
  }
  var maxSym = t2[0].s;
  for (var i = 1; i < s; ++i) {
    if (t2[i].s > maxSym)
      maxSym = t2[i].s;
  }
  var tr = new u16(maxSym + 1);
  var mbt = ln(t[i1 - 1], tr, 0);
  if (mbt > mb) {
    var i = 0, dt = 0;
    var lft = mbt - mb, cst = 1 << lft;
    t2.sort(function(a, b) {
      return tr[b.s] - tr[a.s] || a.f - b.f;
    });
    for (; i < s; ++i) {
      var i2_1 = t2[i].s;
      if (tr[i2_1] > mb) {
        dt += cst - (1 << mbt - tr[i2_1]);
        tr[i2_1] = mb;
      } else
        break;
    }
    dt >>= lft;
    while (dt > 0) {
      var i2_2 = t2[i].s;
      if (tr[i2_2] < mb)
        dt -= 1 << mb - tr[i2_2]++ - 1;
      else
        ++i;
    }
    for (; i >= 0 && dt; --i) {
      var i2_3 = t2[i].s;
      if (tr[i2_3] == mb) {
        --tr[i2_3];
        ++dt;
      }
    }
    mbt = mb;
  }
  return { t: new u8(tr), l: mbt };
};
var ln = function(n4, l, d) {
  return n4.s == -1 ? Math.max(ln(n4.l, l, d + 1), ln(n4.r, l, d + 1)) : l[n4.s] = d;
};
var lc = function(c) {
  var s = c.length;
  while (s && !c[--s])
    ;
  var cl = new u16(++s);
  var cli = 0, cln = c[0], cls = 1;
  var w = function(v) {
    cl[cli++] = v;
  };
  for (var i = 1; i <= s; ++i) {
    if (c[i] == cln && i != s)
      ++cls;
    else {
      if (!cln && cls > 2) {
        for (; cls > 138; cls -= 138)
          w(32754);
        if (cls > 2) {
          w(cls > 10 ? cls - 11 << 5 | 28690 : cls - 3 << 5 | 12305);
          cls = 0;
        }
      } else if (cls > 3) {
        w(cln), --cls;
        for (; cls > 6; cls -= 6)
          w(8304);
        if (cls > 2)
          w(cls - 3 << 5 | 8208), cls = 0;
      }
      while (cls--)
        w(cln);
      cls = 1;
      cln = c[i];
    }
  }
  return { c: cl.subarray(0, cli), n: s };
};
var clen = function(cf, cl) {
  var l = 0;
  for (var i = 0; i < cl.length; ++i)
    l += cf[i] * cl[i];
  return l;
};
var wfblk = function(out, pos, dat) {
  var s = dat.length;
  var o = shft(pos + 2);
  out[o] = s;
  out[o + 1] = s >> 8;
  out[o + 2] = out[o] ^ 255;
  out[o + 3] = out[o + 1] ^ 255;
  for (var i = 0; i < s; ++i)
    out[o + i + 4] = dat[i];
  return (o + 4 + s) * 8;
};
var wblk = function(dat, out, final, syms, lf, df, eb, li, bs, bl, p) {
  wbits(out, p++, final);
  ++lf[256];
  var _a2 = hTree(lf, 15), dlt = _a2.t, mlb = _a2.l;
  var _b2 = hTree(df, 15), ddt = _b2.t, mdb = _b2.l;
  var _c = lc(dlt), lclt = _c.c, nlc = _c.n;
  var _d = lc(ddt), lcdt = _d.c, ndc = _d.n;
  var lcfreq = new u16(19);
  for (var i = 0; i < lclt.length; ++i)
    ++lcfreq[lclt[i] & 31];
  for (var i = 0; i < lcdt.length; ++i)
    ++lcfreq[lcdt[i] & 31];
  var _e = hTree(lcfreq, 7), lct = _e.t, mlcb = _e.l;
  var nlcc = 19;
  for (; nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc)
    ;
  var flen = bl + 5 << 3;
  var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
  var dtlen = clen(lf, dlt) + clen(df, ddt) + eb + 14 + 3 * nlcc + clen(lcfreq, lct) + 2 * lcfreq[16] + 3 * lcfreq[17] + 7 * lcfreq[18];
  if (bs >= 0 && flen <= ftlen && flen <= dtlen)
    return wfblk(out, p, dat.subarray(bs, bs + bl));
  var lm, ll, dm, dl;
  wbits(out, p, 1 + (dtlen < ftlen)), p += 2;
  if (dtlen < ftlen) {
    lm = hMap(dlt, mlb, 0), ll = dlt, dm = hMap(ddt, mdb, 0), dl = ddt;
    var llm = hMap(lct, mlcb, 0);
    wbits(out, p, nlc - 257);
    wbits(out, p + 5, ndc - 1);
    wbits(out, p + 10, nlcc - 4);
    p += 14;
    for (var i = 0; i < nlcc; ++i)
      wbits(out, p + 3 * i, lct[clim[i]]);
    p += 3 * nlcc;
    var lcts = [lclt, lcdt];
    for (var it = 0; it < 2; ++it) {
      var clct = lcts[it];
      for (var i = 0; i < clct.length; ++i) {
        var len = clct[i] & 31;
        wbits(out, p, llm[len]), p += lct[len];
        if (len > 15)
          wbits(out, p, clct[i] >> 5 & 127), p += clct[i] >> 12;
      }
    }
  } else {
    lm = flm, ll = flt, dm = fdm, dl = fdt;
  }
  for (var i = 0; i < li; ++i) {
    var sym = syms[i];
    if (sym > 255) {
      var len = sym >> 18 & 31;
      wbits16(out, p, lm[len + 257]), p += ll[len + 257];
      if (len > 7)
        wbits(out, p, sym >> 23 & 31), p += fleb[len];
      var dst = sym & 31;
      wbits16(out, p, dm[dst]), p += dl[dst];
      if (dst > 3)
        wbits16(out, p, sym >> 5 & 8191), p += fdeb[dst];
    } else {
      wbits16(out, p, lm[sym]), p += ll[sym];
    }
  }
  wbits16(out, p, lm[256]);
  return p + ll[256];
};
var deo = /* @__PURE__ */ new i32([65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632]);
var et = /* @__PURE__ */ new u8(0);
var dflt = function(dat, lvl, plvl, pre, post, st) {
  var s = st.z == null ? dat.length : st.z;
  var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
  var w = o.subarray(pre, o.length - post);
  var lst = st.l;
  var pos = (st.r || 0) & 7, wi = st.w || 0;
  if (lvl) {
    if (pos)
      w[0] = st.r >> 3;
    var opt = deo[lvl - 1];
    var n4 = opt >> 13, c = opt & 8191;
    var msk_1 = (1 << plvl) - 1;
    var prev = st.p || new u16(32768), head = st.h || new u16(msk_1 + 1);
    var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
    var hsh = function(i2) {
      return (dat[i2] ^ dat[i2 + 1] << bs1_1 ^ dat[i2 + 2] << bs2_1) & msk_1;
    };
    var syms = new i32(25e3);
    var lf = new u16(288), df = new u16(32);
    var lc_1 = 0, eb = 0, i = st.i || 0, li = 0, bs = wi;
    for (; i + 2 < s; ++i) {
      var hv = hsh(i);
      var imod = i & 32767, pimod = head[hv];
      prev[imod] = pimod;
      head[hv] = imod;
      if (wi <= i) {
        var rem = s - i;
        if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
          pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i - bs, pos);
          li = lc_1 = eb = 0, bs = i;
          for (var j = 0; j < 286; ++j)
            lf[j] = 0;
          for (var j = 0; j < 30; ++j)
            df[j] = 0;
        }
        var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
        if (rem > 2 && hv == hsh(i - dif)) {
          var maxn = Math.min(n4, rem) - 1;
          var maxd = Math.min(32767, i);
          var ml = Math.min(258, rem);
          while (dif <= maxd && --ch_1 && imod != pimod) {
            if (dat[i + l] == dat[i + l - dif]) {
              var nl = 0;
              for (; nl < ml && dat[i + nl] == dat[i + nl - dif]; ++nl)
                ;
              if (nl > l) {
                l = nl, d = dif;
                if (nl > maxn)
                  break;
                var mmd = Math.min(dif, nl - 2);
                var md = 0;
                for (var j = 0; j < mmd; ++j) {
                  var ti = i - dif + j & 32767;
                  var pti = prev[ti];
                  var cd = ti - pti & 32767;
                  if (cd > md)
                    md = cd, pimod = ti;
                }
              }
            }
            imod = pimod, pimod = prev[imod];
            dif += imod - pimod & 32767;
          }
        }
        if (d) {
          syms[li++] = 268435456 | revfl[l] << 18 | revfd[d];
          var lin = revfl[l] & 31, din = revfd[d] & 31;
          eb += fleb[lin] + fdeb[din];
          ++lf[257 + lin];
          ++df[din];
          wi = i + l;
          ++lc_1;
        } else {
          syms[li++] = dat[i];
          ++lf[dat[i]];
        }
      }
    }
    for (i = Math.max(i, wi); i < s; ++i) {
      syms[li++] = dat[i];
      ++lf[dat[i]];
    }
    pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i - bs, pos);
    if (!lst) {
      st.r = pos & 7 | w[pos / 8 | 0] << 3;
      pos -= 7;
      st.h = head, st.p = prev, st.i = i;
    }
  } else {
    var z = Math.max(s, wi + lst);
    for (var i = wi; i < z; i += 65535) {
      var e = i + 65535;
      if (e >= s) {
        w[pos / 8 | 0] = lst;
        e = s;
      }
      pos = wfblk(w, pos + 1, dat.subarray(i, e));
    }
    st.i = s;
  }
  return slc(o, 0, pre + shft(pos) + post);
};
var crct = /* @__PURE__ */ function() {
  var t = new Int32Array(256);
  for (var i = 0; i < 256; ++i) {
    var c = i, k = 9;
    while (--k)
      c = (c & 1 && -306674912) ^ c >>> 1;
    t[i] = c;
  }
  return t;
}();
var crc = function() {
  var c = -1;
  return {
    p: function(d) {
      var cr = c;
      for (var i = 0; i < d.length; ++i)
        cr = crct[cr & 255 ^ d[i]] ^ cr >>> 8;
      c = cr;
    },
    d: function() {
      return ~c;
    }
  };
};
var dopt = function(dat, opt, pre, post, st) {
  if (!st) {
    st = { l: 1 };
    if (opt.dictionary) {
      var dict = opt.dictionary.subarray(-32768);
      var newDat = new u8(dict.length + dat.length);
      newDat.set(dict);
      newDat.set(dat, dict.length);
      dat = newDat;
      st.w = dict.length;
    }
  }
  return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st);
};
var wbytes = function(d, b, v) {
  for (; v; ++b)
    d[b] = v, v >>>= 8;
};
var gzh = function(c, o) {
  var fn = o.filename;
  c[0] = 31, c[1] = 139, c[2] = 8, c[8] = o.level < 2 ? 4 : o.level == 9 ? 2 : 0, c[9] = 3;
  if (o.mtime != 0)
    wbytes(c, 4, Math.floor(new Date(o.mtime || Date.now()) / 1e3));
  if (fn) {
    c[3] = 8;
    for (var i = 0; i <= fn.length; ++i)
      c[i + 10] = fn.charCodeAt(i);
  }
};
var gzs = function(d) {
  if (d[0] != 31 || d[1] != 139 || d[2] != 8)
    err(6, "invalid gzip data");
  var flg = d[3];
  var st = 10;
  if (flg & 4)
    st += (d[10] | d[11] << 8) + 2;
  for (var zs = (flg >> 3 & 1) + (flg >> 4 & 1); zs > 0; zs -= !d[st++])
    ;
  return st + (flg & 2);
};
var gzl = function(d) {
  var l = d.length;
  return (d[l - 4] | d[l - 3] << 8 | d[l - 2] << 16 | d[l - 1] << 24) >>> 0;
};
var gzhl = function(o) {
  return 10 + (o.filename ? o.filename.length + 1 : 0);
};
function gzipSync(data, opts2) {
  if (!opts2)
    opts2 = {};
  var c = crc(), l = data.length;
  c.p(data);
  var d = dopt(data, opts2, gzhl(opts2), 8), s = d.length;
  return gzh(d, opts2), wbytes(d, s - 8, c.d()), wbytes(d, s - 4, l), d;
}
function gunzipSync(data, opts2) {
  var st = gzs(data), sc = data.length - st - 8, su = gzl(data);
  if (sc < 0 || su > sc * 1032)
    err(6, "invalid gzip data");
  return inflt(data.subarray(st, -8), { i: 2 }, opts2 && opts2.out || new u8(su), opts2 && opts2.dictionary);
}
var te = typeof TextEncoder != "undefined" && /* @__PURE__ */ new TextEncoder();
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {
}
var dutf8 = function(d) {
  for (var r = "", i = 0; ; ) {
    var c = d[i++];
    var eb = (c > 127) + (c > 223) + (c > 239);
    if (i + eb > d.length)
      return { s: r, r: slc(d, i - 1) };
    if (!eb)
      r += String.fromCharCode(c);
    else if (eb == 3) {
      c = ((c & 15) << 18 | (d[i++] & 63) << 12 | (d[i++] & 63) << 6 | d[i++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
    } else if (eb & 1)
      r += String.fromCharCode((c & 31) << 6 | d[i++] & 63);
    else
      r += String.fromCharCode((c & 15) << 12 | (d[i++] & 63) << 6 | d[i++] & 63);
  }
};
function strToU8(str3, latin1) {
  if (latin1) {
    var ar_1 = new u8(str3.length);
    for (var i = 0; i < str3.length; ++i)
      ar_1[i] = str3.charCodeAt(i);
    return ar_1;
  }
  if (te)
    return te.encode(str3);
  var l = str3.length;
  var ar = new u8(str3.length + (str3.length >> 1));
  var ai = 0;
  var w = function(v) {
    ar[ai++] = v;
  };
  for (var i = 0; i < l; ++i) {
    if (ai + 5 > ar.length) {
      var n4 = new u8(ai + 8 + (l - i << 1));
      n4.set(ar);
      ar = n4;
    }
    var c = str3.charCodeAt(i);
    if (c < 128 || latin1)
      w(c);
    else if (c < 2048)
      w(192 | c >> 6), w(128 | c & 63);
    else if (c > 55295 && c < 57344)
      c = 65536 + ((c & 1023) << 10) | str3.charCodeAt(++i) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
    else
      w(224 | c >> 12), w(128 | c >> 6 & 63), w(128 | c & 63);
  }
  return slc(ar, 0, ai);
}
function strFromU8(dat, latin1) {
  if (latin1) {
    var r = "";
    for (var i = 0; i < dat.length; i += 16384)
      r += String.fromCharCode.apply(null, dat.subarray(i, i + 16384));
    return r;
  } else if (td) {
    return td.decode(dat);
  } else {
    var _a2 = dutf8(dat), s = _a2.s, r = _a2.r;
    if (r.length)
      err(8);
    return s;
  }
}

// shared/run/runDoc.ts
var DOC_LIMIT_BYTES = 9e4;
var PART_CHARS = 9e4;
var PACKED = "chunker-gzip-b64";
var partPrefix = (id) => `runs/part/${id}/`;
function isPacked(v) {
  return !!v && typeof v === "object" && v.packed === PACKED && typeof v.data === "string";
}
function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768)
    s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function fromBase64(text2) {
  const raw = atob(text2);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++)
    out[i] = raw.charCodeAt(i);
  return out;
}
function packDoc(doc, gen) {
  const json2 = JSON.stringify(doc);
  if (strToU8(json2).length <= DOC_LIMIT_BYTES)
    return { head: doc, parts: [] };
  const b64 = toBase64(gzipSync(strToU8(json2), { level: 9 }));
  const slices = [];
  for (let i = 0; i < b64.length; i += PART_CHARS)
    slices.push(b64.slice(i, i + PART_CHARS));
  const head = { packed: PACKED, parts: slices.length, data: slices[0] ?? "" };
  if (slices.length > 1)
    head.gen = gen;
  return { head, parts: slices.slice(1) };
}
function unpackDoc(head, rest) {
  return JSON.parse(strFromU8(gunzipSync(fromBase64(head.data + rest.join("")))));
}

// shared/store/packedDocs.ts
var newGeneration = (now = Date.now()) => `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
var PackedDocs = class {
  constructor(kv, keys, what, oldParts) {
    this.known = /* @__PURE__ */ new Map();
    this.kv = kv;
    this.keys = keys;
    this.what = what;
    this.oldParts = oldParts;
  }
  partKey(id, gen, n4) {
    return `${this.keys.parts(id)}${gen}/${n4}`;
  }
  async read(id, again = true) {
    const head = await this.kv.get(this.keys.doc(id));
    if (!isPacked(head)) {
      this.known.delete(id);
      return head;
    }
    const rest = [];
    if (head.parts > 1 && head.gen) {
      for (let n4 = 1; n4 < head.parts; n4++) {
        const part = await this.kv.get(this.partKey(id, head.gen, n4));
        if (typeof part !== "string") {
          if (again)
            return this.read(id, false);
          throw new ApiError(500, `${this.what} "${id}" is stored in parts and part ${n4} is missing.`);
        }
        rest.push(part);
      }
      this.known.set(id, { gen: head.gen, parts: head.parts });
    } else
      this.known.delete(id);
    return unpackDoc(head, rest);
  }
  async write(id, doc, now = Date.now()) {
    const gen = newGeneration(now);
    const { head, parts } = packDoc(doc, gen);
    const prefix = this.keys.parts(id);
    const listed = this.oldParts === "list" && (parts.length || isPacked(head)) ? await this.kv.keys(prefix).catch(quiet("packedDocs", [])) : [];
    const prev = this.known.get(id);
    for (const [i, part] of parts.entries())
      await this.kv.put(this.partKey(id, gen, i + 1), part);
    await this.kv.put(this.keys.doc(id), head);
    if (parts.length)
      this.known.set(id, { gen, parts: parts.length + 1 });
    else
      this.known.delete(id);
    const old = this.oldParts === "list" ? listed.filter((k) => !k.startsWith(`${prefix}${gen}/`)) : prev && prev.gen !== gen ? Array.from({ length: prev.parts - 1 }, (_, i) => this.partKey(id, prev.gen, i + 1)) : [];
    for (const k of old)
      await this.kv.delete(k).catch(quiet("packedDocs"));
  }
  /** Deletes the envelope and every part. */
  async remove(id) {
    await this.kv.delete(this.keys.doc(id));
    for (const k of await this.kv.keys(this.keys.parts(id)).catch(quiet("packedDocs", [])))
      await this.kv.delete(k).catch(quiet("packedDocs"));
    this.known.delete(id);
  }
};

// shared/store/commandQueue.ts
var CommandQueue = class {
  constructor(kv, prefix, label3) {
    this.kv = kv;
    this.prefix = prefix;
    this.label = label3;
  }
  async put(owner, name, command) {
    await this.kv.put(`${this.prefix(owner)}${name}`, command);
  }
  /** Commands waiting for `owner`, oldest first (by `at`, then key), and every key that may be removed. */
  async peek(owner) {
    const listed = (await this.kv.keys(this.prefix(owner))).sort();
    const commands = [];
    const keys = [];
    for (const key of listed) {
      let command;
      try {
        command = await this.kv.get(key);
      } catch (e) {
        noteQuiet(this.label, e);
        continue;
      }
      keys.push(key);
      if (command)
        commands.push({ key, command });
    }
    commands.sort((a, b) => a.command.at - b.command.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return { commands, keys };
  }
  async ack(keys) {
    for (const k of keys)
      await this.kv.delete(k).catch(quiet(this.label));
  }
  /** Deletes every command queued for `owner`. */
  async clear(owner, strict = false) {
    const keys = strict ? await this.kv.keys(this.prefix(owner)) : await this.kv.keys(this.prefix(owner)).catch(quiet(this.label, []));
    for (const k of keys) {
      if (strict)
        await this.kv.delete(k);
      else
        await this.kv.delete(k).catch(quiet(this.label));
    }
  }
};

// shared/run/migrate.ts
var RUN_SCHEMA_VERSION = 2;
var RUN_STEPS = {
  // Version 1: documents written before the field existed (the shape matches version 2).
  1: (doc) => ({ ...doc, v: 2 })
};
function docVersion(doc) {
  const v = doc.v;
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : 1;
}
function migrateRun(raw) {
  const from = docVersion(raw);
  if (from > RUN_SCHEMA_VERSION)
    return { doc: raw, from, newer: true };
  let doc = raw;
  for (let v = from; v < RUN_SCHEMA_VERSION; v++) {
    const step = RUN_STEPS[v];
    if (!step)
      throw new Error(`No migration from run schema version ${v} to ${v + 1}.`);
    doc = step(doc);
  }
  return { doc, from, newer: false };
}
function canDrive(run) {
  return docVersion(run) <= RUN_SCHEMA_VERSION;
}
var NEWER_RUN_TEXT = "A newer version of the app wrote this run, so this version leaves it alone. Upgrade the app to keep it going.";

// shared/run/chunkLimit.ts
var MAX_CHUNKS_CAP = 5e3;
var DEFAULT_HISTORY_MARGIN = 10;
var fmt = (n4) => numText(n4);
function chunkLimit(s) {
  const jobs = s.criblHistoryMaxJobs && s.criblHistoryMaxJobs > 0 ? Math.floor(s.criblHistoryMaxJobs) : void 0;
  const margin = Math.min(90, Math.max(0, s.historyMarginPct ?? DEFAULT_HISTORY_MARGIN));
  if ((s.maxChunksMode ?? "history") === "history" && jobs) {
    const raw = Math.max(1, Math.floor(jobs * (100 - margin) / 100));
    const max2 = Math.min(MAX_CHUNKS_CAP, raw);
    const capped = raw > MAX_CHUNKS_CAP ? `, and never more than ${fmt(MAX_CHUNKS_CAP)}` : "";
    return { max: max2, historyJobs: jobs, why: `${margin}% under Cribl Search's Search history job limit of ${fmt(jobs)}${capped}, so a run doesn't push its own or anyone else's jobs out of Search history` };
  }
  const fixed = Math.min(MAX_CHUNKS_CAP, Math.max(1, Math.floor(s.maxChunks)));
  const over = jobs && fixed > jobs ? `; that is more than Cribl Search's Search history job limit of ${fmt(jobs)}, so a run that long pushes its first jobs out of Search history` : "";
  return { max: fixed, ...jobs ? { historyJobs: jobs } : {}, why: (s.maxChunksMode ?? "history") === "history" ? `Settings' maximum: Cribl Search's Search history job limit couldn't be read` : `the fixed maximum in Settings${over}` };
}
var maxChunksOf = (s) => chunkLimit(s).max;
var chunkLimitText = (s) => {
  const l = chunkLimit(s);
  return `${fmt(l.max)} allowed per run (${l.why})`;
};

// shared/run/runs.ts
function newRunId(now = Date.now()) {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}
function cacheDatasetId(runId) {
  return `${CACHE_DATASET_PREFIX}${runId}`;
}
function validateConfig(config, settings) {
  return validateSetup(config, settings).map((i) => i.message);
}
function validateSetup(config, settings) {
  const out = [];
  let step = 0;
  const errors = { push: (...m) => void out.push(...m.map((message) => ({ step, message }))) };
  if (!config.name.trim())
    errors.push("Give the run a name.");
  if (config.vendor)
    errors.push(...vendorProblems(config.vendor).filter((m) => !(config.splunk && /XQL|connect/.test(m))));
  if (config.delivery === "collect")
    errors.push(...validateCollect(config.collect));
  else if (!(config.splunk && !config.query.trim()) && !(config.vendor && !config.vendor.provider)) {
    for (const i of checkQuery(config.query, config.delivery))
      if (i.level === "error")
        errors.push(i.message);
  }
  errors.push(...validateHistory(config));
  if (config.splunk) {
    errors.push(...splunkProblems(config.splunk, { verifyCounts: config.verifyCounts }));
    errors.push(...restoreProblems(config.splunk, config, Date.now()));
    if (config.splunk.mode === "paged" && config.lateRecountMinutes)
      errors.push(config.splunk.api === "xsiam" ? "Migrate from Cortex XSIAM: Recount for late data doesn't work with XQL runs (each chunk is checked against its own query's count)." : `Migrate from ${jobTool(config.splunk)}: Recount for late data works with oneshot runs only (a job + pages run counts with each chunk's Splunk job).`);
  }
  step = 1;
  if (!(config.latest > config.earliest))
    errors.push("The end time must be after the start time.");
  if (!(config.chunkSeconds > 0))
    errors.push("The chunk size must be greater than zero.");
  const n4 = countChunks(config.earliest, config.latest, config.chunkSeconds);
  if (n4 > maxChunksOf(settings)) {
    errors.push(`This would create ${numText(n4)} chunks, more than the ${chunkLimitText(settings)}. Use a larger chunk size or a shorter time range, or split it into several runs.`);
  }
  step = 1;
  if (!(config.concurrency >= 1 && config.concurrency <= Math.min(settings.maxConcurrency, CONCURRENCY_LIMIT))) {
    errors.push(`Run between 1 and ${numText(Math.min(settings.maxConcurrency, CONCURRENCY_LIMIT))} parallel searches at a time.`);
  }
  for (const f of config.extraFields) {
    const e = validateExtraField(f);
    if (e)
      errors.push(e);
  }
  step = 0;
  if (config.eventTime) {
    const e = validateEventTime(config.eventTime);
    if (e)
      errors.push(`Event time: ${e}`);
  }
  step = 1;
  if (config.tags?.templates.length) {
    const e = validateTags(config.tags);
    if (e)
      errors.push(e);
    if (config.extraFields.some((f) => f.name === config.tags.field))
      errors.push(`"${config.tags.field}" is both an extra field and the tags field. Use one or the other.`);
  }
  step = 2;
  if (config.delivery === "collect")
    errors.push(...validateCollectTarget(config.collect));
  if (config.alert?.send) {
    const e = validateSendTarget({ ...config.alert.send, tee: false });
    if (e)
      errors.push(`Alert: ${e}`);
  }
  for (const e of validateNotify(config.alert?.notify))
    errors.push(`Alert: ${e}`);
  errors.push(...validateAlertLimit(config.alert?.limit));
  step = 1;
  if (config.maxResults !== void 0 && !(Number.isInteger(config.maxResults) && config.maxResults >= 1 && config.maxResults <= 1e7)) {
    errors.push("The results limit must be a whole number from 1 to 10,000,000.");
  }
  step = 2;
  if (config.delivery === "export") {
    if (!config.export)
      errors.push("Choose the dataset to export to.");
    else {
      const e = validateExportTarget(config.export);
      if (e)
        errors.push(e);
      if (config.export.datasetId.startsWith(CACHE_DATASET_PREFIX))
        errors.push("That is a temporary cache dataset. Choose a dataset you keep.");
    }
  }
  if (config.delivery === "lake" && config.lake?.destinations) {
    errors.push(...validateDestinations(config.lake.destinations));
  } else if (config.delivery === "direct" || config.delivery === "lake") {
    if (!config.send)
      errors.push("Choose where to send the events.");
    else {
      const e = validateSendTarget(config.send);
      if (e)
        errors.push(e);
    }
  }
  if (config.delivery === "lake") {
    if (!config.lake)
      errors.push("Lake cache settings are missing.");
    else if (!config.lake.exportClause.includes("{dataset}"))
      errors.push("The export operator in Settings must contain {dataset}.");
  }
  return out;
}
function datasetSuffix(atMs) {
  return `_${new Date(atMs).toISOString().slice(0, 13).replace(/[-T]/g, "")}`;
}
function withDatasetSuffix(config, atMs) {
  const ex = config.export;
  if (ex?.create?.suffix) {
    const base = ex.create.baseId ?? ex.datasetId;
    return { ...config, export: { ...ex, datasetId: `${base}${datasetSuffix(atMs)}`, create: { ...ex.create, baseId: base } } };
  }
  const c = config.collect;
  const land = c?.land;
  if (config.delivery === "collect" && c && land?.create?.suffix) {
    const base = land.create.baseId ?? land.dataset;
    const dataset = `${base}${datasetSuffix(atMs)}`;
    const output = land.kind === "lake" && c.output && c.output === lakeOutputId(land.dataset) ? lakeOutputId(dataset) : c.output;
    return { ...config, collect: { ...c, output, land: { ...land, dataset, create: { ...land.create, baseId: base } } } };
  }
  return config;
}
function createRun(config, engine, id, now, createdBy) {
  config = withDatasetSuffix(config, now);
  if (config.tags)
    config = { ...config, tags: resolveTags(config.tags, now, id) };
  let chunks = config.source?.kind === "history" ? historyChunks(config.source) : planChunks(config.earliest, config.latest, config.chunkSeconds);
  const tried = config.delivery === "collect" ? trialSeconds(config.collect) : void 0;
  const t = tried !== void 0 ? withTrialChunk(chunks, config.order, tried) : void 0;
  if (t)
    chunks = t.chunks;
  return {
    id,
    v: 2,
    config,
    engine,
    status: "running",
    chunks,
    ...t?.trial ? { trial: { state: "sending", ...t.trial } } : {},
    cache: config.delivery === "lake" ? { create: "pending", verify: "pending", send: "pending", cleanup: "pending" } : config.delivery === "export" ? {
      create: config.export?.create ? "pending" : "skipped",
      verify: config.export?.tag ? "pending" : "skipped",
      send: "skipped",
      cleanup: "skipped"
    } : void 0,
    ...(() => {
      const streamSetup = plannedSetups(id, config);
      return streamSetup.length ? { streamSetup } : {};
    })(),
    // Stream Replay: the Collector is set up (and committed and deployed, when the app saves it) first.
    ...config.delivery === "collect" ? { collect: { state: "pending" } } : {},
    createdAt: now,
    createdBy,
    updatedAt: now,
    log: [{ at: now, level: "info", message: `Run created${createdBy ? ` by ${createdBy}` : ""}; engine: ${engine === "backend" ? "Cribl (server-side)" : "this browser"}.` }]
  };
}

// shared/schedule/schedules.ts
var UNIT_SECONDS = { hours: 3600, days: 86400, weeks: 604800 };
function periodSeconds(s) {
  return s.every ? s.every.amount * UNIT_SECONDS[s.every.unit] : 0;
}
function scheduledRunId(scheduleId, at2) {
  return `s${scheduleId}${at2.toString(36)}`;
}
var CONTINUE_MAX_PERIODS = 7;
function windowFor(s, at2, from) {
  if (s.mode === "once")
    return { earliest: s.config.earliest, latest: s.config.latest };
  const latest = at2 - (s.lagSeconds ?? 0);
  const normal = latest - periodSeconds(s);
  const earliest = from !== void 0 && from < normal ? Math.max(from, latest - CONTINUE_MAX_PERIODS * periodSeconds(s)) : normal;
  return { earliest, latest };
}
function lastGoodEnd(run) {
  if (!["completed", "completed_with_errors", "failed", "canceled"].includes(run.status))
    return void 0;
  if (run.status === "completed")
    return run.config.latest;
  if (run.config.delivery === "lake")
    return run.config.earliest;
  let until = run.config.earliest;
  for (const c of [...run.chunks].sort((a, b) => a.earliest - b.earliest)) {
    if (c.status === "split")
      continue;
    if (c.status !== "completed" || c.earliest > until)
      break;
    until = Math.max(until, c.latest);
  }
  return Math.min(until, run.config.latest);
}
function runFor(s, at2, from) {
  const config = { ...s.config, ...windowFor(s, at2, from), scheduleId: s.id, name: `${s.name} \xB7 ${new Date(at2 * 1e3).toISOString().slice(0, 16).replace("T", " ")} UTC` };
  const now = Date.now();
  const run = createRun(config, "backend", scheduledRunId(s.id, at2), now, `schedule "${s.name}"`);
  const offset = jitterOffsetMs(`${s.id}@${at2}`, s.jitterMinutes);
  if (offset > 0)
    run.startAt = now + offset;
  return run;
}
function validateSchedule(s, settings, now = Date.now() / 1e3) {
  const errors = [];
  if (!s.name.trim())
    errors.push("Give the schedule a name.");
  if (!(s.startAt > 0))
    errors.push("Choose when it starts.");
  if (s.mode === "once" && s.startAt < now - 60)
    errors.push("The start time is in the past.");
  if (s.mode === "repeat") {
    if (!s.every || !(s.every.amount >= 1) || !Number.isInteger(s.every.amount))
      errors.push("Repeat every whole number of hours, days or weeks.");
    if ((s.lagSeconds ?? 0) < 0)
      errors.push("The delay for late data cannot be negative.");
  }
  if (s.jitterMinutes !== void 0 && (!(s.jitterMinutes >= 0) || s.jitterMinutes > MAX_STAGGER_MINUTES))
    errors.push(`Spread starts by 0 to ${MAX_STAGGER_MINUTES} minutes.`);
  if (s.mode === "repeat" && s.every && s.jitterMinutes && s.jitterMinutes * 60 >= periodSeconds(s))
    errors.push("The start spread must be shorter than the repeat interval.");
  const first = { ...s.config, ...windowFor(s, s.startAt), name: s.name || "x" };
  for (const e of validateConfig(first, settings)) {
    if (s.mode === "repeat" && /end time|chunks\. The limit/.test(e))
      continue;
    errors.push(e);
  }
  if (s.mode === "repeat" && s.every) {
    const n4 = countChunks(0, periodSeconds(s), s.config.chunkSeconds);
    if (n4 > maxChunksOf(settings))
      errors.push(`Each run would have ${numText(n4)} chunks, more than the ${chunkLimitText(settings)}. Use a larger chunk size or repeat more often.`);
  }
  return errors;
}
function nextAfter(s, at2) {
  return s.mode === "repeat" && s.every ? at2 + periodSeconds(s) : void 0;
}
function nextKey(id, at2) {
  return `schedules/next/${id}/${at2}`;
}
function parseNextKey(key) {
  const m = /^schedules\/next\/([^/]+)\/(\d+)$/.exec(key);
  return m ? { id: m[1], at: Number(m[2]) } : void 0;
}

// shared/store/kv.ts
var ALERT_LEDGER_PREFIX = "alertsent/";
var ALERT_GROUP_PREFIX = "alertgroup/";
var ALERT_FLOOD_PREFIX = "alertflood/";
var ALERT_FLOOD_NOTICE_PREFIX = "alertflood-notice/";
var SAVE_ERROR_PREFIX = "runerr/";
var KV_KEY = /^[A-Za-z0-9/_.-]+$/;
var kvSafe = (s) => s.replace(/[^A-Za-z0-9/_.-]/g, "_");
async function pruneOld(kv, keys, prefix, at2, keepMs) {
  const old = keys.filter((k) => at2 - Number(k.slice(prefix.length).split("_")[0]) > keepMs).slice(0, 10);
  for (const k of old)
    await kv.delete(k).catch(quiet("store"));
}
function assertKvKey(key) {
  if (!KV_KEY.test(key))
    throw new Error(`"${key}" is not a valid app store key: Cribl allows only letters, digits, / _ . and -.`);
}
var KV_VALUE_MAX_BYTES = 100 * 1024;
var KvStore = class {
  constructor(fetchFn, base, budget) {
    /** Set once a Leader answers the bulk scan with an error: from then on reads go key by key. */
    this.noScan = false;
    this.fetchFn = fetchFn;
    this.base = base.replace(/\/$/, "");
    this.budget = budget;
  }
  url(key) {
    assertKvKey(key);
    return `${this.base}/kvstore/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
  async get(key) {
    this.budget?.take();
    const res = await this.fetchFn(this.url(key));
    if (res.status === 404)
      return void 0;
    if (!res.ok)
      throw new ApiError(res.status, `Could not read "${key}" from the app store (HTTP ${res.status}).`);
    const text2 = await res.text();
    if (!text2)
      return void 0;
    let value = JSON.parse(text2);
    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch {
      }
    }
    return value;
  }
  async put(key, value) {
    const body = JSON.stringify(value);
    const bytes = new TextEncoder().encode(body).length;
    if (bytes > KV_VALUE_MAX_BYTES)
      throw new ApiError(413, `Could not save "${key}" to the app store: it is ${Math.ceil(bytes / 1024)} KB, over Cribl's ${KV_VALUE_MAX_BYTES / 1024} KB limit for one value.`);
    this.budget?.take();
    const res = await this.fetchFn(this.url(key), {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body
    });
    if (!res.ok) {
      const why = res.status === 413 ? `: ${(await res.text().catch(quiet("store", ""))).slice(0, 200) || "the app store is full or the value is too big"}` : "";
      throw new ApiError(res.status, `Could not save "${key}" to the app store (HTTP ${res.status})${why}.`);
    }
  }
  async delete(key) {
    this.budget?.take();
    const res = await this.fetchFn(this.url(key), { method: "DELETE" });
    if (!res.ok && res.status !== 404)
      throw new ApiError(res.status, `Could not delete "${key}" (HTTP ${res.status}).`);
  }
  async keys(prefix) {
    this.budget?.take();
    const res = await this.fetchFn(`${this.base}/kvstore/keys`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prefix })
    });
    if (!res.ok)
      throw new ApiError(res.status, `Could not list app store keys (HTTP ${res.status}).`);
    return normalizeKeyList(await res.json()).filter((k) => k.startsWith(prefix));
  }
  /**
   * 1.3.134: every `{key, value}` under a prefix with POST /kvstore/scan (one call per page of up to
   * 1000, following `nextCursor` until it is absent, as Cribl documents), instead of one GET per key.
   * Answers undefined when the Leader refuses the scan, so the caller reads key by key.
   */
  async scan(prefix, maxPages = 50) {
    if (this.noScan)
      return void 0;
    const out = [];
    let cursor;
    for (let page = 0; page < maxPages; page++) {
      this.budget?.take();
      const res = await this.fetchFn(`${this.base}/kvstore/scan`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prefix, limit: 1e3, ...cursor ? { cursor } : {} })
      }).catch(quiet("store"));
      if (!res?.ok) {
        if (page === 0) {
          this.noScan = true;
          return void 0;
        }
        throw new ApiError(res?.status ?? 0, `Could not read the app store (HTTP ${res?.status ?? "error"}).`);
      }
      const body = await res.json().catch(quiet("store"));
      if (!body || !Array.isArray(body.items)) {
        if (page === 0) {
          this.noScan = true;
          return void 0;
        }
        break;
      }
      for (const it of body.items)
        if (typeof it.key === "string" && it.key.startsWith(prefix))
          out.push({ key: it.key, value: kvValue(it.value) });
      if (!body.nextCursor)
        return out;
      cursor = body.nextCursor;
    }
    return out;
  }
};
function kvValue(v) {
  for (let i = 0; i < 2 && typeof v === "string"; i++) {
    try {
      v = JSON.parse(v);
    } catch {
      break;
    }
  }
  return v;
}
function normalizeKeyList(body) {
  const list2 = Array.isArray(body) ? body : body?.items ?? body?.keys ?? [];
  return list2.map((k) => typeof k === "string" ? k : k?.key ?? k?.id).filter((k) => typeof k === "string");
}

// shared/plan/pickUp.ts
function stopPickUp(run) {
  if (resumable(run.config))
    return "exact";
  return retrySafe(run) ? "clean" : "duplicates";
}
function waitingChunks(run) {
  return leafChunks(run.chunks).filter((c) => c.status === "pending").sort((a, b) => a.earliest - b.earliest);
}
function pickUpPoint(run) {
  const leaves = leafChunks(run.chunks);
  const done = leaves.filter((c) => c.status === "completed");
  return {
    next: waitingChunks(run)[0],
    done: done.length,
    total: leaves.length,
    events: done.reduce((s, c) => {
      const n4 = chunkEvents(c);
      return n4 === void 0 ? s : (s ?? 0) + n4;
    }, void 0),
    running: leaves.filter((c) => c.status === "running" || c.status === "launching").length
  };
}
function pausesNote(run) {
  const resumed = (run.pauses ?? []).filter((p) => p.resumedAt !== void 0);
  if (!resumed.length)
    return void 0;
  const at2 = resumed.map((p) => p.nextChunk).filter(Boolean);
  return `Paused and resumed ${resumed.length === 1 ? "once" : `${resumed.length} times`}; each Resume carried on at the next waiting chunk${at2.length ? ` (${at2.join(", ")})` : ""}, so nothing was searched twice or skipped.`;
}

// shared/run/validate.ts
function findGapsAndOverlaps(run) {
  const leaves = leafChunks(run.chunks);
  const gaps = [];
  const overlaps = [];
  let cursor = run.config.earliest;
  for (const c of leaves) {
    if (c.earliest > cursor)
      gaps.push({ from: cursor, to: c.earliest });
    if (c.earliest < cursor)
      overlaps.push({ from: c.earliest, to: Math.min(cursor, c.latest) });
    cursor = Math.max(cursor, c.latest);
  }
  if (cursor < run.config.latest)
    gaps.push({ from: cursor, to: run.config.latest });
  return { gaps, overlaps };
}
var n3 = (v) => numText(v);
function validateRun(run) {
  const leaves = leafChunks(run.chunks);
  const checks = [];
  const { gaps, overlaps } = findGapsAndOverlaps(run);
  checks.push({
    id: "coverage",
    label: "Chunks cover the whole time range",
    state: gaps.length || overlaps.length ? "fail" : "pass",
    detail: gaps.length || overlaps.length ? `${gaps.length} ${gaps.length === 1 ? "gap" : "gaps"} and ${overlaps.length} ${overlaps.length === 1 ? "overlap" : "overlaps"} found.` : `${n3(leaves.length)} back-to-back windows, no gaps or overlaps.${pausesNote(run) ? ` ${pausesNote(run)}` : ""}`
  });
  const notDone = leaves.filter((c) => c.status !== "completed");
  checks.push({
    id: "completed",
    label: "Every chunk completed",
    state: notDone.length ? run.status === "running" ? "unknown" : "fail" : "pass",
    detail: notDone.length ? `${n3(notDone.length)} of ${n3(leaves.length)} not completed.` : `All ${n3(leaves.length)} completed.`
  });
  const counted = leaves.filter((c) => c.eventCount !== void 0 || c.sentCount !== void 0);
  const truncated = leaves.filter((c) => c.maybeTruncated);
  const minimum = leaves.filter((c) => c.countIsMinimum);
  const splits = run.chunks.filter((c) => c.status === "split").length;
  if (!rowLimitApplies(run.config)) {
    checks.push({
      id: "row-limit",
      label: "Row limit",
      state: minimum.length ? "unknown" : "pass",
      detail: minimum.length ? `The row limit doesn't cut off what this run writes, but ${n3(minimum.length)} ${minimum.length === 1 ? "chunk was" : "chunks were"} counted from results the search job kept (tee=true), which stop at ${n3(run.config.rowLimit)}. Those counts are minimums. Turn tee off, or tag the export, for exact counts.` : run.config.delivery === "lake" ? "Does not apply: export to lake writes every event, and the cache is counted directly." : "Does not apply: the export writes every event, and only the results a search job keeps are capped."
    });
  } else
    checks.push({
      id: "row-limit",
      label: "No chunk reached the row limit",
      state: truncated.length ? "fail" : counted.length < leaves.length ? "unknown" : "pass",
      detail: truncated.length ? `${n3(truncated.length)} ${truncated.length === 1 ? "chunk" : "chunks"} returned ${n3(run.config.rowLimit)} events or more and may be incomplete. Re-run with a smaller chunk size${run.config.delivery === "direct" || run.config.delivery === "export" ? "" : " or turn on auto-split"}.` : counted.length < leaves.length ? `Cribl did not report a count for ${n3(leaves.length - counted.length)} ${leaves.length - counted.length === 1 ? "chunk" : "chunks"}.` : `All counts are under ${n3(run.config.rowLimit)}${splits ? ` (${n3(splits)} ${splits === 1 ? "chunk was" : "chunks were"} split automatically)` : ""}.`
    });
  if (run.config.sourceLimit) {
    const capped = leaves.filter((c) => c.sourceCapped);
    const lim = n3(run.config.sourceLimit);
    checks.push({
      id: "source-limit",
      label: "No chunk reached the data source's limit",
      state: capped.length ? "fail" : counted.length < leaves.length ? "unknown" : "pass",
      detail: capped.length ? `${n3(capped.length)} ${capped.length === 1 ? "chunk" : "chunks"} returned ${lim} events, the API's limit per request, so the API probably cut ${capped.length === 1 ? "it" : "them"} off. ${retrySafe(run) ? "They are already at the minimum chunk size: narrow the query." : "Re-run them with smaller chunks (this delivery may send duplicates for the part already sent)."}` : counted.length < leaves.length ? `Not every chunk has a count yet.` : `Every chunk returned fewer than ${lim} events. Only what the query kept is counted, so a filter after the dataset can hide a cut-off call.`
    });
  }
  if (run.config.delivery === "direct") {
    const dropped = leaves.reduce((s, c) => s + (c.droppedCount ?? 0), 0);
    const sent = leaves.reduce((s, c) => s + (c.sentCount ?? 0), 0);
    const reported = leaves.filter((c) => c.sentCount !== void 0).length;
    checks.push({
      id: "dropped",
      label: "No events dropped by send",
      state: dropped ? "fail" : reported < leaves.length ? "unknown" : "pass",
      detail: `${n3(sent)} delivered, ${n3(dropped)} dropped${reported < leaves.length ? `; ${n3(leaves.length - reported)} ${leaves.length - reported === 1 ? "chunk" : "chunks"} reported no send metrics` : ""}.`
    });
  }
  if (run.config.delivery === "export" && run.config.export) {
    const t = run.config.export;
    const dropped = leaves.reduce((s, c2) => s + (c2.droppedCount ?? 0), 0);
    if (leaves.some((c2) => c2.droppedCount !== void 0)) {
      checks.push({
        id: "dropped",
        label: "No events dropped by export",
        state: dropped ? "fail" : "pass",
        detail: `${n3(dropped)} dropped${dropped ? ". Cribl drops events that do not fit the dataset (for example wrong field types)." : "."}`
      });
    }
    const c = run.cache;
    if (t.tag && c) {
      const tags = leaves.flatMap(chunkTags);
      checks.push({
        id: "duplicates",
        label: "No duplicate events from retried attempts",
        state: c.verify !== "completed" ? "unknown" : c.superseded ? "warn" : "pass",
        detail: c.verify !== "completed" ? "Counted after every chunk finishes." : c.superseded ? `${n3(c.superseded)} events in ${t.datasetId} come from attempts that were retried. To read only the final attempts, use: ${exportCleanQuery(t.datasetId, run.id, c.supersededTags ?? [], tags)}` : `${n3(c.verifyCount ?? 0)} events in ${t.datasetId}, all from the final attempt of each chunk${leaves.some((x) => x.keptTags?.length) ? " (resumed chunks add only the events their failed attempts missed)" : ""}.`
      });
    } else {
      checks.push({
        id: "duplicates",
        label: "No duplicate events from retried attempts",
        state: leaves.some((x) => chunkTries(x) > 1) ? "warn" : "pass",
        detail: leaves.some((x) => chunkTries(x) > 1) ? "Some chunks were retried. Without tags, events from a failed attempt cannot be told apart in the dataset." : "No chunk was retried."
      });
    }
  }
  if (run.config.delivery === "lake" && run.cache) {
    const c = run.cache;
    const cached = c.verifyCount;
    checks.push({
      id: "cache-vs-sent",
      label: "Everything in the cache was sent",
      state: c.send !== "completed" || cached === void 0 || c.sendEvents === void 0 ? "unknown" : c.sendDropped ? "fail" : c.sendEvents === cached ? "pass" : c.sendEvents < cached ? "fail" : "warn",
      waiting: c.send !== "completed" && c.send !== "failed",
      detail: c.send !== "completed" ? run.status === "waiting_to_send" && !c.sendRequested ? `Waiting for you: the cache is complete and checked, and nothing is delivered until you choose ${run.config.lake?.destinations?.length ? "Deliver" : "Send to Stream"} at the top of the run.` : c.send === "running" || c.sendRequested ? "Delivering now. Checked when delivery finishes." : c.send === "failed" ? "Delivery failed. See the Lake cache card on the Chunks tab." : "Checked after the cache is delivered." : `Cache: ${cached === void 0 ? "?" : n3(cached)}. Delivered: ${c.sendEvents === void 0 ? "?" : n3(c.sendEvents)}. Dropped: ${n3(c.sendDropped ?? 0)}.`
    });
  }
  const cc = run.countCheck;
  checks.push({
    id: "source-counts",
    label: "Each chunk's events match the source",
    optional: !run.config.verifyCounts,
    state: !run.config.verifyCounts ? "unknown" : !cc || cc.state === "pending" || cc.state === "running" ? "unknown" : cc.state === "failed" ? "warn" : cc.mismatched?.length ? "fail" : cc.unknown ? "warn" : "pass",
    detail: !run.config.verifyCounts ? "Not checked. Turn on Verify counts against the source in New run to count each chunk at the source and compare." : !cc ? "Runs after the chunks finish." : cc.state === "pending" || cc.state === "running" ? "Counting the source for each chunk\u2026" : cc.state === "failed" ? "The count searches failed, so nothing could be compared." : describeCheck(cc)
  });
  const lc2 = run.lateCheck;
  if (run.config.lateRecountMinutes || lc2) {
    checks.push({
      id: "late-data",
      label: "No data arrived after the chunks ran",
      state: !lc2 || lc2.state === "pending" || lc2.state === "running" ? "unknown" : lc2.state === "failed" ? "warn" : lc2.grew?.length ? "fail" : "pass",
      detail: !lc2 ? `Counted again ${run.config.lateRecountMinutes} minutes after the run finishes.` : lc2.state === "pending" ? `Counts each chunk again at ${new Date(lc2.dueAt).toISOString().replace("T", " ").slice(0, 16)} UTC.` : lc2.state === "running" ? "Counting each chunk again\u2026" : lc2.state === "failed" ? "The recount searches failed, so late data could not be checked." : describeLate(lc2)
    });
  }
  const ac = run.arrivalCheck;
  if (arrivalApplies(run.config) || ac || run.config.lakeArrivalCheck === false && stagedLakeOutputs(run.config).length) {
    const off = run.config.lakeArrivalCheck === false && !ac;
    const finished = run.status !== "running" && run.status !== "paused" && run.status !== "waiting_to_send";
    checks.push({
      id: "lake-arrival",
      label: "Events arrived in Lake",
      optional: off,
      state: off ? "unknown" : arrivalState(ac),
      waiting: !off && (!ac ? !finished : ac.state === "pending" || ac.state === "running"),
      detail: off ? `Not checked. Stream stages events for ${stagedLakeOutputs(run.config).join(", ")} and writes them to Lake about ${waitText(LAKE_ARRIVAL_MIN_SECONDS)} after the last send; search the dataset after that.` : !ac ? finished ? "Nothing was sent to the Lake Destination, so there is nothing to count." : `Counted in Lake at least ${waitText(arrivalWaitSeconds(run.config))} after the last send, once Stream has closed its staged files.` : ac.state === "pending" ? `Waiting for Stream to close its staged files: counts the run's events in Lake at ${new Date(ac.dueAt).toISOString().replace("T", " ").slice(0, 19)} UTC (${waitText(ac.waitSeconds)} after the last send).` : ac.state === "running" ? `Counting the run's events in Lake once a minute until they are all there (up to ${ARRIVAL_SETTLE_MS / 6e4} minutes)\u2026` : describeArrival(ac)
    });
  }
  return checks;
}
function chunkVerdicts(run) {
  const d = run.config.delivery;
  const mismatched = new Set(run.countCheck?.mismatched ?? []);
  const grew = new Map((run.lateCheck?.grew ?? []).map((g) => [g.id, g]));
  const finished = run.status !== "running" && run.status !== "paused" && run.status !== "waiting_to_send";
  return leafChunks(run.chunks).map((c) => {
    const review = [];
    const missing = [];
    if (c.status !== "completed") {
      (finished ? review : missing).push(finished ? `Did not complete (${c.status}).` : "Not finished yet.");
    } else {
      if (c.sourceCapped)
        review.push(`Reached the data source's limit per request (${n3(run.config.sourceLimit ?? 0)}), so the API probably cut it off.`);
      else if (c.maybeTruncated)
        review.push(`Reached the row limit (${n3(run.config.rowLimit)}), so it may be incomplete.`);
      if (c.droppedCount)
        review.push(`${n3(c.droppedCount)} events dropped by ${d === "export" ? "export" : "send"}.`);
      if (mismatched.has(c.id))
        review.push(`The source count (${c.check?.source === void 0 ? "?" : n3(c.check.source)}) differs from what was ${d === "lake" ? "cached" : d === "search" ? "found" : "delivered"}.`);
      const g = grew.get(c.id);
      if (g)
        review.push(`Gained ${n3(g.after - g.before)} events after it ran (late data).`);
      if (d === "direct" && c.sentCount === void 0)
        missing.push("Cribl reported no send metrics. Try Refresh counts from Cribl.");
      else if (d === "export" && c.sentCount === void 0 && c.eventCount === void 0)
        missing.push("Cribl reported no export statistics. Try Refresh counts from Cribl.");
      else if (d === "lake" && c.eventCount === void 0)
        missing.push(run.cache?.verify === "completed" ? "Not counted in the cache." : "Counted in the cache once every chunk is saved.");
      else if (d === "search" && c.eventCount === void 0)
        missing.push("Cribl reported no result count. Try Refresh counts from Cribl.");
      if (c.countIsMinimum)
        missing.push("The count is a minimum (the job kept only part of the results).");
    }
    return { id: c.id, verdict: review.length ? "review" : missing.length ? "unchecked" : "verified", reasons: [...review, ...missing] };
  });
}
function runVerdict(run, checks = validateRun(run), chunks = chunkVerdicts(run)) {
  const verified = chunks.filter((c) => c.verdict === "verified").length;
  const base = { verified, total: chunks.length };
  const counted = checks.filter((c) => !c.optional);
  if (counted.some((c) => c.state === "fail") || chunks.some((c) => c.verdict === "review")) {
    return { ...base, verdict: "review", title: "Some evidence needs review", text: "At least one check or chunk failed. See the checks and the chunks marked Needs review below." };
  }
  const complete = !counted.some((c) => c.state === "unknown") && chunks.every((c) => c.verdict === "verified");
  if (run.config.delivery === "search") {
    return complete ? { ...base, verdict: "no-send", title: "Every window was searched", text: "This run has no send step, so only the time coverage, completion and row-limit checks apply. They all passed." } : { ...base, verdict: "unchecked", title: "Not fully verified", text: "Some evidence is not available yet. A run that is unfinished, or whose counts Cribl did not report, cannot be fully verified." };
  }
  return complete ? { ...base, verdict: "verified", title: "No dropped data found", text: "Every window is covered, every chunk completed, no row limit was reached, and the counts agree." } : { ...base, verdict: "unchecked", title: "Not fully verified", text: "Some evidence is not available yet. A run that is unfinished, or whose statistics Cribl did not report, cannot be fully verified." };
}
function refreshableChunks(run) {
  const d = run.config.delivery;
  return leafChunks(run.chunks).filter((c) => c.status === "completed" && !!c.jobId).filter((c) => d === "direct" ? c.sentCount === void 0 : d === "export" ? c.sentCount === void 0 && c.eventCount === void 0 : d === "search" ? c.eventCount === void 0 : false).map((c) => c.id);
}

// shared/run/runStats.ts
var FINISHED2 = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
function summaryStats(run) {
  const leaves = leafChunks(run.chunks);
  const s = { chunks: leaves.length, done: 0, failed: 0, measured: 0, searchMs: 0, windowSec: Math.max(0, run.config.latest - run.config.earliest), reruns: 0 };
  const add = (k, v) => {
    if (v !== void 0 && Number.isFinite(v))
      s[k] = (s[k] ?? 0) + v;
  };
  const d = run.config.delivery;
  for (const c of leaves) {
    if (c.status === "completed")
      s.done++;
    if (c.status === "failed")
      s.failed++;
    s.reruns += c.reruns ?? 0;
    add("found", c.eventCount);
    if (d === "direct" || d === "export")
      add("delivered", c.sentCount);
    add("dropped", c.droppedCount);
    add("source", c.check?.source);
    if (c.bytesRead !== void 0) {
      add("bytes", c.bytesRead);
      s.measured++;
    }
    add("scanned", c.eventsScanned);
    const start = c.startedAt ?? c.launchedAt;
    if (c.status === "completed" && c.criblMs !== void 0)
      s.searchMs += c.criblMs;
    else if (c.status === "completed" && start && c.completedAt && c.completedAt > start)
      s.searchMs += c.completedAt - start;
  }
  if (d === "lake") {
    if (run.cache?.verifyCount !== void 0)
      s.found = run.cache.verifyCount;
    if (run.cache?.send === "completed" && run.cache.sendEvents !== void 0)
      s.delivered = run.cache.sendEvents;
  }
  if (FINISHED2.has(run.status))
    s.verdict = runVerdict(run).verdict;
  s.startedAt = run.startedAt ?? run.createdAt;
  if (run.finishedAt && run.finishedAt >= s.startedAt)
    s.elapsedMs = run.finishedAt - s.startedAt;
  return s;
}
var PERIOD_MS = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5 };

// shared/store/summary.ts
var TARGET_SEP = "\n";
function deliveryTarget(c) {
  if (c.delivery === "lake" && c.lake?.destinations?.length) {
    const keys = c.lake.destinations.map(destinationKey).filter((k) => !!k);
    return keys.length ? keys.join(TARGET_SEP) : void 0;
  }
  if ((c.delivery === "direct" || c.delivery === "lake") && c.send)
    return `send:${c.send.url ? `url:${c.send.url}` : `group:${c.send.group}`}`;
  if (c.delivery === "collect" && c.collect)
    return `collect:${c.collect.group}:${collectorId(c.collect.source)}:${c.collect.output ? `output:${c.collect.output}` : "routes"}${c.collect.land ? `:land:${c.collect.land.dataset}` : ""}`;
  if (c.delivery === "export" && c.export)
    return `export:${c.export.kind}:${c.export.create?.baseId ?? c.export.datasetId}`;
  return void 0;
}
function summarize(run) {
  let done = 0;
  let failed = 0;
  let events = 0;
  let hasEvents = false;
  const leaves = leafChunks(run.chunks);
  let running = 0;
  for (const c of leaves) {
    if (c.status === "running" || c.status === "launching")
      running++;
    if (c.status === "completed")
      done++;
    if (c.status === "failed")
      failed++;
    const n4 = c.sentCount ?? c.eventCount;
    if (n4 !== void 0) {
      events += n4;
      hasEvents = true;
    }
  }
  return {
    id: run.id,
    name: run.config.name,
    ...run.config.copyId ? { copyId: run.config.copyId } : {},
    ...run.createdBy ? { createdBy: run.createdBy } : {},
    status: run.status,
    engine: run.engine,
    delivery: run.config.delivery,
    earliest: run.config.earliest,
    latest: run.config.latest,
    timeZone: run.config.timeZone,
    chunkLabel: run.config.chunkLabel,
    running,
    total: leaves.length,
    done,
    failed,
    events: run.cache?.sendEvents ?? run.cache?.verifyCount ?? (hasEvents ? events : void 0),
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    datasetId: run.config.lake?.datasetId ?? run.config.export?.datasetId,
    writesTo: datasetsWrittenBy(run.config),
    target: deliveryTarget(run.config),
    ...run.config.splunk?.restore ? { restore: { indexes: run.config.splunk.restore.indexes, requestedAt: run.config.splunk.restore.requestedAt, ...run.restore ? { state: run.restore.state } : {} } } : {},
    query: run.config.query.slice(0, 2e3),
    finishedAt: run.finishedAt,
    alertOn: run.config.alert ? alertEvents(run.config.alert) : void 0,
    alertTargets: run.config.alert?.notify?.length ? run.config.alert.notify.map((t) => t.id) : void 0,
    after: run.after,
    part: run.part,
    concurrency: run.throttle?.limit ?? run.config.concurrency,
    startAt: run.startAt,
    ...run.sharing && run.status === "running" && (run.sharing.state !== "normal" || run.sharing.ask || run.sharing.share !== void 0) ? { sharing: { state: run.sharing.state, text: sharingText(run.sharing), ...run.sharing.why ? { why: run.sharing.why } : {}, ...run.sharing.ask ? { ask: { why: run.sharing.ask.why, deadline: run.sharing.ask.deadline, at: run.sharing.ask.at } } : {} } } : {},
    stats: summaryStats(run),
    ...streamHoldOf(run),
    ...run.trial && run.trial.state !== "done" ? { trial: { state: run.trial.state, ...run.trial.verdict ? { verdict: run.trial.verdict } : {} } } : {}
  };
}
function streamHoldOf(run) {
  const hold2 = (run.streamSetup ?? []).flatMap((s) => s.state === "pending" && s.awaiting && run.status === "running" ? [{ group: s.group, awaiting: s.awaiting }] : []);
  const c = run.collect;
  if (c?.state === "pending" && c.hold && run.status === "running" && run.config.collect)
    hold2.push({ group: run.config.collect.group, awaiting: c.holdFor ?? "commit" });
  const FIN = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
  const cleanup = FIN.has(run.status) ? [...new Set((run.streamSetup ?? []).filter((s) => s.cleanupUncommitted && s.cleanup === "completed").map((s) => s.group))] : [];
  const ask = openCleanup(run, FIN.has(run.status)).map((t) => t.title);
  const approved = approvedCollectors(run);
  return { ...hold2.length ? { streamHold: hold2 } : {}, ...cleanup.length ? { streamCleanup: cleanup } : {}, ...ask.length ? { cleanupAsk: ask } : {}, ...approved.length ? { cleanupApproved: approved } : {} };
}
var LATE_WAKE_PREFIX = "late.";
var lateWakeId = (runId) => `${LATE_WAKE_PREFIX}${runId}`;
function needsEngine(run) {
  if (run.status === "running")
    return true;
  if (restoreOwed(run.scale) && (FINISHED3.has(run.status) && (taskApproved(run, scaleTaskId(run.scale.group)) || run.scale.restoreBy !== void 0) || run.status === "paused"))
    return true;
  if (run.pendingCancels?.length)
    return true;
  if (run.status === "paused")
    return run.chunks.some((c) => c.status === "running" || c.status === "launching") || run.trial?.state === "checking" || run.trial?.state === "sending";
  if (run.streamSetup?.some((s) => (s.cleanup === "pending" || s.cleanup === "running") && routingMayRun(run, s)) && FINISHED3.has(run.status))
    return true;
  if (run.streamSetup?.some((s) => s.cleanupUncommitted && s.cleanup === "completed" && s.cleanupWatchUntil !== void 0) && FINISHED3.has(run.status))
    return true;
  if ((run.arrivalCheck?.state === "pending" || run.arrivalCheck?.state === "running") && FINISHED3.has(run.status))
    return true;
  if (run.alertResend && FINISHED3.has(run.status))
    return true;
  if ((run.alerted?.confirm?.state === "pending" || run.alerted?.confirm?.state === "running") && FINISHED3.has(run.status))
    return true;
  if (run.lateCheck?.state === "running" && FINISHED3.has(run.status))
    return true;
  if (run.lateCheck?.state === "pending" && FINISHED3.has(run.status) && run.engine === "browser")
    return true;
  return run.status === "waiting_to_send" && !!run.cache?.sendRequested;
}
var FINISHED3 = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);

// shared/store/prefs.ts
function prefsKey(user) {
  return KV_KEY.test(user) ? `prefs/${user}` : `prefsx/${[...new TextEncoder().encode(user)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// shared/store.ts
var datasetConfigPrefix = (datasetId) => `${CONFIG_HISTORY_PREFIX}${lineageSegment(datasetId)}/`;
var _RunStore = class {
  constructor(kv) {
    this.prefsRead = /* @__PURE__ */ new Map();
    this.lineageWritten = /* @__PURE__ */ new Map();
    this.kv = kv;
    this.runDocs = new PackedDocs(kv, { doc: (id) => `runs/doc/${id}`, parts: partPrefix }, "Run", "tracked");
    this.archiveDocs = new PackedDocs(kv, { doc: (id) => `${ARCHIVE_DOC}${id}`, parts: archivePartPrefix }, "Archived run", "list");
    this.commands = new CommandQueue(kv, (runId) => `cmd/${runId}/`, "store");
  }
  settings() {
    const now = Date.now();
    if (this.settingsRead && now - this.settingsRead.at < _RunStore.SETTINGS_TTL_MS)
      return this.settingsRead.value.then((s) => ({ ...s }));
    const value = this.kv.get("settings").then((v) => ({ ...DEFAULT_SETTINGS, ...v }));
    const read = { at: now, value };
    this.settingsRead = read;
    value.catch(() => {
      if (this.settingsRead === read)
        this.settingsRead = void 0;
    });
    return value.then((s) => ({ ...s }));
  }
  async saveSettings(s) {
    this.settingsRead = void 0;
    await this.kv.put("settings", s);
    this.settingsRead = void 0;
  }
  userPrefs(user) {
    const now = Date.now();
    const hit = this.prefsRead.get(user);
    if (hit && now - hit.at < _RunStore.PREFS_TTL_MS)
      return hit.value.then((p) => structuredClone(p));
    const value = this.kv.get(prefsKey(user)).then((p) => p ?? {});
    const read = { at: now, value };
    this.prefsRead.set(user, read);
    value.catch(() => {
      if (this.prefsRead.get(user) === read)
        this.prefsRead.delete(user);
    });
    return value.then((p) => structuredClone(p));
  }
  async saveUserPrefs(user, prefs) {
    this.prefsRead.delete(user);
    await this.kv.put(prefsKey(user), prefs);
    this.prefsRead.set(user, { at: Date.now(), value: Promise.resolve(structuredClone(prefs)) });
  }
  /** The run, migrated to the current schema (shared/run/migrate.ts). */
  async getRun(id) {
    const raw = await this.readRunDoc(id);
    return raw && migrateRun(raw).doc;
  }
  /** Reads `runs/doc/<id>`: plain JSON, or packed and possibly split (shared/run/runDoc.ts, shared/store/packedDocs.ts). */
  readRunDoc(id) {
    return this.runDocs.read(id);
  }
  /**
   * Writes `runs/doc/<id>`. A run too big for one value (Cribl's 100 KiB) is gzipped, and split
   * when still too big: new parts first, then the envelope, then the old generation's parts.
   */
  putRunDoc(run) {
    return this.runDocs.write(run.id, run);
  }
  /**
   * Writes the run, its summary, and its active marker. The marker is only rewritten when it
   * changes (`wasActive`), which keeps a backend tick's API calls down.
   * Pass `engineChanged` when a run moves between engines, to clear the old engine's marker.
   */
  async saveRun(run, opts2 = {}) {
    const active = needsEngine(run);
    const markerChange = opts2.wasActive === void 0 || opts2.wasActive !== active || !!opts2.engineChanged;
    if (markerChange && active)
      await this.kv.put(`active/${run.engine}/${run.id}`, run.updatedAt);
    await this.putRunDoc(run);
    await this.kv.put(`runs/sum/${run.id}`, summarize(run));
    if (markerChange && !active)
      await this.kv.delete(`active/${run.engine}/${run.id}`);
    if (run.lateCheck?.state === "pending" && run.engine === "backend" && !active) {
      await this.kv.put(nextKey(lateWakeId(run.id), Math.ceil(run.lateCheck.dueAt / 1e3)), run.lateCheck.dueAt);
    }
    if (opts2.engineChanged) {
      const other = run.engine === "backend" ? "browser" : "backend";
      await this.kv.delete(`active/${other}/${run.id}`);
    }
    await this.saveLineage(run).catch(quiet("store"));
  }
  /** Writes the run's lineage records (one per dataset it wrote); nothing while it is still going. */
  async saveLineage(run) {
    for (const e of lineageEntries(run)) {
      const key = lineageKey(e.datasetId, e.runId);
      const json2 = JSON.stringify(e);
      if (this.lineageWritten.get(key) === json2)
        continue;
      await this.kv.put(key, e);
      this.lineageWritten.set(key, json2);
    }
  }
  /** Every lineage record of a dataset, newest first. Kept after the runs are deleted. */
  async lineage(datasetId) {
    const keys = await this.kv.keys(lineagePrefix(datasetId));
    const out = [];
    for (const k of keys.slice(0, 200)) {
      const e = await this.kv.get(k).catch(quiet("store"));
      if (e && e.datasetId === datasetId)
        out.push(e);
    }
    return out.sort((a, b) => b.finishedAt - a.finishedAt);
  }
  /** Forgets one run's record for a dataset (New run's Forget). */
  async deleteLineage(datasetId, runId) {
    await this.kv.delete(lineageKey(datasetId, runId));
    this.lineageWritten.delete(lineageKey(datasetId, runId));
  }
  async activeRunIds(engine) {
    const prefix = `active/${engine}/`;
    return (await this.kv.keys(prefix)).map((k) => k.slice(prefix.length)).filter(Boolean);
  }
  /** Names of active runs (either engine) other than `exceptRunId` whose Stream setup uses this Route. */
  async runsUsingRoute(routeId, exceptRunId) {
    const ids = [.../* @__PURE__ */ new Set([...await this.activeRunIds("browser"), ...await this.activeRunIds("backend")])].filter((id) => id !== exceptRunId);
    const names = [];
    for (const id of ids) {
      const r = await this.getRun(id);
      if (r && needsEngine(r) && (r.streamSetup ?? []).some((s) => s.routeId === routeId))
        names.push(r.config.name);
    }
    return names;
  }
  /** 1.3.152: active runs (other than `exceptRunId`) that send to Destination `outputId` in `group`: a Stream Replay
   * landing (`collect.output`) or a routed setup. Routes alone don't show the landing, which goes through the Collector. */
  async runsUsingOutput(group, outputId, exceptRunId) {
    const ids = [.../* @__PURE__ */ new Set([...await this.activeRunIds("browser"), ...await this.activeRunIds("backend")])].filter((id) => id !== exceptRunId);
    const names = [];
    for (const id of ids) {
      const r = await this.getRun(id);
      if (!r || !needsEngine(r))
        continue;
      const c = r.config.collect;
      const landing = c?.group === group && c.output === outputId;
      const routed = (r.streamSetup ?? []).some((s) => s.group === group && s.cleanup !== "completed" && (s.outputs.includes(outputId) || s.createdOutputs?.includes(outputId)));
      if (landing || routed)
        names.push(r.config.name);
    }
    return names;
  }
  async summaries() {
    const scanned = await this.kv.scan("runs/sum/").catch(quiet("store"));
    if (scanned)
      return scanned.map((x) => x.value).filter((v) => !!v && typeof v === "object" && typeof v.createdAt === "number").sort((a, b) => b.createdAt - a.createdAt);
    const keys = await this.kv.keys("runs/sum/");
    const out = [];
    const queue = [...keys];
    await Promise.all(
      Array.from({ length: Math.min(8, queue.length) }, async () => {
        for (let k = queue.shift(); k; k = queue.shift()) {
          const s = await this.kv.get(k).catch(quiet("store"));
          if (s)
            out.push(s);
        }
      })
    );
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }
  /**
   * Deletes a run. 1.3.111: first keeps a copy in the run archive (Settings > Run archive; shared/run/archive.ts),
   * unless `archive` is false (runs a schedule or continuous copy prunes). When the copy can't be written,
   * nothing is deleted; a run whose document can't be read is deleted without one.
   */
  async deleteRun(id, opts2 = {}) {
    let archived = false;
    if (opts2.archive !== false) {
      const cfg = archiveSettings(await this.settings().catch(quiet("store", {})));
      const run = cfg.enabled ? await this.getRun(id).catch(quiet("store")) : void 0;
      if (run) {
        try {
          await this.archiveRun(run, { by: opts2.by, why: "deleted", now: opts2.now });
        } catch (e) {
          throw new Error(`Could not keep a copy of "${run.config.name}" in the run archive (${errMsg(e)}), so it was not deleted. Try again, or turn the archive off in Settings > Run archive.`);
        }
        archived = true;
        await this.pruneArchive(opts2.now ?? Date.now(), cfg).catch(quiet("store", 0));
      }
    }
    await this.removeRun(id);
    return { archived };
  }
  async removeRun(id) {
    await this.commands.clear(id, true);
    for (const k of await this.kv.keys(`${ALERT_LEDGER_PREFIX}${id}/`).catch(quiet("store", [])))
      await this.kv.delete(k).catch(quiet("store"));
    await this.kv.delete(`${SAVE_ERROR_PREFIX}${id}`).catch(quiet("store"));
    await this.kv.delete(`active/backend/${id}`);
    await this.kv.delete(`active/browser/${id}`);
    await this.kv.delete(`runs/sum/${id}`);
    await this.runDocs.remove(id);
    await this.kv.delete(`diag/${id}`);
  }
  // ---- Run archive (1.3.111, shared/run/archive.ts) ----
  /** Keeps a copy of the run: the whole document, packed as runs are, and a row for the list. */
  async archiveRun(run, p = {}) {
    const now = p.now ?? Date.now();
    await this.archiveDocs.write(run.id, run, now);
    await this.kv.put(`${ARCHIVE_SUM}${run.id}`, archiveRow(summarize(run), { at: now, by: p.by, why: p.why ?? "deleted", chunks: run.chunks.length }));
  }
  /** The archive's rows, newest first. */
  async archived() {
    const keys = await this.kv.keys(ARCHIVE_SUM);
    const out = [];
    const queue = [...keys];
    await Promise.all(
      Array.from({ length: Math.min(8, queue.length) }, async () => {
        for (let k = queue.shift(); k; k = queue.shift()) {
          const r = await this.kv.get(k).catch(quiet("store"));
          if (r?.id)
            out.push(r);
        }
      })
    );
    return out.sort((a, b) => b.archivedAt - a.archivedAt);
  }
  /** An archived run's whole document. */
  async getArchived(id) {
    const doc = await this.archiveDocs.read(id);
    return doc ? migrateRun(doc).doc : void 0;
  }
  async deleteArchived(id) {
    await this.kv.delete(`${ARCHIVE_SUM}${id}`);
    await this.archiveDocs.remove(id);
  }
  /** Drops archived runs past the limits (Settings > Run archive). Returns how many. */
  async pruneArchive(now = Date.now(), cfg) {
    const c = cfg ?? archiveSettings(await this.settings());
    const ids = prunable(await this.archived(), now, c);
    for (const id of ids)
      await this.deleteArchived(id);
    return ids.length;
  }
  /** Puts an archived run back on the Runs page, ended and needing no engine (restoredRun), and takes it out of the archive. */
  async restoreArchived(id, p = {}) {
    const run = await this.getArchived(id);
    if (!run)
      throw new Error("That run is no longer in the archive.");
    if (await this.kv.get(`runs/sum/${id}`))
      throw new Error(`"${run.config.name}" is already on the Runs page.`);
    const back = restoredRun(run, p.now ?? Date.now(), p.by);
    await this.saveRun(back, { wasActive: false });
    await this.deleteArchived(id);
    return back;
  }
  // ---- Dataset settings history (1.3.153, Put back) -----------------------------------------------
  /**
   * Keeps a dataset's settings as they were before a save, at `dsconfig/<id>/<ms>`, then prunes to the
   * newest CONFIG_HISTORY_KEEP within CONFIG_HISTORY_DAYS. A record that may hold a credential (or is
   * too big for one KV value) is never kept: only what changed is.
   */
  async keepDatasetConfig(datasetId, before, after, p = {}) {
    const now = p.now ?? Date.now();
    const record = editable(before);
    const ok = keepable(record);
    const v = {
      datasetId,
      at: now,
      changes: changeLines(before, after),
      ...p.by ? { by: p.by } : {},
      ...p.via ? { via: p.via } : {},
      ...ok.ok ? { record } : { notKept: ok.why }
    };
    const key = `${datasetConfigPrefix(datasetId)}${now}`;
    try {
      await this.kv.put(key, v);
    } catch (e) {
      if (!v.record)
        throw e;
      delete v.record;
      v.notKept = `It was too big to keep (${errMsg(e)}), so the app keeps only what changed.`;
      await this.kv.put(key, v);
    }
    await this.pruneDatasetConfigs(datasetId, now);
    return v;
  }
  /** A dataset's kept earlier settings, newest first. */
  async datasetConfigHistory(datasetId) {
    const prefix = datasetConfigPrefix(datasetId);
    const keys = (await this.kv.keys(prefix)).filter((k) => /^\d+$/.test(k.slice(prefix.length)));
    const out = [];
    for (const k of keys.sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length))).slice(0, CONFIG_HISTORY_KEEP * 2)) {
      const v = await this.kv.get(k).catch(quiet("store"));
      if (v && v.datasetId === datasetId)
        out.push({ ...v, key: k });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  /** Drops kept settings beyond the newest CONFIG_HISTORY_KEEP or older than CONFIG_HISTORY_DAYS. */
  async pruneDatasetConfigs(datasetId, now = Date.now()) {
    const prefix = datasetConfigPrefix(datasetId);
    const keys = (await this.kv.keys(prefix)).filter((k) => /^\d+$/.test(k.slice(prefix.length)));
    const ms2 = (k) => Number(k.slice(prefix.length));
    const sorted = keys.sort((a, b) => ms2(b) - ms2(a));
    const old = now - CONFIG_HISTORY_DAYS * 864e5;
    const gone = sorted.filter((k, i) => i >= CONFIG_HISTORY_KEEP || ms2(k) < old);
    for (const k of gone)
      await this.kv.delete(k).catch(quiet("store"));
    return gone.length;
  }
  /** The latest Diagnose slowness result for a run (shared/app/flow.ts). */
  async diagnosis(runId) {
    return this.kv.get(`diag/${runId}`);
  }
  saveDiagnosis(d) {
    return this.kv.put(`diag/${d.runId}`, d);
  }
  /** Remembers a search the user started in the app, so it can be found again after leaving. */
  async trackJob(job) {
    await this.kv.put(`jobs/${job.id}`, job);
  }
  async trackedJobs() {
    const keys = await this.kv.keys("jobs/");
    const jobs = await Promise.all(keys.map((k) => this.kv.get(k).catch(quiet("store"))));
    return jobs.filter((j) => !!j?.id).sort((a, b) => b.at - a.at);
  }
  async untrackJob(id) {
    await this.kv.delete(`jobs/${id}`);
  }
  async queueCommand(cmd) {
    await this.commands.put(cmd.runId, cmd.id, cmd);
  }
  /**
   * Reads queued commands, oldest first, without removing them. Remove them with `ackCommands`
   * once the run they changed is saved; `appliedCommands` stops one being applied twice.
   * A command that could not be read stays queued for the next pass.
   */
  async peekCommands(runId) {
    const { commands, keys } = await this.commands.peek(runId);
    return { commands: commands.map((c) => c.command), keys };
  }
  /**
   * The alert ledger, kept apart from the run so it holds even when the run can't be saved:
   * `alertsent/<runId>/<key>/<ms>` (`:` in the key becomes `_`: KV keys allow only KV_KEY characters), written before an alert is sent. One list and one write.
   */
  async claimAlert(runId, key, at2, max2, windowMs = 36e5, group) {
    const prefix = `${ALERT_LEDGER_PREFIX}${runId}/`;
    const keys = await this.kv.keys(prefix);
    const safe2 = kvSafe(key);
    if (keys.some((k) => k.slice(prefix.length).replace(/\/\d+$/, "") === safe2))
      return "seen";
    const recent = keys.filter((k) => at2 - Number(k.match(/\/(\d+)$/)?.[1] ?? 0) < windowMs).length;
    if (recent >= max2)
      return "cap";
    let gkeys = [];
    const gprefix = group ? `${ALERT_GROUP_PREFIX}${kvSafe(group)}/` : "";
    if (group) {
      gkeys = await this.kv.keys(gprefix);
      const times = gkeys.map((k) => Number(k.slice(gprefix.length).split("_")[0]));
      if (times.filter((t) => at2 - t < windowMs).length >= max2)
        return "cap";
    }
    await this.kv.put(`${prefix}${safe2}/${at2}`, { at: at2 });
    if (group) {
      await this.kv.put(`${gprefix}${at2}_${kvSafe(runId)}`, { at: at2 }).catch(quiet("store"));
      await pruneOld(this.kv, gkeys, gprefix, at2, windowMs * 2);
    }
    return "new";
  }
  /**
   * 1.3.134 The workspace's alert flood gate: every alert notification and System Message the app sends
   * (all runs, copies and schedules together) takes one slot of `max` in any `windowMs`
   * (`alertflood/<ms>_<rand>`). Full: nothing is taken, and `notice` is true the first time in that clock
   * window (`alertflood-notice/<window>`), so the caller posts one "holding back" message, never more.
   * No CAS in the KV store, so two engines at the same instant can overshoot by one each; never by more.
   */
  async claimFlood(at2, max2, windowMs = 36e5) {
    const keys = await this.kv.keys(ALERT_FLOOD_PREFIX);
    const times = keys.map((k) => Number(k.slice(ALERT_FLOOD_PREFIX.length).split("_")[0]));
    const recent = times.filter((t) => at2 - t < windowMs).length;
    await pruneOld(this.kv, keys, ALERT_FLOOD_PREFIX, at2, windowMs * 2);
    if (recent >= max2) {
      const nk = `${ALERT_FLOOD_NOTICE_PREFIX}${Math.floor(at2 / windowMs)}`;
      const seen = await this.kv.get(nk).catch(quiet("store"));
      if (!seen)
        await this.kv.put(nk, { at: at2, count: recent }).catch(quiet("store"));
      if (!seen) {
        const old = await this.kv.keys(ALERT_FLOOD_NOTICE_PREFIX).catch(quiet("store", []));
        for (const k of old.filter((k2) => k2 !== nk).slice(0, 5))
          await this.kv.delete(k).catch(quiet("store"));
      }
      return { ok: false, notice: !seen, count: recent };
    }
    await this.kv.put(`${ALERT_FLOOD_PREFIX}${at2}_${Math.random().toString(36).slice(2, 7)}`, { at: at2 });
    return { ok: true, notice: false, count: recent + 1 };
  }
  async ackCommands(keys) {
    await this.commands.ack(keys);
  }
  /** Reads and removes queued commands, oldest first. */
  async takeCommands(runId) {
    const { commands, keys } = await this.peekCommands(runId);
    await this.ackCommands(keys);
    return commands;
  }
  // ---- Audit log (shared/run/audit.ts) ----
  saveAudit(e) {
    return this.kv.put(`audit/${e.id}`, e);
  }
  async audit() {
    const keys = await this.kv.keys("audit/");
    const all = await Promise.all(keys.map((k) => this.kv.get(k).catch(quiet("store"))));
    return all.filter((e) => !!e?.id).sort((a, b) => b.at - a.at);
  }
  // ---- Schedules (see shared/schedule/schedules.ts) ----
  getSchedule(id) {
    return this.kv.get(`schedules/doc/${id}`);
  }
  async schedules() {
    const keys = await this.kv.keys("schedules/doc/");
    const all = await Promise.all(keys.map((k) => this.kv.get(k).catch(quiet("store"))));
    return all.filter((s) => !!s?.id).sort((a, b) => b.createdAt - a.createdAt);
  }
  /** Saves a schedule and moves its "next" marker, which is what the engine tick lists. */
  async saveSchedule(s, previous) {
    const was = previous?.enabled && previous.nextAt !== void 0 ? nextKey(s.id, previous.nextAt) : void 0;
    const now = s.enabled && s.nextAt !== void 0 ? nextKey(s.id, s.nextAt) : void 0;
    if (now && now !== was)
      await this.kv.put(now, s.nextAt);
    await this.kv.put(`schedules/doc/${s.id}`, s);
    if (was && was !== now)
      await this.kv.delete(was);
  }
  /** Makes sure an enabled schedule has the marker for its next start (repairs a lost marker). */
  async ensureScheduleMarker(s) {
    if (s.enabled && s.nextAt !== void 0)
      await this.kv.put(nextKey(s.id, s.nextAt), s.nextAt);
  }
  async templates() {
    const keys = await this.kv.keys("templates/");
    const all = await Promise.all(keys.map((k) => this.kv.get(k).catch(quiet("store"))));
    return all.filter((t) => !!t?.id).sort((a, b) => a.name.localeCompare(b.name));
  }
  getTemplate(id) {
    return this.kv.get(`templates/${id}`);
  }
  async saveTemplate(t) {
    await this.kv.put(`templates/${t.id}`, t);
  }
  async deleteTemplate(id) {
    await this.kv.delete(`templates/${id}`);
  }
  async deleteSchedule(id) {
    for (const k of await this.kv.keys(`schedules/next/${id}/`))
      await this.kv.delete(k);
    await this.kv.delete(`schedules/doc/${id}`);
  }
  /** Schedules whose next start is at or before `now` (epoch seconds), oldest first. One KV call. */
  async dueSchedules(now) {
    return (await this.kv.keys("schedules/next/")).map((key) => ({ key, ...parseNextKey(key) })).filter((d) => d.id !== void 0 && d.at !== void 0 && d.at <= now).sort((a, b) => a.at - b.at);
  }
  /**
   * Best-effort lease. The KV store has no compare-and-set, so this writes, then reads back to
   * confirm. Two engines racing in the same ~100 ms can both win; the engine step is written to
   * tolerate that (idempotent state transitions, launch intents) rather than relying on the lease.
   */
  async acquireLease(name, holder, ttlMs, now = Date.now()) {
    const key = `lease/${name}`;
    const cur = await this.kv.get(key).catch(quiet("store"));
    if (cur && cur.until > now && cur.holder !== holder)
      return false;
    await this.kv.put(key, { holder, until: now + ttlMs });
    const check = await this.kv.get(key).catch(quiet("store"));
    return check?.holder === holder;
  }
  /**
   * Gives the lease up. `held` (1.3.58): the caller knows it still holds it (it ran well inside the
   * TTL), so one delete is enough and saves a read of the call budget.
   */
  async releaseLease(name, holder, held = false) {
    const key = `lease/${name}`;
    if (!held) {
      const cur = await this.kv.get(key).catch(quiet("store"));
      if (cur?.holder !== holder)
        return;
    }
    await this.kv.delete(key);
  }
};
var RunStore = _RunStore;
RunStore.SETTINGS_TTL_MS = 5e3;
/** One user's own preferences (for example, whether the tour has been dismissed). */
// One read of a user's prefs is shared for PREFS_TTL_MS (a page asks from several places at once);
// a failed read is never cached, and a save replaces it. Throws when the prefs can't be read, so
// callers never save over prefs they couldn't read.
RunStore.PREFS_TTL_MS = 5e3;

// shared/engine/refresh.ts
var REFRESH_MAX_CHUNKS = 200;
async function refreshCounts(run, deps) {
  const ids = new Set(refreshableChunks(run).slice(0, REFRESH_MAX_CHUNKS));
  const d = run.config.delivery;
  let updated = 0;
  let missing = 0;
  for (const c of leafChunks(run.chunks)) {
    if (!ids.has(c.id) || !c.jobId)
      continue;
    if (deps.canSpend && !deps.canSpend(1))
      break;
    try {
      if (d === "direct") {
        const m = await deps.api.sendMetrics(c.jobId);
        if (m?.sent === void 0) {
          missing++;
          continue;
        }
        c.sentCount = m.sent;
        c.droppedCount = m.dropped;
        c.eventCount ??= m.sent;
      } else if (d === "export") {
        if (run.config.export?.tee) {
          const n4 = await deps.api.resultCount(c.jobId);
          if (n4 === void 0) {
            missing++;
            continue;
          }
          c.eventCount = n4;
          c.sentCount = n4;
        } else {
          const m = await deps.api.exportStats(c.jobId);
          if (m?.sent === void 0) {
            missing++;
            continue;
          }
          c.sentCount = m.sent;
          c.droppedCount = m.dropped;
          c.eventCount = m.sent;
        }
      } else {
        const n4 = await deps.api.resultCount(c.jobId);
        if (n4 === void 0) {
          missing++;
          continue;
        }
        c.eventCount = n4;
      }
    } catch (quietErr) {
      noteQuiet("engine/refresh", quietErr);
      missing++;
      continue;
    }
    const atLimit = run.config.rowLimit > 0 && c.eventCount !== void 0 && c.eventCount >= run.config.rowLimit;
    const bySource = sourceCapped(run.config, c.eventCount);
    c.maybeTruncated = atLimit && rowLimitApplies(run.config) || bySource;
    if (bySource)
      c.sourceCapped = true;
    else
      delete c.sourceCapped;
    if (atLimit && keptResultsCapCount(run.config))
      c.countIsMinimum = true;
    updated++;
  }
  return { updated, missing };
}

// shared/engine/commands.ts
function clearLateCheck(run) {
  delete run.lateCheck;
  delete run.arrivalCheck;
  for (const c of run.chunks)
    delete c.late;
}
async function applyCommand(input, cmd, deps) {
  const now = deps.now();
  if (input.appliedCommands?.includes(cmd.id))
    return input;
  const run = clone2(input);
  if (run.config.delivery === "collect" && run.config.collect)
    deps = { ...deps, api: collectApi(deps.api, run) };
  run.appliedCommands = [...run.appliedCommands ?? [], cmd.id].slice(-50);
  if (cmd.type === "stop" && cmd.at < (run.activatedAt ?? run.createdAt)) {
    log(run, now, "info", `Ignored a stop requested at ${new Date(cmd.at).toISOString()}, before the run was last started.`);
    run.updatedAt = now;
    return run;
  }
  const wasActive = needsEngine(run);
  switch (cmd.type) {
    case "stop": {
      if (TERMINAL.has(run.status)) {
        log(run, now, "info", `Ignored a stop by ${cmd.by ?? "user"}: the run had already finished (${run.status.replace(/_/g, " ")}).`);
        break;
      }
      await stopRun(run, deps, now, `Stopped by ${cmd.by ?? "user"}.`);
      break;
    }
    case "skipChunks": {
      if (run.status !== "running" && run.status !== "paused")
        break;
      await skipChunks(run, deps, now, cmd.chunkIds ?? [], cmd.by);
      break;
    }
    case "sharing": {
      const d = cmd.sharing && answer(run.sharing, cmd.sharing, now);
      if (d) {
        run.sharing = d.sharing;
        if (d.log)
          log(run, now, d.log.level, `${d.log.message}${cmd.by ? ` (${cmd.by})` : ""}`);
      }
      break;
    }
    case "pause": {
      if (run.status !== "running")
        break;
      run.status = "paused";
      run.pausedAt = now;
      run.pauses = [...run.pauses ?? [], { at: now }].slice(-20);
      const inFlight = run.chunks.filter((c) => c.status === "running" || c.status === "launching").length;
      log(run, now, "info", `Paused by ${cmd.by ?? "user"}. No new chunks start${inFlight ? `; ${inFlight} running ${inFlight === 1 ? "chunk finishes" : "chunks finish"} first` : ""}.`);
      break;
    }
    case "trialCheck": {
      if (recheckTrial(run, now))
        log(run, now, "info", `Checking the tried window again (${cmd.by ?? "user"}).`);
      break;
    }
    case "resume": {
      if (run.status !== "paused")
        break;
      run.status = "running";
      delete run.pausedAt;
      if (run.pauseWhy === "trial" && run.trial)
        run.trial.state = "done";
      delete run.pauseWhy;
      run.startNow = true;
      const left = leafChunks(run.chunks).filter((c) => c.status === "pending").length;
      const at2 = pickUpPoint(run);
      const mark = run.pauses?.[run.pauses.length - 1];
      if (mark && mark.resumedAt === void 0)
        Object.assign(mark, { resumedAt: now, nextChunk: at2.next?.id, nextEarliest: at2.next?.earliest, doneBefore: at2.done });
      log(run, now, "info", `Resumed by ${cmd.by ?? "user"}. ${left} ${left === 1 ? "chunk" : "chunks"} to go${at2.next ? `, picking up at ${at2.next.id} (from ${new Date(at2.next.earliest * 1e3).toISOString()}); the ${at2.done} finished ${at2.done === 1 ? "chunk is" : "chunks are"} kept and nothing runs twice` : ""}.`);
      break;
    }
    case "resize": {
      const parts = [];
      if (cmd.concurrency && cmd.concurrency >= 1 && cmd.concurrency !== run.config.concurrency) {
        const was = run.config.concurrency;
        run.config.concurrency = Math.min(CONCURRENCY_LIMIT, Math.floor(cmd.concurrency));
        if (run.throttle && run.throttle.limit > run.config.concurrency)
          delete run.throttle;
        if (run.flow) {
          run.flow.limit = Math.min(run.flow.limit, run.config.concurrency);
          if (run.config.concurrency > was)
            run.flow.limit = run.config.concurrency;
          run.flow.rates = {};
          delete run.flow.holdUntil;
          delete run.flow.prev;
        }
        const inFlight = run.chunks.filter((c) => c.status === "running" || c.status === "launching").length;
        parts.push(`${run.config.concurrency} at a time (was ${was})${inFlight > run.config.concurrency ? `; the ${inFlight} searches running now finish first, and new ones start only while fewer than ${run.config.concurrency} are running` : run.config.concurrency > was && run.status === "running" ? "; more searches start at the next step" : ""}`);
      }
      if (cmd.chunkSeconds && cmd.chunkSeconds > 0 && cmd.chunkSeconds !== run.config.chunkSeconds) {
        if (run.config.source) {
          log(run, now, "warn", "Chunk size not changed: each chunk of a history run is one whole search from Search history.");
        } else if (run.status !== "paused" && run.status !== "running") {
          log(run, now, "warn", "Chunk size not changed: the run has finished.");
        } else {
          const r = replanUnstarted(run.chunks, cmd.chunkSeconds, `r${now.toString(36)}_`);
          run.chunks = r.chunks;
          run.config.chunkSeconds = cmd.chunkSeconds;
          if (cmd.targetEvents)
            run.config.targetEvents = cmd.targetEvents;
          else
            delete run.config.targetEvents;
          if (cmd.chunkLabel)
            run.config.chunkLabel = cmd.chunkLabel;
          parts.push(`${r.removed} unstarted ${r.removed === 1 ? "chunk" : "chunks"} re-planned as ${r.added} of ${run.config.chunkLabel}`);
        }
      }
      if (cmd.waitForEach !== void 0 && cmd.waitForEach !== waitsForEach(run.config)) {
        run.config.waitForEach = cmd.waitForEach;
        parts.push(cmd.waitForEach ? "one chunk at a time, each after the last finishes" : "chunks no longer wait for each other");
      }
      if (cmd.pauseSeconds !== void 0 && cmd.pauseSeconds >= 0 && cmd.pauseSeconds !== (run.config.pauseSeconds ?? 0)) {
        run.config.pauseSeconds = Math.min(3600, Math.floor(cmd.pauseSeconds));
        parts.push(`a pause of ${run.config.pauseSeconds} s after each chunk`);
      }
      if (parts.length)
        log(run, now, "info", `Changed by ${cmd.by ?? "user"}: ${parts.join("; ")}. Finished and running chunks are unchanged.`);
      if (cmd.control === "auto" || cmd.control === "manual") {
        const said = setControl(run, cmd.control, now);
        if (said)
          log(run, now, "info", `${said} (changed by ${cmd.by ?? "user"})`);
      }
      break;
    }
    case "retry": {
      delete run.stoppedOutside;
      delete run.canceledOutside;
      if (run.restore?.state === "failed")
        run.restore = { state: "waiting", since: now, checks: 0 };
      if (run.collect?.state === "failed")
        run.collect = { state: "pending" };
      if (run.restore)
        delete run.restore.clearReminded;
      let n4 = 0;
      const leaveStopped = cmd.skipStopped && stopPickUp(run) === "duplicates";
      let left = 0;
      const reset = [];
      for (const c of [...run.chunks]) {
        if (leaveStopped && c.status === "canceled" && c.stoppedMidway !== void 0) {
          left++;
          continue;
        }
        if (c.status === "failed" || c.status === "canceled" || c.status === "pending" || c.status === "launching") {
          resetChunk(c);
          reset.push(c);
          n4++;
        }
      }
      halveAll(run, reset, now);
      if (left)
        log(run, now, "info", `Left ${left} ${left === 1 ? "chunk" : "chunks"} that Stop cut off part-way as stopped, so nothing ${left === 1 ? "it" : "they"} already delivered arrives twice. Re-run ${left === 1 ? "it" : "them"} from Validation when you're ready.`);
      if (run.cache) {
        for (const k of ["create", "verify"])
          if (run.cache[k] !== "completed" && run.cache[k] !== "skipped")
            run.cache[k] = "pending";
        if (n4 > 0 && run.cache.verify !== "skipped") {
          run.cache.verify = "pending";
          delete run.cache.verifyCount;
          delete run.cache.verifyStableAt;
        }
        delete run.cache.error;
      }
      const allDone = leafChunks(run.chunks).every((c) => c.status === "completed");
      run.status = allDone && run.cache?.verify === "completed" ? "waiting_to_send" : "running";
      delete run.finishedAt;
      delete run.alerted;
      delete run.countCheck;
      clearLateCheck(run);
      reactivateRouting(run);
      log(run, now, "info", n4 ? `Retrying ${n4} unfinished ${n4 === 1 ? "chunk" : "chunks"}.` : "Resuming.");
      break;
    }
    case "retryFailed": {
      const failed = leafChunks(run.chunks).filter((c) => c.status === "failed");
      if (!failed.length)
        break;
      for (const c of failed)
        resetChunk(c);
      halveAll(run, failed, now);
      if (run.cache && run.cache.verify !== "completed" && run.cache.verify !== "skipped") {
        run.cache.verify = "pending";
        delete run.cache.verifyCount;
        delete run.cache.verifyStableAt;
        delete run.cache.error;
      }
      if (run.status !== "running" && run.status !== "paused") {
        const allDone = leafChunks(run.chunks).every((c) => c.status === "completed");
        run.status = allDone && run.cache?.verify === "completed" ? "waiting_to_send" : "running";
        delete run.finishedAt;
        delete run.alerted;
        reactivateRouting(run);
      }
      delete run.countCheck;
      clearLateCheck(run);
      log(run, now, "info", `Retrying ${failed.length} failed ${failed.length === 1 ? "chunk" : "chunks"}.`);
      break;
    }
    case "rerunChunks": {
      const want = new Set(cmd.chunkIds ?? []);
      const pick = leafChunks(run.chunks).filter((c) => want.has(c.id) && (c.status === "completed" || c.status === "failed" || c.status === "canceled"));
      if (!pick.length)
        break;
      if (run.config.delivery === "lake" && run.cache?.send === "completed") {
        log(run, now, "warn", `Re-run of ${pick.map((c) => c.id).join(", ")} refused: this run's cache was already sent, and sending again would send every chunk twice. Start a new run for the window instead.`);
        break;
      }
      if (run.config.delivery === "lake" && run.cache?.deliveries?.length) {
        if (run.cache.deliveries.some((b) => b.status === "completed" || b.status === "running")) {
          log(run, now, "warn", `Re-run of ${pick.map((c) => c.id).join(", ")} refused: part of this run's cache was already delivered, and delivering again would deliver those events twice. Start a new run for the window instead.`);
          break;
        }
        delete run.cache.deliveries;
      }
      const unfinished = [];
      for (const c of pick) {
        if (c.jobId)
          c.lastJobId = c.jobId;
        const reruns = (c.reruns ?? 0) + (c.status === "completed" ? 1 : 0);
        if (c.status !== "completed")
          unfinished.push(c);
        resetChunk(c);
        if (reruns)
          c.reruns = reruns;
      }
      halveAll(run, unfinished, now);
      if (run.cache && run.cache.verify !== "skipped") {
        run.cache.verify = "pending";
        delete run.cache.verifyCount;
        delete run.cache.verifyStableAt;
        delete run.cache.error;
      }
      if (run.status !== "running" && run.status !== "paused") {
        run.status = "running";
        delete run.finishedAt;
        delete run.alerted;
        reactivateRouting(run);
      }
      delete run.countCheck;
      clearLateCheck(run);
      const writes = run.config.delivery === "direct" || run.config.delivery === "export";
      log(run, now, writes ? "warn" : "info", `Re-running ${pick.map((c) => c.id).join(", ")}${cmd.by ? ` (asked by ${cmd.by})` : ""} from Validation.${writes ? ` Events these chunks already ${run.config.delivery === "export" ? "wrote to the dataset" : "sent"} will arrive a second time.` : ""}`);
      break;
    }
    case "send": {
      if (!run.cache || !run.config.lake)
        break;
      const ready2 = leafChunks(run.chunks).every((c) => c.status === "completed") && run.cache.verify === "completed";
      if (!ready2) {
        log(run, now, "warn", "Send ignored: the cache is not complete and verified yet.");
        break;
      }
      if (run.cache.send === "running" || run.cache.sendRequested && run.cache.send !== "failed" && run.cache.send !== "completed") {
        log(run, now, "info", `Send requested by ${cmd.by ?? "user"} ignored: a send is already under way.`);
        break;
      }
      run.cache.sendRequested = true;
      if (run.cache.send !== "completed")
        run.cache.send = "pending";
      if (run.cache.cleanup === "failed")
        run.cache.cleanup = "pending";
      delete run.cache.error;
      run.status = "waiting_to_send";
      delete run.finishedAt;
      if (run.streamSetup?.some((x) => x.cleanup !== "pending"))
        reactivateRouting(run);
      const failedBatches = run.cache.deliveries?.filter((b) => b.status === "failed").length ?? 0;
      log(run, now, "info", run.config.lake.destinations?.length ? failedBatches ? `Delivery of ${failedBatches} failed ${failedBatches === 1 ? "batch" : "batches"} requested again by ${cmd.by ?? "user"}.` : `Delivery requested by ${cmd.by ?? "user"}.` : `Send to Stream requested by ${cmd.by ?? "user"}.`);
      break;
    }
    case "resendAlert": {
      const notify = (cmd.notify ?? run.config.alert?.notify ?? []).filter((t) => t.id).map((t) => t.type === "smtp" ? { ...t, to: normalizeRecipients(t.to) } : t);
      if (!TERMINAL.has(run.status) || !notify.length || validateNotify(notify).length || run.alertResend)
        break;
      const before = run.config.alert?.notify ?? [];
      const changed = !!cmd.notify && notifyKey2(before) !== notifyKey2(notify);
      if (changed) {
        run.config = { ...run.config, alert: { ...run.config.alert ?? { events: [] }, notify } };
        log(run, now, "info", `${cmd.by ?? "Someone"} changed the alert targets${before.length ? ` from ${before.map(describeTarget).join(", ")}` : ""} to ${notify.map(describeTarget).join(", ")}.`);
      }
      run.alertResend = { at: now, ...cmd.by ? { by: cmd.by } : {} };
      log(run, now, "info", `${cmd.by ?? "Someone"} asked to send the alert again, to ${notify.map((t) => t.id).join(", ")}.`);
      break;
    }
    case "alertLimit": {
      const lim = cmd.alertLimit ?? void 0;
      if (validateAlertLimit(lim).length)
        break;
      const alert = { ...run.config.alert ?? { events: [] } };
      if (lim)
        alert.limit = { count: lim.count, minutes: lim.minutes, ...lim.finishCounts ? { finishCounts: true } : {} };
      else
        delete alert.limit;
      run.config = { ...run.config, alert };
      log(run, now, "info", `${cmd.by ?? "Someone"} set the alert limit to ${alertLimitText(alertLimit(alert))}${lim ? "" : " (the default)"}.`);
      break;
    }
    case "cleanupStream": {
      if (!TERMINAL.has(run.status))
        break;
      let n4 = 0;
      for (const x of run.streamSetup ?? []) {
        if (x.shared) {
          if (cmd.cleanupMode && (x.state === "ready" || x.written && !x.reused) && (x.cleanup === "skipped" || x.cleanup === "failed")) {
            x.cleanup = "pending";
            x.cleanupMode = cmd.cleanupMode;
            delete x.error;
            routingRetryDone(x);
            if (cleanupAsks(run))
              decideCleanup(run, true, cmd.by, now, [routingTaskId(x)]);
            n4++;
          }
          continue;
        }
        if (x.cleanup === "failed" || x.written && (x.cleanup === "skipped" || x.cleanup === "completed" && cmd.cleanupMode === "remove")) {
          x.cleanup = "pending";
          if (cmd.cleanupMode)
            x.cleanupMode = cmd.cleanupMode;
          delete x.error;
          routingRetryDone(x);
          if (cleanupAsks(run))
            decideCleanup(run, true, cmd.by, now, [routingTaskId(x)]);
          n4++;
        }
      }
      if (n4)
        log(run, now, "info", `Stream Route cleanup requested by ${cmd.by ?? "user"}.`);
      break;
    }
    case "checkCleanup": {
      if (!TERMINAL.has(run.status))
        break;
      let n4 = 0;
      for (const x of run.streamSetup ?? []) {
        if (!x.cleanupUncommitted || x.cleanup !== "completed")
          continue;
        watchCleanup(x, now, true);
        n4++;
      }
      if (n4)
        log(run, now, "info", `Check for the Stream cleanup's commit and deploy requested by ${cmd.by ?? "user"}.`);
      break;
    }
    case "refreshCounts": {
      const r = await refreshCounts(run, deps);
      run.countsRefresh = { at: now, ...r };
      log(run, now, "info", r.updated || r.missing ? `Refresh counts from Cribl: updated ${r.updated} ${r.updated === 1 ? "chunk" : "chunks"}${r.missing ? `; Cribl no longer has statistics for ${r.missing}` : ""}.` : "Refresh counts from Cribl: nothing to update.");
      break;
    }
    case "restoreReady": {
      if (!restoreConfig(run) || run.restore?.state === "ready" || run.status !== "running")
        break;
      for (const id of [run.restore?.countJob, ...Object.values(run.restore?.statusJobs ?? {})])
        if (id)
          await deps.api.cancelJob(id).catch(quiet("engine/commands"));
      await markRestoreReady(run, deps, "user");
      break;
    }
    case "restoreFailed": {
      if (!restoreConfig(run) || run.restore?.state === "ready" || run.status !== "running")
        break;
      run.restore = { ...run.restore ?? { since: now, checks: 0 }, state: "failed", error: `Marked failed by ${cmd.by ?? "user"}.` };
      delete run.restore.countJob;
      delete run.restore.statusJobs;
      run.status = "failed";
      run.finishedAt = now;
      log(run, now, "error", `The DDAA restore was marked failed by ${cmd.by ?? "user"} (Splunk Web shows Failed or Expired). Restore it again, then Retry.`);
      break;
    }
    case "scaleRestore": {
      const sc = run.scale;
      if (!sc || sc.state === "restored" || sc.state === "skipped" || sc.state === "kept" || !sc.applied && sc.state !== "failed")
        break;
      sc.applied = true;
      if (sc.state === "failed" || sc.state === "pending" || sc.state === "waiting")
        sc.state = "ready";
      delete sc.retryAt;
      sc.restoreTries = 0;
      sc.restoreBy = now;
      log(run, now, "info", `Put size back requested by ${cmd.by ?? "user"}.`);
      if (cleanupAsks(run))
        decideCleanup(run, true, cmd.by, now, [scaleTaskId(sc.group)]);
      await restoreScale(run, deps);
      break;
    }
    case "scaleSkip": {
      const sc = run.scale;
      if (!sc || sc.state !== "waiting")
        break;
      sc.state = "ready";
      sc.readyAt = now;
      sc.note = "Started before every new Worker was ready.";
      log(run, now, "info", `Starting without waiting for the new Workers, requested by ${cmd.by ?? "user"}.`);
      break;
    }
    case "approveCleanup":
    case "keepCleanup": {
      const approve = cmd.type === "approveCleanup";
      if (!cleanupAsks(run) || !approve && !TERMINAL.has(run.status))
        break;
      const tasks = decideCleanup(run, approve, cmd.by, now, cmd.taskIds);
      if (!tasks.length)
        break;
      if (!approve) {
        for (const t of tasks) {
          if (t.kind === "routing") {
            for (const x of run.streamSetup ?? [])
              if (routingTaskId(x) === t.id && (x.cleanup === "pending" || x.cleanup === "running"))
                x.cleanup = "skipped";
          }
          if (t.kind === "scale" && run.scale && run.scale.group === t.group) {
            run.scale.state = "kept";
            run.scale.applied = false;
            run.scale.note = `Kept at ${t.group}'s bigger size, as ${cmd.by ?? "the user"} chose. Cribl.Cloud bills it until someone changes it in Worker Group Settings.`;
          }
        }
      }
      log(run, now, approve ? "info" : "warn", `${approve ? "Approved" : "Kept as it is"} by ${cmd.by ?? "user"}: ${tasks.map((t) => t.title).join("; ")}.${approve ? " The app does it now." : " Nothing is changed in Stream for it."}`);
      break;
    }
    case "clearRestore": {
      await clearRestore(run, deps);
      break;
    }
    case "deleteCache": {
      if (!run.cache || !run.config.lake)
        break;
      await deps.api.deleteDataset(run.config.lake.lakeId, run.config.lake.datasetId);
      run.cache.cleanup = "completed";
      log(run, now, "info", `Cache dataset ${run.config.lake.datasetId} deleted.`);
      break;
    }
  }
  if (!wasActive && needsEngine(run))
    run.activatedAt = now;
  run.updatedAt = now;
  return run;
}
function notifyKey2(t) {
  return JSON.stringify(t.map((x) => [x.id, x.type ?? "", normalizeRecipients(x.to)]));
}
function halveAll(run, chunks, now) {
  for (const c of chunks) {
    if (c.status !== "pending")
      continue;
    if ((c.heavy ?? 0) < 2 && run.log.some((l) => l.chunkId === c.id && l.level !== "info" && isOutOfMemory(l.message))) {
      c.heavy = 2;
      c.heavyOom = true;
    }
    halveHeavy(run, c, now, "for this retry");
  }
}

// shared/app/driver.ts
var scaleHoldKey = (group) => `scalehold/${group.replace(/[^A-Za-z0-9_.-]/g, "_")}`;
var HEARTBEAT_MS = 6e4;
var SAVE_FAIL_LIMIT = 5;
var SAVE_FAIL_WINDOW_MS = 10 * 6e4;
var SLIM_LOG = 40;
async function driveRun(runId, opts2) {
  const now = opts2.now ?? Date.now;
  const loaded = await opts2.store.getRun(runId);
  if (!loaded) {
    await opts2.store.kv.delete(`active/${opts2.engine}/${runId}`);
    return void 0;
  }
  if (loaded.engine !== opts2.engine)
    return loaded;
  if (!canDrive(loaded))
    return loaded;
  const wasActive = needsEngine(loaded);
  const deps = {
    api: opts2.api,
    now,
    engine: opts2.engine,
    canSpend: opts2.canSpend,
    memberIds: opts2.memberIds,
    sharing: opts2.sharing,
    otherSearches: opts2.otherSearches,
    peers: opts2.peers,
    checkpoint: (r) => opts2.store.putRunDoc(r),
    markAlertSearches: (ids, at2) => markAlertSearches(opts2.store.kv, ids, at2),
    noteObjects: (objs, r) => noteObjects(opts2.store.kv, objs, r, now()).catch(quiet("driver")),
    // 1.3.134: the run's (or its copy's or schedule's) limit first, then the workspace's flood gate.
    claimAlert: async (rid, key, at2, limit) => {
      const c = await opts2.store.claimAlert(rid, key, at2, limit.max, limit.windowMs, limit.group);
      if (c !== "new")
        return c;
      return await passFloodGate(opts2.store, (m) => opts2.api.postSystemMessage(m), at2) ? "new" : "flood";
    },
    floodGate: (at2) => passFloodGate(opts2.store, (m) => opts2.api.postSystemMessage(m), at2),
    routeInUse: (routeId, except) => opts2.store.runsUsingRoute(routeId, except),
    outputInUse: (group, outputId, except) => opts2.store.runsUsingOutput(group, outputId, except),
    objectRecord: (group, kind, id) => opts2.store.kv.get(recordKey(group, kind, id)),
    // 1.3.152: shared scale-ups (shared/engine/scale.ts), one record per Worker Group.
    scaleHolds: {
      get: (group) => opts2.store.kv.get(scaleHoldKey(group)),
      put: (hold2) => opts2.store.kv.put(scaleHoldKey(hold2.group), hold2),
      delete: (group) => opts2.store.kv.delete(scaleHoldKey(group))
    },
    lock: async (name, ttlMs) => {
      const holder = `${opts2.engine}:${runId}:${now()}`;
      if (!await opts2.store.acquireLease(name, holder, ttlMs, now()))
        return void 0;
      return () => opts2.store.releaseLease(name, holder).catch(quiet("driver"));
    }
  };
  let run = loaded;
  const { commands, keys } = await opts2.store.peekCommands(runId);
  if (loaded.after && loaded.status === "running" && !loaded.chunks.some((c) => c.attempts > 0)) {
    let prev;
    try {
      prev = await opts2.store.getRun(loaded.after);
    } catch (quietErr) {
      noteQuiet("driver", quietErr);
      return loaded;
    }
    if (prev && needsEngine(prev) && !commands.some((c) => c.type === "stop")) {
      for (const cmd of commands)
        run = await applyCommand(run, cmd, deps);
      let dirty = commands.length > 0;
      if (!run.log.some((l) => l.message.startsWith("Waiting for"))) {
        run = { ...run, log: [...run.log, { at: now(), level: "info", message: `Waiting for "${prev.config.name}" to finish before starting.` }], updatedAt: now() };
        dirty = true;
      }
      if (dirty)
        await opts2.store.saveRun(run, { wasActive });
      await opts2.store.ackCommands(keys);
      return run;
    }
  }
  for (const cmd of commands)
    run = await applyCommand(run, cmd, deps);
  const { run: next, changed } = await stepRun(run, deps);
  const heartbeatDue = now() - (loaded.heartbeat?.at ?? 0) >= HEARTBEAT_MS;
  if (changed || commands.length) {
    await saveOrHalt(opts2, next, { wasActive, engineChanged: next.engine !== loaded.engine }, commands.some((c) => c.type === "stop"), now());
  } else if (!needsEngine(next)) {
    await opts2.store.kv.delete(`active/${opts2.engine}/${next.id}`);
  } else if (heartbeatDue) {
    await opts2.store.putRunDoc(next);
  }
  await opts2.store.ackCommands(keys);
  return next;
}
async function saveOrHalt(opts2, run, saveOpts, stopping, now) {
  try {
    await opts2.store.saveRun(run, saveOpts);
    return;
  } catch (e) {
    const message = errMsg(e);
    const kv = opts2.store.kv;
    const key = `${SAVE_ERROR_PREFIX}${run.id}`;
    const prev = await kv.get(key).catch(quiet("driver"));
    const fresh = prev && now - prev.at < SAVE_FAIL_WINDOW_MS;
    const err2 = { count: fresh ? prev.count + 1 : 1, first: fresh ? prev.first : now, at: now, message };
    if (stopping || err2.count >= SAVE_FAIL_LIMIT) {
      const slim = {
        ...run,
        log: [...run.log.slice(-SLIM_LOG), { at: now, level: "error", message: `The engine couldn't save this run (${message}), so it saved it with only the last ${SLIM_LOG} log lines.` }]
      };
      try {
        await opts2.store.saveRun(slim, saveOpts);
        await kv.put(key, { ...err2, slimmed: true }).catch(quiet("driver"));
        return;
      } catch (quietErr) {
        noteQuiet("driver", quietErr);
        err2.halted = true;
        await kv.delete(`active/${opts2.engine}/${run.id}`).catch(quiet("driver"));
        await kv.put(`runs/sum/${run.id}`, summarize(run)).catch(quiet("driver"));
      }
    }
    await kv.put(key, err2).catch(quiet("driver"));
    throw e;
  }
}

// shared/app/health.ts
var HEALTH_QUIET_KEPT = 20;
var HEALTH_KEY = "health/engine";
var HEALTH_ERRORS_KEPT = 20;
function classifyPath(path) {
  const p = path.replace(/^.*\/api\/v1/, "").split("?")[0];
  if (p.startsWith("/kvstore"))
    return "kv";
  if (/^\/m\/default_search\/search\/(jobs|srr)/.test(p))
    return "search";
  if (/^\/m\/default_search\/(local_search|search\/datasets)/.test(p))
    return "lakehouse";
  if (/^\/m\/default_search\/search\/saved|^\/notification-targets/.test(p))
    return "alerts";
  if (p.startsWith("/products/lake"))
    return "lake";
  if (p.startsWith("/ai/"))
    return "ai";
  if (/^\/(products\/stream|master\/groups|version\/)/.test(p) || /^\/m\/(?!default_search)/.test(p))
    return "stream";
  return "other";
}
var API_ERRORS_KEPT = 10;
function note(s, e) {
  s.recent = [e, ...s.recent ?? []].slice(0, API_ERRORS_KEPT);
}
function errorText(body) {
  let t = body.trim();
  try {
    const j = JSON.parse(t);
    if (typeof j.message === "string")
      t = j.message;
    else if (typeof j.error === "string")
      t = j.error;
  } catch {
  }
  t = t.replace(/\s+/g, " ");
  return t ? t.length > 200 ? `${t.slice(0, 197)}\u2026` : t : void 0;
}
var ApiStats = class {
  constructor() {
    this.byClass = {};
  }
  wrap(fetchFn, now = Date.now) {
    return async (input, init) => {
      const cls = classifyPath(input);
      const s = this.byClass[cls] ??= { calls: 0, errors: 0, throttled: 0 };
      s.calls++;
      try {
        const res = await fetchFn(input, init);
        if (res.status >= 400) {
          s.errors++;
          if (res.status === 429 || res.status === 503)
            s.throttled++;
          const path = input.replace(/^.*\/api\/v1/, "").split("?")[0];
          s.last = { status: res.status, at: now(), path };
          const message = await res.clone().text().then(errorText, () => void 0);
          note(s, { at: now(), status: res.status, method: init?.method ?? "GET", path, message });
        }
        return res;
      } catch (e) {
        s.errors++;
        const path = input.replace(/^.*\/api\/v1/, "").split("?")[0];
        s.last = { status: 0, at: now(), path };
        note(s, { at: now(), status: 0, method: init?.method ?? "GET", path, message: e instanceof Error ? e.message.slice(0, 200) : void 0 });
        throw e;
      }
    };
  }
};
function waitingReason(run, now) {
  if (!canDrive(run))
    return NEWER_RUN_TEXT;
  for (const s of run.streamSetup ?? []) {
    if (s.state !== "pending")
      continue;
    if (s.awaiting === "commit")
      return `On hold: commit and deploy Worker Group ${s.group} in Stream to start sending.`;
    if (s.awaiting === "deploy")
      return `On hold: deploy Worker Group ${s.group} in Stream to start sending.`;
    if (s.error)
      return s.error;
  }
  if (run.collect?.state === "pending" && run.collect.hold)
    return `On hold: ${run.collect.hold}`;
  if (run.trial && run.trial.state !== "done" && run.trial.state !== "sending")
    return trialText(run.trial);
  if (run.trial?.state === "sending" && run.trial.baseline === void 0 && run.config.collect?.land && !run.config.collect.land.create)
    return `Counting what ${run.config.collect.land.dataset} already holds in the tried window, before sending it.`;
  if (run.collect?.state === "pending" && run.collect.deployedAt)
    return `Waiting for Worker Group ${run.config.collect?.group} to settle after the app's deploy${run.collect.settleWhy ? `: ${run.collect.settleWhy}` : ""}. The first chunk starts once every Worker is healthy on the new version (at most 3 minutes).`;
  const cleanup = (run.streamSetup ?? []).find((s) => s.cleanupUncommitted && s.cleanup === "completed");
  if (cleanup && run.status !== "running" && run.status !== "paused" && run.status !== "waiting_to_send")
    return `Cleanup: commit and deploy Worker Group ${cleanup.group} in Stream to make the cleanup live.`;
  const parallel = run.config.delivery === "collect" ? "Collector runs" : "parallel searches";
  if (run.stream?.limit !== void 0 && run.stream.limit < run.config.concurrency)
    return `Stream is backing up (${run.stream.reason ?? "a Destination"}): running ${run.stream.limit} of ${run.config.concurrency} ${parallel} at a time until it catches up.`;
  if (run.throttle && run.throttle.limit < run.config.concurrency)
    return run.config.delivery === "collect" ? `Worker Group ${run.config.collect?.group} is at its Collector job limit: running ${run.throttle.limit} of ${run.config.concurrency} at a time.` : `Cribl Search is throttling: running ${run.throttle.limit} of ${run.config.concurrency} parallel searches at a time.`;
  if (run.status === "running" && run.sharing && run.sharing.state !== "normal" && run.sharing.why)
    return `Search sharing: ${run.sharing.why}`;
  if (run.status === "running" && run.heartbeat && now - run.heartbeat.at > 10 * 6e4)
    return "No engine pass for over 10 minutes.";
  return void 0;
}
function nextHealth(prev, tick) {
  const { newErrors, ...rest } = tick;
  const errors = [...newErrors.map((message) => ({ at: tick.at, message })), ...prev?.errors ?? []].slice(0, HEALTH_ERRORS_KEPT);
  return { ...rest, errors };
}

// shared/schedule/copies.ts
var COPY_WINDOWS = [
  { seconds: 300, label: "5 minutes" },
  { seconds: 900, label: "15 minutes" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 14400, label: "4 hours" },
  { seconds: 86400, label: "1 day" }
];
var BACKFILL_WINDOWS = 24;
var backfillAfter = (spec) => Math.max(BACKFILL_WINDOWS, spec.catchUpWindows * 2);
var KEEP_COPY_RUNS = 48;
var COPY_HISTORY = 300;
var PRUNE_PER_FIRE = 2;
var COPY_POLL_SECONDS = 60;
var BEHIND_ALERT_EVERY_SECONDS = 6 * 3600;
var isCopy = (s) => !!s.copy;
var FINISHED4 = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
function copyTarget(spec, at2) {
  return Math.floor((at2 - spec.settleSeconds) / spec.windowSeconds) * spec.windowSeconds;
}
function nextWindowAt(spec, at2) {
  return copyTarget(spec, at2) + spec.windowSeconds + spec.settleSeconds;
}
function windowLabel(seconds) {
  return COPY_WINDOWS.find((w) => w.seconds === seconds)?.label ?? chunkLabelOf(seconds);
}
function chunkLabelOf(seconds) {
  if (seconds % 86400 === 0)
    return chunkLabel(seconds / 86400, "days");
  if (seconds % 3600 === 0)
    return chunkLabel(seconds / 3600, "hours");
  return chunkLabel(Math.round(seconds / 60), "minutes");
}
function validateCopy(spec, config) {
  const e = [];
  if (!(spec.windowSeconds >= 60))
    e.push("Choose a window of at least a minute.");
  if (!(spec.settleSeconds >= 0))
    e.push("The wait for late data cannot be negative.");
  if (!(spec.catchUpWindows >= 1 && spec.catchUpWindows <= 48))
    e.push("Catch up 1 to 48 windows per check.");
  if (config.delivery !== "export" || !config.export)
    e.push("A copy writes to a Lake or Lakehouse dataset: choose Export to Lake or Export to Lakehouse in Destinations.");
  if (config.source)
    e.push("A copy reads data, not saved searches from Search history.");
  return e;
}
function runEvents(run) {
  let n4 = 0;
  let any = false;
  for (const c of run.chunks) {
    if (c.status === "split")
      continue;
    const v = c.sentCount ?? c.eventCount;
    if (v !== void 0) {
      n4 += v;
      any = true;
    }
  }
  return any ? n4 : void 0;
}
function copyStep(s, at2, last, nowMs, opts2 = {}) {
  const spec = { ...s.copy, history: [...s.copy.history] };
  const w = spec.windowSeconds;
  let note2;
  if (last && spec.runId === last.id) {
    if (!FINISHED4.has(last.status)) {
      const behind2 = Math.max(0, Math.round((copyTarget(spec, at2) - Math.max(spec.copiedUntil, last.config.latest)) / w));
      return { spec: { ...spec, behindWindows: behind2 }, nextAt: at2 + COPY_POLL_SECONDS, behind: behind2, alertBehind: false, prune: [] };
    }
    const until = lastGoodEnd(last) ?? last.config.earliest;
    const rec = spec.history.find((h) => h.runId === last.id);
    if (rec) {
      rec.status = last.status;
      const ev = runEvents(last);
      if (ev !== void 0)
        rec.events = ev;
    }
    if (until > spec.copiedUntil)
      spec.copiedUntil = until;
    if (until < last.config.latest)
      note2 = `The last run copied up to ${iso(until)}; the next one copies again from there.`;
  }
  const target2 = copyTarget(spec, at2);
  const waiting = Math.max(0, Math.round((target2 - spec.copiedUntil) / w));
  spec.backfill = waiting > backfillAfter(spec);
  let range;
  if (target2 > spec.copiedUntil) {
    const cap = spec.backfill ? opts2.maxBackfillSeconds ?? Infinity : spec.catchUpWindows * w;
    const latest = Math.min(target2, spec.copiedUntil + Math.max(w, Math.floor(cap / w) * w));
    range = { earliest: spec.copiedUntil, latest, backfill: spec.backfill };
  }
  const behind = range ? Math.max(0, Math.round((target2 - range.latest) / w)) : 0;
  spec.behindWindows = range ? waiting : 0;
  const keptUp = spec.history.some((h) => !h.backfill && h.status === "completed");
  const late = keptUp && spec.behindAlertWindows > 0 && waiting > spec.behindAlertWindows;
  const alertBehind = late && (!spec.behindAlertedAt || at2 - spec.behindAlertedAt >= BEHIND_ALERT_EVERY_SECONDS);
  if (alertBehind)
    spec.behindAlertedAt = at2;
  if (!late)
    delete spec.behindAlertedAt;
  if (range) {
    const id = scheduledRunId(s.id, at2);
    spec.runId = id;
    spec.history.unshift({ earliest: range.earliest, latest: range.latest, runId: id, status: "running", at: nowMs, ...range.backfill ? { backfill: true } : {} });
    spec.history = spec.history.slice(0, COPY_HISTORY);
  }
  const prune = s.runIds.slice(KEEP_COPY_RUNS - 1).filter((id) => id !== spec.runId).slice(-PRUNE_PER_FIRE);
  const nextAt = range || behind > 0 ? at2 + COPY_POLL_SECONDS : nextWindowAt(spec, at2);
  return { spec, ...range ? { range } : {}, nextAt, behind, alertBehind, prune, ...note2 ? { note: note2 } : {} };
}
function copyRunFor(s, at2, range, nowMs) {
  const w = s.copy.windowSeconds;
  const config = {
    ...s.config,
    copyId: s.id,
    earliest: range.earliest,
    latest: range.latest,
    // Oldest first: the mark moves to where completed chunks reach unbroken from the start, so a run
    // that stops part-way still counts everything copied before the gap.
    order: "oldest",
    ...range.backfill ? {} : { chunkSeconds: w, chunkLabel: windowLabel(w), adaptive: false, autoSplit: s.config.autoSplit },
    name: `${s.name} \xB7 ${range.backfill ? "backfill " : ""}${iso(range.earliest)} to ${iso(range.latest)} UTC`
  };
  return createRun(config, "backend", scheduledRunId(s.id, at2), nowMs, `copy "${s.name}"`);
}
function behindMessage(s, waiting, at2) {
  return {
    id: `chunker-copy-${s.id}-behind-${at2}`,
    severity: "warn",
    title: `Chunker copy "${s.name}" is behind`,
    text: `${waiting} windows of ${windowLabel(s.copy.windowSeconds)} are complete but not copied yet (copied up to ${iso(s.copy.copiedUntil)} UTC). It catches up ${s.copy.catchUpWindows} windows per run; open Continuous Copy in Chunker to see why.`,
    time: at2 * 1e3
  };
}
function iso(sec) {
  return new Date(sec * 1e3).toISOString().slice(0, 16).replace("T", " ");
}

// shared/schedule/scheduler.ts
async function fireDueSchedules(store, opts2) {
  const out = { started: [], errors: [] };
  const due = await store.dueSchedules(Math.floor(opts2.now / 1e3));
  for (const d of due) {
    if (!opts2.canSpend())
      break;
    if (d.id.startsWith(LATE_WAKE_PREFIX)) {
      try {
        const run = await store.getRun(d.id.slice(LATE_WAKE_PREFIX.length));
        if (run?.lateCheck?.state === "pending")
          await store.kv.put(`active/${run.engine}/${run.id}`, run.updatedAt);
        await store.kv.delete(d.key);
      } catch (e) {
        out.errors.push(`${d.id}: ${errMsg(e)}`);
      }
      continue;
    }
    const lease = `schedule-${d.id}`;
    if (!await store.acquireLease(lease, opts2.holder, opts2.leaseMs, opts2.now))
      continue;
    try {
      const s = await store.getSchedule(d.id);
      if (!s || !s.enabled || s.nextAt !== d.at) {
        if (s)
          await store.ensureScheduleMarker(s);
        await store.kv.delete(d.key);
        continue;
      }
      const prev = { nextAt: s.nextAt, enabled: s.enabled };
      if (isCopy(s)) {
        await fireCopy(store, s, d.at, prev, opts2, out);
        continue;
      }
      const next = { ...s, updatedAt: opts2.now };
      const problems = validateSchedule({ ...s, mode: s.mode, startAt: d.at }, await store.settings(), -Infinity).filter((e) => !/in the past/.test(e));
      if (problems.length) {
        next.enabled = false;
        next.lastError = `Not started at ${new Date(d.at * 1e3).toISOString()}: ${problems.join(" ")} The schedule was turned off.`;
        await store.saveSchedule(next, prev);
        out.errors.push(`${s.id}: ${problems.join(" ")}`);
        continue;
      }
      let from;
      if (s.mode === "repeat" && s.continueFromLastGood && s.lastRunId) {
        const prevRun = await store.getRun(s.lastRunId);
        const until = prevRun ? lastGoodEnd(prevRun) : void 0;
        if (prevRun && until !== void 0) {
          next.lastGood = { runId: prevRun.id, until };
          if (until < prevRun.config.latest)
            from = Math.max(until, d.at - (s.lagSeconds ?? 0) - maxChunksOf(await store.settings()) * s.config.chunkSeconds);
        }
      }
      const run = runFor(s, d.at, from);
      const existing = await store.getRun(run.id);
      if (!existing)
        await store.saveRun(run);
      else if (needsEngine(existing))
        await store.kv.put(`active/${existing.engine}/${existing.id}`, existing.updatedAt);
      next.lastAt = d.at;
      next.lastRunId = run.id;
      next.lastError = void 0;
      next.runIds = [run.id, ...s.runIds.filter((r) => r !== run.id)].slice(0, 50);
      next.nextAt = nextAfter(s, d.at);
      if (next.nextAt === void 0)
        next.enabled = false;
      await store.saveSchedule(next, prev);
      out.started.push(run.id);
    } catch (e) {
      out.errors.push(`${d.id}: ${errMsg(e)}`);
    } finally {
      await store.releaseLease(lease, opts2.holder).catch(quiet("scheduler"));
    }
  }
  return out;
}
async function fireCopy(store, s, at2, prev, opts2, out) {
  const settings = await store.settings();
  let last;
  if (s.copy.runId) {
    try {
      last = await store.getRun(s.copy.runId);
    } catch (e) {
      noteQuiet("scheduler", e);
      await store.saveSchedule({ ...s, nextAt: at2 + COPY_POLL_SECONDS, updatedAt: opts2.now }, prev);
      return;
    }
  }
  const step = copyStep(s, at2, last, opts2.now, { maxBackfillSeconds: maxChunksOf(settings) * s.config.chunkSeconds });
  const next = { ...s, copy: step.spec, nextAt: step.nextAt, lastError: void 0, updatedAt: opts2.now };
  if (step.range) {
    const run = copyRunFor(s, at2, step.range, opts2.now);
    const problems = [...validateCopy(next.copy, s.config), ...validateConfig(run.config, settings).filter((e) => !/end time|in the future|chunks\. The limit/.test(e))];
    if (problems.length) {
      next.enabled = false;
      next.lastError = `Not started at ${new Date(at2 * 1e3).toISOString()}: ${problems.join(" ")} The copy was paused.`;
      next.copy = { ...s.copy };
      await store.saveSchedule(next, prev);
      out.errors.push(`${s.id}: ${problems.join(" ")}`);
      return;
    }
    if (!await store.getRun(run.id))
      await store.saveRun(run);
    next.lastAt = at2;
    next.lastRunId = run.id;
    next.runIds = [run.id, ...s.runIds.filter((r) => r !== run.id && !step.prune.includes(r))].slice(0, 200);
    out.started.push(run.id);
  }
  await store.saveSchedule(next, prev);
  for (const id of step.prune) {
    const r = await store.getRun(id).catch(quiet("scheduler"));
    if (!r || ["completed", "completed_with_errors", "failed", "canceled"].includes(r.status))
      await store.deleteRun(id, { archive: false }).catch(quiet("scheduler"));
  }
  if (step.alertBehind && opts2.notify)
    await opts2.notify(behindMessage(next, next.copy.behindWindows ?? step.behind, at2)).catch(quiet("scheduler"));
}

// shared/bench/benchModel.ts
var MAX_TIMEOUT_MINUTES = 240;
var COUNT_UNFINISHED = "The count search did not finish.";
var arraysKey = (key) => `${key}_arr`;
var MAX_APPLIED_COMMANDS = 50;
var MAX_BENCH_NOTE = 5e3;
var MAX_TEST_NOTE = 2e3;
var MAX_BENCH_JOBS = 1e3;

// shared/bench/benchNames.ts
var DEST_LABEL = { lake: "Cribl Lake", lakehouse: "Lakehouse" };
var SHAPE_LABEL = { whole: "whole events", split: "one event per record" };
function copyLabel(c, withShape) {
  return withShape ? `${DEST_LABEL[c.dest]} (${SHAPE_LABEL[c.shape]})` : DEST_LABEL[c.dest];
}
var SIDE_LABEL = { source: "source", destination: "destination" };
function otherLabel(o) {
  return o.from ? `${o.datasetId} (${o.from.runName ?? o.from.runId}, ${SIDE_LABEL[o.from.side]})` : o.datasetId;
}
function benchTargets(b) {
  const names = b.spec.labels;
  const built = builtTargets(b);
  return names ? built.map((t) => names[t.key]?.trim() ? { ...t, label: names[t.key].trim() } : t) : built;
}
function builtTargets(b) {
  const base = baseTargets(b);
  if (b.spec.sameSearch)
    return base;
  const modes = b.spec.source.array ? b.spec.arrayModes ?? ["expand"] : ["expand"];
  if (!modes.includes("arrays"))
    return base;
  const both = modes.includes("expand");
  return base.flatMap((t) => {
    if (t.stored !== "whole")
      return [t];
    const arr2 = { ...t, key: arraysKey(t.key), label: `${t.label}, Records as arrays`, arrays: true, variantOf: t.key };
    return both ? [{ ...t, label: `${t.label}, mv-expand` }, arr2] : [{ ...arr2, key: t.key, variantOf: void 0 }];
  });
}
function baseTargets(b) {
  const arr2 = !!b.spec.source.array;
  const both = arr2 && new Set(b.copies.map((c) => c.shape)).size > 1;
  const many = (b.spec.others ?? []).length > 0;
  return [
    { key: "source", label: many ? `Baseline: ${b.spec.source.datasetId}` : `Source: ${b.spec.source.datasetId}`, datasetId: b.spec.source.datasetId, stored: arr2 ? "whole" : "flat", role: "source" },
    ...(b.spec.others ?? []).map((o) => ({
      key: o.key,
      label: otherLabel(o),
      datasetId: o.datasetId,
      stored: arr2 && o.hasArray ? "whole" : "flat",
      role: "other",
      ...o.earliest !== void 0 && o.latest !== void 0 && (o.earliest !== b.spec.earliest || o.latest !== b.spec.latest) ? { earliest: o.earliest, latest: o.latest } : {},
      ...o.from ? { from: o.from } : {}
    })),
    ...b.copies.filter((c) => !c.skipped).map((c) => ({
      key: c.key,
      label: copyLabel(c, both),
      datasetId: c.datasetId,
      stored: !arr2 ? "flat" : c.shape,
      role: c.dest
    }))
  ];
}
function targetWindow(s, t) {
  return t?.earliest !== void 0 && t.latest !== void 0 ? { earliest: t.earliest, latest: t.latest } : { earliest: s.earliest, latest: s.latest };
}
var sameWindow = (b) => benchTargets(b).every((t) => t.earliest === void 0);

// shared/bench/benchSource.ts
var IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

// shared/bench/benchTests.ts
var ref = (name) => IDENT.test(name) ? name : `['${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`;
var ds3 = (c) => `dataset=${kqlString(c.dataset)}`;
var needleOf = (c) => c.fields.needle;
function kqlValue(v) {
  const t = v.value.trim();
  if (v.type === "boolean" && /^(true|false)$/i.test(t))
    return t.toLowerCase();
  if (v.type === "number") {
    const n4 = plainNumber(t);
    if (n4 !== void 0)
      return n4;
  }
  return kqlString(v.value);
}
function plainNumber(text2) {
  const t = text2.trim();
  if (/^-?\d+(\.\d+)?$/.test(t))
    return t;
  if (!/^-?(\d+(\.\d*)?|\.\d+)e[+-]?\d+$/i.test(t))
    return void 0;
  const m = /^(-?)(\d*)\.?(\d*)e([+-]?\d+)$/i.exec(t);
  const [, sign, int, frac, expText] = m;
  const exp = Number(expText);
  let digits = `${int}${frac}`.replace(/^0+(?=\d)/, "");
  let point = int.replace(/^0+/, "").length + exp;
  if (int.replace(/^0+/, "") === "") {
    const lead = frac.match(/^0*/)[0].length;
    digits = frac.slice(lead);
    point = exp - lead;
  }
  if (!digits || /^0+$/.test(digits))
    return "0";
  if (point > 40 || -point > 20)
    return void 0;
  let out;
  if (point <= 0)
    out = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length)
    out = digits + "0".repeat(point - digits.length);
  else
    out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  out = out.includes(".") ? out.replace(/0+$/, "").replace(/\.$/, "") : out;
  return `${sign}${out}`;
}
function fieldsUsed(id, f) {
  switch (id) {
    case "groupBy":
      return [f.groupBy];
    case "needle":
      return [f.needle.field];
    case "timechart":
      return [f.timeBy ?? f.groupBy];
    case "filterCount":
      return [f.filter.field];
    case "distinct":
      return [f.needle.field];
    case "top10":
      return [f.needle.field];
    case "project":
      return f.project ?? [];
    default:
      return [];
  }
}
function unrollStage(array, fields) {
  const lift = fields.filter((x, i, a) => a.indexOf(x) === i).map((f) => `${ref(f)}=_bench_r.${ref(f)}`);
  return `extend _bench_o=parse_json(_raw) | mv-expand _bench_r=_bench_o.${ref(array.field)}${lift.length ? ` | extend ${lift.join(", ")}` : ""} | project-away _bench_o, _bench_r`;
}
function recordsOf(c, id) {
  if (c.stored !== "whole" || !c.array)
    return ds3(c);
  return `${ds3(c)} | ${unrollStage(c.array, fieldsUsed(id, c.fields))}`;
}
function arrayLengthStage(array) {
  return `extend _bench_o=parse_json(_raw) | extend _bench_n=array_length(_bench_o.${ref(array.field)})`;
}
function arrayHas(c, value) {
  return `${ds3(c)} | extend _bench_o=parse_json(_raw) | extend _bench_r=tostring(_bench_o.${ref(c.array.field)}) | where _bench_r has ${kqlString(value)} | summarize Count=count()`;
}
function timechartSpan(seconds) {
  const nice = [60, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];
  const s = nice.find((x) => seconds / x <= 60) ?? 86400;
  return s % 3600 === 0 ? `${s / 3600}h` : `${s / 60}m`;
}
var BENCH_TESTS = [
  {
    id: "show",
    title: "Show N events",
    compare: "none",
    what: "Returns the first events it finds, with no other terms. The quickest answer a dataset can give.",
    why: "Nothing to filter or add up: the search stops once it has N events, so this mostly shows how fast a dataset starts answering (finding and opening the first files, or the engine replying).",
    query: (c) => `${ds3(c)} | limit ${c.n}`
  },
  {
    id: "count",
    title: "Count the events",
    compare: "stored",
    what: "Counts every stored event in the window.",
    why: "Every event in the window is counted, so this shows how fast the whole window is read. Lakehouse keeps counts ready on its engine; Lake and S3 read the files in the window.",
    query: (c) => `${ds3(c)} | summarize Count=count()`
  },
  {
    id: "records",
    title: "Count the records",
    compare: "all",
    arrayOnly: true,
    records: true,
    what: "Counts the records inside the events (with mv-expand, whole events unroll their array first).",
    why: "A split copy already holds one record per event, so it just counts. Whole events are parsed and unrolled on every search: that is the price of not splitting at ingest.",
    query: (c) => `${recordsOf(c, "records")} | summarize Records=count()`,
    arrayQuery: (c) => `${ds3(c)} | ${arrayLengthStage(c.array)} | summarize Records=sum(_bench_n)`,
    arrayWhat: "Records as arrays: adds up each event's array length, without unrolling."
  },
  {
    id: "groupBy",
    title: "Count by a field",
    compare: "all",
    records: true,
    needs: ["groupBy"],
    what: "Counts events for each value of a field, most first.",
    why: "Reads one field of every event. Column-oriented storage (Parquet in Lake, Lakehouse) reads only that column; JSON files are read and parsed whole.",
    query: (c) => `${recordsOf(c, "groupBy")} | summarize Count=count() by ${ref(c.fields.groupBy)} | sort by Count desc`
  },
  {
    id: "needle",
    title: "Find one value of a high-cardinality field",
    compare: "all",
    records: true,
    needs: ["needle"],
    what: "Looks for one exact value of a field that is different in nearly every event (a needle in a haystack).",
    why: "Lakehouse can skip what can't match; Lake and S3 read every file in the window to find a few events.",
    query: (c) => `${recordsOf(c, "needle")} | where ${ref(needleOf(c).field)} == ${kqlValue(needleOf(c))} | summarize Count=count()`,
    arrayQuery: (c) => arrayHas(c, needleOf(c).value),
    arrayWhat: "Records as arrays: counts the events whose Records hold the value anywhere (a term match), not the records."
  },
  {
    id: "timechart",
    title: "Events over time",
    compare: "all",
    records: true,
    needs: ["groupBy"],
    what: "Counts events per time bucket, split by a field: the data behind a timechart.",
    why: "A full read of the window grouped by time and one field: what most dashboards ask over and over.",
    query: (c) => `${recordsOf(c, "timechart")} | timestats span=${timechartSpan(c.seconds)} Count=count() by ${ref(c.fields.timeBy ?? c.fields.groupBy)}`
  },
  {
    id: "term",
    title: "Search a term anywhere",
    compare: "stored",
    needs: ["needle"],
    what: "Free-text search for the same value in the whole event, without naming the field.",
    why: "Compare with Find one value: naming the field lets a dataset narrow faster than a text search through every event.",
    query: (c) => `${ds3(c)} ${kqlString(needleOf(c).value)} | summarize Count=count()`
  },
  {
    id: "filterCount",
    title: "Filter, then count",
    compare: "all",
    records: true,
    needs: ["filter"],
    what: "Keeps events with a common value of a field, then counts them.",
    why: "A typical first question in an investigation. A filter on a common value still reads much of the window.",
    query: (c) => `${recordsOf(c, "filterCount")} | where ${ref(c.fields.filter.field)} == ${kqlValue(c.fields.filter)} | summarize Count=count()`,
    arrayQuery: (c) => arrayHas(c, c.fields.filter.value),
    arrayWhat: "Records as arrays: counts the events whose Records hold the value anywhere (a term match), not the records."
  },
  {
    id: "distinct",
    title: "Distinct values",
    compare: "all",
    records: true,
    needs: ["needle"],
    what: "Counts the different values of a high-cardinality field.",
    why: "Heavier than a count: every value has to be kept and compared. Shows how a dataset copes with many distinct values.",
    query: (c) => `${recordsOf(c, "distinct")} | summarize Distinct=dcount(${ref(needleOf(c).field)})`
  },
  {
    id: "top10",
    title: "Top 10 of a high-cardinality field",
    compare: "all",
    records: true,
    needs: ["needle"],
    what: "The 10 most common values of a field that has many.",
    why: "Groups by a field with many values, then keeps the 10 largest: more work to group than Count by a field.",
    query: (c) => `${recordsOf(c, "top10")} | summarize Count=count() by ${ref(needleOf(c).field)} | top 10 by Count`
  },
  {
    id: "newest",
    title: "Newest N, sorted",
    compare: "none",
    what: "The N most recent events, newest first.",
    why: "Sorting needs every event in the window before the first can be returned, unlike Show N events.",
    query: (c) => `${ds3(c)} | sort by _time desc | limit ${c.n}`
  },
  {
    id: "project",
    title: "Few columns",
    compare: "none",
    records: true,
    needs: ["project"],
    what: "Returns N events with only a few fields.",
    why: "Column-oriented storage reads only the columns asked for; row-oriented files are read whole.",
    query: (c) => `${recordsOf(c, "project")} | project _time, ${(c.fields.project ?? []).map(ref).join(", ")} | limit ${c.n}`
  },
  {
    id: "narrow",
    title: "A narrow slice of time",
    compare: "stored",
    what: "Counts the events in only the last tenth of the window.",
    why: "Shows pruning by time: a dataset that knows which files or parts hold which times reads only those.",
    query: (c) => `${ds3(c)} | summarize Count=count()`
  },
  {
    id: "custom",
    title: "Your own search",
    compare: "none",
    optional: true,
    what: "Your own stages after the dataset, run the same way on every dataset.",
    why: "Whatever your search does: the same rules apply (same window, one at a time).",
    query: (c) => `${ds3(c)} ${(c.custom ?? "").trim().replace(/^\|?\s*/, "| ")}`
  }
];
var libTestId = (id) => `lib:${id}`;
var isLibTest = (id) => id.startsWith("lib:");
var LIB_TOKENS = [
  { token: "{{dataset}}", means: 'the dataset term, dataset="\u2026" (required, or start the search with |)' },
  { token: "{{n}}", means: "N, the rows to show" },
  { token: "{{span}}", means: "a time bin that gives about 60 points over the window" },
  { token: "{{groupBy}}", means: "the Count by field", needs: "groupBy" },
  { token: "{{timeBy}}", means: "the Events over time split field", needs: "timeBy" },
  { token: "{{needle.field}}", means: "the high-cardinality field", needs: "needle" },
  { token: "{{needle.value}}", means: "the value to find, quoted", needs: "needle" },
  { token: "{{filter.field}}", means: "the Filter on field", needs: "filter" },
  { token: "{{filter.value}}", means: "the value it equals, quoted", needs: "filter" },
  { token: "{{earliest}}", means: "the window's start (filled by Cribl, as in any Chunker search)" },
  { token: "{{latest}}", means: "the window's end" }
];
var LIB_TOKEN = /\{\{\s*([a-zA-Z.]+)(?::[a-z_]+)?\s*\}\}/g;
function libNeeds(query, fields) {
  const out = /* @__PURE__ */ new Set();
  for (const m of query.matchAll(LIB_TOKEN)) {
    const t = LIB_TOKENS.find((x) => x.token === `{{${m[1]}}}`);
    if (t?.needs && fields[t.needs] === void 0)
      out.add(t.needs);
  }
  return [...out];
}
function fillLibQuery(query, c) {
  const missing = libNeeds(query, c.fields);
  if (missing.length)
    throw new Error(`Needs ${missing.join(", ")} chosen under Fields the searches use.`);
  const f = c.fields;
  const filled = query.trim().replace(LIB_TOKEN, (all, name) => {
    switch (name) {
      case "dataset":
        return ds3(c);
      case "n":
        return String(c.n);
      case "span":
        return timechartSpan(c.seconds);
      case "groupBy":
        return ref(f.groupBy);
      case "timeBy":
        return ref(f.timeBy ?? f.groupBy);
      case "needle.field":
        return ref(f.needle.field);
      case "needle.value":
        return kqlValue(f.needle);
      case "filter.field":
        return ref(f.filter.field);
      case "filter.value":
        return kqlValue(f.filter);
      default:
        return all;
    }
  });
  return filled.startsWith("|") ? `${ds3(c)} ${filled}` : filled;
}
function libTest(l) {
  return {
    id: libTestId(l.id),
    title: l.title,
    what: l.what?.trim() || "A search from your library.",
    why: "Your own search, run as written on every dataset (same window, one at a time).",
    compare: l.compare ? "stored" : "none",
    library: l,
    query: (c) => fillLibQuery(l.query, c)
  };
}
function testOf(id, spec) {
  const builtin = BENCH_TESTS.find((t) => t.id === id);
  if (builtin)
    return builtin;
  const l = isLibTest(id) ? spec?.searches?.find((x) => libTestId(x.id) === id) : void 0;
  if (l)
    return libTest(l);
  return {
    id,
    title: id.replace(/^lib:/, ""),
    what: "A library search this benchmark no longer holds.",
    why: "",
    compare: "none",
    query: () => {
      throw new Error(`The search ${id} isn't in this benchmark.`);
    }
  };
}
function testWindow(id, earliest, latest, spec) {
  const own = spec?.windows?.[id];
  const start = own && own > 0 && latest - own > earliest ? latest - own : earliest;
  if (id !== "narrow")
    return { earliest: start, latest };
  return { earliest: Math.floor(latest - Math.max(60, (latest - start) / 10)), latest };
}
var WINDOW_CHOICES = [
  { seconds: 0, label: "The whole window" },
  { seconds: 300, label: "Last 5 minutes" },
  { seconds: 900, label: "Last 15 minutes" },
  { seconds: 1800, label: "Last 30 minutes" },
  { seconds: 3600, label: "Last hour" },
  { seconds: 4 * 3600, label: "Last 4 hours" },
  { seconds: 86400, label: "Last day" }
];
var RECORD_WINDOW_MAX = 3600;
var RECORD_BUDGET = 2e6;
function isRecordSearch(id, spec) {
  const def = testOf(id, spec);
  if (def.arrayOnly || def.records && !spec.sameSearch)
    return true;
  const a = spec.source.array;
  const q2 = def.library?.query ?? "";
  return !!a && (/\bmv-expand\b/.test(q2) || new RegExp(`\\b${a.field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(q2));
}
function recordWindowSeconds(spanSeconds, recordsInSpan) {
  if (spanSeconds <= 0)
    return void 0;
  const fits = (x) => recordsInSpan === void 0 || recordsInSpan * (x / spanSeconds) <= RECORD_BUDGET;
  if (spanSeconds <= RECORD_WINDOW_MAX && fits(spanSeconds))
    return void 0;
  const pick = [...WINDOW_CHOICES].reverse().find((c) => c.seconds > 0 && c.seconds <= RECORD_WINDOW_MAX && c.seconds < spanSeconds && fits(c.seconds));
  return pick?.seconds ?? WINDOW_CHOICES[1].seconds;
}
function autoWindows(spec, recordsInSpan, chosen = {}) {
  const out = {};
  const auto = spec.source.array ? recordWindowSeconds(spec.latest - spec.earliest, recordsInSpan) : void 0;
  for (const t of spec.tests) {
    if (chosen[t] !== void 0) {
      if (chosen[t] > 0)
        out[t] = chosen[t];
      continue;
    }
    if (auto && isRecordSearch(t, spec))
      out[t] = auto;
  }
  return out;
}
function benchQuery(b, test, targetKey) {
  const t = benchTargets(b).find((x) => x.key === targetKey);
  if (!t)
    throw new Error(`No dataset ${targetKey} in this benchmark.`);
  const s = b.spec;
  const tw = targetWindow(s, t);
  const w = testWindow(test, tw.earliest, tw.latest, s);
  const def = testOf(test, b.spec);
  const stored = s.sameSearch && !def.arrayOnly ? "flat" : t.stored;
  const c = { dataset: t.datasetId, stored, array: s.source.array, fields: s.fields, n: s.n, seconds: w.latest - w.earliest, custom: s.custom, ...t.arrays ? { arrays: true } : {} };
  if (t.arrays && def.records && def.arrayQuery)
    return def.arrayQuery(c);
  return def.query(c);
}
function runsOn(test, t, spec) {
  if (!t.arrays)
    return true;
  const def = testOf(test, spec);
  return def.records ? !!def.arrayQuery : !t.variantOf;
}
function sameSearchAs(test, t, spec) {
  if (!t.arrays || !t.variantOf)
    return void 0;
  const def = testOf(test, spec);
  return def.records && def.arrayQuery ? void 0 : t.variantOf;
}
function canAsk(b, test, key) {
  try {
    return !!benchQuery(b, test, key);
  } catch {
    return false;
  }
}
function missingExecs(b) {
  const s = b.spec;
  const have = new Set(b.execs.map((e) => `${e.test}\0${e.target}`));
  const seen = [...new Set(b.execs.map((e) => e.round))].sort((x, y) => x - y);
  const rounds = (seen.length ? seen : [0]).slice(0, Math.max(1, s.repeats));
  const out = [];
  const targets = benchTargets(b);
  for (const r of rounds) {
    for (const test of s.tests) {
      for (const t of targets) {
        if (have.has(`${test}\0${t.key}`) || !runsOn(test, t, s) || !canAsk(b, test, t.key))
          continue;
        const tw = targetWindow(s, t);
        const w = testWindow(test, tw.earliest, tw.latest, s);
        out.push({ test, target: t.key, round: r, earliest: w.earliest, latest: w.latest, status: "pending" });
      }
    }
  }
  return out;
}
function isCanceled(e, b) {
  if (e.canceled || e.status === "timeout")
    return true;
  if (e.status === "failed")
    return /\bcancel(?:l?ed)?\b/i.test(e.error ?? "");
  return e.status === "running" && b?.phase === "stopped";
}

// shared/bench/benchCopy.ts
function copyQuery(source, shape) {
  const base = `dataset=${kqlString(source.datasetId)}`;
  const a = source.array;
  if (shape === "whole" || !a)
    return base;
  const keys = a.keys.length ? a.keys : [];
  const lift = keys.map((k) => `${ref(k)}=_bench_r.${ref(k)}`);
  return [
    base,
    "extend _bench_o=parse_json(_raw)",
    // 1.3.150: the assignment form; `extend` then `mv-expand` left real events whole (see unrollStage).
    `mv-expand _bench_r=_bench_o.${ref(a.field)}`,
    `extend _raw=tostring(_bench_r)${lift.length ? `, ${lift.join(", ")}` : ""}`,
    `project _time, _raw${keys.length ? `, ${keys.map(ref).join(", ")}` : ""}`
  ].join(" | ");
}
function copyChunk(seconds) {
  const sizes = [[300, "5m"], [900, "15m"], [1800, "30m"], [3600, "1h"], [7200, "2h"], [21600, "6h"]];
  return (sizes.find(([s]) => seconds / s <= 24) ?? sizes[sizes.length - 1])[1];
}
function checkQuery2(t, array, opts2 = {}) {
  const base = `dataset=${kqlString(t.datasetId)}`;
  if (opts2.records && t.stored === "whole" && array) {
    return `${base} | ${arrayLengthStage(array)} | summarize events=count(), records=sum(_bench_n), first=min(_time), last=max(_time)`;
  }
  return `${base} | summarize events=count(), first=min(_time), last=max(_time)`;
}
function countsRecords(b, key) {
  return key === "source" && !!b.spec.source.array && b.copies.some((c) => c.shape === "split" && !c.skipped);
}
function recordTotal(c, array) {
  if (!c)
    return void 0;
  if (c.records !== void 0)
    return c.records;
  return array && c.events !== void 0 ? Math.round(c.events * array.perEvent) : void 0;
}
var num2 = (v) => {
  const n4 = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n4) ? n4 : void 0;
};
function readCheck(key, rows) {
  const r = rows[0] ?? {};
  const events = num2(r.events) ?? 0;
  const out = { key, events };
  const records = num2(r.records);
  if (records !== void 0)
    out.records = records;
  const first = num2(r.first);
  const last = num2(r.last);
  if (first !== void 0)
    out.first = first;
  if (last !== void 0)
    out.last = last;
  return out;
}
function gradeChecks(b, checks) {
  const src = checks.find((c) => c.key === "source");
  const problems = [];
  if (!src || src.error)
    return { checks, ok: false, problems: [`The source could not be counted${src?.error ? `: ${src.error}` : "."}`] };
  const arr2 = !!b.spec.source.array;
  const empty2 = [];
  if (!src.events)
    empty2.push(`The baseline, ${b.spec.source.datasetId}, holds no events in the window.`);
  const out = checks.map((c) => {
    if (c.key === "source")
      return c;
    const other = b.spec.others?.find((o) => o.key === c.key);
    if (other) {
      if (c.error)
        problems.push(`${otherLabel(other)} could not be counted: ${c.error}`);
      else if (!c.events)
        empty2.push(`${otherLabel(other)} holds no events in ${other.earliest !== void 0 ? "its" : "the"} window, so its searches would read nothing.`);
      return { ...c, ok: !c.error && !!c.events };
    }
    const copy = b.copies.find((x) => x.key === c.key);
    if (!copy)
      return c;
    const expected2 = copy.shape === "split" && arr2 ? src.records ?? src.events ?? 0 : src.events ?? 0;
    const ok = !c.error && c.events === expected2 && (c.first === void 0 || c.first >= b.spec.earliest - 1) && (c.last === void 0 || c.last < b.spec.latest + 1);
    if (!ok) {
      const label3 = copyLabel(copy, arr2);
      problems.push(c.error ? `${label3}: ${c.error}` : c.events !== expected2 ? `${label3} holds ${numText(c.events ?? 0)} events; the source has ${numText(expected2)}${copy.shape === "split" && arr2 ? " records" : ""}.` : `${label3}: some events' time is outside the window (Lakehouse moves events outside a dataset's expected time range to now).`);
    }
    return { ...c, expected: expected2, ok };
  });
  return { checks: out, ok: problems.length === 0 && empty2.length === 0, problems: [...problems, ...empty2], ...empty2.length ? { empty: empty2 } : {} };
}

// shared/bench/benchScore.ts
function schedule(b, fromRound = 0) {
  const targets = benchTargets(b);
  const s = b.spec;
  const out = [];
  for (let r = fromRound; r < fromRound + s.repeats; r++) {
    for (const test of s.tests) {
      const k = r % targets.length;
      for (const t of [...targets.slice(k), ...targets.slice(0, k)]) {
        if (!runsOn(test, t, s))
          continue;
        const tw = targetWindow(s, t);
        const w = testWindow(test, tw.earliest, tw.latest, s);
        out.push({ test, target: t.key, round: r, earliest: w.earliest, latest: w.latest, status: "pending" });
      }
    }
  }
  return out;
}
function answerOf(test, rows, spec) {
  const f = testOf(test, spec);
  if (f.compare === "none")
    return `${rows.length} rows`;
  if (f.library) {
    if (rows.length !== 1)
      return `${rows.length} rows`;
    const v2 = Object.entries(rows[0]).filter(([k]) => !k.startsWith("_")).map(([, x]) => num2(x)).find((x) => x !== void 0);
    return v2 === void 0 ? "1 row" : String(v2);
  }
  if (test === "groupBy" || test === "top10") {
    const key = (r2) => Object.entries(r2).find(([k]) => k !== "Count" && !k.startsWith("_"))?.[1];
    const pairs = rows.map((r2) => ({ k: String(key(r2)), n: num2(r2.Count) }));
    pairs.sort((a, b) => (b.n ?? -1) - (a.n ?? -1) || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
    return pairs.slice(0, 5).map((p) => `${p.k}=${p.n ?? "?"}`).join(", ");
  }
  if (test === "timechart")
    return `${rows.length} points`;
  const r = rows[0];
  if (!r)
    return "0";
  const v = num2(r.Count ?? r.Records ?? r.Distinct);
  return v === void 0 ? void 0 : String(v);
}
function geoMean(xs) {
  const ok = xs.filter((x) => x > 0 && Number.isFinite(x));
  if (!ok.length)
    return void 0;
  return Math.exp(ok.reduce((a, x) => a + Math.log(x), 0) / ok.length);
}
function testRows(b) {
  const targets = benchTargets(b);
  return b.spec.tests.map((test) => {
    const cells = targets.map((t) => {
      const xs = b.execs.filter((e) => e.test === test && e.target === t.key);
      if (!xs.length)
        return { target: t.key, done: 0, failed: 0, na: true, ...runsOn(test, t, b.spec) && canAsk(b, test, t.key) ? { missing: true } : {} };
      const same = sameSearchAs(test, t, b.spec);
      const spun = xs.filter((e) => e.spinupMs !== void 0);
      const done = xs.filter((e) => e.status === "done" && e.runMs !== void 0);
      const runs = done.map((e) => e.runMs);
      const first = done.find((e) => e.round === Math.min(...done.map((d) => d.round)));
      const warm = done.filter((e) => e !== first).map((e) => e.runMs);
      const failed = xs.filter((e) => e.status === "failed" || e.status === "timeout");
      return {
        target: t.key,
        runMs: median(runs),
        totalMs: median(done.map((e) => e.totalMs ?? e.runMs)),
        waitMs: median(done.map((e) => e.waitMs ?? 0)),
        ...first ? { coldMs: first.runMs } : {},
        ...warm.length ? { warmMs: median(warm) } : {},
        bytes: median(done.filter((e) => e.bytes !== void 0).map((e) => e.bytes)),
        events: median(done.filter((e) => e.events !== void 0).map((e) => e.events)),
        done: done.length,
        failed: failed.length,
        ...same ? { sameAs: same } : {},
        ...spun.length ? { spinupMs: median(spun.map((e) => e.spinupMs)), restarts: spun.reduce((a, e) => a + (e.restarts ?? 0), 0) } : {},
        ...failed[0]?.error ? { error: failed[0].error } : failed[0] ? { error: failed[0].status === "timeout" ? "Timed out" : "Failed" } : {}
      };
    });
    const base = cells.find((c) => c.target === "source")?.runMs;
    for (const c of cells)
      if (base !== void 0 && c.runMs)
        c.speedup = base / c.runMs;
    const ranked = cells.filter((c) => c.runMs !== void 0).sort((a, z) => a.runMs - z.runMs);
    return { test, cells, ...ranked[0] ? { fastest: ranked[0].target } : {} };
  });
}
function targetResults(b, rows = testRows(b)) {
  const targets = benchTargets(b);
  const shared = rows.filter((r) => targets.every((t) => r.cells.find((c) => c.target === t.key)?.runMs !== void 0));
  return targets.map((target2) => {
    const cells = rows.map((r) => r.cells.find((c) => c.target === target2.key)).filter(Boolean);
    const ok = cells.filter((c) => c.runMs !== void 0);
    return {
      target: target2,
      speedup: target2.key === "source" ? 1 : geoMean(ok.map((c) => c.speedup ?? NaN)),
      totalMs: ok.length ? ok.reduce((a, c) => a + c.runMs, 0) : void 0,
      ...shared.length ? { sharedMs: shared.reduce((a, r) => a + r.cells.find((c) => c.target === target2.key).runMs, 0), sharedTests: shared.length } : {},
      wins: rows.filter((r) => r.fastest === target2.key).length,
      tests: ok.length,
      failed: cells.filter((c) => c.failed > 0 && c.runMs === void 0).length,
      ...cells.some((c) => c.na) ? { na: cells.filter((c) => c.na).length } : {}
    };
  });
}

// shared/bench/benchJobs.ts
function recordJob(b, j) {
  const list2 = [...b.jobs ?? [], j];
  b.jobs = list2.length > MAX_BENCH_JOBS ? list2.slice(-MAX_BENCH_JOBS) : list2;
}
function benchJobs(b) {
  if (b.jobs?.length)
    return [...b.jobs].reverse();
  const out = [];
  const targets = benchTargets(b);
  for (const c of b.checks) {
    if (!c.jobId)
      continue;
    const t = targets.find((x) => x.key === c.key);
    const w = targetWindow(b.spec, t);
    out.push({ jobId: c.jobId, kind: c.key === "__objects" ? "objects" : "count", ...t ? { target: c.key } : {}, ...w, query: t ? checkQuery2(t, b.spec.source.array, { records: countsRecords(b, c.key) }) : "", at: b.createdAt });
  }
  for (const e of b.execs) {
    if (!e.jobId)
      continue;
    let query = "";
    try {
      query = benchQuery(b, e.test, e.target);
    } catch {
    }
    out.push({ jobId: e.jobId, kind: "search", target: e.target, test: e.test, round: e.round, earliest: e.earliest, latest: e.latest, query, at: e.submittedAt ?? e.createdAt ?? b.createdAt });
  }
  return out.sort((a, z) => z.at - a.at);
}
function canceledJobIds(b) {
  return benchJobs(b).filter((j) => {
    if (j.kind === "search") {
      const e = b.execs.find((x) => x.jobId === j.jobId);
      return !e || isCanceled(e, b);
    }
    return b.checks.some((c) => c.jobId === j.jobId && c.error === COUNT_UNFINISHED);
  }).map((j) => j.jobId);
}

// shared/bench/benchWords.ts
function fmtTimes(x) {
  if (x === void 0)
    return "\u2014";
  if (x >= 10)
    return `${Math.round(x)}\xD7`;
  return `${x.toFixed(1)}\xD7`;
}
function speedWords(x) {
  if (x === void 0)
    return "not compared";
  if (x >= 1.1)
    return `${fmtTimes(x)} faster`;
  if (x <= 0.9)
    return `${fmtTimes(1 / x)} slower`;
  return "about the same speed";
}
function headline(b) {
  const res = targetResults(b).filter((r) => r.target.key !== "source" && r.speedup !== void 0 && r.tests > 0);
  if (!res.length)
    return void 0;
  const n4 = Math.max(...res.map((r) => r.tests));
  const parts = res.sort((a, z) => (z.speedup ?? 0) - (a.speedup ?? 0)).map((r) => `${r.target.label} ${speedWords(r.speedup)}`);
  const base = (b.spec.others ?? []).length ? `the baseline (${b.spec.source.datasetId})` : "the source";
  return `On the same ${n4} ${n4 === 1 ? "search" : "searches"} over ${sameWindow(b) ? "the same window" : "each dataset's own window"}: ${parts.join("; ")} than ${base} (typical search, geometric mean).`;
}
function benchSummary(b) {
  return {
    id: b.id,
    name: b.name,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    phase: b.phase,
    ...b.hold ? { hold: b.hold } : {},
    source: b.spec.source.datasetId,
    earliest: b.spec.earliest,
    latest: b.spec.latest,
    ...b.spec.timeZone ? { timeZone: b.spec.timeZone } : {},
    copies: b.copies.map((c) => ({ shape: c.shape, dest: c.dest, datasetId: c.datasetId })),
    ...b.spec.others?.length ? { others: b.spec.others.map((o) => o.datasetId) } : {},
    done: b.execs.filter((e) => e.status !== "pending" && e.status !== "running").length,
    total: b.execs.length,
    ...headline(b) ? { headline: headline(b) } : {}
  };
}

// shared/bench/benchStore.ts
var BENCH_DOC = "bench/doc/";
var BENCH_SUM = "bench/sum/";
var BENCH_ACTIVE = "bench/active/";
var BENCH_CMD = "bench/cmd/";
var partPrefix2 = (id) => `bench/part/${id}/`;
var ACTIVE2 = /* @__PURE__ */ new Set(["copy", "wait", "verify", "search"]);
var benchActive = (b) => ACTIVE2.has(b.phase);
var BenchStore = class {
  constructor(kv) {
    this.kv = kv;
    this.docs = new PackedDocs(kv, { doc: (id) => `${BENCH_DOC}${id}`, parts: partPrefix2 }, "Benchmark", "list");
    this.commands = new CommandQueue(kv, (id) => `${BENCH_CMD}${id}/`, "benchStore");
  }
  get(id) {
    return this.docs.read(id);
  }
  /** Writes the document, its row and its active marker (marker first when it becomes active, deleted last). */
  async save(b) {
    if (benchActive(b))
      await this.kv.put(`${BENCH_ACTIVE}${b.id}`, b.updatedAt);
    await this.docs.write(b.id, b);
    await this.kv.put(`${BENCH_SUM}${b.id}`, benchSummary(b));
    if (!benchActive(b))
      await this.kv.delete(`${BENCH_ACTIVE}${b.id}`).catch(quiet("benchStore"));
  }
  async list() {
    const keys = await this.kv.keys(BENCH_SUM);
    const rows = await Promise.all(keys.map((k) => this.kv.get(k).catch(quiet("benchStore"))));
    return rows.filter((r) => !!r).sort((a, b) => b.createdAt - a.createdAt);
  }
  async activeIds() {
    return (await this.kv.keys(BENCH_ACTIVE)).map((k) => k.slice(BENCH_ACTIVE.length));
  }
  /** Deletes the benchmark's record only: its copies (datasets) and copy runs stay. */
  async delete(id) {
    await this.kv.delete(`${BENCH_ACTIVE}${id}`).catch(quiet("benchStore"));
    await this.kv.delete(`${BENCH_SUM}${id}`);
    await this.docs.remove(id);
    await this.commands.clear(id);
  }
  async queueCommand(id, cmd) {
    await this.commands.put(id, `${cmd.at}${Math.random().toString(36).slice(2, 5)}`, cmd);
  }
  /** Commands waiting for the benchmark, oldest first, with their keys (shared/store/commandQueue.ts: an unread one stays queued). */
  async peekCommands(id) {
    const { commands, keys } = await this.commands.peek(id);
    return { commands: commands.map((c) => c.command), keys, byKey: new Map(commands.map((c) => [c.key, c.command])) };
  }
  async ackCommands(keys) {
    await this.commands.ack(keys);
  }
};

// shared/agent/spec.ts
var SPEC_DELIVERIES = ["search", "direct", "lake", "export-lake", "export-search", "collect"];
function routingFromSpec(r) {
  const lake = (r.routeToLake ?? []).filter((l) => l && typeof l.dataset === "string" && l.dataset.trim());
  if (r.routeTo?.length || lake.length) {
    const lakeOutputs = lake.map((l) => ({
      datasetId: l.dataset.trim(),
      ...l.createDataset ? { create: { retentionDays: l.retentionDays ?? 30, ...l.lakeVersion ? { searchVersion: l.lakeVersion } : {} } } : {}
    }));
    const out = { mode: "route", outputs: [...(r.routeTo ?? []).map(String), ...lakeOutputs.map((l) => lakeOutputId(l.datasetId))], cleanup: r.routeCleanup ?? "remove", enableSource: r.enableSource || void 0 };
    if (lakeOutputs.length)
      out.lakeOutputs = lakeOutputs;
    out.reuse = r.routeReuse !== false;
    if (out.reuse)
      out.reuseCleanup = r.routeCleanup ?? "remove";
    if (r.routePipeline?.trim() && r.routePipeline.trim() !== "passthru")
      out.pipeline = r.routePipeline.trim();
    return out;
  }
  if (r.manualRouting)
    return { mode: "manual", outputs: [], cleanup: "remove" };
  return void 0;
}
function destinationsFromSpec(list2, lakeId) {
  return list2.map((d, i) => {
    const id = `d${i + 1}`;
    if (d.kind === "stream") {
      const routing = routingFromSpec(d);
      return { id, kind: "stream", send: d.url ? { group: CUSTOM_URL_GROUP, url: d.url.trim(), tee: false, routing } : { group: d.group ?? "default", tee: false, routing } };
    }
    return {
      id,
      kind: d.kind,
      export: {
        kind: d.kind,
        datasetId: (d.dataset ?? "").trim(),
        lakeId: d.kind === "lake" ? lakeId : void 0,
        tag: d.tag ?? true,
        create: !d.createDataset ? void 0 : d.kind === "lake" ? { retentionDays: d.retentionDays ?? 30, searchVersion: d.lakeVersion ?? "v2" } : { retentionDays: d.retentionDays ?? 30, engineId: (d.engine ?? "").trim(), newEngine: d.newEngineSize ? { tierSize: d.newEngineSize } : void 0 }
      }
    };
  });
}
var REL = /^-(\d+(?:\.\d+)?)\s*(s|m|h|d|w)$/i;
var REL_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
function parseTime(v, nowSec) {
  if (v === void 0 || v === "")
    return void 0;
  if (typeof v === "number")
    return Number.isFinite(v) ? Math.floor(v > 1e12 ? v / 1e3 : v) : void 0;
  const t = v.trim();
  if (/^now$/i.test(t))
    return Math.floor(nowSec);
  const rel = REL.exec(t);
  if (rel)
    return Math.floor(nowSec - Number(rel[1]) * REL_SECONDS[rel[2].toLowerCase()]);
  if (/^\d+(\.\d+)?$/.test(t))
    return parseTime(Number(t), nowSec);
  const ms2 = Date.parse(t);
  return Number.isFinite(ms2) ? Math.floor(ms2 / 1e3) : void 0;
}
function parseChunk(chunk) {
  const m = /^(\d+)\s*(m|min|mins|minutes?|h|hours?|d|days?|w|weeks?)$/i.exec((chunk ?? "").trim());
  if (!m)
    return void 0;
  const n4 = Number(m[1]);
  if (!(n4 > 0))
    return void 0;
  const u = m[2][0].toLowerCase();
  if (u === "w")
    return { amount: n4 * 7, unit: "days", seconds: n4 * 7 * 86400 };
  const unit = u === "m" ? "minutes" : u === "h" ? "hours" : "days";
  return { amount: n4, unit, seconds: n4 * { minutes: 60, hours: 3600, days: 86400 }[unit] };
}
function configFromSpec(spec, settings, opts2) {
  const errors = [];
  const earliest = parseTime(spec.earliest, opts2.nowSec);
  const latest = parseTime(spec.latest ?? "now", opts2.nowSec);
  if (earliest === void 0)
    errors.push(`Can't read the start time "${spec.earliest}". Use an ISO time such as 2026-11-01T00:00:00Z, or -30d.`);
  if (latest === void 0)
    errors.push(`Can't read the end time "${spec.latest}".`);
  if (spec.lateRecountMinutes !== void 0 && !(spec.lateRecountMinutes >= 0 && spec.lateRecountMinutes <= LATE_RECOUNT_MAX_MINUTES)) {
    errors.push(`lateRecountMinutes must be between 0 and ${LATE_RECOUNT_MAX_MINUTES} (7 days).`);
  }
  if (spec.lakeArrivalWaitSeconds !== void 0 && !(spec.lakeArrivalWaitSeconds >= LAKE_ARRIVAL_MIN_SECONDS && spec.lakeArrivalWaitSeconds <= LAKE_ARRIVAL_MAX_SECONDS)) {
    errors.push(`lakeArrivalWaitSeconds must be between ${LAKE_ARRIVAL_MIN_SECONDS} and ${LAKE_ARRIVAL_MAX_SECONDS}: Stream writes a staged file to Lake only when it closes, ${LAKE_ARRIVAL_MIN_SECONDS} seconds after it opened by default.`);
  }
  const delivery = spec.delivery ?? "search";
  if (!SPEC_DELIVERIES.includes(delivery))
    errors.push(`Delivery must be one of ${SPEC_DELIVERIES.join(", ")}.`);
  const size2 = spec.chunk ? parseChunk(spec.chunk) : opts2.size;
  if (spec.chunk && !size2)
    errors.push(`Can't read the chunk size "${spec.chunk}". Use 15m, 1h, 1d or 1w.`);
  if (!size2)
    errors.push("Give a chunk size such as 1h, or plan the run first to get a recommendation.");
  if (spec.newEngineSize && !ENGINE_SIZES.includes(spec.newEngineSize))
    errors.push(`Engine size must be one of ${ENGINE_SIZES.join(", ")}.`);
  if (errors.length)
    return { errors };
  const sends = delivery === "direct" || delivery === "lake";
  const collecting = delivery === "collect";
  const group = spec.sendUrl ? CUSTOM_URL_GROUP : spec.sendGroup ?? settings.sendGroup;
  const exportKind = delivery === "export-lake" ? "lake" : delivery === "export-search" ? "search" : void 0;
  const tee = spec.tee ?? true;
  const lakeVersion = spec.lakeVersion ?? "v2";
  const retention = spec.retentionDays ?? 30;
  const suffix = spec.datasetSuffix ?? true;
  const alertEvs = spec.alertEvents?.length ? ["failure", "progress", "cache_ready", "success"].filter((e) => spec.alertEvents.includes(e) && (e !== "cache_ready" || delivery === "lake")) : spec.alert === "always" ? ["failure", "success"] : spec.alert === "failure" ? ["failure"] : [];
  const cadence = alertEvs.includes("progress") ? progressCadence(spec) : void 0;
  const alert = alertEvs.length ? {
    events: alertEvs,
    ...cadence ? { progressEveryJobs: cadence.jobs, progressEveryMinutes: cadence.minutes } : {},
    ...spec.alertLimitCount !== void 0 || spec.alertLimitMinutes !== void 0 || spec.alertLimitFinishCounts ? (() => {
      const l = alertLimit({ limit: { count: spec.alertLimitCount ?? ALERT_LIMIT_DEFAULT.count, minutes: spec.alertLimitMinutes ?? ALERT_LIMIT_DEFAULT.minutes } });
      return { limit: { count: l.count, minutes: l.minutes, ...spec.alertLimitFinishCounts ? { finishCounts: true } : {} } };
    })() : {},
    ...spec.alertTargets?.length ? { notify: spec.alertTargets.filter((t) => t?.id).map((t) => ({ id: String(t.id), ...t.type ? { type: String(t.type) } : {}, ...t.to ? { to: String(t.to) } : {} })) } : {},
    ...spec.alertUrl ? { send: { group: CUSTOM_URL_GROUP, url: spec.alertUrl.trim() } } : spec.alertGroup ? { send: { group: spec.alertGroup } } : {}
  } : void 0;
  const config = {
    name: spec.name?.trim() || `Run ${new Date(opts2.nowSec * 1e3).toISOString().slice(0, 16).replace("T", " ")} UTC`,
    query: collecting ? "" : spec.splunk ? splunkRunQuery(spec.splunk) : spec.query ?? "",
    ...collecting ? { collect: spec.collect } : {},
    ...spec.splunk ? { splunk: spec.splunk } : {},
    ...spec.vendor ? { vendor: spec.vendor } : {},
    earliest,
    latest,
    ...spec.dataFirst !== void 0 && spec.dataFirst > earliest ? { dataFirst: spec.dataFirst } : {},
    chunkSeconds: size2.seconds,
    chunkLabel: chunkLabel(size2.amount, size2.unit),
    order: spec.order ?? "newest",
    concurrency: spec.concurrency ?? settings.defaultConcurrency,
    delivery: collecting ? "collect" : sends ? delivery : exportKind ? "export" : "search",
    send: sends && !(delivery === "lake" && spec.destinations?.length) ? { group, url: group === CUSTOM_URL_GROUP ? spec.sendUrl?.trim() : void 0, tee, routing: delivery === "direct" ? routingFromSpec(spec) : void 0 } : void 0,
    export: exportKind ? {
      kind: exportKind,
      datasetId: (spec.dataset ?? "").trim(),
      lakeId: exportKind === "lake" ? settings.lakeId : void 0,
      create: spec.createDataset ? exportKind === "lake" ? { retentionDays: retention, searchVersion: lakeVersion, suffix: suffix || void 0, format: spec.lakeFormat ?? "json" } : { retentionDays: retention, engineId: (spec.engine ?? "").trim(), newEngine: spec.newEngineSize ? { tierSize: spec.newEngineSize } : void 0, suffix: suffix || void 0 } : void 0,
      tag: true,
      tee,
      ...spec.keyField?.trim() ? { keyField: spec.keyField.trim() } : {}
    } : void 0,
    lake: delivery === "lake" ? {
      lakeId: settings.lakeId,
      datasetId: cacheDatasetId(opts2.runId),
      retentionDays: settings.cacheRetentionDays,
      exportClause: settings.exportClause,
      tee,
      searchVersion: lakeVersion,
      deleteAfterSend: spec.deleteCacheAfterSend ?? true,
      autoSend: spec.autoSend ?? false,
      ...spec.destinations?.length ? { destinations: destinationsFromSpec(spec.destinations, settings.lakeId) } : {}
    } : void 0,
    rowLimit: spec.rowLimit ?? spec.maxResults ?? settings.defaultRowLimit,
    autoSplit: delivery === "search",
    minChunkSeconds: 60,
    retries: spec.retries ?? settings.retries,
    jobTimeoutMinutes: spec.timeoutMinutes ?? settings.jobTimeoutMinutes,
    timeZone: spec.timeZone ?? settings.defaultTimeZone,
    extraFields: collecting ? [] : (spec.extraFields ?? []).filter((f) => f?.name?.trim()),
    tags: !collecting && spec.tags?.length ? { field: DEFAULT_TAG_FIELD, templates: spec.tags, values: [] } : void 0,
    eventTime: !collecting && spec.eventTimeField?.trim() ? { field: spec.eventTimeField.trim(), unit: spec.eventTimeUnit ?? "auto", ...spec.eventTimeZoneMinutes ? { zoneMinutes: Math.round(spec.eventTimeZoneMinutes) } : {}, ...spec.eventTimeKeepSource ? { keepSource: true } : {} } : void 0,
    maxResults: spec.maxResults,
    ...spec.sourceLimit && spec.sourceLimit > 0 && spec.splunk?.mode !== "paged" ? { sourceLimit: Math.round(spec.sourceLimit) } : {},
    targetEvents: spec.chunk ? void 0 : spec.targetEvents,
    adaptive: spec.adaptive ?? true,
    stallMinutes: collecting ? void 0 : (spec.stallMinutes ?? DEFAULT_STALL_MINUTES) || void 0,
    // 1.3.152: as New run: the default follows Settings' Auto/Manual, and `control` is always set.
    tuneConcurrency: (spec.tuneConcurrency ?? settings.runControl !== "manual") || void 0,
    control: spec.tuneConcurrency ?? settings.runControl !== "manual" ? "auto" : "manual",
    streamPressure: spec.streamPressure === false ? false : void 0,
    launchGapSeconds: (spec.launchGapSeconds ?? DEFAULT_LAUNCH_GAP_SECONDS) || void 0,
    ...spec.waitForEach ?? (!!exportKind && settings.exportWaitForEach !== false) ? { waitForEach: true, pauseSeconds: Math.max(0, Math.min(3600, Math.round(spec.pauseSeconds ?? settings.exportPauseSeconds ?? DEFAULT_SETTINGS.exportPauseSeconds))) } : exportKind ? { waitForEach: false } : {},
    alert,
    stageMessages: spec.stageMessages ?? true,
    verifyCounts: !collecting && spec.verifyCounts || void 0,
    lateRecountMinutes: spec.lateRecountMinutes || void 0,
    cleanupApproval: spec.approveCleanup ? "approved" : "ask"
  };
  if (stagedLakeOutputs(config).length) {
    if (spec.checkLakeArrival === false)
      config.lakeArrivalCheck = false;
    else if (spec.lakeArrivalWaitSeconds !== void 0 && spec.lakeArrivalWaitSeconds !== LAKE_ARRIVAL_MIN_SECONDS)
      config.lakeArrivalWaitSeconds = Math.round(spec.lakeArrivalWaitSeconds);
  }
  return { config, errors: [] };
}

// shared/app/commands.ts
async function saveNewRun(d, config, engine, id = newRunId(), extras = {}) {
  const now = d.now?.() ?? Date.now();
  const { start, partsMode: _m, staggerMinutes: _s, ...keep } = extras;
  const run = applyStart({ ...createRun(config, engine, id, now, d.user), ...keep }, start, now);
  if (extras.approval)
    run.log.push({ at: now, level: "info", message: `Approved${extras.approval.by ? ` by ${extras.approval.by}` : ""}: ${extras.approval.reasons.join(" ")}` });
  await d.store.saveRun(run);
  d.wake?.(engine);
  return run;
}

// shared/sources/objects.ts
function objectsQuery(datasetIds) {
  return `.show objects(${datasetIds.map(kqlString).join(", ")}) | summarize objects=countif(success != false), bytes=sum(size), largest=max(size), failed=countif(success == false), first=min(lastModified), last=max(lastModified) by dataset, datasetType`;
}
var num3 = (v) => {
  const n4 = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n4) ? n4 : 0;
};
function parseObjects(rows, asked) {
  const datasets = [];
  const unsupported = /* @__PURE__ */ new Set();
  for (const r of rows) {
    const id = String(r.dataset ?? "");
    if (!id)
      continue;
    if (num3(r.objects) === 0 && num3(r.failed) > 0) {
      unsupported.add(id);
      continue;
    }
    const sec = (v) => {
      const t = num3(v);
      return t > 1e11 ? t / 1e3 : t;
    };
    datasets.push({
      id,
      type: r.datasetType ? String(r.datasetType) : void 0,
      objects: num3(r.objects),
      bytes: num3(r.bytes),
      largest: num3(r.largest),
      ...num3(r.objects) && num3(r.first) ? { first: sec(r.first), last: sec(r.last) } : {}
    });
  }
  for (const id of asked)
    if (!datasets.some((d) => d.id === id) && !unsupported.has(id))
      datasets.push({ id, objects: 0, bytes: 0, largest: 0 });
  return {
    datasets,
    unsupported: [...unsupported],
    objects: datasets.reduce((a, d) => a + d.objects, 0),
    bytes: datasets.reduce((a, d) => a + d.bytes, 0),
    largest: Math.max(0, ...datasets.map((d) => d.largest))
  };
}

// shared/bench/benchEdits.ts
var CHECK_TIMEOUT_MS = 15 * 6e4;
var LOG_MAX = 200;
function benchLog(b, at2, level, message) {
  b.log.push({ at: at2, level, message });
  if (b.log.length > LOG_MAX)
    b.log.splice(0, b.log.length - LOG_MAX);
}
var log2 = benchLog;
function applyCommand2(b, cmd, now) {
  if (cmd.kind === "stop") {
    if (!benchActive(b))
      return;
    b.stoppedFrom = b.phase;
    b.phase = "stopped";
    b.finishedAt = now;
    log2(b, now, "warn", `Stopped${cmd.by ? ` by ${cmd.by}` : ""}. Copies and the searches already timed are kept.`);
  } else if (cmd.kind === "searchAnyway") {
    if (!b.hold)
      return;
    b.searchAnyway = true;
    log2(b, now, "warn", `Search anyway${cmd.by ? ` (${cmd.by})` : ""}: ${b.hold}`);
    b.hold = void 0;
  } else if (cmd.kind === "rerun") {
    rerun(b, now, cmd.repeats, cmd.by);
  } else if (cmd.kind === "runMissing") {
    runMissing(b, now, cmd.by, cmd.test && cmd.target ? { test: cmd.test, target: cmd.target } : void 0);
  } else if (cmd.kind === "retryFailed") {
    retryFailed(b, now, cmd.by);
  } else if (cmd.kind === "timeout") {
    setTimeoutMinutes(b, now, cmd.minutes, cmd.by);
  } else if (cmd.kind === "rename") {
    renameBench(b, now, cmd, cmd.by);
  } else if (cmd.kind === "resume") {
    resumeBench(b, now, cmd.by);
  } else if (cmd.kind === "addTests") {
    addTests(b, now, cmd.tests, cmd.searches ?? [], cmd.by);
  } else if (cmd.kind === "note") {
    setNote(b, now, cmd.text, cmd.by, { ...cmd.from ? { from: cmd.from } : {}, ...cmd.basis ? { basis: cmd.basis } : {} });
  } else if (cmd.kind === "testNote") {
    setTestNote(b, now, cmd.test, cmd.text, cmd.by);
  } else if (cmd.kind === "removeCanceledJobs") {
    removeCanceledJobs(b, now, cmd.by);
  } else if (cmd.kind === "removeCanceled") {
    removeCanceled(b, now, cmd.by);
  }
}
function setNote(b, now, text2, by, how = {}) {
  const t = text2.trim().slice(0, MAX_BENCH_NOTE);
  if ((b.note?.text ?? "") === t && (b.note?.basis ?? "") === (how.basis ?? b.note?.basis ?? ""))
    return false;
  if (!t)
    delete b.note;
  else
    b.note = { text: t, at: now, ...by ? { by } : {}, ...how.from ? { from: how.from } : {}, ...how.basis ? { basis: how.basis } : {} };
  log2(b, now, "info", `${t ? `Executive summary ${how.from === "ai" ? "drafted by Ask Chunker and saved" : how.from === "numbers" ? "drafted from the numbers and saved" : "written"}` : "Executive summary removed"}${by ? ` by ${by}` : ""}.`);
  b.updatedAt = now;
  return true;
}
function setTestNote(b, now, test, text2, by) {
  const t = text2.trim().slice(0, MAX_TEST_NOTE);
  if ((b.testNotes?.[test]?.text ?? "") === t)
    return false;
  const notes = { ...b.testNotes };
  if (!t)
    delete notes[test];
  else
    notes[test] = { text: t, at: now, ...by ? { by } : {} };
  if (Object.keys(notes).length)
    b.testNotes = notes;
  else
    delete b.testNotes;
  log2(b, now, "info", `${t ? "Comment written" : "Comment removed"} on ${testOf(test, b.spec).title}${by ? ` by ${by}` : ""}.`);
  b.updatedAt = now;
  return true;
}
var checkTimeoutMs = (b) => Math.max(CHECK_TIMEOUT_MS, b.spec.timeoutMinutes * 6e4);
function setTimeoutMinutes(b, now, minutes, by) {
  const m = Math.round(minutes);
  if (!(m >= 1 && m <= MAX_TIMEOUT_MINUTES) || b.phase === "done" || b.phase === "stopped")
    return false;
  const was = b.spec.timeoutMinutes;
  const recount = b.phase === "verify" && !!b.hold && b.checks.some((c) => c.error === COUNT_UNFINISHED);
  if (m === was && !recount)
    return false;
  b.spec.timeoutMinutes = m;
  if (recount) {
    b.hold = void 0;
    b.checks = [];
    b.verifyStartedAt = now;
    b.nextAt = void 0;
  }
  log2(b, now, "info", `Timeout per search and count: ${was} \u2192 ${m} minutes${by ? ` (${by})` : ""}.${recount ? " Counting again." : ""}`);
  return true;
}
function resumeBench(b, now, by) {
  if (b.phase !== "stopped")
    return false;
  const from = b.stoppedFrom ?? (b.execs.length ? "search" : b.checks.length ? "verify" : b.copies.length ? "wait" : "verify");
  if (from === "search" || from === "done") {
    const n4 = runMissing(b, now, by);
    if (n4)
      return true;
    b.phase = "done";
    b.stoppedFrom = void 0;
    log2(b, now, "info", "Nothing left to run: every search has a time.");
    return true;
  }
  b.phase = from;
  b.finishedAt = void 0;
  b.nextAt = void 0;
  b.hold = void 0;
  b.stoppedFrom = void 0;
  if (from === "verify") {
    b.checks = [];
    b.verifyStartedAt = now;
  }
  log2(b, now, "info", `Resumed${by ? ` by ${by}` : ""}: ${from === "verify" ? "counting each dataset again" : "the copies go on"}.`);
  return true;
}
var canAddSearches = (b) => b.phase === "search" || (b.phase === "done" || b.phase === "stopped") && b.execs.length > 0;
function reopen(b) {
  if (b.phase === "search")
    return;
  b.phase = "search";
  b.finishedAt = void 0;
  b.nextAt = void 0;
}
function runMissing(b, now, by, only) {
  if (!canAddSearches(b))
    return 0;
  const add = missingExecs(b).filter((e) => !only || e.test === only.test && e.target === only.target);
  if (!only) {
    for (const e of b.execs)
      if (e.status === "running" && b.phase === "stopped") {
        e.status = "pending";
        delete e.jobId;
        delete e.submittedAt;
      }
  }
  const waiting = only ? 0 : b.execs.filter((e) => e.status === "pending").length;
  if (!add.length && !waiting)
    return 0;
  b.execs.push(...add);
  reopen(b);
  log2(b, now, "info", `Running what wasn't run${by ? ` (${by})` : ""}: ${add.length} ${add.length === 1 ? "search" : "searches"} for empty cells${waiting ? `, and ${waiting} still waiting` : ""}.`);
  return add.length + waiting;
}
function removeCanceled(b, now, by) {
  const before = b.execs.length;
  const gone = new Set(b.execs.filter((e) => isCanceled(e, b) && e.jobId).map((e) => e.jobId));
  b.execs = b.execs.filter((e) => !isCanceled(e, b));
  if (gone.size && b.jobs)
    b.jobs = b.jobs.filter((j) => !gone.has(j.jobId));
  const n4 = before - b.execs.length;
  if (!n4)
    return 0;
  log2(b, now, "info", `Removed ${n4} canceled ${n4 === 1 ? "search" : "searches"} from the results${by ? ` (${by})` : ""}.`);
  b.updatedAt = now;
  return n4;
}
function removeCanceledJobs(b, now, by) {
  const gone = new Set(canceledJobIds(b));
  if (!gone.size)
    return 0;
  b.jobs = (b.jobs ? [...b.jobs] : benchJobs(b).sort((x, y) => x.at - y.at)).filter((j) => !gone.has(j.jobId));
  log2(b, now, "info", `Removed ${gone.size} canceled ${gone.size === 1 ? "job" : "jobs"} from Search jobs${by ? ` (${by})` : ""}.`);
  b.updatedAt = now;
  return gone.size;
}
function retryFailed(b, now, by) {
  if (!canAddSearches(b))
    return 0;
  const failed = b.execs.filter((e) => e.status === "failed" || e.status === "timeout");
  if (!failed.length)
    return 0;
  for (const e of failed) {
    const keep = { test: e.test, target: e.target, round: e.round, earliest: e.earliest, latest: e.latest, status: "pending" };
    for (const k of Object.keys(e))
      delete e[k];
    Object.assign(e, keep);
  }
  reopen(b);
  log2(b, now, "info", `Running the ${failed.length} failed or timed-out ${failed.length === 1 ? "search" : "searches"} again${by ? ` (${by})` : ""}.`);
  return failed.length;
}
var MAX_BENCH_NAME = 120;
var MAX_LABEL = 80;
function renameBench(b, now, change, by) {
  let changed = false;
  const name = change.name?.trim().slice(0, MAX_BENCH_NAME);
  if (name && name !== b.name) {
    log2(b, now, "info", `Renamed${by ? ` by ${by}` : ""}: ${b.name} \u2192 ${name}.`);
    b.name = name;
    b.spec.name = name;
    changed = true;
  }
  if (change.labels) {
    const keys = new Set(builtTargets(b).map((t) => t.key));
    const next = { ...b.spec.labels };
    for (const [k, v] of Object.entries(change.labels)) {
      if (!keys.has(k))
        continue;
      const clean = v.trim().slice(0, MAX_LABEL);
      if (clean)
        next[k] = clean;
      else
        delete next[k];
    }
    if (JSON.stringify(next) !== JSON.stringify(b.spec.labels ?? {})) {
      if (Object.keys(next).length)
        b.spec.labels = next;
      else
        delete b.spec.labels;
      log2(b, now, "info", `Datasets renamed${by ? ` by ${by}` : ""}.`);
      changed = true;
    }
  }
  if (changed)
    b.updatedAt = now;
  return changed;
}
function addTests(b, now, tests, searches, by) {
  const have = new Set(b.spec.tests);
  const lib = searches.filter((l) => !have.has(libTestId(l.id)));
  const ids = [.../* @__PURE__ */ new Set([...tests.filter((t) => !isLibTest(t)), ...lib.map((l) => libTestId(l.id))])].filter((t) => !have.has(t) && (isLibTest(t) || BENCH_TESTS.some((x) => x.id === t)));
  if (!ids.length)
    return 0;
  b.spec.tests = [...b.spec.tests, ...ids];
  if (lib.length)
    b.spec.searches = [...(b.spec.searches ?? []).filter((x) => !lib.some((l) => l.id === x.id)), ...lib.map((l) => structuredClone(l))];
  if (b.spec.windows) {
    const records = recordTotal(b.checks.find((c) => c.key === "source"), b.spec.source.array);
    b.spec.windows = { ...autoWindows({ ...b.spec, tests: ids }, records), ...b.spec.windows };
  }
  log2(b, now, "info", `Searches added${by ? ` by ${by}` : ""}: ${ids.map((t) => testOf(t, b.spec).title).join(", ")}.`);
  b.updatedAt = now;
  return canAddSearches(b) ? runMissing(b, now, by) : 0;
}
function rerun(b, now, repeats, by) {
  if (b.phase !== "done" && b.phase !== "stopped")
    return;
  const from = b.execs.reduce((m, e) => Math.max(m, e.round + 1), 0);
  const spec = { ...b.spec, repeats: Math.max(1, Math.min(10, repeats ?? 1)) };
  b.execs.push(...schedule({ ...b, spec }, from));
  b.phase = "search";
  b.finishedAt = void 0;
  b.nextAt = void 0;
  log2(b, now, "info", `Running the searches again${by ? ` (${by})` : ""}: ${spec.repeats} more ${spec.repeats === 1 ? "round" : "rounds"}.`);
}

// shared/engine/benchmark.ts
var VERIFY_SETTLE_MS = 10 * 6e4;
var VERIFY_RETRY_MS = 6e4;
var SPINUP_MS = 1e4;
var MAX_RESTARTS = 2;
var OBJECTS_KEY = "__objects";
var spend = (d, n4) => d.canSpend?.(n4) ?? true;
async function copyConfig(b, c, store) {
  const s = b.spec;
  const settings = await store.settings();
  const spec = {
    name: `Benchmark ${b.name}: ${copyLabel(c, !!s.source.array)}`,
    query: copyQuery(s.source, c.shape),
    earliest: s.earliest,
    latest: s.latest,
    delivery: c.dest === "lake" ? "export-lake" : "export-search",
    dataset: c.datasetId,
    createDataset: true,
    retentionDays: s.retentionDays,
    datasetSuffix: false,
    chunk: copyChunk(s.latest - s.earliest),
    concurrency: s.copyConcurrency ?? 2,
    tee: false,
    waitForEach: false,
    ...s.timeZone ? { timeZone: s.timeZone } : {},
    ...c.dest === "lake" ? { lakeFormat: s.lake?.format ?? "json", lakeVersion: s.lake?.searchVersion ?? "v2" } : { engine: s.lakehouse?.engineId }
  };
  const r = configFromSpec(spec, settings, { runId: c.runId, nowSec: Math.floor(Date.now() / 1e3) });
  if (!r.config)
    throw new Error(r.errors.join(" "));
  const config = { ...r.config, benchId: b.id };
  if (config.export && c.dest === "lake" && s.lake?.lakeId)
    config.export = { ...config.export, lakeId: s.lake.lakeId };
  return config;
}
async function stepBenchmark(input, d) {
  const b = structuredClone(input);
  const now = d.now();
  let changed = false;
  if (b.nextAt && now < b.nextAt)
    return { b, changed };
  if (b.nextAt) {
    b.nextAt = void 0;
    changed = true;
  }
  try {
    switch (b.phase) {
      case "copy":
        changed = await startCopies(b, d, now) || changed;
        break;
      case "wait":
        changed = await waitCopies(b, d, now) || changed;
        break;
      case "verify":
        changed = await verify(b, d, now) || changed;
        break;
      case "search":
        changed = await search2(b, d, now) || changed;
        break;
      default:
        break;
    }
  } catch (e) {
    benchLog(b, now, "error", `Pass failed, trying again in a minute: ${errMsg(e)}`);
    b.nextAt = now + 6e4;
    changed = true;
  }
  if (changed)
    b.updatedAt = now;
  return { b, changed };
}
async function startCopies(b, d, now) {
  for (const c of b.copies) {
    if (c.status === "completed" || c.skipped)
      continue;
    if (!spend(d, 6))
      return true;
    const existing = await d.store.getRun(c.runId);
    if (!existing) {
      const config = await copyConfig(b, c, d.store);
      await saveNewRun({ api: d.api, store: d.store, now: d.now, user: b.createdBy }, config, "backend", c.runId);
      benchLog(b, now, "info", `Started the copy into ${c.datasetId} (run ${c.runId}).`);
    }
    c.status = "running";
  }
  b.phase = "wait";
  return true;
}
var FINISHED5 = /* @__PURE__ */ new Set(["completed", "completed_with_errors", "failed", "canceled"]);
async function waitCopies(b, d, now) {
  let changed = false;
  const failed = [];
  for (const c of b.copies) {
    if (c.status === "completed" || c.skipped)
      continue;
    if (!spend(d, 2))
      return changed;
    const run = await d.store.getRun(c.runId);
    if (!run) {
      failed.push(`the copy run ${c.runId} is gone`);
      continue;
    }
    if (!FINISHED5.has(run.status)) {
      if (c.status !== "running") {
        c.status = "running";
        changed = true;
      }
      continue;
    }
    if (run.status === "completed") {
      const sum = summarize(run);
      c.status = "completed";
      c.events = sum.events;
      if (run.startedAt && run.finishedAt)
        c.copyMs = run.finishedAt - run.startedAt;
      benchLog(b, now, "info", `Copy into ${c.datasetId} finished: ${sum.events?.toLocaleString("en-US") ?? "an unknown number of"} events.`);
      changed = true;
    } else {
      if (c.status !== "failed") {
        c.status = "failed";
        changed = true;
      }
      failed.push(`${copyLabel(c, !!b.spec.source.array)} ${run.status === "canceled" ? "was stopped" : "did not finish in full"} (run ${c.runId})`);
    }
  }
  if (failed.length && !b.searchAnyway) {
    const hold2 = `Waiting: ${failed.join("; ")}. Open the copy run and re-run what failed, or choose Search anyway to leave it out.`;
    if (b.hold !== hold2) {
      b.hold = hold2;
      benchLog(b, now, "warn", hold2);
      changed = true;
    }
    return changed;
  }
  if (failed.length && b.searchAnyway) {
    for (const c of b.copies)
      if (c.status !== "completed" && !c.skipped) {
        c.skipped = true;
        benchLog(b, now, "warn", `Left out ${c.datasetId}: its copy didn't finish.`);
      }
  }
  if (b.copies.every((c) => c.status === "completed" || c.skipped)) {
    b.hold = void 0;
    b.phase = "verify";
    b.verifyStartedAt = now;
    if (!b.adding?.length)
      b.checks = [];
    benchLog(b, now, "info", b.copies.length ? "Every copy finished. Checking that each holds what the source holds." : "No copies to make. Counting the events in each dataset's window.");
    changed = true;
  }
  return changed;
}
async function startJob(b, d, now, j) {
  const jobId = await d.api.createJob(j.query, j.earliest, j.latest);
  recordJob(b, { jobId, at: now, ...j });
  return jobId;
}
async function verify(b, d, now) {
  const targets = benchTargets(b);
  const s = b.spec;
  const uncounted = b.checks.length ? targets.filter((t) => !t.variantOf && !b.checks.some((c) => c.key === t.key)) : [];
  if (uncounted.length) {
    if (!spend(d, uncounted.length))
      return false;
    for (const t of uncounted) {
      const w = targetWindow(s, t);
      b.checks.push({ key: t.key, jobId: await startJob(b, d, now, { kind: "count", target: t.key, query: checkQuery2(t, s.source.array, { records: countsRecords(b, t.key) }), ...w }), startedAt: now });
    }
    return true;
  }
  if (!b.checks.length) {
    if (!spend(d, targets.length + 2))
      return false;
    const checks = [];
    for (const t of targets.filter((x) => !x.variantOf)) {
      const w = targetWindow(s, t);
      const jobId = await startJob(b, d, now, { kind: "count", target: t.key, query: checkQuery2(t, s.source.array, { records: countsRecords(b, t.key) }), ...w });
      checks.push({ key: t.key, jobId, startedAt: now });
    }
    const listable = [s.source.datasetId, ...b.copies.filter((c) => c.dest === "lake" && !c.skipped).map((c) => c.datasetId)];
    const objects = await startJob(b, d, now, { kind: "objects", query: objectsQuery(listable), earliest: s.earliest, latest: s.latest }).catch(quiet("engine/benchmark"));
    if (objects)
      checks.push({ key: OBJECTS_KEY, jobId: objects, startedAt: now });
    b.checks = checks;
    return true;
  }
  const pending = b.checks.filter((c) => c.jobId && c.events === void 0 && !c.error);
  if (pending.length) {
    if (!spend(d, 1 + pending.length))
      return false;
    const states = await d.api.jobStates(pending.map((c) => c.jobId));
    let changed = false;
    for (const c of pending) {
      const st = states.get(c.jobId)?.status ?? await d.api.jobStatus(c.jobId).catch(quiet("engine/benchmark", "unknown"));
      if (!isTerminalJobStatus(st)) {
        const late = c.startedAt !== void 0 ? now - c.startedAt > checkTimeoutMs(b) : now - (b.verifyStartedAt ?? now) > checkTimeoutMs(b) + VERIFY_SETTLE_MS;
        if (late) {
          c.error = COUNT_UNFINISHED;
          changed = true;
          await d.api.cancelJob(c.jobId).catch(quiet("engine/benchmark", false));
        }
        continue;
      }
      changed = true;
      if (st !== "completed") {
        c.error = await d.api.jobFailureReason(c.jobId).catch(quiet("engine/benchmark")) ?? `The count search ${st}.`;
        continue;
      }
      const { rows } = await d.api.results(c.jobId, c.key === OBJECTS_KEY ? 100 : 5);
      if (c.key === OBJECTS_KEY) {
        const o = parseObjects(rows, []);
        b.env.sourceBytes = o.datasets.find((x) => x.id === s.source.datasetId)?.bytes;
        for (const cp of b.copies) {
          const x = o.datasets.find((y) => y.id === cp.datasetId);
          if (x?.bytes)
            cp.bytes = x.bytes;
        }
        c.events = 0;
      } else
        Object.assign(c, readCheck(c.key, rows), { jobId: c.jobId });
    }
    return changed;
  }
  const graded = gradeChecks(b, b.checks.filter((c) => c.key !== OBJECTS_KEY));
  b.checks = [...graded.checks, ...b.checks.filter((c) => c.key === OBJECTS_KEY)];
  if (!graded.ok && !b.searchAnyway) {
    const settling = graded.problems.length > (graded.empty?.length ?? 0);
    if (settling && b.copies.length && !b.checks.some((c) => c.error === COUNT_UNFINISHED) && now - (b.verifyStartedAt ?? now) < VERIFY_SETTLE_MS) {
      benchLog(b, now, "info", `Counts don't match yet (${graded.problems.join(" ")}). Counting again in a minute: a copy can take a few minutes to settle.`);
      b.checks = [];
      b.nextAt = now + VERIFY_RETRY_MS;
      return true;
    }
    const ranOut = b.checks.some((c) => c.error === COUNT_UNFINISHED);
    const hold2 = ranOut ? `A count ran out of time (${Math.round(checkTimeoutMs(b) / 6e4)} minutes): ${graded.problems.join(" ")} Count again with a longer timeout, or choose Search anyway.` : settling && b.copies.length ? `The copies don't hold what the source holds: ${graded.problems.join(" ")} Check the copy runs, or choose Search anyway.` : (graded.empty?.length ?? 0) >= graded.problems.length ? `Not every dataset has data to search: ${graded.problems.join(" ")} Pick another window or dataset, or choose Search anyway.` : `Not every dataset could be counted: ${graded.problems.join(" ")} Choose Search anyway, or Stop and try another window.`;
    if (b.hold !== hold2) {
      b.hold = hold2;
      benchLog(b, now, "warn", hold2);
      return true;
    }
    return false;
  }
  if (!graded.ok)
    benchLog(b, now, "warn", `Searching anyway: ${graded.problems.join(" ")}`);
  else
    benchLog(b, now, "info", b.copies.length ? "Every copy holds what the source holds. Starting the searches." : "Counted. Starting the searches, one at a time.");
  await readEnv(b, d);
  b.hold = void 0;
  b.phase = "search";
  if (!b.execs.length)
    b.execs = schedule(b);
  else if (b.adding?.length) {
    const keys = new Set(b.adding);
    b.execs.push(...missingExecs(b).filter((e) => keys.has(e.target)));
  }
  delete b.adding;
  return true;
}
async function readEnv(b, d) {
  const s = b.spec;
  if (s.dests.includes("lakehouse") && s.lakehouse?.engineId && spend(d, 1)) {
    const e = await d.api.getEngine(s.lakehouse.engineId).catch(quiet("engine/benchmark"));
    b.env.engine = { id: s.lakehouse.engineId, ...e?.tierSize ? { size: e.tierSize } : {} };
  }
  if (s.dests.includes("lake"))
    b.env.lake = { format: s.lake?.format ?? "json", searchVersion: s.lake?.searchVersion ?? "v2" };
}
async function search2(b, d, now) {
  const cur = b.execs.find((e) => e.status === "running");
  const timeoutMs = b.spec.timeoutMinutes * 6e4;
  if (cur?.jobId) {
    if (!spend(d, 4))
      return false;
    const st = (await d.api.jobStates([cur.jobId])).get(cur.jobId);
    const status = st?.status ?? await d.api.jobStatus(cur.jobId).catch(quiet("engine/benchmark", "unknown"));
    if (!isTerminalJobStatus(status)) {
      if (st?.provisioning) {
        if (!cur.spinning) {
          cur.spinning = true;
          benchLog(b, now, "info", `${cur.test} on ${cur.target}: compute is spinning up. The search is started again once it has, so spin-up isn't timed.`);
          return true;
        }
        if (now - (cur.submittedAt ?? now) <= timeoutMs + PROVISIONING_GRACE_MS)
          return false;
      } else if (cur.spinning && (cur.restarts ?? 0) < MAX_RESTARTS) {
        await d.api.cancelJob(cur.jobId).catch(quiet("engine/benchmark", false));
        restart(b, cur, now, "compute spun up");
        return true;
      }
      if (now - (cur.submittedAt ?? now) <= timeoutMs)
        return false;
      await d.api.cancelJob(cur.jobId).catch(quiet("engine/benchmark", false));
      cur.status = "timeout";
      cur.canceled = true;
      cur.error = `Did not finish in ${b.spec.timeoutMinutes} minutes (canceled).`;
      benchLog(b, now, "warn", `${cur.test} on ${cur.target}: timed out.`);
      return true;
    }
    const job = await d.api.getJob(cur.jobId).catch(quiet("engine/benchmark"));
    if (job?.created)
      cur.createdAt = job.created;
    if (job?.started)
      cur.startedAt = job.started;
    if (job?.completed)
      cur.completedAt = job.completed;
    if (cur.startedAt && cur.completedAt)
      cur.runMs = Math.max(0, cur.completedAt - cur.startedAt);
    else if (st?.ranMs !== void 0)
      cur.runMs = st.ranMs;
    if (cur.createdAt && cur.completedAt)
      cur.totalMs = Math.max(0, cur.completedAt - cur.createdAt);
    if (cur.createdAt && cur.startedAt)
      cur.waitMs = Math.max(0, cur.startedAt - cur.createdAt);
    if ((cur.spinning || (cur.waitMs ?? 0) > SPINUP_MS) && (cur.restarts ?? 0) < MAX_RESTARTS && (status === "completed" || cur.spinning)) {
      restart(b, cur, now, cur.spinning ? "compute spun up" : `it waited ${Math.round((cur.waitMs ?? 0) / 1e3)} s to start`);
      return true;
    }
    if (status !== "completed") {
      cur.status = "failed";
      if (status === "canceled")
        cur.canceled = true;
      cur.error = await d.api.jobFailureReason(cur.jobId).catch(quiet("engine/benchmark")) ?? `The search ${status}.`;
      cur.runMs = void 0;
      benchLog(b, now, "warn", `${cur.test} on ${cur.target}: ${cur.error}`);
      return true;
    }
    const stats = await d.api.readStats(cur.jobId).catch(() => ({}));
    if (stats.bytes !== void 0)
      cur.bytes = stats.bytes;
    if (stats.events !== void 0)
      cur.events = stats.events;
    const res = await d.api.results(cur.jobId, 20).catch(() => ({ rows: [], total: void 0 }));
    cur.results = res.total ?? res.rows.length;
    cur.answer = answerOf(cur.test, res.rows, b.spec);
    cur.status = "done";
    if (cur.runMs === void 0)
      cur.runMs = cur.totalMs ?? Math.max(0, now - (cur.submittedAt ?? now));
    return true;
  }
  const next = b.execs.find((e) => e.status === "pending");
  if (!next) {
    b.phase = "done";
    b.finishedAt = now;
    benchLog(b, now, "info", `Done: ${b.execs.filter((e) => e.status === "done").length} searches timed, ${b.execs.filter((e) => e.status !== "done").length} failed.`);
    return true;
  }
  if (!spend(d, 3))
    return false;
  let query;
  try {
    query = benchQuery(b, next.test, next.target);
  } catch (e) {
    next.status = "failed";
    next.error = errMsg(e);
    return true;
  }
  const others = await d.otherSearches?.().catch(quiet("engine/benchmark"));
  try {
    next.jobId = await startJob(b, d, now, { kind: "search", target: next.target, test: next.test, round: next.round, query, earliest: next.earliest, latest: next.latest });
    next.status = "running";
    next.submittedAt = now;
    if (others)
      next.others = others.outside;
  } catch (e) {
    next.status = "failed";
    next.error = `Cribl refused the search: ${errMsg(e)}`;
    benchLog(b, now, "warn", `${next.test} on ${next.target}: ${next.error}`);
  }
  return true;
}
function restart(b, e, now, why) {
  e.spinupMs = (e.spinupMs ?? 0) + Math.max(0, (e.startedAt ?? now) - (e.createdAt ?? e.submittedAt ?? now));
  e.restarts = (e.restarts ?? 0) + 1;
  benchLog(b, now, "info", `${e.test} on ${e.target}: stopped and started again (${why}); spin-up isn't counted.`);
  for (const k of ["jobId", "submittedAt", "createdAt", "startedAt", "completedAt", "totalMs", "waitMs", "runMs", "spinning"])
    delete e[k];
  e.status = "pending";
}
async function driveBenchmarks(d, opts2 = {}) {
  const ids = opts2.ids ?? await d.bench.activeIds();
  const errors = [];
  const active = [];
  let driven = 0;
  for (const id of ids) {
    if (!spend(d, 6)) {
      active.push(id);
      continue;
    }
    try {
      const cur = opts2.cache?.get(id) ?? await d.bench.get(id);
      if (!cur) {
        await d.bench.kv.delete(`${BENCH_ACTIVE}${id}`).catch(quiet("engine/benchmark"));
        continue;
      }
      const { keys, byKey } = await d.bench.peekCommands(id);
      let b = cur;
      let changed = false;
      const done = new Set(cur.appliedCommands ?? []);
      const fresh = [...byKey].filter(([k]) => !done.has(k));
      if (fresh.length) {
        b = structuredClone(cur);
        for (const [, c] of fresh)
          applyCommand2(b, c, d.now());
        b.appliedCommands = [...cur.appliedCommands ?? [], ...fresh.map(([k]) => k)].slice(-MAX_APPLIED_COMMANDS);
        b.updatedAt = d.now();
        changed = true;
      }
      if (benchActive(b)) {
        const r = await stepBenchmark(b, d);
        b = r.b;
        changed ||= r.changed;
      }
      if (changed)
        await d.bench.save(b);
      if (keys.length)
        await d.bench.ackCommands(keys);
      opts2.cache?.set(id, b);
      if (benchActive(b))
        active.push(id);
      driven++;
    } catch (e) {
      opts2.cache?.delete(id);
      active.push(id);
      errors.push(`${id}: ${errMsg(e)}`);
    }
  }
  return { driven, active, errors };
}

// shared/app/accessCheck.ts
var ACCESS_PROBES = [
  { id: "datasets", title: "Cribl Search datasets", path: "/m/default_search/search/datasets", stops: "Runs and benchmarks can't list or read datasets.", required: true },
  { id: "jobs", title: "Cribl Search jobs", path: "/m/default_search/search/jobs?output=short&sortExp=timeCreated&sortDir=desc&limit=1&offset=0", stops: "Runs and benchmarks can't start or follow searches.", required: true },
  { id: "lake", title: "Cribl Lake datasets", path: "/products/lake/lakes/default/datasets", stops: "Copies and caches in Cribl Lake won't work." },
  { id: "lakehouse", title: "Lakehouse engines", path: "/m/default_search/search/local_search/engines", stops: "Copies into Lakehouse datasets won't work." },
  { id: "stream", title: "Stream Worker Groups", path: "/products/stream/groups", stops: "Sends to Stream and Stream Replay won't work." },
  { id: "targets", title: "Notification targets", path: "/notification-targets", stops: "Alerts when a run finishes won't be sent." }
];
var ACCESS_AREAS = ACCESS_PROBES.map((p) => p.id);
function accessState(status) {
  if (status >= 200 && status < 300)
    return "ok";
  if (status === 401 || status === 403)
    return "refused";
  if (status === 404)
    return "absent";
  return "error";
}
async function runAccessCheck(fetchFn, base, ids) {
  const out = [];
  for (const p of ACCESS_PROBES.filter((x) => ids.includes(x.id))) {
    try {
      const res = await fetchFn(`${base}${p.path}`, { method: "GET" });
      const state = accessState(res.status);
      await res.text().catch(() => void 0);
      out.push(state === "ok" ? { id: p.id, state } : { id: p.id, state, status: res.status });
    } catch (e) {
      out.push({ id: p.id, state: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}
function accessAreasOf(param) {
  if (!param)
    return [];
  const want = new Set(param.split(","));
  return ACCESS_AREAS.filter((a) => want.has(a));
}

// backend/env.ts
var API_BASE = "/api/v1";
var CALL_BUDGET_PER_TICK = 25;
var CALL_BUDGET_MAX = 300;
var CALL_BUDGET_SHARE = 0.45;
var CALL_LIMIT_TTL_MS = 10 * 6e4;
function callBudgetFor(limit) {
  if (!limit || !Number.isFinite(limit) || limit <= 0)
    return CALL_BUDGET_PER_TICK;
  const share = Math.max(CALL_BUDGET_PER_TICK, Math.floor(limit * CALL_BUDGET_SHARE));
  return Math.max(1, Math.min(CALL_BUDGET_MAX, share, limit - 5));
}
var TICK_WORK_MS = 5e4;
var LEASE_TTL_MS = 9e4;
var APP_ID = "chunker";
var ENGINE_VERSION = 2;

// backend/engine.ts
var json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
var sleep = (ms2) => new Promise((r) => setTimeout(r, ms2));
var callLimit;
var throttledUntil = 0;
var sharingPeers;
function resetCallLimit() {
  callLimit = void 0;
  throttledUntil = 0;
}
async function applyWorkspaceLimit(api, budget, now) {
  if (now < throttledUntil)
    return;
  if (!callLimit || now < callLimit.at || now - callLimit.at >= CALL_LIMIT_TTL_MS) {
    const value = await api.appCallLimit().catch(quiet("backend/engine"));
    callLimit = { value, at: now };
  }
  budget.limit = Math.max(budget.limit, callBudgetFor(callLimit.value));
}
async function onRequest(request, context) {
  if (request.method === "GET") {
    const areas = accessAreasOf(new URL(request.url, "https://leader.local").searchParams.get("access"));
    const access = areas.length ? await runAccessCheck((u, i) => fetch(u, i), API_BASE, areas) : void 0;
    return json({ ok: true, app: APP_ID, engineVersion: ENGINE_VERSION, now: Date.now(), ...access ? { access } : {} });
  }
  const action = await request.clone().json().catch(quiet("backend/engine"));
  if (action?.jobAction === "cancel" || action?.jobAction === "delete") {
    return json(await jobAction(action.jobAction, action.jobIds, context.appId));
  }
  const started = Date.now();
  const budget = new CallBudget(CALL_BUDGET_PER_TICK);
  const stats = new ApiStats();
  const counted = stats.wrap((u, i) => fetch(u, i));
  const api = new CriblApi(counted, API_BASE, budget);
  const store = new RunStore(new KvStore(counted, API_BASE, budget));
  const bench = new BenchStore(store.kv);
  const holder = context.invocationId ?? `tick-${started}-${Math.random().toString(36).slice(2, 8)}`;
  const fired = await fireDueSchedules(store, { now: started, holder, leaseMs: LEASE_TTL_MS, canSpend: () => budget.remaining >= 16, notify: async (m) => {
    if (await passFloodGate(store, (n4) => api.postSystemMessage(n4), started))
      await api.postSystemMessage(m);
  } }).catch((e) => ({
    started: [],
    errors: [`schedules: ${errMsg(e)}`]
  }));
  if (fired.started.length || fired.errors.length)
    console.info("schedules", fired);
  const HEALTH_WRITE_CALLS = 2;
  const cleanup = async () => {
    if (isSweepMinute(started)) {
      await sweepStreamObjects(api, store, started, budget.remaining - HEALTH_WRITE_CALLS).then((r) => "removed" in r && (r.removed.length || r.hold || r.error) && console.info("stream cleanup", r)).catch((e) => console.warn("stream cleanup failed", { error: errMsg(e) }));
    }
    if (!isAlertCleanupMinute(started))
      return;
    await cleanupAlertSearches(api, store.kv, started, budget.remaining - HEALTH_WRITE_CALLS).then((r) => (r.deleted.length || r.errors.length) && console.info("alert searches cleanup", r)).catch((e) => console.warn("alert searches cleanup failed", { error: errMsg(e) }));
  };
  const active = await store.activeRunIds("backend").catch((e) => e instanceof Error ? e : new Error(String(e)));
  if (active instanceof Error) {
    await cleanup();
    return json({ ok: false, error: `Could not list the runs: ${active.message}`, scheduled: fired.started, calls: budget.used }, 202);
  }
  let benchIds = await bench.activeIds().catch(quiet("backend/engine", []));
  if (!active.length && !benchIds.length) {
    await cleanup();
    return json({ ok: true, idle: true, scheduled: fired.started, calls: budget.used });
  }
  if (!await store.acquireLease("backend", holder, LEASE_TTL_MS)) {
    return json({ ok: true, skipped: "another tick is running" }, 202);
  }
  await applyWorkspaceLimit(api, budget, started);
  let passes = 0;
  let driven = 0;
  const errors = [];
  const waiting = /* @__PURE__ */ new Map();
  try {
    const settings = await store.settings();
    const pollMs = Math.max(5, settings.backendPollSeconds) * 1e3;
    const sharing = sharingSettings(settings);
    const read = () => api.listJobs({ limit: SHARING_JOBS }).then((r) => r.items);
    const peers = sharingPeers ??= new SharingPeers(read, [context.appId]);
    peers.setRead(read);
    const benchCache = /* @__PURE__ */ new Map();
    for (; ; ) {
      const ids = passes === 0 ? active : await store.activeRunIds("backend").catch((e) => {
        errors.push(`listing active runs: ${errMsg(e)}`);
        return [];
      });
      if (!ids.length && !benchIds.length)
        break;
      passes++;
      if (benchIds.length) {
        const r = await driveBenchmarks({ api, store, bench, now: () => Date.now(), canSpend: (n4) => budget.remaining - n4 >= 4 + HEALTH_WRITE_CALLS, otherSearches: () => budget.remaining >= 8 + HEALTH_WRITE_CALLS ? peers.otherSearches() : Promise.resolve(void 0) }, { ids: benchIds, cache: benchCache });
        benchIds = r.active;
        driven += r.driven;
        errors.push(...r.errors);
      }
      const offset = ids.length ? (Math.floor(started / 6e4) + passes) % ids.length : 0;
      for (const id of [...ids.slice(offset), ...ids.slice(0, offset)]) {
        if (budget.remaining < 6 + HEALTH_WRITE_CALLS)
          break;
        try {
          const run = await driveRun(id, { api, store, engine: "backend", memberIds: [context.appId], canSpend: (n4) => budget.remaining - n4 >= 4 + HEALTH_WRITE_CALLS, sharing, otherSearches: () => budget.remaining >= 8 + HEALTH_WRITE_CALLS ? peers.otherSearches() : Promise.resolve(void 0), peers: peers.peers });
          if (run)
            peers.seen(run.id, isSearching(run), ids);
          driven++;
          const why = run && waitingReason(run, Date.now());
          if (why)
            waiting.set(run.id, { id: run.id, name: run.config.name, why });
          else
            waiting.delete(id);
        } catch (e) {
          const msg = errMsg(e);
          errors.push(`${id}: ${msg}`);
          console.error("engine pass failed", { runId: id, error: msg });
        }
      }
      if (budget.remaining < 10 || Date.now() + pollMs > started + TICK_WORK_MS)
        break;
      await sleep(pollMs);
    }
  } finally {
    await store.releaseLease("backend", holder, Date.now() - started < LEASE_TTL_MS - 1e4).catch(quiet("backend/engine"));
  }
  await cleanup();
  if (Object.entries(stats.byClass).some(([cls, st]) => cls !== "search" && (st?.throttled ?? 0) > 0))
    throttledUntil = Date.now() + CALL_LIMIT_TTL_MS;
  const tick = { passes, driven, calls: budget.used, budget: budget.limit, ms: Date.now() - started, scheduled: fired.started.length };
  console.info("tick complete", { ...tick, errors: errors.length, api: stats.byClass });
  if (driven) {
    try {
      const prev = await store.kv.get(HEALTH_KEY);
      await store.kv.put(HEALTH_KEY, nextHealth(prev, { at: Date.now(), tick, api: stats.byClass, waiting: [...waiting.values()], engineVersion: ENGINE_VERSION, quiet: quietFailures().slice(0, HEALTH_QUIET_KEPT), newErrors: [...fired.errors, ...errors] }));
    } catch (e) {
      console.error("health write failed", { error: errMsg(e) });
    }
  }
  return json({ ok: errors.length === 0 && !fired.errors.length, passes, driven, scheduled: fired.started, calls: budget.used, errors: [...fired.errors, ...errors] });
}
var JOB_ACTION_MAX = 4;
async function jobAction(kind, ids, platformId) {
  const budget = new CallBudget(CALL_BUDGET_PER_TICK);
  const api = new CriblApi((u, i) => fetch(u, i), API_BASE, budget);
  const mine = new Set([platformId, platformId?.replace(/^__dev__/, ""), APP_ID].filter(Boolean));
  const list2 = Array.isArray(ids) ? ids.filter((x) => typeof x === "string" && /^[\w.-]{1,80}$/.test(x)).slice(0, JOB_ACTION_MAX) : [];
  const results = [];
  for (const id of list2) {
    try {
      const job = await api.getJob(id).catch((e) => e instanceof ApiError && e.status === 404 ? void 0 : Promise.reject(e));
      if (!job) {
        results.push({ id, done: true, status: "gone" });
        continue;
      }
      if (!job.appId || !mine.has(job.appId)) {
        results.push({ id, done: false, error: "Not a search this app started." });
        continue;
      }
      const status = isTerminalJobStatus(job.status) ? job.status : await api.cancelAndWait(id, 6e3);
      if (kind === "delete" && status !== "gone") {
        await api.deleteJob(id);
        results.push({ id, done: true, status: "deleted" });
      } else {
        results.push({ id, done: status === "gone" || isTerminalJobStatus(status), status });
      }
    } catch (e) {
      results.push({ id, done: false, error: errMsg(e) });
    }
  }
  return { ok: true, results };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  onRequest,
  resetCallLimit
});
//# sourceMappingURL=engine.js.map
