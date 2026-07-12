"use strict";
/* ============================================================
   ACALANTO — Avaliação de Dor Neonatal · UTI
   App autocontido · LocalStorage · sem dependências externas.
   ============================================================ */

/* ---------- Constantes ---------- */
const APP_VERSION = "1.0.0";
const APP_BUILD = "2026-07-11";
const LS_KEY = "acalanto:v1:data";
const LS_BACKUP = "acalanto:v1:backup";
const SCHEMA = 2;

const NIPS = {
  key: "NIPS", label: "NIPS — Neonatal Infant Pain Scale", max: 7,
  params: [
    { key: "face",   label: "Expressão facial",        desc: "0 relaxada · 1 careta/contraída",             options: [0, 1] },
    { key: "choro",  label: "Choro",                    desc: "0 ausente · 1 resmungo · 2 choro vigoroso",   options: [0, 1, 2] },
    { key: "resp",   label: "Padrão respiratório",      desc: "0 relaxado · 1 alterado (irregular/retração)",options: [0, 1] },
    { key: "bracos", label: "Braços",                   desc: "0 relaxados · 1 fletidos/estendidos/rígidos", options: [0, 1] },
    { key: "pernas", label: "Pernas",                   desc: "0 relaxadas · 1 fletidas/estendidas/rígidas", options: [0, 1] },
    { key: "estado", label: "Estado de consciência",    desc: "0 dormindo/calmo · 1 alerta/irritado",        options: [0, 1] },
  ],
};

const CONTEXTS = [
  { key: "espontaneo", label: "Espontâneo" },
  { key: "procedimento", label: "Durante procedimento" },
  { key: "pos", label: "Pós-procedimento" },
];
const CONDUTAS_NF = [
  "Sucção não-nutritiva",
  "Contenção facilitada (colo/enrolamento)",
  "Glicose/sacarose oral",
  "Redução de luz/ruído",
  "Posicionamento",
  "Contato pele a pele",
];

/* Procedimentos comuns em UTI neonatal, classificados por natureza —
   ajuda a correlacionar o escore de dor ao gatilho no histórico/relatório. */
const PROCEDURES = {
  doloroso: [
    "Punção venosa", "Punção arterial", "Punção capilar (glicemia)", "Punção lombar",
    "Aspiração de vias aéreas", "Intubação/extubação", "Sondagem gástrica", "Sondagem vesical",
    "Remoção de curativo/fita adesiva", "Injeção IM/SC", "Troca de cateter central",
  ],
  naoDoloroso: [
    "Troca de fralda", "Banho", "Fisioterapia respiratória", "Exame clínico/ausculta",
    "Mudança de decúbito", "Alimentação/gavagem", "Pesagem", "Manuseio de rotina",
  ],
};
const PROCEDURE_OUTRO = "__outro__";
function procedureNature(name) {
  if (PROCEDURES.doloroso.includes(name)) return "doloroso";
  if (PROCEDURES.naoDoloroso.includes(name)) return "naoDoloroso";
  return null; // "Outro" ou não informado — natureza desconhecida
}
function natureTag(nature) {
  if (nature === "doloroso") return { label: "Procedimento doloroso", cls: "tag-pain-moderate" };
  if (nature === "naoDoloroso") return { label: "Procedimento não doloroso", cls: "tag-pain-none" };
  return null;
}

/* ---------- Log defensivo (nunca lança erro, mesmo sem console.*) ---------- */
const log = {
  warn:  (...a) => { try { if (typeof console !== "undefined" && typeof console.warn === "function") console.warn(...a); } catch (_) {} },
  error: (...a) => { try { if (typeof console !== "undefined" && typeof console.error === "function") console.error(...a); } catch (_) {} },
  info:  (...a) => { try { if (typeof console !== "undefined" && typeof console.info === "function") console.info(...a); } catch (_) {} },
};

/* ---------- Utilitários ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const uid = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? "—" : d.toLocaleDateString("pt-BR"); };
const fmtDateTime = (iso) => { const d = new Date(iso); return isNaN(d) ? "—" : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
const fmtTime = (iso) => { const d = new Date(iso); return isNaN(d) ? "—" : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
function timeAgo(iso) {
  const ms = Date.now() - new Date(iso).getTime();
  if (isNaN(ms) || ms < 0) return fmtDateTime(iso);
  const min = Math.floor(ms / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
  const d = Math.floor(h / 24);
  return d === 1 ? "há 1 dia" : `há ${d} dias`;
}
function lifeDays(birthIso) {
  const b = new Date(birthIso + "T00:00:00");
  if (isNaN(b)) return null;
  return Math.max(0, Math.floor((Date.now() - b.getTime()) / 86400000));
}
function lifeLabel(birthIso) {
  const d = lifeDays(birthIso);
  return d == null ? "—" : (d === 0 ? "1º dia de vida" : `${d}d de vida`);
}

/* Idade gestacional ao nascer — semanas + dias. Classificação clínica
   padrão (OMS) usada para contextualizar a leitura do escore de dor:
   RNs mais prematuros costumam ter respostas comportamentais atenuadas. */
function gestLabel(weeks, days) {
  if (weeks == null || isNaN(weeks)) return "—";
  const d = days || 0;
  return `${weeks} sem${d ? " + " + d + " dia" + (d > 1 ? "s" : "") : ""}`;
}
function gestClassification(weeks, days) {
  if (weeks == null || isNaN(weeks)) return null;
  const totalDays = weeks * 7 + (days || 0);
  if (totalDays < 28 * 7) return { label: "Prematuro extremo", tone: "var(--color-pain-severe)" };
  if (totalDays < 32 * 7) return { label: "Muito prematuro", tone: "var(--color-pain-moderate)" };
  if (totalDays < 34 * 7) return { label: "Prematuro moderado", tone: "var(--color-pain-moderate)" };
  if (totalDays < 37 * 7) return { label: "Prematuro tardio", tone: "var(--color-pain-mild)" };
  if (totalDays <= 41 * 7 + 6) return { label: "A termo", tone: "var(--color-pain-none)" };
  return { label: "Pós-termo", tone: "var(--color-accent-2-600)" };
}

/* Classificação clínica NIPS (cor + rótulo, nunca cor sozinha) */
function painLevel(score) {
  if (score <= 0) return { key: "none",     label: "Sem dor",      tone: "var(--color-pain-none)",     bg: "var(--color-pain-none-bg)" };
  if (score <= 2) return { key: "mild",     label: "Dor leve",     tone: "var(--color-pain-mild)",     bg: "var(--color-pain-mild-bg)" };
  if (score <= 4) return { key: "moderate", label: "Dor moderada", tone: "var(--color-pain-moderate)", bg: "var(--color-pain-moderate-bg)" };
  return { key: "severe",   label: "Dor intensa",  tone: "var(--color-pain-severe)",   bg: "var(--color-pain-severe-bg)" };
}

/* ---------- Camada de armazenamento (LocalStorage) ---------- */
const Storage = {
  fresh() {
    return { schema: SCHEMA, savedAt: new Date().toISOString(), session: null,
      settings: { theme: "light", alertSevere: true },
      patients: [], assessments: [], interventions: [] };
  },
  migrate(data) {
    // Ponto de extensão para versões futuras do schema.
    if (!data || typeof data !== "object") throw new Error("schema inválido");
    if (typeof data.schema !== "number") throw new Error("schema ausente");
    data.settings = Object.assign({ theme: "light", alertSevere: true }, data.settings || {});
    data.patients = Array.isArray(data.patients) ? data.patients : [];
    data.assessments = Array.isArray(data.assessments) ? data.assessments : [];
    data.interventions = Array.isArray(data.interventions) ? data.interventions : [];
    // v1 -> v2: idade gestacional (RN) e natureza do procedimento (avaliação) passam a existir.
    if (data.schema < 2) {
      data.patients.forEach((p) => {
        if (p.gestWeeks === undefined) p.gestWeeks = null;
        if (p.gestDays === undefined) p.gestDays = null;
      });
      data.assessments.forEach((a) => {
        if (a.procedureNature === undefined) a.procedureNature = a.procedure ? procedureNature(a.procedure) : null;
      });
    }
    data.schema = SCHEMA;
    return data;
  },
  load() {
    let warn = null;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return { data: this.migrate(JSON.parse(raw)), warn };
    } catch (e) {
      log.warn("[acalanto] dados principais corrompidos:", e);
      warn = "Dados corrompidos detectados.";
      try {
        const bk = localStorage.getItem(LS_BACKUP);
        if (bk) {
          const parsed = this.migrate(JSON.parse(bk).data);
          return { data: parsed, warn: "Dados corrompidos — backup restaurado automaticamente." };
        }
      } catch (e2) { log.warn("[acalanto] backup também inválido:", e2); }
      warn = "Dados corrompidos — iniciado armazenamento novo.";
    }
    return { data: this.fresh(), warn };
  },
  save(data) {
    try {
      data.savedAt = new Date().toISOString();
      localStorage.setItem(LS_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      log.error("[acalanto] falha ao salvar:", e);
      toast("Não foi possível salvar (armazenamento cheio?)");
      return false;
    }
  },
  backup(data, reason) {
    try {
      localStorage.setItem(LS_BACKUP, JSON.stringify({ at: new Date().toISOString(), reason, data }));
    } catch (e) { log.warn("[acalanto] falha ao criar backup:", e); }
  },
  backupInfo() {
    try {
      const raw = localStorage.getItem(LS_BACKUP);
      if (!raw) return null;
      const bk = JSON.parse(raw);
      return { at: bk.at, reason: bk.reason };
    } catch { return null; }
  },
  restoreBackup() {
    try {
      const raw = localStorage.getItem(LS_BACKUP);
      if (!raw) return null;
      return this.migrate(JSON.parse(raw).data);
    } catch (e) { log.warn("[acalanto] restauração falhou:", e); return null; }
  },
};

/* ---------- Estado global ---------- */
const boot = Storage.load();
const DB = boot.data;
const state = {
  route: DB.session ? "dashboard" : "login",
  patientId: null,
  period: 7,
  editId: null,
  assess: null,          // fluxo de avaliação em andamento
  dialog: null,          // { kind, ... }
};
function persist() { Storage.save(DB); }

/* ---------- Consultas ---------- */
const getPatient = (id) => DB.patients.find((p) => p.id === id) || null;
function assessmentsOf(id) {
  return DB.assessments.filter((a) => a.patientId === id).sort((a, b) => new Date(b.at) - new Date(a.at));
}
function interventionsOf(id) {
  return DB.interventions.filter((i) => i.patientId === id).sort((a, b) => new Date(b.at) - new Date(a.at));
}
function lastAssessment(id) { return assessmentsOf(id)[0] || null; }
function inPeriod(list, days) {
  const cut = Date.now() - days * 86400000;
  return list.filter((a) => new Date(a.at).getTime() >= cut);
}

/* ---------- Toast ---------- */
let toastTimer = null;
function toast(msg) {
  let el = $("#toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = "none"; }, 2600);
}

/* ---------- Ícones (SVG inline, stroke atual) ---------- */
const I = {
  patients: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 5l9 6.5"/><path d="M5 10.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8.5"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
  assess: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 4.5V3h6v1.5"/><path d="M9 10h6M9 14h6M9 18h3.5"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.2 3h-4l-.4 2.5a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.4 2.5h4l.4-2.5a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  baby: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="11" r="0.8" fill="currentColor" stroke="none"/><circle cx="15" cy="11" r="0.8" fill="currentColor" stroke="none"/><path d="M9.5 14.5a3.4 3.4 0 0 0 5 0"/><path d="M12 3.5c1.6 0 2 1.4 1 2.4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="M13.5 6.5l3 3"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l1 12a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-12"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 14h10v6H7z"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 2.8 19.5h18.4L12 4Z"/><path d="M12 10v4.2M12 17.2h.01"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 10 18 19.5 6.5"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 7.3 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9Z"/></svg>',
};

/* ---------- Componentes de desenho (SVG) ---------- */
function sparklineSVG(points, max) {
  if (!points.length) return "";
  const w = 64, h = 28;
  if (points.length === 1) points = [points[0], points[0]];
  const stepX = w / (points.length - 1);
  const y = (v) => h - (v / max) * (h - 6) - 3;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"} ${(i * stepX).toFixed(1)} ${y(p).toFixed(1)}`).join(" ");
  const tone = painLevel(points[points.length - 1]).tone;
  return `<svg width="${w}" height="${h}" aria-hidden="true"><path d="${path}" fill="none" stroke="${tone}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function gaugeSVG(score, max, size) {
  size = size || 108;
  const ratio = clamp(score / max, 0, 1);
  const tone = painLevel(score).tone;
  const r = (size - 14) / 2, c = 2 * Math.PI * r, cx = size / 2;
  return `<svg width="${size}" height="${size}" role="img" aria-label="Escore ${score} de ${max}">
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--color-surface-sunken)" stroke-width="11"/>
    <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${tone}" stroke-width="11" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - ratio)).toFixed(1)}"
      transform="rotate(-90 ${cx} ${cx})" style="transition: stroke-dashoffset var(--dur-slow) var(--ease-out-soft)"/>
    <text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle" font-family="var(--font-heading)" font-weight="700" font-size="${size * 0.3}" fill="var(--color-text)">${score}</text>
  </svg>`;
}

/* Gráfico temporal de evolução (período em dias) */
function chartSVG(assess, days) {
  const W = 600, H = 220, PL = 34, PR = 14, PT = 14, PB = 32;
  const iw = W - PL - PR, ih = H - PT - PB;
  const now = Date.now(), start = now - days * 86400000;
  const pts = assess
    .filter((a) => new Date(a.at).getTime() >= start)
    .sort((a, b) => new Date(a.at) - new Date(b.at))
    .map((a) => ({ t: new Date(a.at).getTime(), s: a.total }));

  const x = (t) => PL + ((t - start) / (now - start)) * iw;
  const y = (s) => PT + ih - (s / NIPS.max) * ih;

  let grid = "";
  for (let s = 0; s <= NIPS.max; s++) {
    const yy = y(s).toFixed(1);
    grid += `<line x1="${PL}" y1="${yy}" x2="${W - PR}" y2="${yy}" stroke="var(--color-divider)" stroke-width="1"/>`;
    grid += `<text x="${PL - 8}" y="${yy}" text-anchor="end" dominant-baseline="middle" font-size="10" fill="var(--color-text-muted)" class="tnum">${s}</text>`;
  }
  // rótulos de datas (início, meio, fim)
  const labelDays = [0, Math.floor(days / 2), days];
  const anchors = ["start", "middle", "end"];
  let xlabels = "";
  labelDays.forEach((d, i) => {
    const t = start + d * 86400000;
    const lbl = new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    xlabels += `<text x="${x(t).toFixed(1)}" y="${H - 10}" text-anchor="${anchors[i]}" font-size="10" fill="var(--color-text-muted)" class="tnum">${lbl}</text>`;
  });
  // linha de limiar clínico NIPS (>3 indica dor)
  const yth = y(3).toFixed(1);
  const threshold = `<line x1="${PL}" y1="${yth}" x2="${W - PR}" y2="${yth}" stroke="var(--color-pain-moderate)" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.7"/>
    <text x="${W - PR}" y="${yth - 5}" text-anchor="end" font-size="10" fill="var(--color-pain-moderate)" font-weight="700">limiar de dor (&gt;3)</text>`;

  let body;
  if (!pts.length) {
    body = `<text x="${(PL + iw / 2).toFixed(0)}" y="${(PT + ih / 2).toFixed(0)}" text-anchor="middle" font-size="13" fill="var(--color-text-muted)">Sem avaliações no período</text>`;
  } else {
    const path = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${x(p.t).toFixed(1)} ${y(p.s).toFixed(1)}`).join(" ");
    const dots = pts.map((p) =>
      `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.s).toFixed(1)}" r="4.5" fill="${painLevel(p.s).tone}" stroke="var(--color-surface)" stroke-width="1.5"><title>Escore ${p.s} · ${fmtDateTime(new Date(p.t).toISOString())}</title></circle>`
    ).join("");
    body = `<path d="${path}" fill="none" stroke="var(--color-accent-2-500)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução da dor nos últimos ${days} dias">${grid}${threshold}${body}${xlabels}</svg>`;
}

/* ---------- Exportações ---------- */
function csvEscape(v) {
  const s = String(v == null ? "" : v);
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildCSV(patients) {
  const head = ["Tipo", "Paciente", "Prontuário", "Leito", "Idade gestacional ao nascer", "Classificação gestacional", "Data/Hora", "Escala", "Escore", "Classificação",
    "Expressão facial", "Choro", "Padrão respiratório", "Braços", "Pernas", "Estado de consciência",
    "Contexto", "Procedimento", "Natureza do procedimento", "Condutas/Intervenção", "Medicação", "Observações", "Avaliador"];
  const rows = [head];
  patients.forEach((p) => {
    const gestTxt = gestLabel(p.gestWeeks, p.gestDays);
    const gestCls = gestClassification(p.gestWeeks, p.gestDays);
    assessmentsOf(p.id).forEach((a) => {
      const ctx = CONTEXTS.find((c) => c.key === a.context);
      const nat = natureTag(a.procedureNature);
      rows.push(["Avaliação", p.name, p.record, p.bed || "", gestTxt, gestCls ? gestCls.label : "", fmtDateTime(a.at), a.scale, a.total, painLevel(a.total).label,
        a.values.face, a.values.choro, a.values.resp, a.values.bracos, a.values.pernas, a.values.estado,
        ctx ? ctx.label : "", a.procedure || "", nat ? nat.label : "", (a.condutas || []).join(" | "), a.med || "", a.obs || "", a.by]);
    });
    interventionsOf(p.id).forEach((iv) => {
      rows.push(["Intervenção", p.name, p.record, p.bed || "", gestTxt, gestCls ? gestCls.label : "", fmtDateTime(iv.at), "", "", "",
        "", "", "", "", "", "", "", "", "", (iv.items || []).join(" | "), iv.med || "", iv.obs || "", iv.by]);
    });
  });
  return "\uFEFF" + rows.map((r) => r.map(csvEscape).join(";")).join("\r\n");
}
function downloadCSV(patients, filename) {
  const blob = new Blob([buildCSV(patients)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast("CSV exportado");
}

function printReport(patient, days) {
  const area = $("#print-area");
  const list = inPeriod(assessmentsOf(patient.id), days).slice().reverse();
  const ivs = inPeriod(interventionsOf(patient.id), days).slice().reverse();
  const scores = list.map((a) => a.total);
  const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : "—";
  const peak = scores.length ? Math.max(...scores) : "—";
  const gestCls = gestClassification(patient.gestWeeks, patient.gestDays);
  area.innerHTML = `
    <h1>Acalanto — Relatório de dor neonatal</h1>
    <div class="muted">Gerado em ${fmtDateTime(new Date().toISOString())} · Período: últimos ${days} dias · App v${APP_VERSION}</div>
    <h2>Paciente</h2>
    <table>
      <tr><th>Nome</th><td>${esc(patient.name)}</td><th>Prontuário</th><td>${esc(patient.record)}</td></tr>
      <tr><th>Nascimento</th><td>${fmtDate(patient.birthDate)} (${esc(lifeLabel(patient.birthDate))})</td><th>Admissão UTI</th><td>${patient.admissionDate ? fmtDate(patient.admissionDate) : "—"}</td></tr>
      <tr><th>Peso ao nascer</th><td>${patient.birthWeight} g</td><th>Leito</th><td>${esc(patient.bed || "—")}</td></tr>
      <tr><th>Idade gestacional</th><td>${esc(gestLabel(patient.gestWeeks, patient.gestDays))}</td><th>Classificação</th><td>${gestCls ? esc(gestCls.label) : "—"}</td></tr>
    </table>
    <h2>Resumo do período</h2>
    <table><tr><th>Avaliações</th><td>${scores.length}</td><th>Escore médio</th><td>${avg}</td><th>Pico</th><td>${peak}</td></tr></table>
    <h2>Avaliações (${NIPS.key} · máx ${NIPS.max})</h2>
    <table>
      <tr><th>Data/hora</th><th>Escore</th><th>Classificação</th><th>Contexto/procedimento</th><th>Natureza</th><th>Condutas</th><th>Observações</th><th>Avaliador</th></tr>
      ${list.map((a) => {
        const ctx = CONTEXTS.find((c) => c.key === a.context);
        const nat = natureTag(a.procedureNature);
        return `<tr><td>${fmtDateTime(a.at)}</td><td>${a.total}</td><td>${painLevel(a.total).label}</td>
          <td>${esc((ctx ? ctx.label : "") + (a.procedure ? " — " + a.procedure : ""))}</td>
          <td>${nat ? esc(nat.label) : "—"}</td>
          <td>${esc((a.condutas || []).join(", ") + (a.med ? (a.condutas && a.condutas.length ? "; " : "") + a.med : "")) || "—"}</td>
          <td>${esc(a.obs || "—")}</td><td>${esc(a.by)}</td></tr>`;
      }).join("") || `<tr><td colspan="8">Sem avaliações no período.</td></tr>`}
    </table>
    ${ivs.length ? `<h2>Intervenções isoladas</h2>
    <table>
      <tr><th>Data/hora</th><th>Intervenção</th><th>Medicação</th><th>Observações</th><th>Profissional</th></tr>
      ${ivs.map((iv) => `<tr><td>${fmtDateTime(iv.at)}</td><td>${esc((iv.items || []).join(", ") || "—")}</td><td>${esc(iv.med || "—")}</td><td>${esc(iv.obs || "—")}</td><td>${esc(iv.by)}</td></tr>`).join("")}
    </table>` : ""}
  `;
  window.print();
}

/* ---------- Navegação ---------- */
function go(route, extra) {
  Object.assign(state, { route }, extra || {});
  render();
  window.scrollTo(0, 0);
}

/* ---------- Telas ---------- */
function viewLogin() {
  return `
  <div class="screen parallax-wrap" style="background: var(--gradient-hero); min-height: 100dvh;">
    <div class="parallax-blob" style="width:260px;height:260px;background:var(--color-accent-300);opacity:.5;top:-70px;left:-70px"></div>
    <div class="parallax-blob" style="width:220px;height:220px;background:var(--color-accent-3-300);opacity:.45;bottom:60px;right:-60px"></div>
    <div class="parallax-blob" style="width:180px;height:180px;background:var(--color-accent-2-300);opacity:.4;top:30%;right:-40px"></div>

    <div style="position:relative;flex:1;display:flex;flex-direction:column;justify-content:flex-end;padding:var(--space-6) var(--space-5) var(--space-8);gap:var(--space-6);max-width:520px;margin:0 auto;width:100%">
      <div>
        <div style="font-family:var(--font-heading);font-weight:700;font-size:34px;color:var(--color-text);display:flex;align-items:center;gap:10px">
          <span style="width:44px;height:44px;border-radius:14px;background:var(--gradient-accent);color:#fff;display:inline-flex;align-items:center;justify-content:center">${I.heart}</span>
          Acalanto
        </div>
        <div style="font-size:15px;color:var(--color-text-muted);margin-top:6px">Avaliação sistemática de dor neonatal · UTI</div>
      </div>

      <div class="marquee" style="margin:0 -20px" aria-hidden="true">
        <div class="marquee-track" style="font-size:12px;font-weight:700;color:var(--color-accent-700);letter-spacing:.04em">
          ${Array(2).fill('<span>NIPS</span><span>·</span><span>ESCALA VALIDADA</span><span>·</span><span>REGISTRO CONTÍNUO</span><span>·</span><span>UTI NEONATAL</span><span>·</span>').join("")}
        </div>
      </div>

      <form id="login-form" class="glass elev-lg" style="border-radius:var(--radius-xl);padding:var(--space-5);display:flex;flex-direction:column;gap:var(--space-4)" novalidate>
        <div class="field">
          <label for="ev-name">Nome do avaliador</label>
          <input id="ev-name" class="input" autocomplete="name" placeholder="Ex: Enf. Carla Menezes" maxlength="60" value="${esc(DB.session ? DB.session.evaluator : "")}">
          <div class="field-error" id="ev-err" hidden>Informe o nome do avaliador.</div>
        </div>
        <div class="field">
          <label>Unidade</label>
          <div class="seg" role="radiogroup" aria-label="Unidade">
            <label class="seg-opt"><input type="radio" name="unidade" value="UTI Neo A" checked>UTI Neo A</label>
            <label class="seg-opt"><input type="radio" name="unidade" value="UTI Neo B">UTI Neo B</label>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Entrar no plantão</button>
        <div class="field-hint" style="text-align:center">Dados armazenados apenas neste dispositivo · v${APP_VERSION}</div>
      </form>
    </div>
  </div>`;
}

function topbar(title, backTo, extraHTML) {
  return `<header class="topbar glass">
    ${backTo ? `<button class="btn btn-icon btn-ghost" data-action="nav" data-to="${backTo}" aria-label="Voltar">${I.back}</button>` : ""}
    <div class="topbar-brand">${esc(title)}</div>
    ${extraHTML || ""}
  </header>`;
}

function tabbar(active) {
  const tabs = [
    { key: "dashboard", label: "Pacientes", icon: I.patients },
    { key: "assess", label: "Avaliar", icon: I.assess },
    { key: "settings", label: "Ajustes", icon: I.settings },
  ];
  return `<nav class="tabbar" aria-label="Navegação principal">
    ${tabs.map((t) => `<button class="tabbar-item ${active === t.key ? "is-active" : ""}" data-action="tab" data-to="${t.key}" aria-current="${active === t.key ? "page" : "false"}">${t.icon}<span>${t.label}</span></button>`).join("")}
  </nav>`;
}

function viewDashboard() {
  const pts = DB.patients.slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const withLast = pts.map((p) => ({ p, last: lastAssessment(p.id) }));
  const critical = withLast.filter((x) => x.last && painLevel(x.last.total).key === "severe");
  const semDor = withLast.filter((x) => x.last && x.last.total === 0).length;

  const rows = withLast.map(({ p, last }, i) => {
    const trend = assessmentsOf(p.id).slice(0, 5).reverse().map((a) => a.total);
    const lvl = last ? painLevel(last.total) : null;
    return `<button class="patient-row reveal" style="transition-delay:${i * 40}ms" data-action="open-patient" data-id="${p.id}" aria-label="Abrir ${esc(p.name)}">
      <div style="width:4px;align-self:stretch;border-radius:4px;background:${lvl ? lvl.tone : "var(--color-neutral-300)"}" aria-hidden="true"></div>
      <div style="flex:1;min-width:0">
        <div style="font-family:var(--font-heading);font-weight:600;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</div>
        <div style="font-size:12px;color:var(--color-text-muted)">${p.bed ? "Leito " + esc(p.bed) + " · " : ""}${esc(lifeLabel(p.birthDate))} · Pront. ${esc(p.record)}</div>
      </div>
      ${trend.length ? sparklineSVG(trend, NIPS.max) : ""}
      <div style="text-align:right;min-width:56px">
        ${last
          ? `<div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:20px;color:${lvl.tone}">${last.total}</div>
             <div style="font-size:11px;color:var(--color-text-muted)">${timeAgo(last.at)}</div>`
          : `<span class="tag tag-neutral">sem aval.</span>`}
      </div>
    </button>`;
  }).join("");

  return `
  ${topbar("Acalanto", null, `<span class="tag tag-accent-2">${esc(DB.session.unit)}</span>`)}
  <div class="screen-pad" id="scrollpad">
    ${critical.length && DB.settings.alertSevere ? `
      <div class="alert alert-danger" role="alert">${I.warn}
        <div><b>${critical.length} paciente(s) com dor intensa</b> — reavaliação recomendada agora: ${critical.map((c) => esc(c.p.name)).join(", ")}.</div>
      </div>` : ""}

    <div class="stat-grid">
      <div class="card elev-sm" style="align-items:center;text-align:center">
        <div class="card-kicker">Pacientes</div>
        <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:26px">${pts.length}</div>
      </div>
      <div class="card elev-sm" style="align-items:center;text-align:center">
        <div class="card-kicker">Dor intensa</div>
        <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:26px;color:var(--color-pain-severe)">${critical.length}</div>
      </div>
      <div class="card elev-sm" style="align-items:center;text-align:center">
        <div class="card-kicker">Sem dor</div>
        <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:26px;color:var(--color-pain-none)">${semDor}</div>
      </div>
    </div>

    ${pts.length ? `<div style="display:flex;flex-direction:column;gap:var(--space-2)">${rows}</div>` : `
      <div class="empty">${I.baby}
        <h3 style="margin:0">Nenhum RN cadastrado</h3>
        <p style="margin:0">Cadastre o primeiro recém-nascido para iniciar as avaliações de dor.</p>
      </div>`}

    <div class="icon-btn-row">
      <button class="btn btn-secondary" style="flex:1" data-action="new-patient">${I.plus} Novo RN</button>
      <button class="btn btn-primary" style="flex:1" data-action="tab" data-to="assess" ${pts.length ? "" : "disabled"}>${I.assess} Nova avaliação</button>
    </div>
  </div>
  ${tabbar("dashboard")}`;
}

function viewPatientForm() {
  const p = state.editId ? getPatient(state.editId) : null;
  const today = new Date().toISOString().slice(0, 10);
  return `
  ${topbar(p ? "Editar RN" : "Novo RN", "dashboard")}
  <div class="screen-pad">
    <form id="patient-form" novalidate style="display:flex;flex-direction:column;gap:var(--space-4)">
      <div class="field">
        <label for="pf-name">Nome do RN <span aria-hidden="true" style="color:var(--color-danger)">*</span></label>
        <input id="pf-name" class="input" maxlength="80" placeholder="Ex: RN de Maria Silva" value="${esc(p ? p.name : "")}" required>
        <div class="field-error" data-err="name" hidden>Informe o nome (mín. 2 caracteres).</div>
      </div>
      <div class="field">
        <label for="pf-record">Nº do prontuário <span aria-hidden="true" style="color:var(--color-danger)">*</span></label>
        <input id="pf-record" class="input tnum" maxlength="30" inputmode="numeric" placeholder="Ex: 2026-00431" value="${esc(p ? p.record : "")}" required>
        <div class="field-error" data-err="record" hidden>Prontuário obrigatório e único.</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--space-3)">
        <div class="field">
          <label for="pf-birth">Data de nascimento <span aria-hidden="true" style="color:var(--color-danger)">*</span></label>
          <input id="pf-birth" class="input tnum" type="date" max="${today}" value="${esc(p ? p.birthDate : "")}" required>
          <div class="field-error" data-err="birth" hidden>Data válida, não futura.</div>
        </div>
        <div class="field">
          <label for="pf-adm">Admissão na UTI</label>
          <input id="pf-adm" class="input tnum" type="date" max="${today}" value="${esc(p ? (p.admissionDate || "") : today)}">
          <div class="field-error" data-err="adm" hidden>Não pode ser anterior ao nascimento nem futura.</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--space-3)">
        <div class="field">
          <label for="pf-weight">Peso ao nascer (g) <span aria-hidden="true" style="color:var(--color-danger)">*</span></label>
          <input id="pf-weight" class="input tnum" type="number" inputmode="numeric" min="300" max="6000" step="5" placeholder="Ex: 1850" value="${p ? p.birthWeight : ""}" required>
          <div class="field-error" data-err="weight" hidden>Entre 300 e 6000 g.</div>
        </div>
        <div class="field">
          <label for="pf-bed">Leito</label>
          <input id="pf-bed" class="input tnum" maxlength="8" placeholder="Ex: 04" value="${esc(p ? (p.bed || "") : "")}">
        </div>
      </div>
      <div class="field">
        <label for="pf-gest-w">Idade gestacional ao nascer <span aria-hidden="true" style="color:var(--color-danger)">*</span></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--space-3)">
          <div>
            <input id="pf-gest-w" class="input tnum" type="number" inputmode="numeric" min="20" max="44" placeholder="Semanas" value="${p && p.gestWeeks != null ? p.gestWeeks : ""}" required aria-label="Semanas de gestação">
          </div>
          <div>
            <input id="pf-gest-d" class="input tnum" type="number" inputmode="numeric" min="0" max="6" placeholder="Dias (0–6)" value="${p && p.gestDays != null ? p.gestDays : ""}" aria-label="Dias adicionais de gestação">
          </div>
        </div>
        <div class="field-hint">Ex: 32 semanas e 4 dias → informe 32 e 4.</div>
        <div class="field-error" data-err="gest" hidden>Semanas entre 20–44 e dias entre 0–6.</div>
        <div id="pf-gest-preview" style="margin-top:2px"></div>
      </div>
      <div style="display:flex;gap:var(--space-2);margin-top:var(--space-2)">
        <button type="button" class="btn btn-ghost" data-action="nav" data-to="${p ? "patient" : "dashboard"}">Cancelar</button>
        <button type="submit" class="btn btn-primary" style="flex:1">${p ? "Salvar alterações" : "Cadastrar RN"}</button>
      </div>
    </form>
  </div>
  ${tabbar("dashboard")}`;
}

function viewAssess() {
  const a = state.assess;
  // Etapa 0 — escolher paciente
  if (!a) {
    const pts = DB.patients.slice().sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
    return `
    ${topbar("Nova avaliação", "dashboard")}
    <div class="screen-pad">
      <div class="alert alert-info">${I.info}<div><b>${NIPS.label}</b> · 6 parâmetros · escore 0–${NIPS.max}. Escore &gt;3 indica dor.</div></div>
      ${pts.length ? `
      <div class="field"><label>Selecione o RN</label></div>
      <div style="display:flex;flex-direction:column;gap:var(--space-2)">
        ${pts.map((p) => {
          const last = lastAssessment(p.id);
          return `<button class="patient-row" data-action="assess-pick" data-id="${p.id}">
            <div style="flex:1;min-width:0">
              <div style="font-family:var(--font-heading);font-weight:600;font-size:15px">${esc(p.name)}</div>
              <div style="font-size:12px;color:var(--color-text-muted)">${p.bed ? "Leito " + esc(p.bed) + " · " : ""}Pront. ${esc(p.record)}${last ? " · última " + timeAgo(last.at) : ""}</div>
            </div>
            <span class="tag tag-accent">avaliar →</span>
          </button>`;
        }).join("")}
      </div>` : `
      <div class="empty">${I.baby}
        <h3 style="margin:0">Nenhum RN cadastrado</h3>
        <button class="btn btn-secondary" data-action="new-patient">${I.plus} Cadastrar RN</button>
      </div>`}
    </div>
    ${tabbar("assess")}`;
  }

  const patient = getPatient(a.patientId);
  const params = NIPS.params;
  const total = params.reduce((s, pr) => s + (a.values[pr.key] || 0), 0);

  // Etapas 0..5 — parâmetros NIPS
  if (a.step < params.length) {
    const param = params[a.step];
    const progress = (a.step / (params.length + 1)) * 100;
    const val = a.values[param.key];
    return `
    ${topbar("Avaliação NIPS — " + patient.name, null)}
    <div class="screen-pad" style="flex:1">
      <div>
        <div style="height:6px;border-radius:3px;background:var(--color-surface-sunken);overflow:hidden;margin-bottom:var(--space-2)" role="progressbar" aria-valuemin="0" aria-valuemax="${params.length + 1}" aria-valuenow="${a.step}">
          <div style="height:100%;width:${progress}%;background:var(--gradient-accent);transition:width var(--dur-base) var(--ease-standard)"></div>
        </div>
        <div style="font-size:12px;color:var(--color-text-muted)">Parâmetro ${a.step + 1} de ${params.length} · parcial <b class="tnum">${total}</b></div>
      </div>

      <div class="field" style="gap:10px;margin-top:var(--space-2)">
        <label style="font-size:var(--text-h3);font-family:var(--font-heading)">${esc(param.label)}</label>
        <div class="field-hint" style="font-size:14px">${esc(param.desc)}</div>
        <div style="display:flex;gap:10px;margin-top:6px" role="radiogroup" aria-label="${esc(param.label)}">
          ${param.options.map((opt) => {
            const active = val === opt;
            const tone = painLevel(opt === 0 ? 0 : opt === 2 ? 5 : 2).tone;
            return `<button type="button" data-action="nips-set" data-val="${opt}" aria-pressed="${active}"
              style="flex:1;min-height:64px;border-radius:var(--radius-md);cursor:pointer;
                border:${active ? "2.5px solid " + tone : "1.5px solid var(--color-border)"};
                background:${active ? tone : "var(--color-surface)"};color:${active ? "#fff" : "var(--color-text)"};
                font-family:var(--font-heading);font-weight:700;font-size:22px;
                transition:all var(--dur-fast) var(--ease-standard)">${opt}</button>`;
          }).join("")}
        </div>
      </div>
    </div>
    <div style="padding:var(--space-4);display:flex;gap:var(--space-2);max-width:640px;margin:0 auto;width:100%">
      <button class="btn btn-ghost" data-action="${a.step === 0 ? "assess-cancel" : "assess-back"}">${a.step === 0 ? "Cancelar" : "Voltar"}</button>
      <button class="btn btn-primary" style="flex:1" data-action="assess-next" ${val === undefined ? "disabled" : ""}>Próximo</button>
    </div>
    ${tabbar("assess")}`;
  }

  // Etapa final — contexto, condutas, observações
  const lvl = painLevel(total);
  return `
  ${topbar("Concluir avaliação — " + patient.name, null)}
  <div class="screen-pad">
    <div class="card elev-md" style="flex-direction:row;align-items:center;gap:var(--space-4)">
      ${gaugeSVG(total, NIPS.max, 92)}
      <div>
        <div class="card-title">Escore ${total} / ${NIPS.max}</div>
        <span class="tag tag-pain-${lvl.key}" style="margin-top:4px">● ${lvl.label}</span>
        ${total > 3 ? `<div style="font-size:12px;color:var(--color-pain-moderate);font-weight:600;margin-top:6px">Escore &gt;3 — considerar intervenção e reavaliação.</div>` : ""}
      </div>
    </div>

    <form id="assess-final" style="display:flex;flex-direction:column;gap:var(--space-4)" novalidate>
      <div class="field">
        <label>Contexto da avaliação</label>
        <div class="seg" role="radiogroup" aria-label="Contexto">
          ${CONTEXTS.map((c, i) => `<label class="seg-opt"><input type="radio" name="ctx" value="${c.key}" ${(!a.context && i === 0) || a.context === c.key ? "checked" : ""}>${c.label}</label>`).join("")}
        </div>
      </div>
      <div class="field" id="proc-field">
        <label for="af-proc-select">Procedimento no momento da avaliação</label>
        <div class="field-hint">O que estava acontecendo com o RN — ajuda a interpretar o escore. Opcional.</div>
        <select id="af-proc-select" class="input">
          <option value="">Nenhum / não se aplica</option>
          <optgroup label="Procedimentos dolorosos">
            ${PROCEDURES.doloroso.map((p) => `<option value="${esc(p)}" ${a.procedure === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
          </optgroup>
          <optgroup label="Procedimentos não dolorosos">
            ${PROCEDURES.naoDoloroso.map((p) => `<option value="${esc(p)}" ${a.procedure === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
          </optgroup>
          <option value="${PROCEDURE_OUTRO}" ${a.procedure && a.procedureNature === null && a.procedure !== "" ? "selected" : ""}>Outro…</option>
        </select>
        <div class="field" id="proc-other-wrap" style="margin-top:6px" ${a.procedureNature === null && a.procedure ? "" : "hidden"}>
          <input id="af-proc-other" class="input" maxlength="80" placeholder="Descreva o procedimento" value="${esc(a.procedureNature === null ? (a.procedure || "") : "")}">
        </div>
        <div id="proc-nature-tag" style="margin-top:6px"></div>
      </div>
      <div class="field">
        <label>Condutas tomadas (não farmacológicas)</label>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${CONDUTAS_NF.map((c, i) => `<label class="choice"><input type="checkbox" name="conduta" value="${esc(c)}" ${(a.condutas || []).includes(c) ? "checked" : ""}><span class="mark square"></span>${esc(c)}</label>`).join("")}
        </div>
      </div>
      <div class="field">
        <label for="af-med">Analgesia / medicação (se houver)</label>
        <input id="af-med" class="input" maxlength="120" placeholder="Ex: Paracetamol 10 mg/kg VO" value="${esc(a.med || "")}">
      </div>
      <div class="field">
        <label for="af-obs">Observações do avaliador</label>
        <textarea id="af-obs" class="input" maxlength="600" placeholder="Comportamento observado, resposta às medidas, horário de reavaliação…">${esc(a.obs || "")}</textarea>
      </div>
      <div style="display:flex;gap:var(--space-2)">
        <button type="button" class="btn btn-ghost" data-action="assess-back">Voltar</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Salvar avaliação · escore ${total}</button>
      </div>
    </form>
  </div>
  ${tabbar("assess")}`;
}

function viewPatient() {
  const p = getPatient(state.patientId);
  if (!p) { state.route = "dashboard"; return viewDashboard(); }
  const all = assessmentsOf(p.id);
  const ivs = interventionsOf(p.id);
  const period = state.period;
  const inP = inPeriod(all, period);
  const scores = inP.map((a) => a.total);
  const last = all[0] || null;
  const avg = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : "—";
  const peak = scores.length ? Math.max(...scores) : "—";
  const lvl = last ? painLevel(last.total) : null;

  const timeline = [
    ...all.map((a) => ({ kind: "a", at: a.at, item: a })),
    ...ivs.map((iv) => ({ kind: "i", at: iv.at, item: iv })),
  ].sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 60);

  return `
  ${topbar(p.name, "dashboard", `
    <button class="btn btn-icon btn-ghost" data-action="edit-patient" aria-label="Editar RN">${I.edit}</button>
    <button class="btn btn-icon btn-ghost" data-action="ask-delete-patient" aria-label="Excluir RN" style="color:var(--color-danger)">${I.trash}</button>`)}
  <div class="screen-pad">
    <div class="card elev-md" style="flex-direction:row;align-items:center;gap:var(--space-4)">
      ${gaugeSVG(last ? last.total : 0, NIPS.max, 104)}
      <div style="flex:1;min-width:0">
        <div class="card-title">${esc(p.name)}</div>
        <div class="card-body">${p.bed ? "Leito " + esc(p.bed) + " · " : ""}${esc(lifeLabel(p.birthDate))} · ${p.birthWeight} g<br>
          <span style="font-size:12px">Pront. ${esc(p.record)} · Nasc. ${fmtDate(p.birthDate)}${p.admissionDate ? " · Adm. " + fmtDate(p.admissionDate) : ""}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
          ${last
            ? `<span class="tag tag-pain-${lvl.key}">● ${lvl.label} · ${timeAgo(last.at)}</span>`
            : `<span class="tag tag-neutral">sem avaliações</span>`}
          ${(() => { const gc = gestClassification(p.gestWeeks, p.gestDays); return gc ? `<span class="tag" style="background:color-mix(in oklch, ${gc.tone} 16%, transparent);color:${gc.tone}">IG ${esc(gestLabel(p.gestWeeks, p.gestDays))} · ${esc(gc.label)}</span>` : ""; })()}
        </div>
      </div>
    </div>

    ${last && lvl.key === "severe" ? `<div class="alert alert-danger" role="alert">${I.warn}<div><b>Dor não controlada.</b> Considere intervenção e reavaliação em 30 min.</div></div>` : ""}
    ${last && lvl.key === "moderate" ? `<div class="alert alert-warning">${I.warn}<div><b>Escore &gt;3 indica dor.</b> Avaliar medidas de conforto/analgesia.</div></div>` : ""}

    <div class="card elev-sm" style="gap:var(--space-3)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);flex-wrap:wrap">
        <h3 style="margin:0">Evolução da dor</h3>
        <div class="seg" style="min-width:220px" role="radiogroup" aria-label="Período">
          ${[7, 14, 30].map((d) => `<label class="seg-opt" style="min-height:38px"><input type="radio" name="period" value="${d}" ${period === d ? "checked" : ""} data-action="period">${d}d</label>`).join("")}
        </div>
      </div>
      <div class="chart-wrap">${chartSVG(all, period)}</div>
      <div class="summary-grid">
        <div class="card" style="align-items:center;text-align:center;padding:var(--space-3)">
          <div class="card-kicker">Última</div>
          <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:22px;color:${last ? painLevel(last.total).tone : "var(--color-text-muted)"}">${last ? last.total : "—"}</div>
          <div style="font-size:11px;color:var(--color-text-muted)">${last ? timeAgo(last.at) : "sem registro"}</div>
        </div>
        <div class="card" style="align-items:center;text-align:center;padding:var(--space-3)">
          <div class="card-kicker">Pico ${period}d</div>
          <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:22px;color:${scores.length ? painLevel(peak).tone : "var(--color-text-muted)"}">${peak}</div>
          <div style="font-size:11px;color:var(--color-text-muted)">${scores.length} avaliações</div>
        </div>
        <div class="card" style="align-items:center;text-align:center;padding:var(--space-3)">
          <div class="card-kicker">Média ${period}d</div>
          <div class="tnum" style="font-family:var(--font-heading);font-weight:700;font-size:22px">${avg}</div>
          <div style="font-size:11px;color:var(--color-text-muted)">escala 0–${NIPS.max}</div>
        </div>
      </div>
    </div>

    <div class="icon-btn-row">
      <button class="btn btn-primary" style="flex:1" data-action="assess-for">${I.assess} Avaliar agora</button>
      <button class="btn btn-secondary" style="flex:1" data-action="open-intervention">${I.plus} Intervenção</button>
    </div>
    <div class="icon-btn-row">
      <button class="btn btn-ghost btn-sm" style="flex:1" data-action="export-patient">${I.download} CSV</button>
      <button class="btn btn-ghost btn-sm" style="flex:1" data-action="print-patient">${I.print} Relatório (PDF)</button>
    </div>

    <div>
      <h3 style="margin-bottom:var(--space-3)">Linha do tempo</h3>
      ${timeline.length ? `<div style="display:flex;flex-direction:column">
        ${timeline.map((t, i) => {
          if (t.kind === "a") {
            const a = t.item, l = painLevel(a.total);
            const ctx = CONTEXTS.find((c) => c.key === a.context);
            const nat = natureTag(a.procedureNature);
            const extras = [(a.condutas || []).join(", "), a.med].filter(Boolean).join(" · ");
            return `<div style="display:flex;gap:var(--space-3);padding-bottom:var(--space-4);position:relative">
              <div style="display:flex;flex-direction:column;align-items:center">
                <div style="width:11px;height:11px;border-radius:50%;background:${l.tone};flex:none;margin-top:4px"></div>
                ${i < timeline.length - 1 ? `<div style="width:2px;flex:1;background:var(--color-divider);margin-top:2px"></div>` : ""}
              </div>
              <div style="flex:1;min-width:0">
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
                  <span style="font-family:var(--font-heading);font-weight:600;font-size:14px">${a.scale} · escore ${a.total} <span style="font-weight:500;color:${l.tone}">(${l.label})</span></span>
                  <span class="tnum" style="font-size:12px;color:var(--color-text-muted);flex:none">${fmtDateTime(a.at)}</span>
                </div>
                <div style="font-size:13px;color:var(--color-text-muted);margin-top:2px">${ctx ? esc(ctx.label) : ""}${a.procedure ? " — " + esc(a.procedure) : ""}${extras ? "<br>Condutas: " + esc(extras) : ""}${a.obs ? "<br>" + esc(a.obs) : ""}</div>
                ${nat ? `<span class="tag ${nat.cls}" style="margin-top:4px;font-size:11px;padding:3px 9px">● ${esc(nat.label)}</span>` : ""}
                <div style="font-size:11px;color:var(--color-text-muted);margin-top:2px">${esc(a.by)}</div>
              </div>
            </div>`;
          }
          const iv = t.item;
          return `<div style="display:flex;gap:var(--space-3);padding-bottom:var(--space-4);position:relative">
            <div style="display:flex;flex-direction:column;align-items:center">
              <div style="width:11px;height:11px;border-radius:50%;background:var(--color-accent-2-500);flex:none;margin-top:4px"></div>
              ${i < timeline.length - 1 ? `<div style="width:2px;flex:1;background:var(--color-divider);margin-top:2px"></div>` : ""}
            </div>
            <div style="flex:1;min-width:0">
              <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
                <span style="font-family:var(--font-heading);font-weight:600;font-size:14px;color:var(--color-accent-2-700)">Intervenção</span>
                <span class="tnum" style="font-size:12px;color:var(--color-text-muted);flex:none">${fmtDateTime(iv.at)}</span>
              </div>
              <div style="font-size:13px;color:var(--color-text-muted);margin-top:2px">${esc([(iv.items || []).join(", "), iv.med].filter(Boolean).join(" · ") || "—")}${iv.obs ? "<br>" + esc(iv.obs) : ""}</div>
              <div style="font-size:11px;color:var(--color-text-muted);margin-top:2px">${esc(iv.by)}</div>
            </div>
          </div>`;
        }).join("")}
      </div>` : `<p class="text-muted">Nenhum registro ainda. Faça a primeira avaliação.</p>`}
    </div>
  </div>
  ${tabbar("dashboard")}`;
}

function viewSettings() {
  const bk = Storage.backupInfo();
  return `
  ${topbar("Ajustes", null)}
  <div class="screen-pad">
    <div class="card elev-md" style="align-items:center;text-align:center;gap:var(--space-3);padding:var(--space-6) var(--space-4)">
      <div style="width:72px;height:72px;border-radius:50%;background:var(--gradient-accent);color:#fff;display:flex;align-items:center;justify-content:center;font-family:var(--font-heading);font-weight:700;font-size:26px" aria-hidden="true">
        ${esc(DB.session.evaluator.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase())}
      </div>
      <div>
        <div class="card-title">${esc(DB.session.evaluator)}</div>
        <div class="card-body">Assinatura ativa nas avaliações · ${esc(DB.session.unit)}</div>
      </div>
    </div>

    <div class="card elev-sm">
      <label class="choice" style="justify-content:space-between;width:100%">Modo escuro (plantão noturno)
        <span class="switch"><input type="checkbox" id="sw-theme" ${DB.settings.theme === "dark" ? "checked" : ""}><span class="track"></span><span class="thumb"></span></span>
      </label>
    </div>
    <div class="card elev-sm">
      <label class="choice" style="justify-content:space-between;width:100%">Alertar dor não controlada
        <span class="switch"><input type="checkbox" id="sw-alert" ${DB.settings.alertSevere ? "checked" : ""}><span class="track"></span><span class="thumb"></span></span>
      </label>
    </div>

    <div class="card elev-sm" style="gap:var(--space-3)">
      <div class="card-kicker">Dados</div>
      <button class="list-tap" data-action="export-all"><span>Exportar tudo (CSV)</span><span style="color:var(--color-text-muted)">${I.download}</span></button>
      <div style="height:1px;background:var(--color-divider)"></div>
      ${bk ? `<button class="list-tap" data-action="restore-backup"><span>Restaurar backup<br><span style="font-size:12px;color:var(--color-text-muted)">${fmtDateTime(bk.at)} · ${esc(bk.reason)}</span></span><span style="color:var(--color-text-muted)">↺</span></button>
      <div style="height:1px;background:var(--color-divider)"></div>` : ""}
      <button class="list-tap" data-action="ask-clear" style="color:var(--color-danger)"><span>Apagar todos os dados</span><span>${I.trash}</span></button>
    </div>

    <div class="alert alert-info">${I.info}<div>Todos os dados ficam <b>apenas neste dispositivo</b> (LocalStorage). Nada é enviado a servidores.</div></div>

    <button class="btn btn-ghost btn-block" data-action="logout">Encerrar plantão</button>
    <div style="text-align:center;font-size:12px;color:var(--color-text-muted)">Acalanto v${APP_VERSION} · atualizado em ${fmtDate(APP_BUILD)}<br>Escala ${NIPS.label}</div>
  </div>
  ${tabbar("settings")}`;
}

/* ---------- Diálogos ---------- */
function dialogHTML() {
  const d = state.dialog;
  if (!d) return "";
  if (d.kind === "confirm") {
    return `<div class="dialog-backdrop" data-action="dialog-dismiss">
      <div class="dialog elev-lg" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
        <div class="dialog-title" id="dlg-title">${esc(d.title)}</div>
        <div class="dialog-body">${d.body}</div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" data-action="dialog-dismiss">Cancelar</button>
          <button class="btn ${d.danger ? "btn-danger" : "btn-primary"}" style="flex:1" data-action="dialog-confirm" autofocus>${esc(d.confirmLabel || "Confirmar")}</button>
        </div>
      </div>
    </div>`;
  }
  if (d.kind === "intervention") {
    return `<div class="dialog-backdrop" data-action="dialog-dismiss">
      <div class="dialog elev-lg" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
        <div class="dialog-title" id="dlg-title">Registrar intervenção</div>
        <form id="iv-form" class="dialog-body" style="display:flex;flex-direction:column;gap:var(--space-4)" novalidate>
          <div class="seg" role="radiogroup" aria-label="Tipo">
            <label class="seg-opt"><input type="radio" name="ivtipo" value="naofarmaco" checked>Não farmacológica</label>
            <label class="seg-opt"><input type="radio" name="ivtipo" value="farmaco">Farmacológica</label>
          </div>
          <div id="iv-nf" style="display:flex;flex-direction:column;gap:8px">
            ${CONDUTAS_NF.map((c) => `<label class="choice"><input type="checkbox" name="ivitem" value="${esc(c)}"><span class="mark square"></span>${esc(c)}</label>`).join("")}
          </div>
          <div id="iv-f" class="field" hidden>
            <label for="iv-med">Medicação e dose</label>
            <input id="iv-med" class="input" maxlength="120" placeholder="Ex: Paracetamol 10 mg/kg VO">
          </div>
          <div class="field">
            <label for="iv-obs">Observações</label>
            <textarea id="iv-obs" class="input" maxlength="400" placeholder="Resposta esperada, horário de reavaliação…"></textarea>
          </div>
        </form>
        <div class="dialog-actions">
          <button class="btn btn-ghost" data-action="dialog-dismiss">Cancelar</button>
          <button class="btn btn-primary" style="flex:1" data-action="iv-save">Salvar intervenção</button>
        </div>
      </div>
    </div>`;
  }
  return "";
}

function openConfirm(opts) { state.dialog = Object.assign({ kind: "confirm" }, opts); render(); }
function closeDialog() { state.dialog = null; render(); }

/* ---------- Render ---------- */
const app = $("#app");
function render() {
  document.documentElement.setAttribute("data-theme", DB.settings.theme === "dark" ? "dark" : "light");
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", DB.settings.theme === "dark" ? "#1c1a22" : "#faf6f0");

  let html = "";
  switch (state.route) {
    case "login": html = viewLogin(); break;
    case "dashboard": html = viewDashboard(); break;
    case "patientForm": html = viewPatientForm(); break;
    case "assess": html = viewAssess(); break;
    case "patient": html = viewPatient(); break;
    case "settings": html = viewSettings(); break;
    default: state.route = DB.session ? "dashboard" : "login"; html = DB.session ? viewDashboard() : viewLogin();
  }
  app.innerHTML = `<div class="shell">${html}</div>${dialogHTML()}`;
  bindDirect();
  revealObserve();
  const dlg = $(".dialog"); if (dlg) { const f = $("[autofocus]", dlg) || $("button", dlg); if (f) f.focus(); }
}

function revealObserve() {
  const els = $$(".reveal");
  if (!els.length) return;
  const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-visible"); io.unobserve(e.target); } }), { threshold: 0.12 });
  els.forEach((el) => io.observe(el));
}

/* ---------- Ações / ligação de eventos ---------- */
function bindDirect() {
  // Login
  const lf = $("#login-form");
  if (lf) lf.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#ev-name").value.trim();
    const err = $("#ev-err");
    if (name.length < 2) { err.hidden = false; $("#ev-name").classList.add("is-invalid"); $("#ev-name").focus(); return; }
    const unit = (lf.querySelector('input[name="unidade"]:checked') || {}).value || "UTI Neo A";
    DB.session = { evaluator: name, unit };
    persist();
    go("dashboard");
    toast(`Plantão iniciado · ${name}`);
  });

  // Formulário de paciente
  const pf = $("#patient-form");
  if (pf) {
    const gestPreview = () => {
      const w = parseInt($("#pf-gest-w").value, 10);
      const d = parseInt($("#pf-gest-d").value, 10) || 0;
      const box = $("#pf-gest-preview");
      if (!box) return;
      if (isNaN(w)) { box.innerHTML = ""; return; }
      const cls = gestClassification(w, d);
      box.innerHTML = cls ? `<span class="tag" style="background:color-mix(in oklch, ${cls.tone} 16%, transparent);color:${cls.tone}">● ${esc(cls.label)} · ${esc(gestLabel(w, d))}</span>` : "";
    };
    $("#pf-gest-w").addEventListener("input", gestPreview);
    $("#pf-gest-d").addEventListener("input", gestPreview);
    gestPreview();

    pf.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("#pf-name").value.trim();
      const record = $("#pf-record").value.trim();
      const birth = $("#pf-birth").value;
      const adm = $("#pf-adm").value;
      const weight = parseInt($("#pf-weight").value, 10);
      const bed = $("#pf-bed").value.trim();
      const gestWeeks = parseInt($("#pf-gest-w").value, 10);
      const gestDaysRaw = $("#pf-gest-d").value.trim();
      const gestDays = gestDaysRaw === "" ? 0 : parseInt(gestDaysRaw, 10);
      const today = new Date().toISOString().slice(0, 10);

      const errs = {};
      if (name.length < 2) errs.name = true;
      const dup = DB.patients.find((p) => p.record.toLowerCase() === record.toLowerCase() && p.id !== state.editId);
      if (!record || dup) errs.record = true;
      if (!birth || birth > today) errs.birth = true;
      if (adm && (adm > today || (birth && adm < birth))) errs.adm = true;
      if (!(weight >= 300 && weight <= 6000)) errs.weight = true;
      if (!(gestWeeks >= 20 && gestWeeks <= 44) || isNaN(gestDays) || gestDays < 0 || gestDays > 6) errs.gest = true;

      ["name", "record", "birth", "adm", "weight"].forEach((k) => {
        const errEl = pf.querySelector(`[data-err="${k}"]`);
        const input = $("#pf-" + (k === "birth" ? "birth" : k === "adm" ? "adm" : k));
        if (errEl) errEl.hidden = !errs[k];
        if (input) input.classList.toggle("is-invalid", !!errs[k]);
      });
      const gestErrEl = pf.querySelector('[data-err="gest"]');
      if (gestErrEl) gestErrEl.hidden = !errs.gest;
      $("#pf-gest-w").classList.toggle("is-invalid", !!errs.gest);
      $("#pf-gest-d").classList.toggle("is-invalid", !!errs.gest);
      if (Object.keys(errs).length) { toast("Corrija os campos destacados"); return; }

      const now = new Date().toISOString();
      if (state.editId) {
        const p = getPatient(state.editId);
        Object.assign(p, { name, record, birthDate: birth, admissionDate: adm || null, birthWeight: weight, bed, gestWeeks, gestDays, updatedAt: now });
        persist(); toast("RN atualizado");
        go("patient", { patientId: p.id });
      } else {
        const p = { id: uid(), name, record, birthDate: birth, admissionDate: adm || null, birthWeight: weight, bed, gestWeeks, gestDays, createdAt: now, updatedAt: now };
        DB.patients.push(p);
        persist(); toast("RN cadastrado");
        go("patient", { patientId: p.id });
      }
    });
  }

  // Formulário final da avaliação
  const af = $("#assess-final");
  if (af) {
    const a = state.assess;
    const syncProc = () => {
      const ctx = (af.querySelector('input[name="ctx"]:checked') || {}).value;
      state.assess.context = ctx;
    };
    af.querySelectorAll('input[name="ctx"]').forEach((r) => r.addEventListener("change", syncProc));

    const procSelect = $("#af-proc-select");
    const procOtherWrap = $("#proc-other-wrap");
    const procOtherInput = $("#af-proc-other");
    const natureBox = $("#proc-nature-tag");
    const refreshNatureTag = () => {
      const nat = natureTag(a.procedureNature);
      natureBox.innerHTML = nat ? `<span class="tag ${nat.cls}">● ${esc(nat.label)}</span>` : "";
    };
    const syncSelect = () => {
      const v = procSelect.value;
      if (v === PROCEDURE_OUTRO) {
        procOtherWrap.hidden = false;
        a.procedure = procOtherInput.value.trim();
        a.procedureNature = null;
      } else {
        procOtherWrap.hidden = true;
        a.procedure = v;
        a.procedureNature = v ? procedureNature(v) : null;
      }
      refreshNatureTag();
    };
    procSelect.addEventListener("change", syncSelect);
    procOtherInput.addEventListener("input", () => { a.procedure = procOtherInput.value.trim(); a.procedureNature = null; refreshNatureTag(); });
    syncProc(); syncSelect();

    $$('#assess-final input[name="conduta"]').forEach((c) => c.addEventListener("change", () => {
      a.condutas = $$('#assess-final input[name="conduta"]:checked').map((x) => x.value);
    }));
    $("#af-med").addEventListener("input", (e) => { a.med = e.target.value; });
    $("#af-obs").addEventListener("input", (e) => { a.obs = e.target.value; });

    af.addEventListener("submit", (e) => {
      e.preventDefault();
      const total = NIPS.params.reduce((s, pr) => s + (a.values[pr.key] || 0), 0);
      const ctx = (af.querySelector('input[name="ctx"]:checked') || {}).value || "espontaneo";
      const procedure = (a.procedure || "").trim();
      const procNature = procedure ? a.procedureNature : null;
      const rec = {
        id: uid(), patientId: a.patientId, at: new Date().toISOString(),
        scale: NIPS.key, values: Object.assign({}, a.values), total,
        context: ctx,
        procedure, procedureNature: procNature,
        condutas: $$('#assess-final input[name="conduta"]:checked').map((c) => c.value),
        med: $("#af-med").value.trim(),
        obs: $("#af-obs").value.trim(),
        by: DB.session.evaluator,
      };
      DB.assessments.push(rec);
      persist();
      const pid = a.patientId;
      state.assess = null;
      toast(`Avaliação NIPS salva · escore ${total} (${painLevel(total).label})`);
      go("patient", { patientId: pid });
    });
  }

  // Diálogo de intervenção
  const ivf = $("#iv-form");
  if (ivf) {
    const sync = () => {
      const t = (ivf.querySelector('input[name="ivtipo"]:checked') || {}).value;
      $("#iv-nf").hidden = t !== "naofarmaco";
      $("#iv-f").hidden = t !== "farmaco";
    };
    ivf.querySelectorAll('input[name="ivtipo"]').forEach((r) => r.addEventListener("change", sync));
    sync();
  }

  // Ajustes — switches
  const swTheme = $("#sw-theme");
  if (swTheme) swTheme.addEventListener("change", () => {
    DB.settings.theme = swTheme.checked ? "dark" : "light";
    persist(); render();
    toast(swTheme.checked ? "Modo escuro ativado" : "Modo claro ativado");
  });
  const swAlert = $("#sw-alert");
  if (swAlert) swAlert.addEventListener("change", () => {
    DB.settings.alertSevere = swAlert.checked;
    persist(); toast(swAlert.checked ? "Alertas ativados" : "Alertas desativados");
  });

  // Período do gráfico
  $$('input[name="period"]').forEach((r) => r.addEventListener("change", () => {
    state.period = parseInt(r.value, 10); render();
  }));
}

/* Delegação global de cliques */
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const act = el.dataset.action;

  switch (act) {
    case "nav": go(el.dataset.to); break;
    case "tab": {
      const to = el.dataset.to;
      if (to === "assess" && state.route !== "assess") state.assess = null;
      go(to);
      break;
    }
    case "new-patient": go("patientForm", { editId: null }); break;
    case "open-patient": go("patient", { patientId: el.dataset.id, period: 7 }); break;
    case "edit-patient": go("patientForm", { editId: state.patientId }); break;

    case "assess-pick":
      state.assess = { patientId: el.dataset.id, step: 0, values: {}, condutas: [] };
      render();
      break;
    case "assess-for":
      state.assess = { patientId: state.patientId, step: 0, values: {}, condutas: [] };
      go("assess");
      break;
    case "nips-set": {
      const a = state.assess;
      a.values[NIPS.params[a.step].key] = parseInt(el.dataset.val, 10);
      render();
      break;
    }
    case "assess-next": {
      const a = state.assess;
      if (a.values[NIPS.params[a.step].key] === undefined) return;
      a.step += 1; render();
      break;
    }
    case "assess-back": {
      const a = state.assess;
      if (a.step > 0) { a.step -= 1; render(); }
      break;
    }
    case "assess-cancel":
      openConfirm({
        title: "Descartar avaliação?",
        body: "Os parâmetros preenchidos serão perdidos.",
        confirmLabel: "Descartar", danger: true,
        onConfirm: () => { state.assess = null; state.dialog = null; go("dashboard"); },
      });
      break;

    case "period": break; // tratado no bindDirect

    case "open-intervention": state.dialog = { kind: "intervention" }; render(); break;
    case "iv-save": {
      const t = ($('input[name="ivtipo"]:checked') || {}).value || "naofarmaco";
      const items = $$('#iv-form input[name="ivitem"]:checked').map((c) => c.value);
      const med = $("#iv-med") ? $("#iv-med").value.trim() : "";
      const obs = $("#iv-obs").value.trim();
      if (t === "naofarmaco" && !items.length) { toast("Selecione ao menos uma medida"); return; }
      if (t === "farmaco" && !med) { toast("Informe a medicação e dose"); $("#iv-med").classList.add("is-invalid"); return; }
      DB.interventions.push({
        id: uid(), patientId: state.patientId, at: new Date().toISOString(),
        type: t, items: t === "naofarmaco" ? items : [], med: t === "farmaco" ? med : "", obs,
        by: DB.session.evaluator,
      });
      persist();
      state.dialog = null; render();
      toast("Intervenção registrada");
      break;
    }

    case "ask-delete-patient": {
      const p = getPatient(state.patientId);
      const n = assessmentsOf(p.id).length + interventionsOf(p.id).length;
      openConfirm({
        title: "Excluir RN?",
        body: `<b>${esc(p.name)}</b> e seus <b>${n} registro(s)</b> serão removidos. Um backup automático será criado antes.`,
        confirmLabel: "Excluir", danger: true,
        onConfirm: () => {
          Storage.backup(DB, `antes de excluir ${p.name}`);
          DB.patients = DB.patients.filter((x) => x.id !== p.id);
          DB.assessments = DB.assessments.filter((x) => x.patientId !== p.id);
          DB.interventions = DB.interventions.filter((x) => x.patientId !== p.id);
          persist();
          state.dialog = null;
          toast("RN excluído (backup criado)");
          go("dashboard");
        },
      });
      break;
    }

    case "export-patient": {
      const p = getPatient(state.patientId);
      downloadCSV([p], `acalanto_${p.record}_${new Date().toISOString().slice(0, 10)}.csv`);
      break;
    }
    case "print-patient": printReport(getPatient(state.patientId), state.period); break;
    case "export-all":
      if (!DB.patients.length) { toast("Nenhum dado para exportar"); break; }
      downloadCSV(DB.patients, `acalanto_completo_${new Date().toISOString().slice(0, 10)}.csv`);
      break;

    case "restore-backup":
      openConfirm({
        title: "Restaurar backup?",
        body: "Os dados atuais serão substituídos pelo backup salvo.",
        confirmLabel: "Restaurar",
        onConfirm: () => {
          const data = Storage.restoreBackup();
          if (data) {
            Object.keys(DB).forEach((k) => delete DB[k]);
            Object.assign(DB, data);
            persist();
            state.dialog = null;
            toast("Backup restaurado");
            go(DB.session ? "settings" : "login");
          } else { toast("Backup inválido"); closeDialog(); }
        },
      });
      break;

    case "ask-clear":
      openConfirm({
        title: "Apagar todos os dados?",
        body: `Serão removidos <b>${DB.patients.length} RN(s)</b> e <b>${DB.assessments.length + DB.interventions.length} registro(s)</b>. Esta é a 1ª de 2 confirmações.`,
        confirmLabel: "Continuar", danger: true,
        onConfirm: () => {
          openConfirm({
            title: "Confirmação final",
            body: "Ação <b>irreversível</b> (um backup automático será mantido). Deseja realmente apagar tudo?",
            confirmLabel: "Apagar tudo", danger: true,
            onConfirm: () => {
              Storage.backup(DB, "antes de apagar tudo");
              const session = DB.session, settings = DB.settings;
              Object.keys(DB).forEach((k) => delete DB[k]);
              Object.assign(DB, Storage.fresh(), { session, settings });
              persist();
              state.dialog = null;
              toast("Dados apagados (backup criado)");
              go("dashboard");
            },
          });
        },
      });
      break;

    case "logout":
      openConfirm({
        title: "Encerrar plantão?",
        body: "Os dados dos pacientes permanecem salvos neste dispositivo.",
        confirmLabel: "Encerrar",
        onConfirm: () => { DB.session = null; persist(); state.dialog = null; go("login"); },
      });
      break;

    case "dialog-confirm": {
      const cb = state.dialog && state.dialog.onConfirm;
      if (cb) cb(); else closeDialog();
      break;
    }
    case "dialog-dismiss":
      if (e.target === el || e.target.closest("button") === el) closeDialog();
      break;
  }
});

/* Backdrop: fechar só ao clicar fora do diálogo */
document.addEventListener("mousedown", (e) => {
  const bd = e.target.classList && e.target.classList.contains("dialog-backdrop");
  if (bd) closeDialog();
});
/* Esc fecha diálogo */
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.dialog) closeDialog();
});

/* Parallax suave na tela de login (respeita reduced-motion) */
if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  window.addEventListener("mousemove", (e) => {
    if (state.route !== "login") return;
    const dx = (e.clientX / window.innerWidth - 0.5), dy = (e.clientY / window.innerHeight - 0.5);
    $$(".parallax-blob").forEach((b, i) => {
      const depth = 0.15 + i * 0.1;
      b.style.transform = `translate(${dx * 40 * depth}px, ${dy * 40 * depth}px)`;
    });
  }, { passive: true });
}

/* ---------- Inicialização ---------- */
render();
if (boot.warn) setTimeout(() => toast(boot.warn), 400);
log.info(`[acalanto] v${APP_VERSION} · schema ${SCHEMA} · pronto`);
