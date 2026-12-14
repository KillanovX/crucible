// Gravação de áudio PCM 16 kHz mono (WAV) e controlador de ditado local (Whisper) para o Crucible.
// Sem dependências externas: gera WAV compatível diretamente com whisper-cli sem precisar de ffmpeg.
(function (root) {
  const TARGET_RATE = 16000;
  const MAX_RECORD_MS = 180000; // 3 minutos
  const MIN_RECORD_MS = 250;

  const ICON_MIC = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="2" width="5" height="8" rx="2.5"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M5.5 14.5h5"/></svg>';
  const ICON_STOP = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1"/></svg>';

  function downsampleTo16k(floatChunks, inputRate) {
    let totalLen = 0;
    for (const c of floatChunks) totalLen += c.length;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const c of floatChunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    if (!inputRate || inputRate === TARGET_RATE) return merged;
    const ratio = inputRate / TARGET_RATE;
    const outLen = Math.max(1, Math.floor(merged.length / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
      if (end <= start) {
        out[i] = merged[Math.min(start, merged.length - 1)] || 0;
      } else {
        let sum = 0;
        for (let j = start; j < end; j++) sum += merged[j];
        out[i] = sum / (end - start);
      }
    }
    return out;
  }

  function encodeWav16k(floatChunks, inputRate) {
    const samples = downsampleTo16k(floatChunks, inputRate);
    const dataBytes = samples.length * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buf);
    const writeStr = (pos, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);         // PCM chunk size
    view.setUint16(20, 1, true);          // Linear PCM
    view.setUint16(22, 1, true);          // Mono
    view.setUint32(24, TARGET_RATE, true);// 16 kHz
    view.setUint32(28, TARGET_RATE * 2, true); // Byte rate
    view.setUint16(32, 2, true);          // Block align
    view.setUint16(34, 16, true);         // Bits per sample
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    let pos = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      pos += 2;
    }
    return new Uint8Array(buf);
  }

  function uint8ToBase64(bytes) {
    const parts = [];
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step)));
    }
    return btoa(parts.join(''));
  }

  function formatClock(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function insertTextAtCursor(textarea, text) {
    if (!textarea || !text) return;
    const val = textarea.value || '';
    const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : val.length;
    const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : val.length;
    const before = val.slice(0, start);
    const after = val.slice(end);
    const needLeadSpace = before.length > 0 && !/[\s(\[{]$/.test(before);
    const needTrailSpace = after.length > 0 && !/^[\s.,;:!?)\]}]/.test(after);
    const insertion = `${needLeadSpace ? ' ' : ''}${text}${needTrailSpace ? ' ' : ''}`;
    textarea.value = before + insertion + after;
    const caret = before.length + insertion.length;
    try {
      textarea.focus();
      textarea.setSelectionRange(caret, caret);
    } catch {}
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function micErrorMessage(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Permissão de microfone negada. Libere o acesso ao microfone no sistema ou navegador.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Nenhum microfone encontrado neste dispositivo.';
    }
    if (name === 'NotReadableError') {
      return 'Microfone em uso por outro aplicativo.';
    }
    return err?.message || 'Não foi possível iniciar a gravação de áudio.';
  }

  async function startWavCapture({ onLevel, onTick, onAutoStop } = {}) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Captura de microfone indisponível neste ambiente.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    const AudioCtx = root.AudioContext || root.webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('AudioContext indisponível neste ambiente.');
    }

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      try { await ctx.resume(); } catch {}
    }

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    const chunks = [];
    const startedAt = Date.now();
    let closed = false;
    let smoothedLevel = 0;

    processor.onaudioprocess = (ev) => {
      if (closed) return;
      const input = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
      const rms = Math.sqrt(sumSq / Math.max(1, input.length));
      const normalized = Math.min(1, rms * 6.5);
      smoothedLevel = smoothedLevel * 0.55 + normalized * 0.45;
      if (onLevel) onLevel(smoothedLevel);
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    const tickTimer = setInterval(() => {
      if (closed) return;
      const elapsed = Date.now() - startedAt;
      if (onTick) onTick(elapsed);
      if (elapsed >= MAX_RECORD_MS) {
        if (onAutoStop) onAutoStop();
      }
    }, 200);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(tickTimer);
      try { processor.disconnect(); } catch {}
      try { source.disconnect(); } catch {}
      try { silentGain.disconnect(); } catch {}
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
      try { ctx.close(); } catch {}
    };

    return {
      stop() {
        const elapsed = Date.now() - startedAt;
        const rate = ctx.sampleRate || 48000;
        cleanup();
        const wavBytes = encodeWav16k(chunks, rate);
        return {
          wavBase64: uint8ToBase64(wavBytes),
          durationMs: elapsed,
          byteLength: wavBytes.length,
        };
      },
      cancel() {
        cleanup();
      },
    };
  }

  function createController({ api, toast, getStatus, onNeedSetup }) {
    let activeTarget = null; // { button, textarea, cancelBtn, meterWrap, meterFill, statusEl, compact }
    let capture = null;
    let phase = 'idle'; // 'idle' | 'recording' | 'transcribing'

    function resetTargetUi(target) {
      if (!target) return;
      const { button, cancelBtn, meterWrap, meterFill, statusEl, compact } = target;
      button.classList.remove('is-recording', 'is-transcribing');
      button.disabled = false;
      button.setAttribute('aria-pressed', 'false');
      if (compact) {
        button.innerHTML = ICON_MIC;
        button.setAttribute('aria-label', 'Ditar turno por voz (Alt+M)');
        button.title = 'Ditar por voz (Alt+M)';
      } else {
        button.innerHTML = `${ICON_MIC}<span>Ditar</span>`;
        button.setAttribute('aria-label', 'Ditar por voz (Alt+M)');
        button.title = 'Ditar por voz (Alt+M)';
      }
      if (cancelBtn) cancelBtn.classList.add('hidden');
      if (meterWrap) meterWrap.classList.add('hidden');
      if (meterFill) meterFill.style.transform = 'scaleX(0)';
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.classList.remove('is-active', 'is-error');
      }
    }

    function setRecordingUi(target) {
      const { button, cancelBtn, meterWrap, statusEl, compact } = target;
      button.classList.add('is-recording');
      button.classList.remove('is-transcribing');
      button.setAttribute('aria-pressed', 'true');
      if (compact) {
        button.innerHTML = ICON_STOP;
        button.setAttribute('aria-label', 'Parar ditado');
        button.title = 'Parar e transcrever';
      } else {
        button.innerHTML = `${ICON_STOP}<span>Parar</span>`;
        button.setAttribute('aria-label', 'Parar ditado e transcrever');
        button.title = 'Parar e transcrever (Alt+M)';
      }
      if (cancelBtn) cancelBtn.classList.remove('hidden');
      if (meterWrap) meterWrap.classList.remove('hidden');
      if (statusEl) {
        statusEl.textContent = 'Ouvindo 0:00';
        statusEl.classList.add('is-active');
        statusEl.classList.remove('is-error');
      }
    }

    function setTranscribingUi(target) {
      const { button, cancelBtn, meterWrap, statusEl, compact } = target;
      button.classList.remove('is-recording');
      button.classList.add('is-transcribing');
      button.disabled = true;
      button.setAttribute('aria-pressed', 'false');
      if (!compact) button.innerHTML = `${ICON_MIC}<span>Transcrevendo…</span>`;
      if (cancelBtn) cancelBtn.classList.add('hidden');
      if (meterWrap) meterWrap.classList.add('hidden');
      if (statusEl) {
        statusEl.textContent = 'Transcrevendo localmente…';
        statusEl.classList.add('is-active');
        statusEl.classList.remove('is-error');
      }
    }

    function cancel() {
      if (phase !== 'recording') return;
      if (capture) {
        try { capture.cancel(); } catch {}
        capture = null;
      }
      const prev = activeTarget;
      activeTarget = null;
      phase = 'idle';
      resetTargetUi(prev);
    }

    async function stopAndTranscribe() {
      if (phase !== 'recording' || !capture || !activeTarget) return;
      const target = activeTarget;
      const cap = capture;
      capture = null;
      const rec = cap.stop();

      if (rec.durationMs < MIN_RECORD_MS) {
        activeTarget = null;
        phase = 'idle';
        resetTargetUi(target);
        if (target.statusEl) target.statusEl.textContent = 'Gravação muito curta.';
        return;
      }

      phase = 'transcribing';
      setTranscribingUi(target);
      try {
        const res = await api('/api/voice/transcribe', {
          method: 'POST',
          body: { audioBase64: rec.wavBase64 },
        });
        const text = String(res?.text || '').trim();
        resetTargetUi(target);
        if (text) {
          insertTextAtCursor(target.textarea, text);
          const sec = (Math.max(100, Number(res.durationMs) || 0) / 1000).toFixed(1).replace('.', ',');
          if (target.statusEl) target.statusEl.textContent = `Transcrito em ${sec}s`;
          setTimeout(() => {
            if (target.statusEl && target.statusEl.textContent === `Transcrito em ${sec}s`) {
              target.statusEl.textContent = '';
            }
          }, 4000);
        } else {
          if (target.statusEl) target.statusEl.textContent = 'Nenhuma fala detectada.';
        }
      } catch (err) {
        resetTargetUi(target);
        const msg = err?.message || 'Falha ao transcrever o áudio.';
        if (target.statusEl) {
          target.statusEl.textContent = msg;
          target.statusEl.classList.add('is-error');
        }
        toast(msg, 'error');
      } finally {
        activeTarget = null;
        phase = 'idle';
      }
    }

    async function toggle(target) {
      if (phase === 'transcribing') return;
      if (phase === 'recording') {
        if (activeTarget === target) {
          await stopAndTranscribe();
        } else {
          cancel();
        }
        return;
      }

      const st = typeof getStatus === 'function' ? getStatus() : null;
      if (!st || !st.ready) {
        if (typeof onNeedSetup === 'function') onNeedSetup(st, target);
        return;
      }

      activeTarget = target;
      phase = 'recording';
      setRecordingUi(target);
      try {
        capture = await startWavCapture({
          onLevel: (lvl) => {
            if (target.meterFill) {
              target.meterFill.style.transform = `scaleX(${Math.max(0.03, Math.min(1, lvl)).toFixed(3)})`;
            }
          },
          onTick: (ms) => {
            if (target.statusEl) target.statusEl.textContent = `Ouvindo ${formatClock(ms)}`;
          },
          onAutoStop: () => {
            stopAndTranscribe();
          },
        });
      } catch (err) {
        capture = null;
        activeTarget = null;
        phase = 'idle';
        resetTargetUi(target);
        const msg = micErrorMessage(err);
        if (target.statusEl) {
          target.statusEl.textContent = msg;
          target.statusEl.classList.add('is-error');
        }
        toast(msg, 'error');
      }
    }

    function bind(target) {
      if (!target || !target.button || !target.textarea) return null;
      resetTargetUi(target);
      target.button.addEventListener('click', () => toggle(target));
      if (target.cancelBtn) {
        target.cancelBtn.addEventListener('click', () => cancel());
      }
      target.textarea.addEventListener('keydown', (ev) => {
        if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'm') {
          ev.preventDefault();
          toggle(target);
        } else if (ev.key === 'Escape' && phase === 'recording' && activeTarget === target) {
          ev.preventDefault();
          cancel();
        }
      });
      return target;
    }

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && phase === 'recording') {
        cancel();
      }
    });

    return {
      bind,
      toggle,
      cancel,
      stopAndTranscribe,
      isBusy: () => phase !== 'idle',
      getPhase: () => phase,
    };
  }

  root.CrucibleVoice = {
    ICON_MIC,
    ICON_STOP,
    encodeWav16k,
    uint8ToBase64,
    insertTextAtCursor,
    createController,
  };
})(window);
