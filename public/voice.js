const phraseInput = document.querySelector("#voice-phrase");
const enrollButton = document.querySelector("#voice-enroll");
const talkButton = document.querySelector("#voice-talk");
const voiceStatus = document.querySelector("#voice-status");
const voiceReply = document.querySelector("#voice-reply");
let busy = false;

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
  const captureMs = 2600;
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const cleanup = async () => {
      processor.onaudioprocess = null;
      source.disconnect(); processor.disconnect(); mute.disconnect();
      stream.getTracks().forEach(track => track.stop());
      await context.close();
    };
    processor.onaudioprocess = event => {
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      chunks.push(data); length += data.length;
      if (performance.now() - started >= captureMs) {
        void cleanup().then(() => {
          const joined = new Float32Array(length);
          let offset = 0;
          for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
          const mono = resample(joined, context.sampleRate, 16000);
          resolve(encodeWav(mono, 16000));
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

async function runVoiceAction(action) {
  if (busy) return;
  busy = true;
  enrollButton.disabled = true;
  talkButton.disabled = true;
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
    if (result.speech?.audioBase64) {
      const player = new Audio("data:audio/wav;base64," + result.speech.audioBase64);
      await player.play();
    }
  } catch (error) {
    voiceStatus.textContent = error.message;
  } finally {
    busy = false;
    enrollButton.disabled = false;
    talkButton.disabled = false;
  }
}

enrollButton.addEventListener("click", () => void runVoiceAction("enroll"));
talkButton.addEventListener("click", () => void runVoiceAction("talk"));

fetch("/voice/status").then(response => response.json()).then(data => {
  voiceStatus.textContent = data.recognition?.unrestrictedSpeechToText
    ? "Local voice recognition ready"
    : "Offline voice command mode · enroll phrases before use";
}).catch(() => { voiceStatus.textContent = "Voice runtime unavailable"; });
