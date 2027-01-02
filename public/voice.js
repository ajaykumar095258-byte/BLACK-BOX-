const phraseInput = document.querySelector("#voice-phrase");
const enrollButton = document.querySelector("#voice-enroll");
const talkButton = document.querySelector("#voice-talk");
const startButton = document.querySelector("#voice-start");
const stopButton = document.querySelector("#voice-stop");
const voiceStatus = document.querySelector("#voice-status");
const voiceReply = document.querySelector("#voice-reply");
let busy = false;
let listening = false;
let activeAudio = null;
let captureController = null;

function resample(samples, sourceRate, targetRate) {
  if (sourceRate === targetRate) return samples;
  const ratio = sourceRate / targetRate;
  const length = Math.floor(samples.length / ratio);
  const output = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(samples.length - 1, left + 1);
    const blend = position - left;
    output[i] = samples[left] * (1 - blend) + samples[right] * blend;
  }
  return output;
}

function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value < 0 ? value * 32768 : value * 32767, true);
  }
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function capture({ signal } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone capture is unavailable in this browser");
  if (signal?.aborted) throw new DOMException("Capture cancelled", "AbortError");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  if (signal?.aborted) {
    stream.getTracks().forEach(track => track.stop());
    throw new DOMException("Capture cancelled", "AbortError");
  }
  const context = new AudioContext();
  const sourceRate = context.sampleRate;
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  const chunks = [];
  let length = 0;
  const started = performance.now();
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = async () => {
      processor.onaudioprocess = null;
      signal?.removeEventListener("abort", abort);
      try { source.disconnect(); } catch {}
      try { processor.disconnect(); } catch {}
      try { mute.disconnect(); } catch {}
      stream.getTracks().forEach(track => track.stop());
      if (context.state !== "closed") await context.close();
    };
    const finish = async (error) => {
      if (finished) return;
      finished = true;
      try {
        await cleanup();
        if (error) reject(error);
        else {
          const joined = new Float32Array(length);
          let offset = 0;
          for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
          resolve(encodeWav(resample(joined, sourceRate, 16000), 16000));
        }
      } catch (cleanupError) { reject(cleanupError); }
    };
    const abort = () => void finish(new DOMException("Capture cancelled", "AbortError"));
    signal?.addEventListener("abort", abort, { once: true });
    processor.onaudioprocess = event => {
      if (finished) return;
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      chunks.push(data); length += data.length;
      let energy = 0;
      for (const sample of data) energy += sample * sample;
      const rms = Math.sqrt(energy / data.length);
      const now = performance.now();
      if (rms > 0.012) {
        if (!speechStartedAt) speechStartedAt = now;
        lastVoiceAt = now;
      }
      const elapsed = now - started;
      if (elapsed >= 10000 || (!speechStartedAt && elapsed >= 4000) ||
          (speechStartedAt && now - speechStartedAt > 350 && now - lastVoiceAt > 650)) void finish();
    };
    source.connect(processor); processor.connect(mute); mute.connect(context.destination);
  });
}

async function post(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Voice request failed");
  return data;
}

async function monitorForInterruption(audio) {
  let stream;
  let context;
  let frame = 0;
  let voicedSince = 0;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    return await new Promise(resolve => {
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(frame);
        stream?.getTracks().forEach(track => track.stop());
        if (context?.state !== "closed") void context.close();
        resolve();
      };
      const inspect = () => {
        if (stopped || audio.paused || audio.ended) return stop();
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const rms = Math.sqrt(energy / samples.length);
        if (rms > 0.035) {
          if (!voicedSince) voicedSince = performance.now();
          if (performance.now() - voicedSince > 220) {
            audio.pause();
            voiceStatus.textContent = "Interruption detected · listening to you";
            return stop();
          }
        } else voicedSince = 0;
        frame = requestAnimationFrame(inspect);
      };
      frame = requestAnimationFrame(inspect);
      audio.addEventListener("ended", stop, { once: true });
      audio.addEventListener("pause", stop, { once: true });
    });
  } catch {
    stream?.getTracks().forEach(track => track.stop());
    if (context?.state !== "closed") await context.close().catch(() => {});
  }
}

async function playSpeech(audioBase64, { interruptible = false } = {}) {
  if (!audioBase64) return;
  const audio = new Audio("data:audio/wav;base64," + audioBase64);
  activeAudio = audio;
  const ended = new Promise((resolve, reject) => {
    audio.addEventListener("ended", resolve, { once: true });
    audio.addEventListener("error", reject, { once: true });
    audio.addEventListener("pause", resolve, { once: true });
  });
  try {
    await audio.play();
    if (interruptible) await monitorForInterruption(audio);
    else await ended;
  } finally {
    if (!audio.paused) audio.pause();
    if (activeAudio === audio) activeAudio = null;
  }
}

function setListening(value) {
  listening = value;
  startButton.disabled = value;
  stopButton.disabled = !value;
  enrollButton.disabled = value;
  talkButton.disabled = value;
  if (!value) {
    captureController?.abort();
    captureController = null;
    if (activeAudio) {
      activeAudio.pause();
      activeAudio = null;
    }
  }
}

async function runVoiceAction(action) {
  if (busy || listening) return;
  busy = true;
  captureController = new AbortController();
  enrollButton.disabled = true;
  talkButton.disabled = true;
  startButton.disabled = true;
  voiceStatus.textContent = "Microphone active · speak now";
  voiceReply.textContent = "";
  try {
    const audioBase64 = await capture({ signal: captureController.signal });
    if (action === "enroll") {
      const phrase = phraseInput.value.trim();
      if (!phrase) throw new Error("Type the exact phrase you are going to say before enrolling it");
      const result = await post("/voice/enroll", { phrase, audioBase64 });
      const responseText = "Phrase enrolled: " + result.label + ". You can say it now.";
      voiceStatus.textContent = responseText;
      voiceReply.textContent = responseText;
      const speech = await post("/voice/speak", { text: responseText });
      await playSpeech(speech.audioBase64);
      return;
    }
    voiceStatus.textContent = "Recognizing your voice locally…";
    const result = await post("/voice/turn/audio", { audioBase64 });
    voiceReply.textContent = result.responseText || "I could not process that audio.";
    voiceStatus.textContent = result.recognized
      ? "BLACKBOX completed the " + result.task + " task · turn " + result.turn
      : result.recognition?.reason || "Phrase not recognized";
    await playSpeech(result.speech?.audioBase64);
  } catch (error) {
    if (error.name !== "AbortError") voiceStatus.textContent = error.message;
  } finally {
    busy = false;
    captureController = null;
    if (!listening) {
      enrollButton.disabled = false;
      talkButton.disabled = false;
      startButton.disabled = false;
    }
  }
}

async function handsFreeLoop() {
  if (busy || listening) return;
  let sessionId = null;
  setListening(true);
  voiceStatus.textContent = "Hands-free listening · speak a phrase you enrolled";
  try {
    while (listening) {
      captureController = new AbortController();
      const audioBase64 = await capture({ signal: captureController.signal });
      captureController = null;
      if (!listening) break;
      const result = await post("/voice/turn/audio", { audioBase64, sessionId });
      sessionId = result.sessionId || sessionId;
      if (!result.recognized) {
        voiceStatus.textContent = "Listening · " + (result.recognition?.reason || "waiting for an enrolled phrase");
        continue;
      }
      voiceReply.textContent = result.responseText;
      voiceStatus.textContent = "BLACKBOX completed the " + result.task + " task";
      await playSpeech(result.speech?.audioBase64, { interruptible: true });
      if (listening) voiceStatus.textContent = "Hands-free listening · speak your next command";
    }
  } catch (error) {
    if (error.name !== "AbortError") voiceStatus.textContent = error.message;
  } finally {
    setListening(false);
  }
}

enrollButton.addEventListener("click", () => void runVoiceAction("enroll"));
talkButton.addEventListener("click", () => void runVoiceAction("talk"));
startButton.addEventListener("click", () => void handsFreeLoop());
stopButton.addEventListener("click", () => {
  setListening(false);
  voiceStatus.textContent = "Hands-free listening stopped";
});

fetch("/voice/status").then(response => response.json()).then(data => {
  voiceStatus.textContent = data.recognition?.unrestrictedSpeechToText
    ? "Local voice recognition ready"
    : "Offline enrolled-phrase voice mode · enroll phrases before use";
}).catch(() => { voiceStatus.textContent = "Voice runtime unavailable"; });
