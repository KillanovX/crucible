// Motor de agendamento e fila noturna com respeito ao reset de janela de 5h de cota (Claude/Codex/Antigravity) e relógio injetável.
function parseHHMM(str) {
  const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function isInsideWindow(nowDateOrMs, startHHMM, endHHMM) {
  const startMin = parseHHMM(startHHMM);
  const endMin = parseHHMM(endHHMM);
  if (startMin == null || endMin == null) return true;
  if (startMin === endMin) return true;
  const d = nowDateOrMs instanceof Date ? nowDateOrMs : new Date(nowDateOrMs);
  const nowMin = d.getHours() * 60 + d.getMinutes();
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

function nextWindowOpenTs(nowDateOrMs, startHHMM, endHHMM) {
  const ms = nowDateOrMs instanceof Date ? nowDateOrMs.getTime() : Number(nowDateOrMs);
  if (isInsideWindow(ms, startHHMM, endHHMM)) return ms;
  const startMin = parseHHMM(startHHMM);
  if (startMin == null) return ms;
  const d = new Date(ms);
  const h = Math.floor(startMin / 60);
  const m = startMin % 60;
  const cand = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0);
  if (cand.getTime() <= ms) cand.setDate(cand.getDate() + 1);
  return cand.getTime();
}

function parseResetsAtMs(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n > 1e12 ? n : n * 1000;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : null;
}

function providerPrimaryUtilization(provider, latestQuota, nowMs) {
  const q = latestQuota?.[provider];
  if (!q) return null;
  if (provider === 'claude') {
    const w = q.windows?.five_hour;
    if (!w || typeof w.utilization !== 'number') return null;
    const resetsAtMs = parseResetsAtMs(w.resetsAt);
    const expired = resetsAtMs != null && resetsAtMs <= nowMs;
    return { utilization: expired ? 0 : Math.max(0, Math.min(1, w.utilization)), resetsAtMs, expired };
  }
  if (provider === 'codex') {
    const windows = q.windows || {};
    const w = windows['codex.primary'] || Object.values(windows)[0];
    if (!w || typeof w.utilization !== 'number') return null;
    const resetsAtMs = parseResetsAtMs(w.resetsAt);
    const expired = resetsAtMs != null && resetsAtMs <= nowMs;
    return { utilization: expired ? 0 : Math.max(0, Math.min(1, w.utilization)), resetsAtMs, expired };
  }
  if (provider === 'antigravity') {
    const pools = q.pools || {};
    const p = pools['gemini-5h'] || pools['3p-5h'] || Object.values(pools)[0];
    if (!p) return null;
    let util = null;
    if (typeof p.remaining_fraction === 'number') util = Math.max(0, Math.min(1, 1 - p.remaining_fraction));
    else if (typeof p.utilization === 'number') util = Math.max(0, Math.min(1, p.utilization));
    if (util == null) return null;
    const resetsAtMs = parseResetsAtMs(p.resetsAt || p.reset_time);
    const expired = resetsAtMs != null && resetsAtMs <= nowMs;
    return { utilization: expired ? 0 : util, resetsAtMs, expired };
  }
  return null;
}

function checkQuotaReadiness(providersNeeded = [], latestQuota = {}, quotaPolicy = {}, nowMs = Date.now()) {
  const pauseAtPct = Math.max(10, Math.min(100, Number(quotaPolicy?.pauseAtPct ?? 85)));
  const resumeMarginMin = Math.max(0, Math.min(60, Number(quotaPolicy?.resumeMarginMin ?? 2)));
  const uniqueProviders = [...new Set((providersNeeded || []).filter(Boolean))];
  let needsRefresh = false;

  for (const prov of uniqueProviders) {
    const info = providerPrimaryUtilization(prov, latestQuota, nowMs);
    if (!info) continue;
    if (info.expired) {
      needsRefresh = true;
      continue;
    }
    const pctUsed = info.utilization * 100;
    if (pctUsed >= pauseAtPct) {
      const waitUntilMs = info.resetsAtMs
        ? info.resetsAtMs + resumeMarginMin * 60000
        : nowMs + 15 * 60000;
      return {
        ready: false,
        provider: prov,
        utilizationPct: Math.round(pctUsed),
        waitUntilMs,
        needsRefresh: false,
        reason: `Cota ${prov} em ${Math.round(pctUsed)}% (limite ${pauseAtPct}%). Aguardando reinício da janela.`,
      };
    }
  }
  return { ready: true, needsRefresh };
}

function nextResetWaitMs(providersNeeded = [], latestQuota = {}, quotaPolicy = {}, nowMs = Date.now()) {
  const resumeMarginMin = Math.max(0, Math.min(60, Number(quotaPolicy?.resumeMarginMin ?? 2)));
  const uniqueProviders = [...new Set((providersNeeded || []).filter(Boolean))];
  const candidates = [];
  for (const prov of uniqueProviders) {
    const info = providerPrimaryUtilization(prov, latestQuota, nowMs);
    if (info?.resetsAtMs && info.resetsAtMs > nowMs) {
      candidates.push(info.resetsAtMs + resumeMarginMin * 60000);
    }
  }
  if (candidates.length) return Math.min(...candidates);
  return nowMs;
}

function createScheduler({
  store,
  getStore,
  getLatestQuota,
  refreshProviderQuota,
  startRunFromPayload,
  startSuiteFromPayload,
  hasActiveRuns,
  getRun,
  getSuite,
  resumeSuite,
  onUpdate = () => {},
  onNotify = () => {},
  nowFn = () => Date.now(),
  intervalMs = 30000,
}) {
  let timer = null;
  let ticking = false;
  const lastRefreshAt = new Map();
  const st = () => (typeof getStore === 'function' ? getStore() : store);

  const providersOfJob = (job) => {
    const insts = job?.payload?.instances || [];
    return [...new Set(insts.map((i) => i.provider).filter(Boolean))];
  };

  function emitJobs() {
    try { onUpdate(st().listScheduledJobs()); } catch {}
  }

  function recoverOnStart() {
    const nowMs = nowFn();
    const s = st();
    if (!s) return;
    const jobs = s.listScheduledJobs();
    let changed = false;

    for (const job of jobs) {
      if (job.status === 'running') {
        if (job.resultSuiteId) {
          const suite = getSuite?.(job.resultSuiteId);
          if (!suite) {
            st().updateScheduledJob(job.id, { status: 'failed', finishedAt: new Date(nowMs).toISOString(), lastError: 'Suíte associada não encontrada ao reiniciar.' });
            changed = true;
          }
        } else if (job.resultRunId) {
          const run = getRun?.(job.resultRunId);
          if (run?.finishedAt) {
            st().updateScheduledJob(job.id, { status: 'done', finishedAt: run.finishedAt });
            changed = true;
          } else if (!run) {
            st().updateScheduledJob(job.id, { status: 'failed', finishedAt: new Date(nowMs).toISOString(), lastError: 'Execução não encontrada ao reiniciar.' });
            changed = true;
          }
        } else {
          st().updateScheduledJob(job.id, { status: 'paused', lastError: 'Servidor reiniciou antes do disparo.' });
          changed = true;
        }
        continue;
      }

      if (job.status === 'pending' && job.scheduleKind === 'at_time' && job.scheduledAt) {
        const dueMs = Date.parse(job.scheduledAt);
        if (Number.isFinite(dueMs) && dueMs < nowMs) {
          if (job.missedPolicy === 'skip') {
            st().updateScheduledJob(job.id, { status: 'cancelled', finishedAt: new Date(nowMs).toISOString(), lastError: 'Horário agendado passou enquanto o servidor estava desligado.' });
            changed = true;
          } else if (job.missedPolicy === 'pause') {
            st().updateScheduledJob(job.id, { status: 'paused', lastError: 'Horário agendado passou enquanto o servidor estava desligado.' });
            onNotify({ kind: 'schedule_paused', job, message: `Agendamento "${job.title}" pausado: o horário previsto passou com o Crucible fechado.` });
            changed = true;
          }
          // 'run_now': mantém 'pending' para rodar no próximo tick
        }
      }
    }
    if (changed) emitJobs();
  }

  function beforeSuiteAdvance(suiteId) {
    if (!suiteId) return { allow: true };
    const job = st().listScheduledJobs().find((j) => j.resultSuiteId === suiteId && ['running', 'waiting_quota', 'waiting_window'].includes(j.status));
    if (!job) return { allow: true };

    const nowMs = nowFn();
    if (job.scheduleKind === 'window' && !isInsideWindow(nowMs, job.windowStart, job.windowEnd)) {
      const nextMs = nextWindowOpenTs(nowMs, job.windowStart, job.windowEnd);
      const reason = `Fora da janela noturna (${job.windowStart}–${job.windowEnd}). Retomará automaticamente.`;
      const updated = st().updateScheduledJob(job.id, {
        status: 'waiting_window',
        nextCheckAt: new Date(nextMs).toISOString(),
        lastError: reason,
      });
      emitJobs();
      onNotify({ kind: 'schedule_waiting', job: updated, message: `Suíte "${job.title}" pausada até a janela noturna (${job.windowStart}).` });
      return { allow: false, status: 'waiting_window', waitUntilMs: nextMs, reason };
    }

    if (job.quotaPolicy?.enabled !== false) {
      const qRes = checkQuotaReadiness(providersOfJob(job), getLatestQuota?.() || {}, job.quotaPolicy, nowMs);
      if (!qRes.ready) {
        const updated = st().updateScheduledJob(job.id, {
          status: 'waiting_quota',
          nextCheckAt: new Date(qRes.waitUntilMs).toISOString(),
          lastError: qRes.reason,
        });
        emitJobs();
        onNotify({ kind: 'schedule_waiting', job: updated, message: qRes.reason });
        return { allow: false, status: 'waiting_quota', waitUntilMs: qRes.waitUntilMs, reason: qRes.reason };
      }
    }
    return { allow: true };
  }

  async function launchOrResumeJob(job, nowMs) {
    const payload = job.payload || {};
    if (job.resultSuiteId) {
      st().updateScheduledJob(job.id, { status: 'running', nextCheckAt: null, lastError: null });
      emitJobs();
      await resumeSuite?.(job.resultSuiteId);
      onNotify({ kind: 'schedule_resumed', job, message: `Suíte agendada "${job.title}" retomada após aguardar janela/cota.` });
      return;
    }
    const base = st().updateScheduledJob(job.id, {
      status: 'running',
      startedAt: job.startedAt || new Date(nowMs).toISOString(),
      nextCheckAt: null,
      lastError: null,
    });
    emitJobs();
    try {
      if (Array.isArray(payload.promptIds) && payload.promptIds.length > 0) {
        const suite = await startSuiteFromPayload(payload);
        st().updateScheduledJob(job.id, { resultSuiteId: suite.id });
      } else {
        const run = await startRunFromPayload(payload);
        st().updateScheduledJob(job.id, { resultRunId: run.id });
      }
      emitJobs();
      onNotify({ kind: 'schedule_started', job: base, message: `Agendamento "${job.title}" iniciado.` });
    } catch (e) {
      st().updateScheduledJob(job.id, { status: 'failed', finishedAt: new Date(nowMs).toISOString(), lastError: e.message || 'Erro ao iniciar execução.' });
      emitJobs();
      onNotify({ kind: 'schedule_failed', job, message: `Falha ao iniciar "${job.title}": ${e.message}` });
    }
  }

  async function evaluateJobReadiness(job, nowMs) {
    if (job.quotaPolicy?.forceNow) {
      return { ready: true };
    }
    if (job.scheduleKind === 'at_time' && job.scheduledAt) {
      const dueMs = Date.parse(job.scheduledAt);
      if (Number.isFinite(dueMs) && nowMs < dueMs) {
        return { ready: false, keepStatus: 'pending', nextCheckAt: new Date(dueMs).toISOString() };
      }
    }
    if (job.scheduleKind === 'window' && !isInsideWindow(nowMs, job.windowStart, job.windowEnd)) {
      const openMs = nextWindowOpenTs(nowMs, job.windowStart, job.windowEnd);
      return {
        ready: false,
        status: 'waiting_window',
        nextCheckAt: new Date(openMs).toISOString(),
        lastError: `Aguardando janela (${job.windowStart}–${job.windowEnd}).`,
      };
    }
    if (job.scheduleKind === 'on_quota_reset' && job.scheduledAt) {
      const targetMs = Date.parse(job.scheduledAt);
      if (Number.isFinite(targetMs) && nowMs < targetMs) {
        return {
          ready: false,
          status: 'waiting_quota',
          nextCheckAt: new Date(targetMs).toISOString(),
          lastError: 'Aguardando reinício da janela de cota de 5h.',
        };
      }
    }
    if (job.quotaPolicy?.enabled !== false || job.scheduleKind === 'on_quota_reset') {
      const latestQ = getLatestQuota?.() || {};
      const qRes = checkQuotaReadiness(providersOfJob(job), latestQ, job.quotaPolicy, nowMs);
      if (qRes.needsRefresh && refreshProviderQuota) {
        let refreshed = false;
        for (const p of providersOfJob(job)) {
          const prevAt = lastRefreshAt.get(p) || 0;
          if (Math.abs(nowMs - prevAt) < 20000) continue;
          lastRefreshAt.set(p, nowMs);
          refreshed = true;
          try { await refreshProviderQuota(p); } catch {}
        }
        const qAfter = refreshed ? checkQuotaReadiness(providersOfJob(job), getLatestQuota?.() || {}, job.quotaPolicy, nowMs) : qRes;
        if (!qAfter.ready) {
          return { ready: false, status: 'waiting_quota', nextCheckAt: new Date(qAfter.waitUntilMs).toISOString(), lastError: qAfter.reason };
        }
      } else if (!qRes.ready) {
        return { ready: false, status: 'waiting_quota', nextCheckAt: new Date(qRes.waitUntilMs).toISOString(), lastError: qRes.reason };
      }
    }
    return { ready: true };
  }

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const nowMs = nowFn();
      const jobs = st().listScheduledJobs();

      // 1. Verifica jobs em estado 'running'
      let activeRunning = false;
      for (const job of jobs) {
        if (job.status !== 'running') continue;
        if (job.resultSuiteId) {
          const suite = getSuite?.(job.resultSuiteId);
          if (!suite) {
            st().updateScheduledJob(job.id, { status: 'failed', finishedAt: new Date(nowMs).toISOString(), lastError: 'Suíte não encontrada.' });
            emitJobs();
          } else {
            const suiteRuns = (suite.runIds || []).map((rid) => getRun?.(rid)).filter(Boolean);
            const allFinished = suiteRuns.length > 0 && suiteRuns.every((r) => !!r.finishedAt || (!r.held && r.instances.every((i) => !['queued', 'running'].includes(i.status))));
            if (suite.cancelledAt || allFinished) {
              st().updateScheduledJob(job.id, { status: suite.cancelledAt ? 'cancelled' : 'done', finishedAt: new Date(nowMs).toISOString() });
              emitJobs();
              if (!suite.cancelledAt) onNotify({ kind: 'schedule_done', job, message: `Suíte agendada "${job.title}" concluída.` });
            } else {
              activeRunning = true;
            }
          }
        } else if (job.resultRunId) {
          const run = getRun?.(job.resultRunId);
          if (!run) {
            st().updateScheduledJob(job.id, { status: 'failed', finishedAt: new Date(nowMs).toISOString(), lastError: 'Benchmark não encontrado.' });
            emitJobs();
          } else if (run.finishedAt || (!run.held && run.instances.every((i) => !['queued', 'running'].includes(i.status)))) {
            st().updateScheduledJob(job.id, { status: 'done', finishedAt: run.finishedAt || new Date(nowMs).toISOString() });
            emitJobs();
            onNotify({ kind: 'schedule_done', job, message: `Benchmark agendado "${job.title}" concluído.` });
          } else {
            activeRunning = true;
          }
        }
      }
      if (activeRunning) return;

      // 2. Prioriza waiting_quota / waiting_window já iniciados ou prontos, depois pending por ordem de criação
      const candidates = st().listScheduledJobs()
        .filter((j) => ['waiting_quota', 'waiting_window', 'pending'].includes(j.status))
        .sort((a, b) => {
          const pA = a.resultSuiteId || a.resultRunId ? 0 : 1;
          const pB = b.resultSuiteId || b.resultRunId ? 0 : 1;
          if (pA !== pB) return pA - pB;
          return String(a.createdAt).localeCompare(String(b.createdAt));
        });

      for (const job of candidates) {
        if (job.status === 'waiting_window' && job.nextCheckAt && Date.parse(job.nextCheckAt) > nowMs) continue;
        const evalRes = await evaluateJobReadiness(job, nowMs);
        if (!evalRes.ready) {
          if (evalRes.status && (evalRes.status !== job.status || evalRes.nextCheckAt !== job.nextCheckAt || evalRes.lastError !== job.lastError)) {
            st().updateScheduledJob(job.id, {
              status: evalRes.status,
              nextCheckAt: evalRes.nextCheckAt || null,
              lastError: evalRes.lastError || null,
            });
            emitJobs();
          }
          continue;
        }
        // Não inicia um novo job se já existe benchmark manual rodando
        if (!job.resultSuiteId && !job.resultRunId && !job.quotaPolicy?.forceNow && hasActiveRuns?.()) {
          continue;
        }
        if (job.quotaPolicy?.forceNow) {
          const { forceNow: _ignore, ...restPolicy } = job.quotaPolicy;
          st().updateScheduledJob(job.id, { quotaPolicy: restPolicy });
        }
        await launchOrResumeJob(job, nowMs);
        break; // apenas 1 job ativo por vez
      }
    } finally {
      ticking = false;
    }
  }

  function start() {
    recoverOnStart();
    if (timer) clearInterval(timer);
    timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return {
    start,
    stop,
    tick,
    recoverOnStart,
    beforeSuiteAdvance,
  };
}

module.exports = {
  parseHHMM,
  isInsideWindow,
  nextWindowOpenTs,
  parseResetsAtMs,
  providerPrimaryUtilization,
  checkQuotaReadiness,
  nextResetWaitMs,
  createScheduler,
};
