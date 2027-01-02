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

async function capture() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone capture is unavailable in this browser");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  const chunks = [];
  let length = 0;
  const captureMs = 4000;
  const started = performance.now();
  return new Promise((resolve, reject) => {
    let finished = false;
    const cleanup = async () => {
      processor.onaudioprocess = null;
      source.disconnect(); processor.disconnect(); mute.disconnect();
      stream.getTracks().forEach(track => track.stop());
      await context.close();
    };
    processor.onaudioprocess = event => {
      if (finished) return;
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      chunks.push(data); length += data.length;
      if (performance.now() - started >= captureMs) {
        finished = true;
        void cleanup().then(() => {
          const joined = new Float32Array(length);
          let offset = 0;
          for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
          resolve(encodeWav(resample(joined, context.sampleRate, 16000), 16000));
        }).catch(reject);
      }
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

async function playSpeech(audioBase64) {
  if (!audioBase64) return;
  activeAudio = new Audio("data:audio/wav;base64," + audioBase64);
  await new Promise((resolve, reject) => {
    activeAudio.addEventListener("ended", resolve, { once: true });
    activeAudio.addEventListener("error", reject, { once: true });
    activeAudio.addEventListener("pause", () => { if (!listening) resolve(); }, { once: true });
    activeAudio.play().catch(reject);
  }).finally(() => { activeAudio = null; });
}

function setListening(value) {
  listening = value;
  startButton.disabled = value;
  stopButton.disabled = !value;
  enrollButton.disabled = value;
  talkButton.disabled = value;
  if (!value && activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
}

async function runVoiceAction(action) {
  if (busy || listening) return;
  busy = true;
  enrollButton.disabled = true;
  talkButton.disabled = true;
  startButton.disabled = true;
  voiceStatus.textContent = "Microphone active · speak now";
  voiceReply.textContent = "";
  try {
    const audioBase64 = await capture();
    if (action === "enroll") {
      const phrase = phraseInput.value.trim();
      if (!phrase) throw new Error("Type the exact phrase you are going to say before enrolling it");
      const result = await post("/voice/enroll", { phrase, audioBase64 });
      voiceStatus.textContent = "Phrase enrolled: " + result.label + " · templates " + result.templates;
      return;
    }
    voiceStatus.textContent = "Recognizing your voice locally…";
    const result = await post("/voice/turn/audio", { audioBase64 });
    if (!result.recognized) {
      voiceStatus.textContent = result.recognition?.reason || "Phrase not recognized";
      voiceReply.textContent = result.responseText || "Enroll this phrase first.";
      return;
    }
    voiceReply.textContent = result.responseText;
    voiceStatus.textContent = "BLACKBOX completed the " + result.task + " task · turn " + result.turn;
    await playSpeech(result.speech?.audioBase64);
  } catch (error) {
    voiceStatus.textContent = error.message;
  } finally {
    busy = false;
    if (!listening) {
      enrollButton.disabled = false;
      talkButton.disabled = false;
      startButton.disabled = false;
    }
  }
}

async function handsFreeLoop() {
  if (busy || listening) return;
  setListening(true);
  voiceStatus.textContent = "Hands-free listening · speak a phrase you enrolled";
  try {
    while (listening) {
      const audioBase64 = await capture();
      if (!listening) break;
      const result = await post("/voice/turn/audio", { audioBase64 });
      if (!result.recognized) {
        voiceStatus.textContent = result.recognition?.reason || "Listening for an enrolled phrase…";
        continue;
      }
      voiceReply.textContent = result.responseText;
      voiceStatus.textContent = "BLACKBOX completed the " + result.task + " task";
      await playSpeech(result.speech?.audioBase64);
      if (listening) voiceStatus.textContent = "Hands-free listening · speak your next command";
    }
  } catch (error) {
    voiceStatus.textContent = error.message;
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
